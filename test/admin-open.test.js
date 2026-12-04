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