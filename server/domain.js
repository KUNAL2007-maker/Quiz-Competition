import {assignment,item,settings,incident,logSignals} from './integrity.js';
import {defaultSecurity,legacySecurity} from '../shared/security.js';
import {createHash} from 'node:crypto';
export class Fault extends Error {
  constructor(status,message){super(message);this.status=status}
}
export function requireThat(ok,status,message){if(!ok)throw new Fault(status,message)}
export const digest=(...parts)=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
export const emailKey=email=>String(email||'').trim().toLowerCase();
export const idOK=id=>/^[a-zA-Z0-9_-]{1,96}$/.test(id||'');
function publicText(text) {
  const addresses = text.match(/[\p{L}\p{N}._%+'-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu) || [];
  requireThat(addresses.every(address => address.toLowerCase() === 'contact@nullorigin.live'),400,'Use contact@nullorigin.live for public contact details.');
  return text;
}
function field(value,max,label){
  requireThat(typeof value==='string' && value.trim().length>0 && value.trim().length<=max,400,'Check '+label+'.');
  return publicText(value.trim());
}
export function profileData(body,uid){
  const fullName=field(body.fullName,90,'your full name');
  const username=field(body.username||'Operator-'+digest(uid).slice(0,8),32,'your username');
  requireThat(/^[\p{L}\p{N}_. -]+$/u.test(username),400,'Use letters, numbers, spaces, dots, dashes or underscores for your username.');
  const phone=String(body.phone||'').replace(/[\s()-]/g,'').replace(/^\+91/,'');
  requireThat(/^[6-9]\d{9}$/.test(phone) && !/^(\d)\1{9}$/.test(phone) && !['9876543210','6789012345'].includes(phone),400,'Enter a valid 10-digit Indian mobile number.');
  return {uid,fullName,username,phone};
}
export function optionalPrize(value){
  if(value==null||value==='')return {};
  requireThat((typeof value==='string'||typeof value==='number')&&/^\d{1,9}(?:\.\d{1,2})?$/.test(String(value))&&Number(value)>0,400,'Enter a positive prize pool in rupees, or leave it blank.');
  return {prizePool:Number(value)};
}
export function registrationLink(value) {
  if(value==null || value==='')return '';
  let url;
  try{if(typeof value==='string' && value.length<=2048)url=new URL(value)}catch{}
  requireThat(url?.protocol==='https:' && !url.username && !url.password,400,'Enter a valid HTTPS registration link.');
  return url.href;
}
export function registrationEmails(list){
  requireThat(Array.isArray(list)&&list.length<=2000,400,'Supply up to 2,000 email addresses.');
  const emails=[...new Set(list.map(emailKey))];
  requireThat(emails.every(x=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)&&x.length<255),400,'Supply valid registered email addresses.');
  return emails;
}
export function canEnterPaid(event,user){
  if(event.mode!=='paid')return true;
  const email=emailKey(user.email);
  return user.verified && (event.registeredEmails?.includes(email) || event.allowed?.includes(digest(email)) || false);
}
export function eventData(b){
  const title=field(b.title,120,'the event title');
  const description=publicText(String(b.description||'').trim().slice(0,1500));
  requireThat(['open','paid','practice'].includes(b.mode),400,'Choose the event type.');
  const {opens,closes,seconds}=b;
  requireThat(Number.isSafeInteger(opens)&&Number.isSafeInteger(closes)&&opens<closes,400,'Choose a valid entry window.');
  requireThat(Number.isInteger(seconds)&&seconds>=5&&seconds<=300,400,'Choose 5–300 seconds per question.');
  requireThat(Array.isArray(b.questions)&&b.questions.length>0&&b.questions.length<=100,400,'Upload 1–100 questions.');
  const questions=b.questions.map((q,i)=>{
    requireThat(q && typeof q==='object' && Array.isArray(q.options)&&q.options.length>=2&&q.options.length<=6&&Number.isInteger(q.correctIndex)&&q.correctIndex>=0&&q.correctIndex<q.options.length,400,'Check the options and correctIndex on question '+(i+1)+'.');
    return {text:field(q.text,1200,'question '+(i+1)),options:q.options.map(o=>field(o,300,'an answer option')),correctIndex:q.correctIndex};
  });
  requireThat(Buffer.byteLength(JSON.stringify(questions))<450000,400,'Question file is too large.');
  const paid=b.mode==='paid';
  return {...(b.adminOpen===true?{adminOpen:true}:{}),...(b.security?{security:settings(b.security)}:{}),title,description,mode:b.mode,opens,closes,seconds,questions,allowed:[],...(paid?{...optionalPrize(b.prizePool),registeredEmails:registrationEmails(b.emails||[]),registrationUrl:registrationLink(b.registrationUrl)}:{})};
}
export function publicEvent(e){
  return {id:e.id,title:e.title,description:e.description,mode:e.mode,opens:e.opens,closes:e.closes,seconds:e.seconds,count:e.questions.length,...(e.mode==='paid'&&e.prizePool>0?{prizePool:e.prizePool}:{}),...(e.mode==='paid'&&e.registrationUrl?{registrationUrl:e.registrationUrl}:{})};
}
export function startAttempt(event,user,profile,now,nonce){
  requireThat(user.verified,403,'Verify your email before starting.');
  requireThat(profile?.fullName&&profile.phone,403,'Complete your profile before starting.');
  requireThat(!event.stoppedAt&&!event.deleted,409,'This quiz is over.');
  requireThat(now>=event.opens&&now<event.closes,409,now<event.opens?'Entry has not opened yet.':'This quiz is over.');
  requireThat(canEnterPaid(event,user),403,'Register for this paid event and sign in with your registered email to enter.');
  return createAttempt(event,user,profile,now,nonce);
}
export function createAttempt(event,user,profile,now,nonce){
  const policy=settings(event.security);
  return {policy,assignment:assignment(event,policy),uid:user.uid,eventId:event.id,username:profile.username,fullName:profile.fullName,status:'active',practice:event.mode==='practice',index:0,opened:now,started:now,deadline:now+event.questions.length*event.seconds*1000,answers:[],elapsed:0,score:0,violations:[],nonce,lastSeenIndex:0};
}
function record(a,e,option,ms){
  const {q,options}=item(a,e,a.index);
  const chosen=option===null?null:options[option];
  a.answers.push(chosen);
  a.score+=Number(chosen===q.correctIndex);
  a.elapsed+=ms;
  a.index++;
  a.opened+=ms;
}
export function advance(a,e,now){
  if(a.status!=='active')return;
  const limit=e.seconds*1000;
  while(a.index<e.questions.length && now>=a.opened+limit)record(a,e,null,limit);
  if(a.index===e.questions.length){
    a.status=a.lastSeenIndex===e.questions.length-1?'completed':'abandoned';a.finished=a.opened;
  }
}
export function act(a,e,b,now){
  if(b.action==='incident' && (now<a.started || a.lastSeenIndex<0))return;
  const duration=e.seconds*1000;
  const currentBefore=a.index;
  logSignals(a,b.signals,now);
  advance(a,e,now);
  if(a.status!=='active')return;
  if(b.action==='incident'){
    incident(a,b,now);
  }else if(b.action==='answer'){
    requireThat(Number.isInteger(b.index)&&b.index>=0&&b.index<=a.index,409,'Refresh this question.');
    if(b.index===a.index && currentBefore===a.index){
      requireThat(Number.isInteger(b.option)&&b.option>=0&&b.option<item(a,e,a.index).options.length,400,'Select an option.');
      record(a,e,b.option,Math.max(0,Math.min(duration,now-a.opened)));
      if(a.index===e.questions.length){a.status='completed';a.finished=now;return}
    }
  }else requireThat(b.action==='sync',400,'Unknown quiz action.');
  a.lastSeenIndex=a.index;
}
export function view(a,e){
  const base={policy:a.policy||legacySecurity,screen:a.screen||'fullscreen',status:a.status,index:a.index,nonce:a.nonce,count:e.questions.length,warnings:a.violations.length-(a.forgiven||0),lastIncident:a.lastIncident,deadline:a.deadline};
  if(a.status==='active'&&(Date.now()<a.started||a.awaitingFirstQuestion))return {...base,status:'countdown',begins:a.started};
  if(a.status==='active'){const {q,options}=item(a,e,a.index);return {...base,question:{text:q.text,options:options.map(i=>q.options[i])},expires:a.opened+e.seconds*1000}}
  return {...base,score:officialScore(a,e),elapsed:a.elapsed,...(a.replacementApproved?{replacementApproved:true}:{})};
}
export function officialScore(a,e){
  if(!e.grading || !Array.isArray(a.answers))return a.score;
  return a.answers.reduce((score,choice,index)=>{
    const original=a.assignment?.[index]?.question??index;
    const accepted=e.grading[original]||[e.questions[original].correctIndex];
    return score+Number(choice!==null && accepted.includes(choice));
  },0);
}
export function ranked(rows){
  const sorted=rows.toSorted((a,b)=>b.score-a.score||a.elapsed-b.elapsed||a.username.localeCompare(b.username));
  let rank=0;
  return sorted.map((row,i)=>{if(!i||row.score!==sorted[i-1].score||row.elapsed!==sorted[i-1].elapsed)rank=i+1;return {username:row.username,score:row.score,elapsed:row.elapsed,rank}});
}
