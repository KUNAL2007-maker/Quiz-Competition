import test from 'node:test';
import assert from 'node:assert/strict';
import {db} from '../server/cloud.js';
import {attemptId} from '../server/competition.js';
import {dispatch} from '../server/handler.js';
import {resultsReleaseAt} from '../shared/results.js';

test('the server independently gates final tables, certificate lists and both QR types at each event deadline',async t=>{
  const early={id:'morning',title:'Morning',mode:'open',opens:100,closes:200,questions:[{}]};
  const late={...early,id:'evening',title:'Evening',closes:500};
  const holder={uid:'finisher',verified:true};
  const docs=new Map(), attempts=[];
  for(const e of [early,late]){
    const key=attemptId(e.id,holder.uid);
    const a={_id:key,uid:holder.uid,eventId:e.id,username:e.id,fullName:'Finisher',status:'completed',score:1,elapsed:340,practice:false};
    attempts.push(a);
    docs.set('decks/'+e.id,e);
    docs.set('attempts/'+key,a);
    // Also covers older snapshots which were marked final immediately after close.
    docs.set('boards/'+e.id,{final:true,checked:e.closes,records:{[key]:{username:a.username,score:1,elapsed:340}}});
  }
  t.mock.method(db,'get',async path=>docs.has(path)?{data:docs.get(path)}:null);
  t.mock.method(db,'write',async changes=>{for(const c of changes)docs.set(c.path,c.data)});
  t.mock.method(db,'query',async(coll,filters)=>attempts.filter(a=>filters.every(([key,,value])=>a[key]===value)));
  let now=resultsReleaseAt(early)-1;
  t.mock.method(Date,'now',()=>now);
  const get=(path,user=null)=>dispatch('GET',path,{},user);
  const qr=suffix=>'verify/'+attempts[0]._id+'-'+suffix;
  const live=await get('board/morning/live');
  assert.equal(live.final,false);
  assert.deepEqual(live.rows.map(r=>r.username),['morning']);
  assert.equal((await get('board/evening/live')).rows[0].username,'evening');
  await assert.rejects(get('board/morning/final'),{status:409});
  assert.deepEqual((await get('certificates',holder)).certificates,[]);
  for(const kind of ['P','E']) await assert.rejects(get(qr(kind)),{status:404});
  now++;
  await assert.rejects(get('board/morning/live'),{status:404});
  assert.equal((await get('board/morning/final')).rows[0].rank,1);
  assert.equal((await get('board/evening/live')).final,false);
  await assert.rejects(get('board/evening/final'),{status:409});
  const earned=(await get('certificates',holder)).certificates;
  assert.equal(earned[0].rank,undefined);
  assert.equal(earned[1].rank,1);
  assert.equal((await get(qr('P'))).rank,undefined);
  assert.equal((await get(qr('E'))).rank,1);
  assert.deepEqual(earned.map(c=>[c.eventTitle,c.type,c.issuedAt]),[['Morning','participation',now],['Morning','excellence',now]]);
  for(const kind of ['P','E']) assert.equal((await get(qr(kind))).valid,true);
  now=resultsReleaseAt(late);
  assert.equal((await get('certificates',holder)).certificates.length,4);
  assert.deepEqual((await get('certificates',{uid:'spectator',verified:true})).certificates,[]);
  now+=10*366*24*60*60*1000;
  const yearsLater=(await get('certificates',holder)).certificates;
  assert.equal(yearsLater.length,4);
  for(const award of yearsLater){
    const record=await get('verify/'+award.id);
    assert.equal(record.valid,true);
    assert.equal(record.type,award.type);
  }
});
