import archive from './archive-data.json' with {type:'json'};
import awards from './archived-awards.json' with {type:'json'};
import {archiveIndex} from './archiveIndex.js';
import {Fault,requireThat} from './domain.js';

const events=new Map(archive.map(event=>[event.id,event]));
export const archivedEvent=id=>events.get(id);
export const archiveSummary=e=>({
  id:e.id,title:e.title,opens:e.opens,closes:e.closes,seconds:e.seconds,count:e.count,mode:'open',
  archived:true,maxScore:e.count*100,participants:e.rows.length,
  ...(e.id==='comp_1793963656835'?{showParticipantNames:true}:{}),
  description:e.id==='comp_cyber_defense_2026'?'Historical standings include demonstration entries.':'Final standings from the original event records, including the scoring corrections used by the tournament.',
});
export const archiveDirectory=()=>archive.map(archiveSummary);
export const archivedBoard=e=>({final:true,updatedAt:e.closes,rows:e.rows.map(([username,score,elapsed,displayName],i)=>({username,score,elapsed,rank:i+1,...(displayName?{displayName}:{})}))});

// The former verifier permitted document reads by the exact printed identifier.
const origin='https://firestore.googleapis.com/v1/projects/nifty-reserve-5ggh3/databases/ai-studio-aegisciphernetwo-49d58b27-ed29-4510-b3dd-5c2c7fffeed0/documents/certificates/';
export async function verifyHistorical(input,lookup=fetch){
  const id=input.toUpperCase();
  requireThat(/^NO26-(PRT|EXC)-(?:CDD-)?[A-Z0-9-]{1,70}$/u.test(id),404,'Certificate not found.');
  const saved=awards.find(record=>record.id===id)||archiveIndex()?.awards.find(record=>record.id===id);
  if(saved){
    const event=archive.find(e=>e.title===saved.eventTitle);
    const record={valid:true,...saved,eventId:event.id,eventEndedAt:event.closes};
    if(record.type!=='excellence'){delete record.rank;delete record.rankLabel}
    return record;
  }
  const response=await lookup(origin+encodeURIComponent(id),{signal:AbortSignal.timeout(6500)});
  if(response.status===404)throw new Fault(404,'No issued certificate was found for this ID.');
  requireThat(response.ok,503,'The certificate archive is temporarily unavailable. Please try again.');
  const data=(await response.json()).fields||{}, name=data.name?.stringValue, title=data.event?.stringValue;
  const event=archive.find(e=>e.title.toLowerCase()===title?.trim().toLowerCase());
  requireThat(event && name?.trim() && !name.includes('@'),404,'Certificate not found.');
  return {valid:true,eventTitle:event.title,holder:name.trim(),type:data.certType?.stringValue==='excellence'?'excellence':'participation',
    eventId:event.id,eventEndedAt:event.closes,issuedAt:Date.parse(data.issuedAt?.timestampValue)||null,
    ...(data.certType?.stringValue==='excellence'?{rankLabel:data.rank?.stringValue||''}:{})};
}
