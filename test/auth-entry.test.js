import assert from 'node:assert/strict';
import test from 'node:test';
import {afterLogin, isPublicPage} from '../src/access.js';
import {dispatch} from '../server/handler.js';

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
