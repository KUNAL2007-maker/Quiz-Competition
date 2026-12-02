import test from 'node:test';
import assert from 'node:assert/strict';
import {db} from '../server/cloud.js';
import {digest} from '../server/domain.js';
import {dispatch} from '../server/handler.js';

test('official entry requires a current, event-bound verification before the countdown or entry lock',async t=>{
  const now=Date.now();
  const event={id:'club',mode:'open',opens:now-1000,closes:now+60000,questions:[{}],seconds:30};
  const user={uid:'student',provider:'google.com',authTime:Math.floor(now/1000)-30*86400,verified:true,email:'student@example.invalid'};
  const docs=new Map([['decks/club',event],['profiles/'+digest(user.uid),{username:'A',fullName:'Student',phone:'9123456780'}]]);
  t.mock.method(db,'get',async path=>docs.has(path)?{data:docs.get(path)}:null);
  t.mock.method(db,'write',async writes=>{for(const w of writes)docs.set(w.path,w.data)});
  const admit=t.mock.method(db,'admit',async(_,writes)=>db.write(writes));
  const start=captcha=>dispatch('POST','quiz/club',{action:'start',captcha},user);
  delete process.env.TURNSTILE_SECRET_KEY;
  await assert.rejects(start('token'),{status:503});
  process.env.TURNSTILE_SITE_KEY='site';
  process.env.TURNSTILE_SECRET_KEY='private';
  const {challenge}=await dispatch('GET','quiz/club',{},user);
  assert.ok(!JSON.stringify(challenge).includes('private'));
  await assert.rejects(start(),{status:403});
  const valid={success:true,hostname:'www.nullorigin.live',cdata:challenge.cData,action:challenge.action};
  const check=t.mock.method(globalThis,'fetch',async()=>{throw Error()});
  await assert.rejects(start('token'),{status:503});
  for(const patch of [{success:false},{hostname:'elsewhere.invalid'},{action:'other'},{cdata:'other-student'}]){
    check.mock.mockImplementation(async()=>Response.json({...valid,...patch}));
    await assert.rejects(start('token'),{status:403});
  }
  assert.equal(admit.mock.callCount(),0);
  check.mock.mockImplementation(async()=>Response.json(valid));
  const result=await start('good');
  assert.equal(result.status,'countdown');
  assert.equal((await start()).nonce,result.nonce);
  assert.equal(admit.mock.callCount(),1);
  assert.equal(check.mock.callCount(),6);
});
