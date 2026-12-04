import test from 'node:test';
import assert from 'node:assert/strict';
import {eventData,publicEvent} from '../server/domain.js';
import {formatRupees} from '../shared/money.js';
import {db} from '../server/cloud.js';
import {dispatch} from '../server/handler.js';
const now=Date.now(),base={title:'Example event',opens:now-1000,closes:now+3600000,seconds:30,questions:[{text:'Choose A',options:['A','B'],correctIndex:0}]};
test('paid prize is optional, validated and kept separate from private host settings',()=>{
  const create=opts=>publicEvent(eventData({...base,mode:'paid',...opts}));
  assert.equal(create({}).prizePool,undefined);
  assert.equal(create({adminOpen:true}).adminOpen,undefined);
  assert.equal(create({mode:'open',prizePool:'5000'}).prizePool,undefined);
  assert.equal(formatRupees(create({prizePool:'125000'}).prizePool),'₹1,25,000');
  for(const value of ['-5','0.001','tomorrow',{},0])assert.throws(()=>create({prizePool:value}));
});
test('host can add, update and remove the prize from an existing live paid event',async t=>{
  const event={...eventData({...base,mode:'paid'}),started:true,id:'live'};
  const docs=new Map([['decks/live',event],['events/live',publicEvent(event)]]);
  t.mock.method(db,'get',async path=>({data:structuredClone(docs.get(path)),version:'v'}));
  t.mock.method(db,'write',async ws=>ws.forEach(w=>docs.set(w.path,w.data)));
  const change=(prizePool,revision)=>dispatch('POST','admin/events/live',{action:'registration',prizePool,revision},{admin:true,verified:true});
  await change('5000',0);assert.equal(docs.get('events/live').prizePool,5000);
  await change('10000',1);assert.equal(docs.get('events/live').prizePool,10000);
  await change('',2);assert.equal(docs.get('events/live').prizePool,undefined);
});
