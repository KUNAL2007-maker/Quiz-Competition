import assert from 'node:assert/strict';
import test from 'node:test';
import {afterLogin, isPublicPage} from '../src/access.js';
import {dispatch} from '../server/handler.js';
import {validSignIn} from '../server/cloud.js';

test('both providers accept old sign-in times on refreshed tokens',()=>{
  for(const provider of ['google.com','password']){
    const claims={auth_time:Math.floor(Date.now()/1000)-365*86400,firebase:{sign_in_provider:provider}};
    assert.equal(validSignIn(claims),true);
    for(const invalid of [undefined,-1,0,Math.ceil(Date.now()/1000)+120]){
      assert.equal(validSignIn({...claims,auth_time:invalid}),false);
    }
    assert.equal(validSignIn({...claims,firebase:{sign_in_provider:'anonymous'}}),false);
  }
});

test('dashboard and private pages require login while shared results and email links open directly', () => {
  for (const path of ['/', '/quiz/event', '/profile', '/admin', '/settings']) assert.equal(isPublicPage(path), false);
  for (const path of ['/login','/auth/action','/leaderboard','/standings/event','/verify/id','/privacy','/refund']) assert.equal(isPublicPage(path), true);
  assert.equal(afterLogin('/quiz/event'), '/quiz/event');
  for (const unsafe of ['//outside.invalid','/\\outside.invalid','/login','https://outside.invalid']) assert.equal(afterLogin(unsafe), '/');
});

test('unverified users cannot access protected APIs even with a valid session', async () => {
  for (const [method,path] of [['GET','me'],['POST','profile'],['POST','quiz/id'],['GET','certificates'],['POST','admin/events']]) {
    await assert.rejects(dispatch(method,path,{}, {uid:'u',verified:false}), {status:403});
  }
});
