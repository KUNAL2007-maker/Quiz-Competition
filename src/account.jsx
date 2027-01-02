import React,{createContext,useContext,useEffect,useState,useCallback,useRef} from 'react';
import {Link,Navigate,useSearchParams} from 'react-router-dom';
import {onIdTokenChanged,signInWithEmailAndPassword,createUserWithEmailAndPassword,signInWithPopup,GoogleAuthProvider,signOut,applyActionCode,verifyPasswordResetCode,confirmPasswordReset,reauthenticateWithPopup} from 'firebase/auth';
import {auth,api,friendly} from './client';
import {browserLocalPersistence,browserSessionPersistence,inMemoryPersistence,setPersistence} from 'firebase/auth';
import {afterLogin} from './access';
import {signInStorage} from './browserStorage.js';
import {ArrowRight, Circle, CircleCheck, Eye, EyeOff, Flag, KeyRound, LockKeyhole, Mail, ShieldCheck, UserRound} from 'lucide-react';
import Symbol from './branding/Symbol';
import {NullOriginLogo} from './branding/NullOriginLogo';
import Tagline from './branding/Tagline';
import './login.css';
import './profile.css';
const Context=createContext(null);
export const useAccount=()=>useContext(Context);
export function AccountProvider({children}){
  const [state,set]=useState({user:null,profile:null,admin:false,loading:!!auth,error:''});const epoch=useRef(0);
  const refresh=useCallback(async()=>{
    const id=++epoch.current,user=auth?.currentUser?.emailVerified ? auth.currentUser : null;
    set(previous=>user && previous.user?.uid===user.uid?{...previous,error:''}:{user,profile:null,admin:false,loading:!!user,error:''});
    if(!user)return;
    try{const val=await api('/me');if(id===epoch.current)set({user,profile:val.profile,admin:val.admin,loading:false,error:''})}
    catch(e){if(id!==epoch.current)return;
      if(e.status===401 || e.status===403){set({user:null,profile:null,admin:false,loading:false,error:friendly(e)});await signOut(auth);return}
      set({user,profile:null,admin:false,loading:false,error:friendly(e)})}
  },[]);
  useEffect(()=>{
    if(!auth)return;
    let current;
    const unsubscribe=onIdTokenChanged(auth,user=>{
      const verified=user?.emailVerified ? user : null;
      // Refreshing a token for the same account must not remount an active quiz.
      if(current===verified)return;
      current=verified;
      refresh();
    });
    const expired=ev=>{
      if(auth.currentUser?.uid!==ev.detail)return;
      try{sessionStorage.setItem('origin-sign-in-notice','expired')}catch{}
      signOut(auth).catch(()=>{});
    };
    window.addEventListener('origin-auth-expired',expired);
    return ()=>{++epoch.current;unsubscribe();window.removeEventListener('origin-auth-expired',expired)};
  },[refresh]);
  return <Context.Provider value={{...state,refresh}}>{children}</Context.Provider>
}
export function Msg({children}){return children?<p className="notice" role="status">{children}</p>:null}
const persistenceByStorage={local:browserLocalPersistence,session:browserSessionPersistence,memory:inMemoryPersistence};
export function Login(){
  const {user,loading: restoring}=useAccount(), [params]=useSearchParams();
  const [mode,setMode]=useState('login'), [msg,setMsg]=useState(''), [busy,setBusy]=useState(false);
  const [remember,setRemember]=useState(()=>{try{return localStorage.getItem('origin-remember-device')!=='off'}catch{return true}}), [verificationPending,setPending]=useState(false);
  const [showPassword,setShowPassword]=useState(false);
  useEffect(()=>{try{if(sessionStorage.getItem('origin-sign-in-notice')==='expired'){sessionStorage.removeItem('origin-sign-in-notice');setMsg('Please sign in again with the same account to continue.')}}catch{}},[]);
  const [prepared,setPrepared]=useState(null);
  const [storageNotice,setStorageNotice]=useState('');
  useEffect(()=>{
    if(!auth || user || restoring || busy || mode==='reset')return;
    let current=true;
    setPrepared(null);
    const ready=storage=>{
      if(!current)return;
      setPrepared(remember);
      setStorageNotice(storage==='memory'?'Keep this page open. Refreshing it will require signing in again.':
        remember && storage==='session'?'This browser can keep you signed in only in this tab.':'');
    };
    const storage=signInStorage(remember);
    setPersistence(auth,persistenceByStorage[storage])
      .then(()=>ready(storage))
      .catch(async()=>{
        try{await setPersistence(auth,inMemoryPersistence);ready('memory')}
        catch{if(current)setMsg('Open Null Origin in your browser to sign in.')}
      });
    return ()=>{current=false};
  },[remember,user,restoring,busy,mode]);
  function rememberDevice(checked){
    setPrepared(null);setRemember(checked);
    try{localStorage.setItem('origin-remember-device',checked?'on':'off')}catch{}
  }
  const target=afterLogin(params.get('next'));
  if(user && !busy) return <Navigate to={target} replace/>;
  async function submit(e, method='password'){
    e.preventDefault();
    if(busy)return;
    const data=method==='google'?null:new FormData(e.currentTarget);
    const email=String(data?.get('email')||'').trim(), password=data?.get('password');
    setMsg('');setBusy(true);
    try{
      if(!auth)throw Error('Sign-in is temporarily unavailable. Please try again later.');
      if(method!=='google' && mode==='reset'){
        await api('/mail/reset',{email});
        setMsg('If this address has an account, a reset email is on its way.');
        return;
      }
      if(method==='google'){
        const provider=new GoogleAuthProvider();
        provider.setCustomParameters({prompt:'select_account'});
        const result=await signInWithPopup(auth,provider);
        if(!result.user.emailVerified){await signOut(auth);throw Error('Use a verified Google account to sign in.')}
        return;
      }
      // Verification needs a temporary Firebase session to authorize the email.
      await setPersistence(auth,inMemoryPersistence);
      const signup=mode==='signup', resend=method==='resend';
      const result=signup?await createUserWithEmailAndPassword(auth,email,password):await signInWithEmailAndPassword(auth,email,password);
      if(signup || !result.user.emailVerified){
        try{
          setMode('login');setPending(true);
          if(signup || resend){
            await api('/mail/verify',{});
            setMsg('Verification email sent. Open the link in your inbox, then sign in with the same email and password.');
          }else{
            setMsg('Verify your email before signing in. Check your inbox, or use Resend verification below.');
          }
        }catch{
          setMsg('Your account is waiting for verification. Enter your email and password and choose Resend verification to try again.');
        }finally{await signOut(auth)}
        return;
      }
      try{await setPersistence(auth,persistenceByStorage[signInStorage(remember)])}catch{await setPersistence(auth,inMemoryPersistence)}
    }catch(err){setMsg(friendly(err))}finally{setBusy(false)}
  }
  function switchMode(next){setMode(next);setPending(false);setShowPassword(false);setMsg('')}
  return <section className="login-layout" aria-labelledby="login-heading">
    <div className="login-brand-panel">
      <div className="login-brand"><NullOriginLogo aria-hidden="true"/> Null Origin</div>
      <div className="login-emblem"><div className="login-orbit" aria-hidden="true"/><Symbol/></div>
      <div className="login-brand-title"><h2>Null<br/>Origin<span aria-hidden="true">.</span></h2><Tagline/></div>
    </div>
    <div className="login-form-panel"><div className="login-form-inner">
    <h1 id="login-heading">{mode==='signup'?'Create an account':mode==='reset'?'Reset your password':'Sign in'}</h1>
    <p className="login-intro">{mode==='signup'?'Join Null Origin to enter quiz competitions.':mode==='reset'?'Enter the email address you use for Null Origin.':'Enter the competition with your Null Origin account.'}</p>
    <Msg>{msg}</Msg>
    {mode!=='reset'&&storageNotice&&<p className="login-intro" role="status">{storageNotice}</p>}
    {mode!=='reset'&&<><label className="login-remember"><input type="checkbox" disabled={busy} checked={remember} onChange={e=>rememberDevice(e.target.checked)}/>Remember me on this device</label><button className="login-google" type="button" disabled={busy||restoring||prepared!==remember} onClick={e=>submit(e,'google')}><span aria-hidden="true" className="google-letter">G</span>Continue with Google</button><div className="login-divider"><span>or use email</span></div></>}
    <form className="login-form" onSubmit={e=>submit(e,e.nativeEvent.submitter?.value)}>
      <label htmlFor="access-email">Email address</label>
      <div className="login-field"><Mail size={17} aria-hidden="true"/><input id="access-email" name="email" type="email" autoComplete="email" required/></div>
      {mode!=='reset'&&<><div className="login-label-row"><label htmlFor="access-password">Password</label>{mode==='login'&&<button className="login-text" type="button" disabled={busy} onClick={()=>switchMode('reset')}>Forgot password?</button>}</div>
        <div className="login-field"><LockKeyhole size={17} aria-hidden="true"/><input id="access-password" key={mode} name="password" type={showPassword?'text':'password'} autoComplete={mode==='signup'?'new-password':'current-password'} minLength={mode==='signup'?8:1} required/><button type="button" className="login-reveal" aria-label={showPassword?'Hide password':'Show password'} onClick={()=>setShowPassword(v=>!v)}>{showPassword?<EyeOff size={17}/>:<Eye size={17}/>}</button></div></>}
      {mode==='signup'&&<p>We’ll email you a verification link. After you verify, sign in to enter the site.</p>}
      <button className="login-submit" type="submit" value="password" disabled={busy}>{mode==='reset'?'Send reset link':mode==='signup'?'Create account':'Sign in'}<ArrowRight size={18} aria-hidden="true"/></button>
      {mode==='login'&&verificationPending&&<button type="submit" value="resend" disabled={busy}>Resend verification</button>}
    </form>
    <p className="login-switch">{mode==='login'?'New to Null Origin? ':''}<button className="login-text" disabled={busy} onClick={()=>switchMode(mode==='login'?'signup':'login')}>{mode==='login'?'Create an account':'Back to sign in'}</button></p>
    </div></div></section>
}
export function Profile(){
 const {user,profile,loading,error,refresh}=useAccount();const [params]=useSearchParams();const [msg,set]=useState(''),[busy,setBusy]=useState(false),[linkSent,setLink]=useState(false);
 const job=async(fn)=>{set('');setBusy(true);try{await fn()}catch(e){set(friendly(e))}finally{setBusy(false)}};
 if(loading)return <p role="status">Loading your profile…</p>;
 if(!user)return <Link className="btn" to="/login">Sign in to view your profile</Link>;
 const google=user.providerData.some(p=>p.providerId==='google.com'),password=user.providerData.some(p=>p.providerId==='password');
 const complete=Boolean(profile?.fullName && profile?.username && profile?.phone && user.emailVerified);
 const returnTo=afterLogin(params.get('next'));
 const competition=returnTo.startsWith('/quiz/')?returnTo:'/competitions';
 return <section className="page my-profile" aria-labelledby="profile-title">
   <header className="profile-banner">
     <div className="profile-banner-copy"><h1 id="profile-title">My Profile</h1>
       <p>{profile?.username || 'Complete your details to enter a competition.'}</p>
       <span className="profile-state"><ShieldCheck size={15} aria-hidden="true"/>{user.emailVerified?'Email verified':'Verification pending'}</span>
     </div>
     <div className="profile-seal" aria-hidden="true"><NullOriginLogo/></div>
   </header>
   <Msg>{error||msg||(!complete && params.get('required')?'Complete your profile before entering the competition.':'')}</Msg>
   <div className="profile-columns">
     <section className="profile-card"><header className="profile-heading"><UserRound aria-hidden="true"/><h2>Competitor details</h2></header>
       <form className="profile-form" key={user.uid} onSubmit={e=>{e.preventDefault();const fields=Object.fromEntries(new FormData(e.currentTarget));job(async()=>{await api('/profile',fields);await refresh();set('Profile saved.')})}}>
         <label>Full name for certificates<input name="fullName" defaultValue={profile?.fullName} maxLength="90" autoComplete="name" required/></label>
         <label>Leaderboard username<input name="username" defaultValue={profile?.username} maxLength="32" placeholder="Choose a callsign"/></label>
         <label>WhatsApp number<input type="tel" inputMode="tel" autoComplete="tel-national" name="phone" defaultValue={profile?.phone} placeholder="10-digit Indian number" required/></label>
         <div className="profile-save"><button className="btn" disabled={busy}>Save profile <ArrowRight size={16} aria-hidden="true"/></button></div>
       </form>
     </section>
     <aside className="profile-side">
       <section className="profile-card"><header className="profile-heading"><Flag aria-hidden="true"/><h2>Competition entry</h2></header>
         <ul className="profile-checks">{[[user.emailVerified,'Email verified'],[profile?.fullName,'Certificate name'],[profile?.username,'Leaderboard username'],[profile?.phone,'WhatsApp number']].map(([done,label])=><li key={label}>{done?<CircleCheck aria-label="Complete"/>:<Circle aria-label="Pending"/>}{label}</li>)}</ul>
         {complete&&<Link className="profile-link" to={competition}>Continue to competition <ArrowRight size={15} aria-hidden="true"/></Link>}
       </section>
       <section className="profile-card"><header className="profile-heading"><KeyRound aria-hidden="true"/><h2>Sign-in methods</h2></header>
         <p>{[google&&'Google',password&&'Email and password'].filter(Boolean).join(' · ')||'Verified account'}</p>
         {!user.emailVerified&&<div className="actions"><button disabled={busy} onClick={()=>job(async()=>{await api('/mail/verify',{});set('Verification email sent.')})}>Resend verification</button><button disabled={busy} onClick={()=>job(async()=>{await user.reload();await user.getIdToken(true);await refresh()})}>I verified my email</button></div>}
         {google&&!password&&<div className="profile-linking"><h3>Add password sign-in</h3>{!linkSent?<button disabled={busy} onClick={()=>job(async()=>{await reauthenticateWithPopup(user,new GoogleAuthProvider());await user.getIdToken(true);await api('/mail/link',{});setLink(true);set('Check your email for a six-digit code.')})}>Verify with Google and send code</button>:<form className="profile-form" onSubmit={e=>{e.preventDefault();const data=Object.fromEntries(new FormData(e.currentTarget));job(async()=>{await api('/mail/confirm',data);await user.reload();await refresh();setLink(false);set('Password linked. You can now use either sign-in method.')})}}>
           <label>Email code<input name="code" pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code" required/></label><label>New password<input name="password" type="password" autoComplete="new-password" minLength="8" required/></label><button disabled={busy}>Set password</button><button type="button" disabled={busy} onClick={()=>setLink(false)}>Request a new code</button></form>}</div>}
       </section>
     </aside>
   </div>
 </section>;
}
export function EmailAction(){
 const [params]=useSearchParams(),code=params.get('oobCode'),reset=params.get('mode')==='resetPassword';const [msg,set]=useState('Checking your link…'),[ready,setReady]=useState(false);
 useEffect(()=>{let alive=true;async function go(){try{if(!auth||!code)throw Error('This email link is incomplete. Return to sign in and request a new email.');if(reset){await verifyPasswordResetCode(auth,code);if(alive){setReady(true);set('Choose your new password.')}}else if(params.get('mode')==='verifyEmail'){await applyActionCode(auth,code);if(auth.currentUser){await auth.currentUser.reload();await auth.currentUser.getIdToken(true)}if(alive)set('Your email is verified. Sign in with the same email and password to continue.')}else throw Error('This email link is unavailable. Return to sign in and request a new email.')}catch(e){if(alive)set(friendly(e))}}go();return()=>{alive=false}},[code,reset]);
 return <section className="page narrow panel stack"><h1>{reset?'Reset password':'Email verification'}</h1><Msg>{msg}</Msg>{ready&&<form className="stack" onSubmit={async e=>{e.preventDefault();try{await confirmPasswordReset(auth,code,new FormData(e.currentTarget).get('password'));setReady(false);set('Password updated. You can sign in.')}catch(err){set(friendly(err))}}}><label>New password<input name="password" type="password" autoComplete="new-password" minLength="8" required/></label><button className="btn">Save password</button></form>}<Link to="/login">Continue to sign in</Link></section>
}
