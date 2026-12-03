import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatch} from '../server/handler.js';
import {db} from '../server/cloud.js';
import {verifyHistorical} from '../server/archive.js';
import {startAttempt,digest} from '../server/domain.js';

const host={admin:true,verified:true};
test('only the verified host can add paid registrations during play; the next entry uses the new registration',async t=>{
  const now=Date.now(),id='live-paid',user={uid:'student',verified:true,email:'member@example.invalid'};
  const deck={id,mode:'paid',title:'Club',allowed:[digest('earlier@example.invalid')],registrationUrl:'https://example.org/join',questions:[{text:'Q',options:['A','B'],correctIndex:0}],opens:now-5000,closes:now+60000,seconds:30,started:true};
  const docs=new Map([['decks/'+id,{data:deck,version:'0'}],['events/'+id,{data:{id},version:'0'}]]);
  t.mock.method(db,'get',async path=>structuredClone(docs.get(path)));
  t.mock.method(db,'write',async changes=>{for(const c of changes)docs.set(c.path,{data:c.data,version:'1'})});
  const path='admin/events/'+id;
  const body={action:'registration',revision:0,emails:[' MEMBER@example.invalid ','member@example.invalid'],registrationUrl:'https://example.org/register'};
  for(const who of [null,user,{...host,verified:false}]){
    for(const [method,target,payload] of [['GET',path,{}],['POST',path,body],['POST','admin/events',{...body,admin:true}]]){
      await assert.rejects(dispatch(method,target,payload,who),{status:who?403:401});
    }
  }
  await assert.rejects(dispatch('DELETE',path,body,host),{status:405});
  await assert.rejects(dispatch('POST',path,{...body,registrationUrl:'javascript:void(0)'},host),{status:400});
  const self=()=>dispatch('GET','quiz/'+id,{},user);
  assert.equal((await self()).eligible,false);
  const updated=await dispatch('POST',path,body,host);
  assert.equal(updated.event.registrationUrl,body.registrationUrl);
  assert.equal(updated.event.allowed,undefined);assert.equal(updated.event.questions,undefined);
  assert.equal((await self()).eligible,true);
  const saved=docs.get('decks/'+id).data;
  assert.equal(saved.allowed.length,1);assert.deepEqual(saved.questions,deck.questions);
  assert.deepEqual((await dispatch('GET',path,{},host)).registration,{emails:['member@example.invalid'],legacyCount:1});
  assert.equal(updated.event.registeredEmails,undefined);
  assert.equal((await self()).registration,undefined);
  await dispatch('POST',path,{action:'stop',revision:1},host);
  await dispatch('POST',path,{action:'restoreEmails',revision:2,emails:['EARLIER@example.invalid','stranger@example.invalid']},host);
  assert.deepEqual((await dispatch('GET',path,{},host)).registration,{emails:['earlier@example.invalid','member@example.invalid'],legacyCount:0});
  assert.equal(docs.get('events/'+id).data.registeredEmails,undefined);
  assert.equal(startAttempt(saved,user,{username:'Member',fullName:'Member',phone:'9876541230'},now,'n').status,'active');
});
test('host reviews, edits, stops and removes a competition without erasing issued records',async t=>{
  const now=Date.now(),id='sample',questions=[{text:'Choose A',options:['A','B','C','D'],correctIndex:0}];
  const data={id,title:'Club',description:'',mode:'paid',allowed:['private-hash'],opens:now-1000,closes:now+86400000,seconds:20,questions};
  const docs=new Map([['decks/'+id,{data,version:'0'}],['events/'+id,{data:{id},version:'0'}]]);
  let attempts=[];
  t.mock.method(db,'get',async path=>structuredClone(docs.get(path)));
  t.mock.method(db,'query',async (_,filters)=>filters.some(([k])=>k==='status')?[]:attempts);
  t.mock.method(db,'write',async changes=>{
    for(const c of changes)assert.equal(c.version,docs.get(c.path).version);
    for(const c of changes)if(c.remove)docs.delete(c.path);else docs.set(c.path,{data:c.data,version:String(Number(c.version)+1)});
  });
  const call=(method,body,user=host)=>dispatch(method,'admin/events/'+id,body,user);
  await assert.rejects(call('GET',{},null),{status:401});
  await assert.rejects(call('GET',{}, {...host,admin:false}),{status:403});
  assert.deepEqual((await call('GET',{})).questions,questions);
  const edit={...data,action:'edit',revision:0,questions:[{...questions[0],correctIndex:3}]};
  await call('POST',edit);
  assert.deepEqual(docs.get('decks/'+id).data.allowed,data.allowed);
  assert.equal(docs.get('events/'+id).data.questions,undefined);
  await assert.rejects(call('POST',edit),{status:409});
  attempts=[{eventId:id}];
  await assert.rejects(call('POST',{...edit,revision:1}),{status:409});
  await assert.rejects(call('POST',{action:'delete',revision:1}),{status:409});
  await call('POST',{action:'stop',revision:1});
  assert.ok(docs.get('decks/'+id).data.stoppedAt);
  await call('POST',{action:'delete',revision:2});
  assert.equal(docs.has('events/'+id),false);
  assert.equal(docs.get('decks/'+id).data.questions[0].correctIndex,3);
});
test('historical results omit keys, and a ranking alone cannot validate a certificate',async()=>{
  for(const [id,count] of [['comp_cyber_defense_2026',321],['comp_1793963656835',83]]){
    const board=await dispatch('GET','board/'+id,{},null);
    assert.equal(board.rows.length,count);assert.equal(board.final,true);
    assert.deepEqual(Object.keys(board.rows[0]).sort(),id==='comp_1793963656835'?['displayName','elapsed','rank','score','username']:['elapsed','rank','score','username']);
    if(id==='comp_1793963656835'){
      assert.ok(board.rows.some(r=>r.username==='shorya__jain'&&r.displayName.toLowerCase()==='shorya jain'));
      assert.ok(board.rows.every(r=>r.username&&r.displayName));
      assert.ok(!board.rows.some(r=>r.username==='aditi_deshmukh74'));
    }
    await assert.rejects(dispatch('GET','admin/events/'+id,{},null),{status:401});
    assert.ok((await dispatch('GET','admin/events/'+id,{},host)).questions.length);
    await assert.rejects(dispatch('POST','admin/events/'+id,{action:'delete'},host),{status:409});
  }
  await assert.rejects(verifyHistorical('NO26-PRT-912-XX',async()=>new Response('{}',{status:404})),{status:404});
  await assert.rejects(verifyHistorical('NO26-PRT-912-XX',async()=>new Response('{}',{status:503})),{status:503});
});
