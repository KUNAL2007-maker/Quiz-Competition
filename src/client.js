import {initializeApp} from 'firebase/app';
import {getAuth} from 'firebase/auth';
const config={apiKey:import.meta.env.VITE_FIREBASE_API_KEY,authDomain:import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,projectId:import.meta.env.VITE_FIREBASE_PROJECT_ID,appId:import.meta.env.VITE_FIREBASE_APP_ID};
export const auth=Object.values(config).every(Boolean)?getAuth(initializeApp(config)):null;
export async function api(path,body){
  const pub=body===undefined&&/^\/(events|board|verify)(\/|$)/.test(path);
  const headers={};
  const user=pub?null:auth?.currentUser;
  if(body!==undefined)headers['Content-Type']='application/json';
  async function request(refresh){
    if(user){
      headers.Authorization='Bearer '+await user.getIdToken(refresh);
      if(auth.currentUser!==user)throw Error('Your account changed. Reopen this page.');
    }
    try{return await fetch('/api'+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(18000)})}
    catch{throw Error('Connection interrupted. Reconnect and try again.')}
  }
  let res=await request(false);
  if(res.status===401 && user && auth.currentUser===user)res=await request(true);
  const data=await res.json().catch(()=>({}));if(!res.ok)throw Object.assign(Error(data.error||'This service is temporarily unavailable.'),{status:res.status});
  if(pub && Number.isFinite(data.serverNow))data.serverNow+=1000*(Number(res.headers.get('age'))||0);
  return data;
}
export function friendly(err){
  if(!err?.code)return err?.message||'Please try again.';
  if(err.code==='auth/popup-blocked')return 'Your browser blocked Google sign-in. Allow pop-ups for this site, then try again.';
  if(err.code==='auth/unauthorized-domain')return 'Google sign-in is unavailable on this address. Open www.nullorigin.live or use email sign-in.';
  const messages={'auth/invalid-credential':'Check your email and password. If you registered with Google, use Google to sign in and set a password in your profile.','auth/email-already-in-use':'This email already has an account. Sign in or reset your password.','auth/weak-password':'Choose a stronger password.','auth/popup-closed-by-user':'Google sign-in was closed.','auth/too-many-requests':'Too many requests. Please try again later.','auth/invalid-action-code':'This link has expired or was already used. Request a new email.','auth/network-request-failed':'Check your internet connection and retry.'};
  return messages[err.code]||'Unable to complete sign-in. Please retry.';
}
export const date=ms=>new Intl.DateTimeFormat('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'}).format(ms)+' IST';
export const duration=ms=>{const sec=Math.floor(ms/1000);return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')};
