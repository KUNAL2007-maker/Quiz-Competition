import test from 'node:test';
import assert from 'node:assert/strict';
import {db} from '../server/cloud.js';
import {digest,eventData} from '../server/domain.js';
import {play} from '../server/competition.js';

test('200 students receive a complete first question after countdown and resume the same timer',async t=>{
  const start=Date.now();
  let clock=start;
  t.mock.method(Date,'now',()=>clock);
  const students=Array.from({length:200},(_,i)=>({
    uid:'student-'+i,verified:true,admin:false,email:'student-'+i+'@example.invalid'
  }));
  const docs=new Map(students.map(({uid})=>['profiles/'+digest(uid),{
    fullName:'Test participant',username:uid,phone:'9123456780'
  }]));
  t.mock.method(db,'get',async key=>docs.has(key)?{data:structuredClone(docs.get(key)),version:'v'}:null);
  t.mock.method(db,'write',async writes=>{
    for(const {path,data,version} of writes){
      assert.equal(docs.has(path),!!version);
      docs.set(path,structuredClone(data));
    }
  });
  const events=['open','paid'].map(mode=>({id:mode,...eventData({
    title:'Student launch',mode,opens:start-1000,closes:start+60000,seconds:15,
    emails:students.map(u=>u.email),security:{shuffleQuestions:true,shuffleOptions:true},
    questions:[{text:'Choose A',options:['A','B'],correctIndex:0},
      {text:'Choose B',options:['A','B'],correctIndex:1}]
  })}));
  const all=action=>Promise.all(students.map((u,i)=>play(events[i%2],u,action(i),clock,undefined,async()=>clock)));
  const runs=await all(()=>({action:'start',delivery:true,screen:'fullscreen'}));
  assert.equal(new Set(runs.map(r=>r.nonce)).size,students.length);
  const sync=i=>({action:'sync',nonce:runs[i].nonce});
  clock=start+2999;
  for(const r of [...runs,...await all(sync)]){
    assert.equal(r.status,'countdown');
    assert.equal(r.question,undefined);
  }
  clock=start+4200;
  const first=await all(sync);
  clock+=1800;
  const resumed=await all(sync);
  for(const [i,r] of first.entries()){
    assert.equal(r.status,'active');
    assert.equal(r.index,0);
    assert.match(r.question.text,/^Choose [AB]$/);
    assert.deepEqual([...r.question.options].sort(),['A','B']);
    assert.equal(r.question.correctIndex,undefined);
    assert.equal(r.expires,start+4200+15000);
    assert.equal(resumed[i].nonce,runs[i].nonce);
    assert.equal(resumed[i].expires,r.expires);
    assert.deepEqual(resumed[i].question,r.question);
  }
  assert.equal([...docs.keys()].filter(k=>k.startsWith('entries/')).length,students.length);
});
