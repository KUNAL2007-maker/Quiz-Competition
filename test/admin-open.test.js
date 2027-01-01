import test from 'node:test';
import assert from 'node:assert/strict';
import {db} from '../server/cloud.js';
import {adminTest} from '../server/adminTest.js';
import {eventData,publicEvent} from '../server/domain.js';
import {dispatch} from '../server/handler.js';
test('Admin Open grants repeatable private runs only to the host and never spends a student entry',async t=>{
  const host={uid:'host',admin:true,verified:true},student={uid:'student',admin:false,verified:true,email:'student@example.invalid'};
  const now=Date.now();
  const event={...eventData({mode:'paid',title:'Future competition',opens:now+100000,closes:now+200000,seconds:10,security:{shuffleOptions:false},questions:[{text:'Pick A',options:['A','B'],correctIndex:0}]}),id:'host-test'};
  const docs=new Map([['decks/host-test',event],['events/host-test',publicEvent(event)]]);
  t.mock.method(db,'get',async path=>docs.has(path)?{data:structuredClone(docs.get(path)),version:'v'}:null);
  t.mock.method(db,'write',async ws=>ws.forEach(w=>docs.set(w.path,structuredClone(w.data))));
  t.mock.method(db,'query',async()=>[]);
  const path='admin/test/host-test',set=(revision,enabled)=>dispatch('POST','admin/events/host-test',{action:'adminOpen',revision,enabled},host);
  await assert.rejects(dispatch('GET',path,{},host),{status:403});await set(0,true);
  for(const u of [null,student,{...host,verified:false}]){
    for(const method of ['GET','POST'])await assert.rejects(dispatch(method,path,{action:'start'},u),{status:u?403:401});
  }
  assert.equal((await dispatch('GET','quiz/host-test',{},student)).eligible,false);
  let clock=now;t.mock.method(Date,'now',()=>clock);
  const testRun=(b,ms)=>{clock=now+ms;return adminTest(event.id,host,b,clock)};
  let a=await testRun({action:'start'},0),previous=a.nonce;
  for(let i=0;i<3;i++){
    const ms=i*5000;const q=await testRun({action:'sync',nonce:a.nonce},ms+3001);assert.equal(q.question.text,'Pick A');
    const done=await testRun({action:'answer',index:0,option:0,nonce:a.nonce},ms+3100);assert.equal(done.score,1);assert.equal(done.status,'completed');
    assert.equal((await testRun({action:'review',nonce:a.nonce},ms+3200)).questions[0].chosenIndex,0);
    previous=a.nonce;a=await testRun({action:'start',retry:true,previous},ms+5000);assert.notEqual(a.nonce,previous);
    assert.equal((await testRun({action:'start',retry:true,previous},ms+5001)).nonce,a.nonce);
    await assert.rejects(testRun({action:'sync',nonce:previous},ms+5100),{status:409});
  }
  assert.equal([...docs.keys()].filter(p=>p.startsWith('adminTests/')).length,1);
  assert.deepEqual([...docs.keys()].filter(p=>/^(entries|attempts|boards)\//.test(p)),[]);
  assert.equal(docs.get('decks/host-test').started,undefined);
  assert.deepEqual(docs.get('events/host-test'),publicEvent(event));
  await set(1,false);await assert.rejects(testRun({action:'sync',nonce:a.nonce},16000),{status:403});
  await set(2,true);assert.equal((await testRun(null,17000)).attempt,null);
});

function privateRun(t){
  const host={uid:'host',admin:true,verified:true};
  const now=Date.now();
  let clock=now;
  t.mock.method(Date,'now',()=>clock);
  const event={id:'preview',adminTestVersion:0,...eventData({
    adminOpen:true,mode:'open',title:'Test quiz',opens:now+60000,closes:now+120000,seconds:10,
    security:{shuffleQuestions:false,shuffleOptions:false},
    questions:[{text:'Pick A',options:['A','B'],correctIndex:0}]
  })};
  const docs=new Map([['decks/preview',event]]);
  t.mock.method(db,'get',async path=>docs.has(path)?{data:structuredClone(docs.get(path)),version:'v'}:null);
  t.mock.method(db,'write',async writes=>{
    for(const {path,data} of writes){
      assert.match(path,/^adminTests\//);
      docs.set(path,structuredClone(data));
    }
  });
  const run=(body,ms)=>{clock=now+ms;return adminTest(event.id,host,body,clock)};
  return {event,run};
}

for(const field of ['question','security']){
  test(`Private test delivers question one when ${field} field order changes between reads`,async t=>{
    const {event,run}=privateRun(t);
    const start=await run({action:'start',delivery:true},0);
    assert.equal(start.status,'countdown');
    assert.equal(start.question,undefined);
    const reverseKeys=obj=>Object.fromEntries(Object.entries(obj).reverse());
    if(field==='question')event.questions=event.questions.map(reverseKeys);
    else event.security=reverseKeys(event.security);
    const active=await run({action:'sync',nonce:start.nonce},3200);
    assert.deepEqual(active.question,{text:'Pick A',options:['A','B']});
    assert.equal(active.expires,start.begins+10200);
    assert.equal((await run(null,3300)).attempt.nonce,start.nonce);
    assert.equal((await run({action:'sync',nonce:start.nonce},3400)).expires,active.expires);
    assert.equal((await run({action:'answer',nonce:start.nonce,index:0,option:0},3500)).score,1);
    assert.equal((await run({action:'review',nonce:start.nonce},3600)).questions[0].chosenIndex,0);
  });
}

test('A real edit invalidates the old private run and allows a clean start',async t=>{
  const {event,run}=privateRun(t);
  const {nonce}=await run({action:'start',delivery:true},0);
  const q=event.questions[0];
  for(const change of [
    {questions:[{...q,text:'Another question'}]}, {questions:[{...q,options:['B','A']}]},
    {questions:[{...q,correctIndex:1}]}, {seconds:20}, {mode:'paid'},
    {security:{...event.security,tab:false}}, {adminTestVersion:1}
  ]){
    const original=structuredClone(event);
    Object.assign(event,change);
    await assert.rejects(run({action:'sync',nonce},3200),{status:409});
    assert.equal((await run(null,3200)).attempt,null);
    Object.assign(event,original);
  }
  event.questions=[{...q,text:'Pick B',correctIndex:1}];
  const fresh=await run({action:'start',delivery:true},3300);
  assert.notEqual(fresh.nonce,nonce);
  await assert.rejects(run({action:'sync',nonce},6400),{status:409});
  assert.equal((await run({action:'sync',nonce:fresh.nonce},6500)).question.text,'Pick B');
});
