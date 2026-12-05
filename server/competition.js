import {randomUUID} from 'node:crypto';
import {db,mutate} from './cloud.js';
import {verifyQuizStart} from './quizCheck.js';
import {rankingPhase,resultsReleaseAt} from '../shared/results.js';
import {requireThat,Fault,digest,emailKey,idOK,publicEvent,startAttempt,act,view,ranked,officialScore} from './domain.js';
export async function deck(id){
  requireThat(idOK(id),400,'Invalid competition.');
  const record=await db.get('decks/'+id);
  requireThat(record,404,'Competition not found.');
  // Older deleted decks were retained with their Firestore deletion-write time.
  if(record.data.deleted && !record.data.deletedAt)return {...record.data,deletedAt:record.version};
  return record.data;
}
export async function publish(event,requestId){
  if(requestId!==undefined)requireThat(typeof requestId==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(requestId),400,'Invalid publication request.');
  const e={...event,id:requestId||randomUUID()};
  if(requestId)e.publishHash=digest(event);
  const summary=publicEvent(e);
  try{
    await db.write([{path:'events/'+e.id,data:summary},{path:'decks/'+e.id,data:e}]);
  }catch(error){
    if(!requestId||error.status!==409)throw error;
    const existing=await db.get('decks/'+e.id);
    let published=existing?.data.publishHash===e.publishHash;
    if(!published&&event.mode==='paid'&&existing?.data.publishHash){
      const {registeredEmails,...legacy}=event;
      legacy.allowed=registeredEmails.map(email=>digest(email));
      published=existing.data.publishHash===digest(legacy);
    }
    requireThat(published,409,'The competition changed. Review the questions and publish again.');
  }
  return summary;
}
export const attemptId=(eventId,uid)=>digest('attempt',eventId,uid);
export function configureScreen(a,screen){
  a.screen=['fullscreen','fallback','accessible','disabled'].includes(screen)?screen:'unknown';
  requireThat(a.practice||a.policy.mode!=='strict'||a.screen==='fullscreen',409,'This competition requires full screen.');
}
export function beginCountdown(a,delay,delivery=false){
  a.started+=delay;a.opened+=delay;a.deadline+=delay;
  a.lastSeenIndex=-1;
  if(delivery){a.awaitingFirstQuestion=true;a.deliveryTiming=true}
}
export function deliverFirstQuestion(a,now){
  if(!a.awaitingFirstQuestion || now<a.started)return;
  const delay=Math.min(12000,now-a.started);
  a.opened+=delay;a.deadline+=delay;
  delete a.awaitingFirstQuestion;
}
export async function play(e,u,b,now=Date.now(),admit=changes=>db.write(changes),checkStart=verifyQuizStart){
  const id=attemptId(e.id,u.uid),path='attempts/'+id;
  if(b.action==='start'){
    const existing=await db.get(path);
    const replacement=existing?.data.replacementApproved && ['abandoned','disqualified'].includes(existing.data.status) && b.previous===existing.data.nonce && b.retry===true;
    if(existing && !replacement && !(e.mode==='practice'&&b.retry===true&&existing.data.status!=='active')){
      if(existing.data.status!=='active'||now<existing.data.started)return view(existing.data,e);
      return play(e,u,{action:'sync',nonce:existing.data.nonce},now);
    }
    const profile=(await db.get('profiles/'+digest(u.uid)))?.data;
    const a=startAttempt(e,u,profile,now,randomUUID());
    configureScreen(a,b.screen);
    const verifiedAt=a.practice?now:await checkStart(e,u,b.captcha);
    beginCountdown(a,3000+Math.max(0,verifiedAt-now),b.delivery===true);
    const writes=[{path,data:a,version:existing?.version}];
    if(replacement)writes.push({path:'attemptReviews/'+digest(id,existing.data.nonce),data:existing.data});
    if(!existing&&!a.practice)writes.push({path:'entries/'+digest(e.id,emailKey(u.email)),data:{uid:u.uid}});
    try{await admit(writes)}catch(error){
      if(error.status!==409)throw error;
      const saved=await db.get(path);if(!saved && !error.message.startsWith('Concurrent') && error.message!=='Already exists')throw error;requireThat(saved,409,'This email already used its entry.');return view(saved.data,e);
    }
    return view(a,e);
  }
  const a=await mutate(path,old=>{
    requireThat(old,404,'Start this quiz first.');
    requireThat(b.nonce===old.nonce,409,'Reopen the current attempt.');
    if(old.status!=='active')return null;
    if(now<old.started)return null;
    const updated=structuredClone(old);
    if(b.action==='sync')deliverFirstQuestion(updated,now);
    act(updated,e,b,Math.max(now,updated.opened));
    if(updated.deliveryTiming && updated.status==='active' && b.action==='answer' && old.index===b.index && updated.index===b.index+1 && updated.answers[b.index]!==null){
      // Exclude time spent handling the previous answer before the next question can be returned.
      const processing=Math.max(0,Math.min(12000,Date.now()-now));
      updated.opened+=processing;updated.deadline+=processing;
    }
    return JSON.stringify(old)===JSON.stringify(updated)?null:updated;
  });
  const result=view(a,e);
  if(b.action==='answer'&&Number.isInteger(b.index)&&b.index>=0&&b.index<a.answers.length)
    result.answerReceipt=a.answers[b.index]===null?'expired':'saved';
  return result;
}
export async function stage(e,now=Date.now()){
  if(now<e.closes)return false;
  // Expired clients may have closed their browser. Settle them without a scheduled job.
  let after,allSettled=true;
  for(let pass=0;pass<24;pass++){
    const active=await db.query('attempts',[['eventId','EQUAL',e.id],['status','EQUAL','active']],[['__name__','ASCENDING']],25,['deadline','opened','index','lastSeenIndex','awaitingFirstQuestion'],after);
    if(!active.length)return allSettled;
    const expired=active.filter(a=>a.deadline+(a.awaitingFirstQuestion?12000:0)<=now || (!a.awaitingFirstQuestion && a.index===e.questions.length-1 && a.opened+e.seconds*1000<=now));
    const settled=await Promise.allSettled(expired.map(a=>mutate('attempts/'+a._id,old=>{
      if(old.status!=='active')return null;
      const v=structuredClone(old);
      // advance() distinguishes a delivered final question from an early departure.
      act(v,e,{action:'sync'},now);return v;
    })));
    if(settled.some(r=>r.status==='rejected'||r.value?.status==='active')||expired.length<active.length)allSettled=false;
    if(active.length<25)return allSettled;
    after=[{referenceValue:db.documentName('attempts/'+active.at(-1)._id)}];
  }
  return false;
}
async function scoreSnapshot(e){
  if(e.mode==='practice')return {rows:[],final:false};
  const path='boards/'+e.id+(e.gradingVersion?'-g'+e.gradingVersion:'')+(e.boardRevision?'-r'+e.boardRevision:'');
  const saved=await db.get(path).catch(()=>null);
  if(saved?.data.final && saved.data.checked>=resultsReleaseAt(e))return saved.data;
  const now=Date.now();
  if(saved && saved.data.releaseAt===resultsReleaseAt(e) && now-saved.data.checked<30000 && !(saved.data.checked<resultsReleaseAt(e)&&now>=resultsReleaseAt(e)))return saved.data;
  // Settlement may be retried independently. Always read confirmed finishers.
  const settled=await stage(e).catch(()=>false);
  const final=settled && now>=resultsReleaseAt(e);
  const records={...(saved?.data.records||{})};
  // Firestore commit timestamps advance when completed attempts are first persisted.
  const filters=[['eventId','EQUAL',e.id],['status','EQUAL','completed']];
  if(saved?.data.cursor)filters.push(['publishedAt','GREATER_THAN_OR_EQUAL',{timestamp:saved.data.cursor}]);
  let cursor=saved?.data.cursor||null;
  let after;
  do {
    let changes;
    try{changes=await db.query('attempts',filters,[['publishedAt','ASCENDING'],['__name__','ASCENDING']],1000,['username','score','elapsed','publishedAt',...(e.grading?['answers','assignment']:[])],after)}catch(error){
      if(saved)return {...saved.data,final:false,stale:true};
      throw error;
    }
    for(const row of changes){records[row._id]={username:row.username,score:officialScore(row,e),elapsed:row.elapsed};cursor=row.publishedAt}
    after=changes.length===1000?[{timestampValue:cursor},{referenceValue:db.documentName('attempts/'+changes.at(-1)._id)}]:null;
  } while(after);
  const snapshot={records,cursor,final,checked:Date.now(),releaseAt:resultsReleaseAt(e)};
  try{await db.write([{path,data:snapshot,version:saved?.version}])}catch(error){
    if(error.status===409){
      const current=await db.get(path).catch(()=>null);
      if(current?.data.final && current.data.checked>=resultsReleaseAt(e))return current.data;
    }else console.error('Leaderboard cache write unavailable');
  }
  return snapshot;
}
export async function board(e){
  const snapshot=await scoreSnapshot(e);
  return {...snapshot,final:!!snapshot.final && rankingPhase(e,Date.now())==='final'};
}
export function standings(snapshot){return ranked(Object.values(snapshot.records||{}))}
export async function place(a,e){
  if(rankingPhase(e,Date.now())!=='final')return null;
  const s=await board(e);if(!s.final)return null;
  const own=s.records?.[attemptId(e.id,a.uid)];
  if(!own)return null;
  return 1+Object.values(s.records).filter(v=>v.score>own.score||(v.score===own.score&&v.elapsed<own.elapsed)).length;
}
function awardsReleased(e,asOf){
  const release=resultsReleaseAt(e);
  return e.mode!=='practice' && asOf>=release && (!e.deleted || Date.parse(e.deletedAt)>=release);
}
export async function certificateList(u){
  const asOf=Date.now();
  const attempts=await db.query('attempts',[['uid','EQUAL',u.uid],['status','EQUAL','completed']],[],1000,['uid','eventId','practice','fullName','username','score','elapsed','finished','answers','assignment']);
  const out=[];let partial=false;
  for(const a of attempts.filter(x=>!x.practice)){
    try{
      const e=await deck(a.eventId);
      if(!awardsReleased(e,asOf))continue;
      const award={fullName:a.fullName,username:a.username,eventTitle:e.title,issuedAt:resultsReleaseAt(e),score:officialScore(a,e)};
      out.push({...award,id:a._id+'-P',type:'participation'});
      const rank=await place(a,e);
      if(!rank)partial=true;
      else if(rank<=3)out.push({...award,id:a._id+'-E',type:'excellence',rank});
    }catch{partial=true}
  }
  return {certificates:out.sort((a,b)=>b.issuedAt-a.issuedAt),partial};
}
export async function certificates(u){return (await certificateList(u)).certificates}
export async function verify(id){
  const asOf=Date.now();
  requireThat(/^[a-f0-9]{64}-(P|E)$/.test(id),404,'Certificate not found.');
  const a=(await db.get('attempts/'+id.slice(0,-2)))?.data;
  requireThat(a?.status==='completed'&&!a.practice,404,'Certificate not found.');
  const e=await deck(a.eventId);
  requireThat(awardsReleased(e,asOf),404,'Certificate not found.');
  let rank;
  if(id.endsWith('-E')){
    rank=await place(a,e);
    requireThat(rank,503,'Certificate verification is temporarily unavailable. Please try again.');
    requireThat(rank<=3,404,'Certificate not found.');
  }
  return {valid:true,eventTitle:e.title,...(id.endsWith('-E')?{type:'excellence',rank}:{type:'participation'}),eventId:e.deleted?null:e.id,eventEndedAt:e.closes,username:a.username,score:officialScore(a,e),maxScore:e.questions.length,elapsed:a.elapsed};
}
