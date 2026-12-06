import {createHash} from 'node:crypto';
import {archiveIndex} from './archiveIndex.js';
import {verifyHistorical} from './archive.js';
import {certificateList} from './competition.js';
import {emailKey} from './domain.js';

const hash=value=>createHash('sha256').update(value).digest('hex').slice(0,32);

// Original event register, revision ce897c6. Each candidate binds a registered
// email to a printed ID, event and holder. Registration alone earns no award.
export async function historicalAwards(user, registry, verify=verifyHistorical){
  const email=emailKey(user.email);
  if(!user.verified || !email)return {certificates:[],partial:false};
  registry??=archiveIndex()?.owners;
  if(!registry){
    const expected=process.env.VERCEL_ENV==='production' || Boolean(process.env.HISTORICAL_AWARD_INDEX_1 || process.env.HISTORICAL_AWARD_INDEX_2);
    return {certificates:[],partial:expected};
  }
  const entries=registry[hash(email)]||[];
  const checks=await Promise.allSettled(entries.map(async ([id,eventId,holderHash])=>{
    const record=await verify(id);
    const holder=record.holder?.trim().replace(/\s+/gu,' ').toLowerCase();
    const type=id.startsWith('NO26-EXC-')?'excellence':'participation';
    if(!record.valid || record.eventId!==eventId || record.type!==type || !holder || hash(holder)!==holderHash)return null;
    return {id,archived:true,type,fullName:record.holder,eventTitle:record.eventTitle,
      eventEndedAt:record.eventEndedAt,issuedAt:record.issuedAt,
      ...(type==='excellence' && record.rankLabel?{rankLabel:record.rankLabel}:{})};
  }));
  return {
    certificates:checks.flatMap(check=>check.status==='fulfilled' && check.value?[check.value]:[]),
    partial:checks.some(check=>check.status==='rejected' && check.reason?.status!==404)
  };
}

export async function accountAwards(user,current=certificateList,historical=historicalAwards){
  const [recent,archive]=await Promise.allSettled([current(user),historical(user)]);
  if(recent.status==='rejected' && !archive.value?.certificates.length)throw recent.reason;
  const certificates=[...(recent.value?.certificates||[]),...(archive.value?.certificates||[])];
  const eventTime=c=>c.eventEndedAt??c.issuedAt;
  certificates.sort((a,b)=>eventTime(b)-eventTime(a));
  return {certificates,partial:[recent,archive].some(result=>result.status==='rejected'||result.value.partial)};
}
