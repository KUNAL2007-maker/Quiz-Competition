import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {db, project, token} from '../server/cloud.js';
import {eventData} from '../server/domain.js';
import {publish} from '../server/competition.js';

// Run explicitly with the deployment's service identity. The real publisher
// writes to a unique private subcollection during this process only.
const prefix = 'publicationChecks/' + randomUUID() + '/';
const read = db.get.bind(db);
const write = db.write.bind(db);
db.get = path => read(prefix + path);
db.write = changes => write(changes.map(change => ({...change, path: prefix + change.path})));

const id = randomUUID();
const paths = ['events/' + id, 'decks/' + id];
const event = eventData({
  title: 'Private publication check', mode: 'open', seconds: 30, opens: 1, closes: 2,
  questions: [{text: 'Choose the fourth option', options: ['A','B','C','D'], correctIndex: 3}],
});

try {
  const summary = await publish(event, id);
  assert.equal(summary.count, 1);
  const [metadata, deck] = await Promise.all(paths.map(path => db.get(path)));
  assert.deepEqual(metadata.data, summary);
  assert.equal(metadata.data.questions, undefined);
  assert.deepEqual(deck.data.questions, event.questions);
  assert.deepEqual(await publish(event, id), summary);
  console.log('Private Firestore publication, read-back and retry passed');
} finally {
  const root = 'projects/' + project() + '/databases/(default)/documents';
  const writes = [];
  for (const path of paths) {
    const doc = await db.get(path);
    if (doc) writes.push({delete: root + '/' + prefix + path, currentDocument: {updateTime: doc.version}});
  }
  if (writes.length) {
    const result = await fetch('https://firestore.googleapis.com/v1/' + root + ':commit', {
      method: 'POST', headers: {Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json'},
      body: JSON.stringify({writes}), signal: AbortSignal.timeout(10000),
    });
    assert.ok(result.ok, 'Could not clear the private publication check');
  }
  for (const path of paths) assert.equal(await db.get(path), null);
  console.log('Private publication check records cleared');
}
