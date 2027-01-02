import assert from 'node:assert/strict';
import test from 'node:test';
import {signInStorage,countdownSound,saveCountdownSound} from '../src/browserStorage.js';

function storage(){
  const values=new Map();
  return {values,getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
}

test('remember preference selects local or tab storage and leaves no probe data',()=>{
  const localStorage=storage(),sessionStorage=storage();
  localStorage.setItem('unrelated','keep');
  assert.equal(signInStorage(true,{localStorage,sessionStorage}),'local');
  assert.equal(signInStorage(false,{localStorage,sessionStorage}),'session');
  assert.deepEqual([...localStorage.values],[['unrelated','keep']]);
  assert.equal(sessionStorage.values.size,0);
});

test('blocked or full browser storage falls back to a tab, then memory',()=>{
  const denied={get localStorage(){throw Error('blocked')},sessionStorage:storage()};
  assert.equal(signInStorage(true,denied),'session');
  const full={...storage(),setItem(){throw Error('full')}};
  assert.equal(signInStorage(true,{localStorage:full,sessionStorage:full}),'memory');
  assert.equal(signInStorage(true,{}),'memory');
  assert.equal(signInStorage(false,{localStorage:storage()}),'memory');
});

test('when storage is blocked, the sound toggle still applies for the current page',t=>{
  const old=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  t.after(()=>{if(old)Object.defineProperty(globalThis,'localStorage',old);else delete globalThis.localStorage});
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw Error('blocked')}});
  assert.equal(countdownSound(),true);
  assert.equal(saveCountdownSound(false),false);
  assert.equal(countdownSound(),false);
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:storage()});
  assert.equal(saveCountdownSound(true),true);
  assert.equal(localStorage.getItem('origin-countdown-sound'),'on');
  assert.equal(countdownSound(),true);
});
