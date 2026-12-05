import {randomInt} from 'node:crypto';
import {defaultSecurity,legacySecurity,screenModes} from '../shared/security.js';
import {requireThat,idOK} from './domain.js';

export function settings(input={}){
  requireThat(input && typeof input==='object'&&!Array.isArray(input),400,'Check security settings.');
  const value={...defaultSecurity};
  for(const key of Object.keys(value)){
    if(input[key]===undefined)continue;
    const v=input[key];
    const valid=key==='mode'?screenModes.includes(v):key==='grace'?Number.isInteger(v)&&v>=1&&v<=30:
      key==='threshold'?Number.isInteger(v)&&v>=2&&v<=5:typeof v==='boolean';
    requireThat(valid,400,'Check security settings.');value[key]=v;
  }
  return value;
}
function order(length,shuffle){
  const ids=Array.from({length},(_,i)=>i);
  if(shuffle)for(let i=length-1;i>0;i--){const j=randomInt(i+1);[ids[i],ids[j]]=[ids[j],ids[i]]}
  return ids;
}
export function assignment(event,policy){
  const dependent=/\b(previous|preceding|following question|next question|question\s*#?\d+|questions\s+\d+)\b/i;
  const fixed=/\b(above|below|both [a-f] and [a-f]|(?:option|choice|statement) [a-f])\b/i;
  return order(event.questions.length,policy.shuffleQuestions&&!event.questions.some(q=>dependent.test(q.text))).map(question=>{
    const q=event.questions[question];
    return {question,options:order(q.options?.length||0,policy.shuffleOptions&&![q.text,...q.options||[]].some(t=>fixed.test(t)))};
  });
}
export function item(a,e,i){
  const position=a.assignment?.[i];
  const q=e.questions[position?.question??i];
  return {q, options:position?.options??q.options.map((_,j)=>j)};
}
export function logSignals(a,signals,now){
  if(!a.policy?.logging||!Array.isArray(signals))return;
  for(const s of signals.slice(0,12)){
    if(!s||!idOK(s.id)||!['recovered','returned','resize','shortcut','offline','resumed','interruption','displayed'].includes(s.kind))continue;
    if(a.securityLog?.some(x=>x.id===s.id))continue;
    append(a,{id:s.id,kind:s.kind,at:now,duration:duration(s.duration),...(Number.isInteger(s.index)&&s.index>=0&&s.index<=a.index?{index:s.index}:{}),qualifies:false});
  }
}
const duration=n=>Number.isFinite(n)?Math.max(0,Math.min(86400000,Math.round(n))):0;
function append(a,entry){
  a.securityLog??=[];a.securityLog.push(entry);
  if(a.securityLog.length>75)a.securityLog.splice(a.securityLog.findIndex(x=>!x.qualifies),1);
}
export function incident(a,b,now){
  requireThat(idOK(b.incident)&&['hidden','fullscreen','navigation','copy','cut','paste','screenshot'].includes(b.kind),400,'Invalid warning.');
  if(a.practice||a.violations.includes(b.incident))return;
  const p=a.policy||legacySecurity;
  if(b.kind==='screenshot')return;
  const interrupted=b.kind==='fullscreen'||b.kind==='hidden';
  if(interrupted){
    if(!p[b.kind==='hidden'?'tab':'fullscreen'])return;
    if(a.policy&&Math.min(now-a.started,duration(b.duration))<p.grace*1000)return;
  }
  if(['copy','cut','paste'].includes(b.kind)&&!p.clipboard)return;
  a.violations.push(b.incident);a.lastIncident=b.kind;
  if(p.logging)append(a,{id:b.incident,kind:b.kind,at:now,duration:duration(b.duration),qualifies:true});
  if(a.violations.length-(a.forgiven||0)>=p.threshold){a.status='disqualified';a.finished=now}
}
