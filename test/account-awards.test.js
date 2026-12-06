import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {historicalAwards,accountAwards} from '../server/accountAwards.js';
import {Fault} from '../server/domain.js';
import {dispatch} from '../server/handler.js';
import {gzipSync} from 'node:zlib';
import {verifyHistorical} from '../server/archive.js';

const hash=value=>createHash('sha256').update(value).digest('hex').slice(0,32);
const email='student@example.invalid';
const user={uid:'new-firebase-id',email:' Student@Example.Invalid ',verified:true};
const participation='NO26-PRT-123-AB',excellence='NO26-EXC-123-AB';
const entry=id=>[id,'event',hash('a b')];
const owners={[hash(email)]:[entry(participation),entry(excellence)]};
const record=id=>({valid:true,holder:'A  B',eventId:'event',eventTitle:'Past event',eventEndedAt:100,
  issuedAt:101,type:id===excellence?'excellence':'participation',rankLabel:'1st Place'});

test('historical awards use verified registration email and the original issued identity',async()=>{
  const {certificates,partial}=await historicalAwards(user,owners,record);
  assert.equal(partial,false);
  assert.deepEqual(certificates.map(c=>[c.id,c.rankLabel,c.archived]),[[participation,undefined,true],[excellence,'1st Place',true]]);
  for(const actor of [{...user,email:'another@example.invalid',fullName:'A B'},{...user,verified:false}]){
    const empty=await historicalAwards(actor,owners,()=>assert.fail('Unowned certificate lookup'));
    assert.deepEqual(empty,{certificates:[],partial:false});
  }
  for(const change of [{holder:'Different Holder'},{eventId:'other'},{valid:false}]){
    assert.deepEqual((await historicalAwards(user,owners,id=>({...record(id),...change}))).certificates,[]);
  }
  assert.deepEqual((await historicalAwards(user,owners,id=>({...record(id),type:'other'}))).certificates,[]);
  await assert.rejects(dispatch('GET','certificates',{email},null),{status:401});
  await assert.rejects(dispatch('GET','certificates',{email},{...user,verified:false}),{status:403});
});

test('missing issuance and temporary failures have different outcomes and preserve confirmed awards',async()=>{
  for(const status of [404,503]){
    const result=await historicalAwards(user,owners,id=>{
      if(id===participation)throw new Fault(status,'Unavailable');
      return record(id);
    });
    assert.deepEqual(result.certificates.map(c=>c.id),[excellence]);
    assert.equal(result.partial,status===503);
  }
  const current=()=>({certificates:[{id:'new',issuedAt:400}],partial:false});
  const archive=()=>historicalAwards(user,owners,record);
  const fail=()=>Promise.reject(new Fault(503,'Unavailable'));
  assert.deepEqual((await accountAwards(user,current,archive)).certificates.map(c=>c.id),['new',participation,excellence]);
  assert.deepEqual(await accountAwards(user,current,fail),{...current(),partial:true});
  assert.deepEqual(await accountAwards(user,fail,archive),{...await archive(),partial:true});
  await assert.rejects(accountAwards(user,fail,()=>({certificates:[],partial:false})),{status:503});
});

test('the private archive supplies issued records to both the account page and the QR verifier',async t=>{
  const eventId='comp_1793963656835';
  const index={owners:{[hash(email)]:[[participation,eventId,hash('a b')]]},awards:[
    {id:participation,holder:'A B',eventTitle:'Cyber Security Quiz 2026',type:'participation',issuedAt:101}
  ]};
  const data=gzipSync(JSON.stringify(index)).toString('base64');
  const saved=[process.env.HISTORICAL_AWARD_INDEX_1,process.env.HISTORICAL_AWARD_INDEX_2];
  t.after(()=>saved.forEach((value,i)=>{
    const key='HISTORICAL_AWARD_INDEX_'+(i+1);
    if(value===undefined)delete process.env[key];else process.env[key]=value;
  }));
  process.env.HISTORICAL_AWARD_INDEX_1=data.slice(0,40);
  process.env.HISTORICAL_AWARD_INDEX_2=data.slice(40);
  assert.equal((await verifyHistorical(participation)).eventId,eventId);
  assert.deepEqual((await historicalAwards(user)).certificates.map(c=>c.id),[participation]);
});
