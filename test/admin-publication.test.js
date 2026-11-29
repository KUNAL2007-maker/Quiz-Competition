import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {db} from '../server/cloud.js';
import {dispatch} from '../server/handler.js';
import {Fault} from '../server/domain.js';
import {blankQuestion, readQuestions, readyQuestions} from '../src/adminQuestions.js';

const manual = {...blankQuestion(), text: ' Pick D ', options: ['A', 'B', 'C', 'D'], correctIndex: 3};
const admin = {uid: 'host', verified: true, admin: true};

test('manual entry and JSON use the same answer keys, including imported legacy option counts', () => {
  assert.equal(blankQuestion().options.length, 4);
  assert.equal(blankQuestion().correctIndex, null);
  assert.throws(() => readyQuestions([blankQuestion()]), /Question 1/);
  assert.throws(() => readyQuestions([manual, {...manual, correctIndex: null}]), /question 2/);
  assert.throws(() => readyQuestions([{...manual, options: ['A',' ','C','D']}]), /option B/);
  assert.throws(() => readQuestions('[broken'), /JSON syntax/);
  assert.throws(() => readQuestions(JSON.stringify([{...manual, correctIndex: 4}])), /Question 1/);
  assert.throws(() => readyQuestions(readQuestions('[]')), /1 and 100/);
  assert.throws(() => readQuestions(JSON.stringify(Array(101).fill(manual))), /up to 100/);
  const imported = [manual, {text: 'Two answers', options: ['Yes', 'No'], correctIndex: 0}];
  assert.deepEqual(readyQuestions(readQuestions('\ufeff' + JSON.stringify(imported))), readyQuestions(imported));
});

test('authorized publication is atomic, retryable, and keeps the answer key private', async t => {
  const saved = new Map();
  t.mock.method(db, 'write', async changes => {
    if (changes.some(c => saved.has(c.path))) throw new Fault(409, 'Already exists');
    for (const c of changes) saved.set(c.path, structuredClone(c.data));
  });
  t.mock.method(db, 'get', async path => saved.has(path) ? {data: saved.get(path)} : null);
  const requestId = randomUUID();
  const body = {title: 'Isolated test', mode: 'open', opens: 1, closes: 101, seconds: 10,
    questions: readyQuestions([manual]), requestId};
  const post = (payload, user = admin) => dispatch('POST', '/admin/events', payload, user);
  await assert.rejects(post(body, null), /Sign in/);
  await assert.rejects(post(body, {...admin, verified: false}), /Verify/);
  await assert.rejects(post(body, {...admin, admin: false}), /Administrator/);
  await assert.rejects(post({...body, questions: [{...manual, correctIndex: 4}]}), /question 1/);
  assert.equal(saved.size, 0);
  const {event} = await post(body);
  assert.equal(event.count, 1);
  assert.deepEqual(event, saved.get('events/' + requestId));
  assert.equal(event.questions, undefined);
  assert.equal(event.publishHash, undefined);
  assert.deepEqual(saved.get('decks/' + requestId).questions, body.questions);
  assert.deepEqual(await post(body), {event});
  await assert.rejects(post({...body, title: 'Different payload'}), /changed/);
  assert.equal(saved.size, 2);
});
