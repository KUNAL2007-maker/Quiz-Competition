import assert from 'node:assert/strict';
import test from 'node:test';
import {db} from '../server/cloud.js';
import {digest,eventData,publicEvent,Fault} from '../server/domain.js';
import {play,board,standings,attemptId} from '../server/competition.js';
import {dispatch} from '../server/handler.js';
import {resultsReleaseAt} from '../shared/results.js';

const host={uid:'host',verified:true,admin:true};
const student={uid:'member',verified:true,email:'member@example.invalid'};
function setup(t){
  let now=Date.now(),version=0;
  const docs=new Map(),fail={};
  const event={id:'event',...eventData({mode:'open',title:'Recovery',opens:now-1000,closes:now+120000,seconds:15,
    security:{shuffleOptions:false,shuffleQuestions:false},questions:[{text:'Choose A',options:['A','B'],correctIndex:0},{text:'Choose B',options:['A','B'],correctIndex:1}]})};
  const put=(path,data)=>docs.set(path,{data:structuredClone(data),version:String(++version)});
  put('decks/event',event);put('events/event',publicEvent(event));
  put('profiles/'+digest(student.uid),{fullName:'Member',username:'Member',phone:'9123456780'});
  t.mock.method(Date,'now',()=>now);
  t.mock.method(db,'get',async path=>structuredClone(docs.get(path)));
  t.mock.method(db,'write',async changes=>{
    if(fail.cache&&changes.some(c=>c.path.startsWith('boards/')))throw new Fault(503,'Unavailable');
    for(const c of changes)if(docs.get(c.path)?.version!==c.version)throw new Fault(409,'Concurrent change.');
    for(const c of changes){
      if(c.remove)docs.delete(c.path);
      else if(c.timestampField)put(c.path,{...c.data,[c.timestampField]:new Date(now).toISOString()});
      else put(c.path,c.path.startsWith('attempts/')&&c.data.status==='completed'?{...c.data,publishedAt:new Date(now).toISOString()}:c.data);
    }
  });
  t.mock.method(db,'query',async(coll,filters,order,limit)=>{
    if(fail.settle&&filters.some(([k,,v])=>k==='status'&&v==='active'))throw new Error('Settlement unavailable');
    if(fail.scores&&filters.some(([k,,v])=>k==='status'&&v==='completed'))throw new Error('Read failed');
    return [...docs].filter(([key])=>key.startsWith(coll+'/')).map(([key,r])=>({...r.data,_id:key.split('/')[1]}))
      .filter(r=>filters.every(([k,op,v])=>op==='EQUAL'?r[k]===v:r[k]>=v.timestamp)).slice(0,limit);
  });
  const enter=(body,time=now)=>play(docs.get('decks/event').data,student,body,time,undefined,async()=>now);
  const api=(method,path,b={},u=student)=>dispatch(method,path,b,u,'local');
  return {event,docs,put,fail,enter,api,setTime:n=>{now=n},now:()=>now};
}
test('initial delivery has one bounded allowance, with no question exposed in countdown or reset on reconnect',async t=>{
  const f=setup(t),base=f.now(),start=await f.enter({action:'start',delivery:true});
  assert.equal(start.status,'countdown');assert.equal(start.question,undefined);
  f.setTime(base+18000);
  const first=await f.enter({action:'sync',nonce:start.nonce});
  assert.equal(first.status,'active');assert.equal(first.expires,base+30000);
  f.setTime(base+24000);
  assert.equal((await f.enter({action:'sync',nonce:start.nonce})).expires,first.expires);
  f.setTime(first.expires+10);
  const late=await f.enter({action:'answer',nonce:start.nonce,index:0,option:0});
  assert.equal(late.answerReceipt,'expired');assert.equal(late.index,1);
});
test('a host can authorize a verified replacement during entry, including resetting a completed attempt for a technical issue',async t=>{
  const f=setup(t),first=await f.enter({action:'start'}),id=attemptId('event',student.uid);
  const body={action:'review',decision:'replacement',attempt:id,reason:'Confirmed display failure'};
  await assert.rejects(f.api('POST','admin/events/event',body),{status:403});
  await f.api('POST','admin/events/event',body,host);
  await assert.rejects(f.api('POST','admin/events/event',body,host),{status:409});
  const second=await f.enter({action:'start',retry:true,previous:first.nonce});
  assert.notEqual(first.nonce,second.nonce);
  assert.equal((await f.enter({action:'start',retry:true,previous:first.nonce})).nonce,second.nonce);
  assert.equal([...f.docs.keys()].filter(p=>p.startsWith('entries/')).length,1);
  assert.equal([...f.docs.keys()].filter(p=>p.startsWith('attemptReviews/')).length,1);
  f.setTime(f.now()+4000);
  await assert.rejects(f.enter({action:'answer',index:0,option:0,nonce:first.nonce}),{status:409});
  await f.enter({action:'answer',index:0,option:0,nonce:second.nonce});
  const receipt=await f.enter({action:'answer',index:1,option:1,nonce:second.nonce});
  assert.equal(receipt.score,2);
  await f.api('POST','admin/events/event',{...body,reason:'Confirmed technical issue after completion'},host);
  const third=await f.enter({action:'start',retry:true,previous:second.nonce});
  assert.notEqual(second.nonce,third.nonce);
});
test('a failed settlement or cache write leaves confirmed finishers visible and participation independently verifiable',async t=>{
  const f=setup(t),id=attemptId('event',student.uid);
  f.put('attempts/'+id,{uid:student.uid,eventId:'event',status:'completed',username:'Member',fullName:'Member',score:0,elapsed:30000,answers:[null,null],publishedAt:new Date(f.now()).toISOString()});
  f.setTime(resultsReleaseAt(f.event));f.fail.settle=true;f.fail.cache=true;
  const final=await f.api('GET','board/event/final');
  assert.equal(final.final,false);assert.equal(final.rows[0].score,0);
  assert.equal((await f.api('GET','verify/'+id+'-P')).valid,true);
  const awards=await f.api('GET','certificates');
  assert.deepEqual(awards.certificates.map(c=>c.type),['participation']);assert.equal(awards.partial,true);
  await assert.rejects(f.api('GET','verify/'+id+'-E'),{status:503});
  f.fail.settle=false;f.fail.cache=false;assert.equal((await f.api('GET','board/event/final')).final,true);
  assert.equal((await f.api('GET','verify/'+id+'-E')).rank,1);
});
test('a cached live table survives a score-read outage, then incorporates all saved submissions',async t=>{
  const f=setup(t);
  const score={eventId:'event',status:'completed',username:'One',score:1,elapsed:1000,publishedAt:new Date(f.now()).toISOString()};
  f.put('attempts/one',score);
  assert.equal(standings(await board(f.event)).length,1);
  f.setTime(f.now()+31000);f.fail.scores=true;
  f.put('attempts/two',{...score,username:'Two',score:2,publishedAt:new Date(f.now()).toISOString()});
  const stale=await board(f.event);assert.equal(stale.stale,true);assert.equal(standings(stale).length,1);
  f.fail.scores=false;
  assert.deepEqual(standings(await board(f.event)).map(r=>r.username),['Two','One']);
});
test('a uniform answer-key correction updates the receipt, rankings, answer review, and both award types',async t=>{
  const f=setup(t),start=await f.enter({action:'start'});
  f.setTime(f.now()+3500);
  await f.enter({action:'answer',index:0,option:1,nonce:start.nonce});
  await f.enter({action:'answer',index:1,option:1,nonce:start.nonce});
  const correction={action:'grading',revision:0,question:0,accepted:[0,1],reason:'Both options satisfy the question.'};
  await assert.rejects(f.api('POST','admin/events/event',correction,host),{status:409});
  f.setTime(f.event.closes+1);
  assert.equal((await f.api('GET','board/event/live')).rows[0].score,1);
  await assert.rejects(f.api('POST','admin/events/event',correction),{status:403});
  await f.api('POST','admin/events/event',correction,host);
  assert.equal((await f.enter({action:'sync',nonce:start.nonce})).score,2);
  assert.deepEqual((await f.api('GET','quiz/event/review')).questions[0].accepted,[0,1]);
  assert.equal((await f.api('GET','board/event/live')).rows[0].score,2);
  f.setTime(resultsReleaseAt(f.event));
  assert.equal((await f.api('GET','board/event/final')).rows[0].score,2);
  for(const award of (await f.api('GET','certificates')).certificates)assert.equal((await f.api('GET','verify/'+award.id)).score,2);
  await assert.rejects(f.api('POST','admin/events/event',{...correction,revision:1},host),{status:409});
});

