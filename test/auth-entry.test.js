import assert from 'node:assert/strict';
import test from 'node:test';
import {afterLogin, isPublicPage} from '../src/access.js';
import {dispatch} from '../server/handler.js';
import {sessionDeadline} from '../shared/session.js';
import {renewBeforeQuiz} from '../server/competition.js';

test('renew before entry only if the three-day session cannot cover the quiz',()=>{
  const quiz={questions:Array(20),seconds:30};
  for(const provider of ['google.com','password']){
    const user={authTime:1700000000,provider};
    const start=user.authTime*1000;
    assert.equal(renewBeforeQuiz(quiz,user,start+3600000),false);
    assert.equal(renewBeforeQuiz(quiz,user,start+72*3600000-300000),true);
  }
});

test('both sign-in methods expire after three days, including after a token refresh', () => {
  const claims={auth_time:1700000000, firebase:{sign_in_provider:'google.com'}};
  const cutoff=(claims.auth_time+72*3600)*1000;
  assert.equal(sessionDeadline(claims),cutoff);
  assert.equal(sessionDeadline({...claims,iat:claims.auth_time+3500}),cutoff);
  assert.equal(sessionDeadline({...claims,auth_time:undefined}),0);
  assert.equal(sessionDeadline({...claims,firebase:{sign_in_provider:'password'}}),cutoff);
  assert.equal(sessionDeadline({...claims,firebase:{sign_in_provider:'anonymous'}}),0);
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
