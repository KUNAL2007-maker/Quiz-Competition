// One-time maintenance for the two closed test events on the original production project.
import assert from 'node:assert/strict';
import {db,project,token} from '../server/cloud.js';
import {digest,emailKey} from '../server/domain.js';

const targets = [
  ['fe7dceb4-d54d-40e5-b307-e7f5d1f8db6b','test',1796049360000],
  ['49c8117d-c755-4f03-bbc6-e6c7aa3c87a9','test 2',1796049540000],
];

async function removeEvent([id,title,closes]) {
  const docs = new Map();
  async function read(path) {
    const doc = await db.get(path);
    if (doc) docs.set(path,doc.version);
    return doc?.data;
  }
  const deck = await read('decks/'+id);
  const event = await read('events/'+id);
  const attempts = await db.query('attempts',[['eventId','EQUAL',id]],[],200,['eventId','uid','practice']);
  const board = await read('boards/'+id);
  if (!deck && !event && !board && !attempts.length) return;
  assert.ok(deck && event && Date.now() >= closes);
  for (const record of [deck,event]) {
    assert.equal(record.id,id);
    assert.equal(record.title,title);
    assert.equal(record.closes,closes);
  }
  assert.ok(attempts.length < 200,'Unexpected test event size');
  for (const attempt of attempts) {
    const saved = await read('attempts/'+attempt._id);
    assert.equal(saved.eventId,id);
    if (saved.practice) continue;
    const response = await fetch('https://identitytoolkit.googleapis.com/v1/projects/'+project()+'/accounts:lookup',{
      method:'POST',headers:{Authorization:'Bearer '+await token(),'Content-Type':'application/json'},
      body:JSON.stringify({localId:[saved.uid]}),signal:AbortSignal.timeout(10000)
    });
    assert.ok(response.ok,'Unable to identify test entry');
    const account = (await response.json()).users?.find(user=>user.localId===saved.uid);
    assert.ok(account?.email,'Test entry requires manual identification');
    const lock = await read('entries/'+digest(id,emailKey(account.email)));
    assert.equal(lock?.uid,saved.uid,'Test entry does not match the attempt');
  }
  await db.write(Array.from(docs,([path,version])=>({path,version,remove:true})));
  for (const path of docs.keys()) assert.equal(await db.get(path),null);
  console.log('Removed and verified '+docs.size+' documents for '+title+'.');
}

if (process.env.VERCEL_ENV==='production') {
  assert.equal(project(),'nullorigin-3b94e');
  for (const target of targets) await removeEvent(target);
}
