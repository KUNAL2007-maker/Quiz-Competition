import {quizChallenge} from '../server/quizCheck.js';
if(process.env.VERCEL_ENV==='production'){
  const widget=quizChallenge({id:'release'},{uid:'release'});
  if(!widget || !widget.sitekey.startsWith('0x'))throw Error('Check Turnstile production configuration.');
  const response=await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify',{
    method:'POST',body:new URLSearchParams({secret:process.env.TURNSTILE_SECRET_KEY.trim(),response:'invalid-release-check'}),
    signal:AbortSignal.timeout(12000)
  });
  const result=await response.json();
  if(result.success!==false || result['error-codes']?.join(',')!=='invalid-input-response')
    throw Error('Unexpected Cloudflare verification response.');
  console.log('Production Siteverify rejected the invalid challenge as expected.');
}
