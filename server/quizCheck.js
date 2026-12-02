import {digest, Fault, requireThat} from './domain.js';
import {mutate} from './cloud.js';

const retry='Verification failed or expired. Please try again.';
const unavailable='Verification is temporarily unavailable. Please try again.';

export function quizChallenge(event,user) {
  const sitekey=process.env.TURNSTILE_SITE_KEY?.trim();
  const secret=process.env.TURNSTILE_SECRET_KEY?.trim();
  if(!sitekey || !secret || /^[123]x0+/.test(sitekey) || /^[123]x0+/.test(secret))return null;
  return {sitekey,action:'quiz_start',cData:digest('quiz-check',event.id,user.uid)};
}

export async function verifyQuizStart(event,user,token) {
  const challenge=quizChallenge(event,user);
  requireThat(challenge,503,unavailable);
  requireThat(typeof token==='string' && token.trim() && token.length<=2048,403,retry);
  await mutate('quizChecks/'+challenge.cData,old=>{
    const now=Date.now();
    if(!old || now>=old.resetAt)return {count:1,resetAt:now+60000};
    requireThat(old.count<6,429,'Please wait a minute before trying verification again.');
    return {...old,count:old.count+1};
  });
  let result;
  try{
    const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
      method:'POST',body:new URLSearchParams({secret:process.env.TURNSTILE_SECRET_KEY.trim(),response:token}),
      signal:AbortSignal.timeout(6500)
    });
    if(!response.ok)throw Error();
    result=await response.json();
  }catch{throw new Fault(503,unavailable)}
  requireThat(result?.success===true && ['nullorigin.live','www.nullorigin.live'].includes(result.hostname)
    && result.action===challenge.action && result.cdata===challenge.cData,403,retry);
  return Date.now();
}
