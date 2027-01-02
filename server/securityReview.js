import {db} from './cloud.js';
import {idOK,requireThat,advance} from './domain.js';
import {legacySecurity} from '../shared/security.js';

export async function securityReview(event,body,host){
  requireThat(host?.verified && host.admin===true,403,'Access unavailable.');
  if(body.action==='monitor'){
    requireThat(!body.after||idOK(body.after),400,'Invalid page.');
    const rows=await db.query('attempts',[['eventId','EQUAL',event.id]],[['__name__','ASCENDING']],201,
      ['username','fullName','status','screen','policy','violations','forgiven','securityLog','lastIncident','reviews'],
      body.after?[{referenceValue:db.documentName('attempts/'+body.after)}]:undefined);
    return {next:rows.length>200?rows[199]._id:null,rows:rows.slice(0,200).map(a=>({id:a._id,username:a.username,name:a.fullName,status:a.status,
      screen:a.screen||'unknown',mode:(a.policy||legacySecurity).mode,warnings:(a.violations?.length||0)-(a.forgiven||0),
      log:a.securityLog||[],reason:a.lastIncident||'',reviews:(a.reviews||[]).map(({at,reason,decision})=>({at,reason,decision}))}))};
  }
  requireThat(idOK(body.attempt)&&['uphold','overturn','note','replacement'].includes(body.decision)&&typeof body.reason==='string'&&body.reason.trim().length>=5&&body.reason.length<=500,400,'Enter a review decision and reason.');
  const path='attempts/'+body.attempt,rec=await db.get(path),a=rec?.data;
  requireThat(a?.eventId===event.id,409,'Reload the attempt for review.');
  if(['overturn','uphold'].includes(body.decision))requireThat(a.status==='disqualified',409,'Reload the attempt for review.');
  if(body.decision==='replacement')requireThat(!a.practice&&!a.replacementApproved&&['active','abandoned','disqualified','completed'].includes(a.status)&&!event.stoppedAt&&Date.now()<event.closes,409,'A replacement requires entry to be open.');
  requireThat(!a.reviews?.some(x=>x.count===a.violations.length&&x.decision===body.decision&&(body.decision!=='note'||x.reason===body.reason.trim())),409,'This decision is already recorded.');
  const now=Date.now();
  a.reviews=[...a.reviews||[],{at:now,reviewer:host.uid,decision:body.decision,reason:body.reason.trim(),count:a.violations.length}];
  const writes=[{path,data:a,version:rec.version}];
  if(body.decision==='replacement'){
    if(['active','completed'].includes(a.status)){a.status='abandoned';a.finished=now}
    a.replacementApproved=true;
    const deckPath='decks/'+event.id,current=await db.get(deckPath);
    if(current?.data)writes.push({path:deckPath,data:{...current.data,boardRevision:(current.data.boardRevision||0)+1,revision:(current.data.revision||0)+1},version:current.version});
  }
  if(body.decision==='overturn'){
    a.forgiven=a.violations.length;a.status='active';delete a.finished;delete a.replacementApproved;
    advance(a,event,now);
    // A ranking refresh that started before this review may still finish afterwards.
    const deckPath='decks/'+event.id,current=await db.get(deckPath);
    writes.push({path:deckPath,data:{...current.data,boardRevision:(current.data.boardRevision||0)+1,revision:(current.data.revision||0)+1},version:current.version});
  }
  await db.write(writes);return {status:a.status};
}