test('overturning a disqualification uses a fresh board even if an older final cache survives',async t=>{
  const f=setup(t),id=attemptId('event',student.uid);
  const start=await f.enter({action:'start'});
  f.setTime(f.now()+4000);
  await f.enter({action:'answer',index:0,option:0,nonce:start.nonce});
  const saved=f.docs.get('attempts/'+id).data;
  f.put('attempts/'+id,{...saved,status:'disqualified',violations:['one','two'],finished:f.now(),replacementApproved:true});
  f.setTime(resultsReleaseAt(f.event)+1);
  assert.deepEqual((await f.api('GET','board/event/final')).rows,[]);
  await f.api('POST','admin/events/event',{action:'review',attempt:id,decision:'overturn',reason:'Verified display interruption'},host);
  const restored=f.docs.get('attempts/'+id).data;
  assert.equal(restored.status,'completed');
  assert.equal(restored.replacementApproved,undefined);
  const rows=(await f.api('GET','board/event/final')).rows;
  assert.equal(rows.length,1);assert.equal(rows[0].score,1);
});

for(const manualStop of [false,true]){
  for(const offset of [-1,0,1]){
    test('certificate list and both QR types after deletion '+offset+' ms from '+(manualStop?'manual':'scheduled')+' release',async t=>{
      const f=setup(t),start=await f.enter({action:'start'});
      f.setTime(f.now()+4000);
      await f.enter({action:'answer',nonce:start.nonce,index:0,option:0});
      await f.enter({action:'answer',nonce:start.nonce,index:1,option:1});
      if(manualStop)await f.api('POST','admin/events/event',{action:'stop',revision:0},host);
      const release=resultsReleaseAt(f.docs.get('decks/event').data);
      f.setTime(release+offset);
      await f.api('POST','admin/events/event',{action:'delete',revision:manualStop?1:0},host);
      assert.equal(f.docs.has('events/event'),false);
      const saved=f.docs.get('decks/event');
      assert.equal(Date.parse(saved.data.deletedAt),release+offset);
      f.setTime(release+7*86400000);
      const id=attemptId('event',student.uid);
      for(const legacy of [false,true]){
        if(legacy){delete saved.data.deletedAt;saved.version=new Date(release+offset).toISOString()}
        const list=await f.api('GET','certificates');
        assert.equal(list.partial,false);
        assert.deepEqual(list.certificates.map(a=>a.id),offset<0?[]:[id+'-P',id+'-E']);
        for(const suffix of ['P','E']){
          const qr=f.api('GET','verify/'+id+'-'+suffix);
          if(offset<0)await assert.rejects(qr,{status:404});
          else {const award=await qr;assert.equal(award.valid,true);assert.equal(award.rank,suffix==='E'?1:undefined)}
        }
      }
    });
  }
}
