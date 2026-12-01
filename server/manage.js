import {db} from './cloud.js';
import {requireThat,publicEvent,eventData,idOK,registrationEmails,registrationLink} from './domain.js';
import {stage} from './competition.js';

export async function manage(id,body=null) {
  requireThat(idOK(id),400,'Invalid competition.');
  const [deck,summary]=await Promise.all([db.get('decks/'+id), db.get('events/'+id)]);
  requireThat(deck && summary && !deck.data.deleted,404,'Competition unavailable.');
  const current=deck.data, revision=current.revision||0;
  const started=current.started || !!(await db.query('attempts',[['eventId','EQUAL',id]],[],1,['eventId'])).length;
  if(!body)return {event:publicEvent(current),questions:current.questions,revision,locked:started,stopped:!!current.stoppedAt};
  requireThat(body.revision===revision,409,'Another change was saved. Reload this competition.');
  const now=Date.now();
  const updated={...current,revision:revision+1};
  if(body.action==='edit'){
    requireThat(!started&&!current.stoppedAt&&now<current.closes,409,'Questions are locked once a participant starts or entry closes.');
    const valid=eventData({...body,mode:'open',emails:[]});
    requireThat(valid.closes>now,400,'Last entry must be in the future.');
    for(const key of ['title','description','opens','closes','seconds','questions'])updated[key]=valid[key];
  }else if(body.action==='registration'){
    requireThat(current.mode==='paid'&&!current.stoppedAt&&now<current.closes,409,'Registration is closed.');
    updated.allowed=[...new Set([...current.allowed,...registrationEmails(body.emails||[])])];
    requireThat(updated.allowed.length<=2000,400,'Up to 2,000 registrations are supported per event.');
    if(body.registrationUrl!==undefined)updated.registrationUrl=registrationLink(body.registrationUrl);
  }else if(body.action==='stop'){
    requireThat(!current.stoppedAt&&current.closes>now,409,'Entry is already closed.');
    updated.stoppedAt=now;updated.closes=now;
  }else if(body.action==='delete'){
    if(started)requireThat(await stage(current,now),409,'Stop entry and wait for active attempts to finish before deleting.');
    updated.deleted=true;updated.stoppedAt=current.stoppedAt||now;
  }else requireThat(false,400,'Choose a competition action.');
  const event=publicEvent(updated);
  await db.write([{path:'decks/'+id,data:updated,version:deck.version},body.action==='delete'?
    {path:'events/'+id,remove:true,version:summary.version}:{path:'events/'+id,data:event,version:summary.version}]);
  return {event,revision:updated.revision,deleted:!!updated.deleted};
}
