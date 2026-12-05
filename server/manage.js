import {settings} from './integrity.js';
import {securityReview} from './securityReview.js';
import {db} from './cloud.js';
import {requireThat,publicEvent,eventData,idOK,registrationEmails,registrationLink,optionalPrize,digest} from './domain.js';
import {resultsReleaseAt} from '../shared/results.js';
import {stage} from './competition.js';

export async function manage(id,body=null,host) {
  requireThat(idOK(id),400,'Invalid competition.');
  const [deck,summary]=await Promise.all([db.get('decks/'+id), db.get('events/'+id)]);
  requireThat(deck && summary && !deck.data.deleted,404,'Competition unavailable.');
  const current=deck.data, revision=current.revision||0;
  if(body?.action==='adminOpen'){
    requireThat(body.revision===revision,409,'Reload the competition to save this change.');
    requireThat(typeof body.enabled==='boolean',400,'Choose a testing setting.');
    const updated={...current,adminOpen:body.enabled,adminTestVersion:(current.adminTestVersion||0)+1,revision:revision+1};
    await db.write([{path:'decks/'+id,data:updated,version:deck.version}]);
    return {event:publicEvent(updated),adminOpen:updated.adminOpen,revision:updated.revision};
  }
  if(['monitor','review'].includes(body?.action))return securityReview(current,body,host);
  const started=current.started || !!(await db.query('attempts',[['eventId','EQUAL',id]],[],1,['eventId'])).length;
  if(!body){
    const registration=current.mode==='paid'?{emails:[...(current.registeredEmails||[])].sort(),legacyCount:current.allowed?.length||0}:undefined;
    return {event:publicEvent(current),adminOpen:current.adminOpen===true,questions:current.questions,grading:current.grading,security:settings(current.security),registration,revision,locked:started,stopped:!!current.stoppedAt};
  }
  requireThat(body.revision===revision,409,'Another change was saved. Reload this competition.');
  const now=Date.now();
  const updated={...current,revision:revision+1};
  if(body.action==='edit'){
    requireThat(!started&&!current.stoppedAt&&now<current.closes,409,'Questions are locked once a participant starts or entry closes.');
    const valid=eventData({...body,mode:'open',emails:[]});
    requireThat(valid.closes>now,400,'Last entry must be in the future.');
    for(const key of ['title','description','opens','closes','seconds','questions'])updated[key]=valid[key];
    if(body.security)updated.security=settings(body.security);
  }else if(body.action==='extend'){
    requireThat(!current.stoppedAt && now<current.closes && Number.isSafeInteger(body.closes) && body.closes>current.closes,409,'Choose a later closing time while entry is open.');
    updated.closes=body.closes;
  }else if(body.action==='grading'){
    requireThat(host?.admin && host.verified,403,'Access unavailable.');
    requireThat(current.mode!=='practice'&&now>=current.closes&&now<resultsReleaseAt(current)&&await stage(current,now),409,'Corrections open after attempts finish and close when final standings are released.');
    const q=current.questions[body.question],choices=body.accepted;
    requireThat(Number.isInteger(body.question)&&q&&Array.isArray(choices)&&choices.length>0&&choices.length<=q.options.length&&choices.every(i=>Number.isInteger(i)&&i>=0&&i<q.options.length),400,'Choose the question and its accepted answers.');
    requireThat(typeof body.reason==='string'&&body.reason.trim().length>=5&&body.reason.length<=500,400,'Record a reason for this correction.');
    updated.grading={...current.grading,[body.question]:[...new Set(choices)].sort()};
    updated.gradingVersion=(current.gradingVersion||0)+1;
    await db.write([{path:'decks/'+id,data:updated,version:deck.version},{path:'gradingReviews/'+digest(id,updated.gradingVersion),data:{at:now,reviewer:host.uid,question:body.question,accepted:updated.grading[body.question],reason:body.reason.trim()}}]);
    return {event:publicEvent(updated),revision:updated.revision};
  }else if(body.action==='registration'||body.action==='restoreEmails'){
    const restore=body.action==='restoreEmails';
    requireThat(current.mode==='paid'&&(restore||(!current.stoppedAt&&now<current.closes)),409,'Registration is closed.');
    const known=new Set(current.registeredEmails||[]), legacy=new Set(current.allowed||[]);
    for(const email of registrationEmails(body.emails||[])){
      const matched=legacy.delete(digest(email));
      if(!restore||matched)known.add(email);
    }
    updated.registeredEmails=[...known];
    updated.allowed=[...legacy];
    requireThat(known.size+legacy.size<=2000,400,'Up to 2,000 registrations are supported per event.');
    if(!restore&&body.prizePool!==undefined){
      const prize=optionalPrize(body.prizePool);
      delete updated.prizePool;Object.assign(updated,prize);
    }
    if(!restore&&body.registrationUrl!==undefined)updated.registrationUrl=registrationLink(body.registrationUrl);
  }else if(body.action==='stop'){
    requireThat(!current.stoppedAt&&current.closes>now,409,'Entry is already closed.');
    updated.stoppedAt=now;updated.closes=now;
  }else if(body.action==='delete'){
    if(started)requireThat(await stage(current,now),409,'Stop entry and wait for active attempts to finish before deleting.');
    updated.deleted=true;updated.stoppedAt=current.stoppedAt||now;
  }else requireThat(false,400,'Choose a competition action.');
  const event=publicEvent(updated);
  await db.write([{path:'decks/'+id,data:updated,version:deck.version,...(body.action==='delete'?{timestampField:'deletedAt'}:{})},body.action==='delete'?
    {path:'events/'+id,remove:true,version:summary.version}:{path:'events/'+id,data:event,version:summary.version}]);
  return {event,revision:updated.revision,deleted:!!updated.deleted};
}
