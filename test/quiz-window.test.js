import test from 'node:test';
import assert from 'node:assert/strict';
import {screenshotShortcut,fullQuizWindow,quizSignalId} from '../src/quizSignals.js';

test('quiz signal IDs work with and without browser randomUUID support',()=>{
  assert.equal(quizSignalId({randomUUID:()=> 'test-signal'}),'test-signal');
  const source={getRandomValues(bytes){return bytes.fill(7)}};
  assert.equal(quizSignalId(source),'07'.repeat(16));
});

test('multi-window hint uses outer dimensions in both orientations',()=>{
  const root={},doc={documentElement:root},win={screen:{availWidth:1280,availHeight:800},outerWidth:1280,outerHeight:800};
  assert.equal(fullQuizWindow(doc,win),false);
  doc.fullscreenElement=root;
  assert.equal(fullQuizWindow(doc,win),true);
  assert.equal(fullQuizWindow(doc,{...win,outerWidth:640}),false);
  assert.equal(fullQuizWindow(doc,{...win,outerHeight:400}),false);
  const mobile={screen:{availWidth:390,availHeight:844},outerWidth:390,outerHeight:844,innerHeight:410};
  assert.equal(fullQuizWindow({webkitFullscreenElement:root,documentElement:root},mobile),true);
  assert.equal(fullQuizWindow(doc,{...mobile,outerHeight:460}),false);
});
test('recognizes observable screenshot keys on press or release and ignores ordinary typing',()=>{
  for(const type of ['keydown','keyup'])assert.equal(screenshotShortcut({type,code:'PrintScreen'},'Windows'),true);
  const event={type:'keydown',metaKey:true,shiftKey:true};
  assert.equal(screenshotShortcut({...event,code:'KeyS'},'Windows'),true);
  assert.equal(screenshotShortcut({...event,code:'Digit4'},'Macintosh'),true);
  assert.equal(screenshotShortcut({...event,code:'KeyS',metaKey:false},'Windows'),false);
  assert.equal(screenshotShortcut({...event,code:'PrintScreen',repeat:true},'Windows'),false);
});
