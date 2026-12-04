import test from 'node:test';
import assert from 'node:assert/strict';
import {eventData,startAttempt,view,act} from '../server/domain.js';
import {settings,item} from '../server/integrity.js';
import {dispatch} from '../server/handler.js';
import {db} from '../server/cloud.js';
const now=Date.now();
const event={...eventData({title:'Security',mode:'open',opens:now-100,closes:now+100000,seconds:30,questions:[
  {text:'Choose one',options:['red','green','blue'],correctIndex:1},{text:'Pick a number',options:['1','2','All of the above'],correctIndex:2}]}),id:'sec'};
const user={uid:'s',verified:true,email:'s@example.invalid'},profile={fullName:'Student',username:'Study',phone:'9123456780'};
const create=()=>startAttempt(event,user,profile,now,'attempt');
test('server grades stable shuffled IDs after reload and preserves dependent option order',()=>{
  const a=create();const orig=structuredClone(a);
  for(let i=0;i<2;i++){
    const {q,options}=item(a,event,i);
    if(q.text==='Pick a number')assert.deepEqual(options,[0,1,2]);
    const rendered=view(a,event).question;
    assert.deepEqual(rendered,view(structuredClone(a),event).question);
    assert.deepEqual(Object.keys(rendered).sort(),['options','text']);
    act(a,event,{action:'answer',index:i,option:options.indexOf(q.correctIndex)},now+100+i);
  }
  assert.equal(a.score,2);assert.deepEqual(a.assignment,orig.assignment);assert.equal(a.status,'completed');
});
test('short interruptions and duplicated signals are nonpenalized; legacy threshold survives migration',()=>{
  const a=create();const send=(kind,id,duration)=>act(a,event,{action:'incident',kind,incident:id,duration},now+5000);
  send('hidden','short',2900);send('screenshot','shot',5000);assert.equal(a.violations.length,0);
  send('hidden','long',4000);send('fullscreen','long',4000);assert.equal(a.violations.length,1);
  const sign={id:'resize1',kind:'resize',duration:0};
  act(a,event,{action:'sync',signals:[sign,sign]},now+6000);
  assert.equal(a.securityLog.filter(x=>x.id==='resize1').length,1);
  send('copy','different',0);assert.equal(a.status,'disqualified');
  const old=create();delete old.policy;delete old.assignment;
  assert.equal(view(old,event).policy.threshold,3);assert.equal(item(old,event,0).q,event.questions[0]);
  assert.throws(()=>settings({grace:0}));assert.throws(()=>settings({mode:'other'}));
});
test('review requires a host, a reason and the matching event; corrections keep original timer, evidence and entry',async t=>{
  const a=create();a.status='disqualified';a.violations=['one','two'];a.finished=now;
  const docs=new Map([['decks/sec',{data:{...event,started:true},version:'1'}],['events/sec',{data:{id:'sec'},version:'1'}],['attempts/id',{data:a,version:'1'}]]);
  t.mock.method(db,'get',async path=>structuredClone(docs.get(path)));
  t.mock.method(db,'write',async updates=>updates.forEach(w=>docs.set(w.path,{data:w.data,version:'2'})));
  const path='admin/events/sec',host={...user,admin:true};
  const body={action:'review',attempt:'id',decision:'overturn',reason:'Confirmed technical interruption'};
  for(const action of ['review','monitor'])await assert.rejects(dispatch('POST',path,{...body,action},user),{status:403});
  await assert.rejects(dispatch('POST',path,{...body,reason:''},host),{status:400});
  await dispatch('POST',path,body,host);const saved=docs.get('attempts/id').data;
  assert.equal(saved.status,'active');assert.equal(saved.deadline,a.deadline);assert.deepEqual(saved.violations,a.violations);
  assert.equal(saved.reviews[0].reason,body.reason);assert.equal(view(saved,event).warnings,0);
  await assert.rejects(dispatch('POST',path,body,host),{status:409});
});
