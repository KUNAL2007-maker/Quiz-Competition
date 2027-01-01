import {randomUUID} from 'node:crypto';
import {db,mutate} from './cloud.js';
import {beginCountdown,configureScreen,deck,deliverFirstQuestion} from './competition.js';
import {act,createAttempt,digest,publicEvent,requireThat,view} from './domain.js';
import {settings,item} from './integrity.js';

export async function adminTest(id,host,body,now=Date.now()){
  requireThat(host?.admin===true&&host.verified===true,403,'Access unavailable.');
  const event=await deck(id);
  requireThat(event.adminOpen===true&&!event.deleted,403,'Admin testing is closed.');
  const path='adminTests/'+digest(id,host.uid);
  // Map field order can vary between reads. Match the order used by eventData
  // and settings, while keeping the question and option arrays in their original order.
  const questions=event.questions.map(({text,options,correctIndex})=>({text,options,correctIndex}));
  const policy=settings(event.security);
  const version=digest(questions,event.seconds,event.security?policy:null,event.mode,event.adminTestVersion);
  if(!body){
    const stored=(await db.get(path))?.data;
    return {event:publicEvent(event),eligible:true,policy,
      attempt:stored?.version===version?{nonce:stored.nonce,status:stored.status}:null};
  }
  if(body.action==='review'){
    const a=(await db.get(path))?.data;
    requireThat(a?.version===version&&a.nonce===body.nonce&&a.status==='completed',409,'Finish this test first.');
    return {questions:event.questions.map((_,i)=>({...item(a,event,i).q,chosenIndex:a.answers[i]}))};
  }
  const attempt=await mutate(path,old=>{
    if(body.action==='start'){
      if(old?.version===version){
        if(!body.retry || old.status==='active' || old.previous===body.previous)return null;
        requireThat(old.nonce===body.previous,409,'Reopen the current test.');
      }
      const a=createAttempt(event,host,{fullName:'Host test',username:'Host test'},now,randomUUID());
      configureScreen(a,body.screen);
      beginCountdown(a,3000,body.delivery===true);
      return {...a,version,previous:body.previous||null};
    }
    requireThat(old?.version===version&&old.nonce===body.nonce,409,'Reopen the test from the admin console.');
    if(old.status!=='active'||now<old.started)return null;
    const a=structuredClone(old);
    if(body.action==='sync')deliverFirstQuestion(a,now);
    act(a,event,body,Math.max(now,a.opened));
    return JSON.stringify(old)===JSON.stringify(a)?null:a;
  });
  return view(attempt,event);
}
