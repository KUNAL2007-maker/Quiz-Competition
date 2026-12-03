import React,{useEffect,useRef,useState,useSyncExternalStore} from 'react';
import {Link,Navigate,useBlocker,useParams} from 'react-router-dom';
import {useAccount,Msg} from './account';
import {rankingPhase} from '../shared/results.js';
import {useEvents} from './events';
import {api,date,duration} from './client';
import {Layers, ShieldAlert, Timer} from 'lucide-react';
import QuizCheck from './QuizCheck';
import {screenshotShortcut,fullscreenElement,fullQuizWindow,watchQuizWindow} from './quizSignals.js';
function Warning({number,kind,onReturn}){
 const dialog=useRef(null);
 useEffect(()=>{dialog.current.showModal()},[]);
 const reason={hidden:'The quiz tab was hidden.',fullscreen:'The quiz left full screen.',navigation:'You tried to leave the quiz.',screenshot:'A screenshot shortcut was detected.',copy:'Copying is blocked.',paste:'Pasting is blocked.',cut:'Cutting is blocked.'};
 return <dialog className="quiz-warning" ref={dialog} role="alertdialog" aria-labelledby="warning-title" aria-describedby="warning-body" onCancel={e=>e.preventDefault()}>
   <ShieldAlert aria-hidden="true" size={30}/>
   <h2 id="warning-title">{number===1?'Warning 1 of 2':'Final warning · 2 of 2'}</h2>
   <p id="warning-body">{reason[kind]} {number===1?'You have one warning left.':'Another incident will disqualify you.'} The timer is running.</p>
   <button className="btn" onClick={onReturn}>Return to question</button>
 </dialog>;
}
function sound(ctx,frequency){if(!ctx||ctx.state!=='running')return;const tone=ctx.createOscillator(),gain=ctx.createGain();tone.type='sine';tone.frequency.value=frequency;gain.gain.setValueAtTime(.055,ctx.currentTime);gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.17);tone.connect(gain);gain.connect(ctx.destination);tone.start();tone.stop(ctx.currentTime+.18)}
export default function Quiz(){const {id}=useParams(),{user}=useAccount();return <Attempt key={id+':'+(user?.uid||'')} id={id}/>}
function Attempt({id}){
 const {user,profile,loading:authLoading}=useAccount(),{events,now:directoryNow,error:dirError,loading}=useEvents(),e=events.find(x=>x.id===id);
 const [state,setState]=useState(null),[loaded,setLoaded]=useState(false),[option,setOption]=useState(null),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false),[tick,setTick]=useState(0),[review,setReview]=useState(null);
 const active=useRef(null),clock=useRef(0),chain=useRef(Promise.resolve()),mounted=useRef(true),nextSync=useRef(0),audio=useRef(null),beep=useRef(-1),inFlight=useRef(false);
 const path='/quiz/'+id;
 const [acknowledged,setAcknowledged]=useState(0);
 const warningPending=useRef(false);
 const ownsFullscreen=useRef(false),printHeld=useRef(false),questionPanel=useRef(null);
 const fullWindow=useSyncExternalStore(watchQuizWindow,fullQuizWindow);
 const [eligible,setEligible]=useState(null),[challenge,setChallenge]=useState(null);
 const officialAttempt=!!(loaded && e && e.mode!=='practice' && state?.status==='active' && state.question);
 const blocker=useBlocker(!!user && officialAttempt);
 function leaveFullscreen(){
   if(!ownsFullscreen.current)return;
   ownsFullscreen.current=false;
   const exit=document.exitFullscreen||document.webkitExitFullscreen;
   if(fullscreenElement() && exit)Promise.resolve(exit.call(document)).catch(()=>{});
 }
 useEffect(()=>leaveFullscreen,[]);
 useEffect(()=>{if(state && !['countdown','active'].includes(state.status))leaveFullscreen()},[state?.status]);
 async function enterFullscreen(){
   try{
     const root=document.documentElement,request=root.requestFullscreen||root.webkitRequestFullscreen;
     if(fullscreenElement()!==root){
       if(!request)throw Error();
       await request.call(root);
       ownsFullscreen.current=true;
       await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
     }
     if(!fullQuizWindow()){setMsg('Expand the browser to the whole display, close split screen, and try again.');return false}
     setMsg('');return true;
   }catch{setMsg('Full screen is required. Allow full screen or open this quiz in a browser that supports it.');return false}
 }
 const apply=r=>{if(!mounted.current)return;clock.current=r.serverNow-Date.now();if(r.index!==active.current?.index||r.nonce!==active.current?.nonce)setOption(null);active.current=r;setState(r)};
 const pendingKey=(a)=>'no-incidents:'+user.uid+':'+id+':'+a.nonce;
 function pending(a){try{return JSON.parse(sessionStorage.getItem(pendingKey(a))||'[]')}catch{return []}}
 async function flush(a){
   const key=pendingKey(a);
   for(const incident of pending(a)){const response=await api(path,{action:'incident',nonce:a.nonce,...incident});apply(response);
     sessionStorage.setItem(key,JSON.stringify(pending(a).filter(i=>i.incident!==incident.incident)));if(response.status!=='active')break}
 }
 function enqueue(task){
   chain.current=chain.current.then(async()=>{if(!mounted.current)return;try{setMsg('');await task()}catch(err){if(mounted.current)setMsg(err.message)}});
   return chain.current;
 }
 function sync(){
   if(inFlight.current)return;inFlight.current=true;
   return enqueue(async()=>{const a=active.current;if(a?.nonce){await flush(a);apply(await api(path,{action:'sync',nonce:a.nonce}))}}).finally(()=>{inFlight.current=false});
 }
 useEffect(()=>{mounted.current=true;let alive=true;
   if(user && !e?.archived){api(path).then(async r=>{if(!alive)return;setEligible(r.eligible);setChallenge(r.challenge);if(r.attempt){active.current=r.attempt;await sync()}}).catch(err=>alive&&setMsg(err.message)).finally(()=>alive&&setLoaded(true))}else setLoaded(true);
   return()=>{mounted.current=false;alive=false;audio.current?.close().catch(()=>{})}},[id,user?.uid]);
 useEffect(()=>{if(!['active','countdown'].includes(state?.status))return;
  const timer=setInterval(()=>{const now=Date.now()+clock.current;setTick(n=>n+1);
   const remaining=(state.status==='countdown'?state.begins:state.expires)-now;
   if(state.status==='countdown'){const n=Math.ceil(remaining/1000);if(n!==beep.current&&n>=0){beep.current=n;sound(audio.current,n?480:880)}}
   if(remaining<=0&&Date.now()>nextSync.current){nextSync.current=Date.now()+2500;sync()}
  },200);
  const online=()=>sync();window.addEventListener('online',online);return()=>{clearInterval(timer);window.removeEventListener('online',online)}
 },[state?.index,state?.status,state?.nonce]);
 function reportIncident(kind){
     const a=active.current;
     if(!officialAttempt || !a?.question || a.status!=='active' || warningPending.current || a.warnings>acknowledged)return;
     warningPending.current=true;
     const value={incident:crypto.randomUUID(),kind};
     let stored=false;
     try{sessionStorage.setItem(pendingKey(a),JSON.stringify([value]));stored=true}catch{}
     enqueue(async()=>{
       if(stored)await flush(a);
       else apply(await api(path,{action:'incident',nonce:a.nonce,...value}));
     }).finally(()=>{if(!pending(a).length)warningPending.current=false});
   }
 useEffect(()=>{
   if(blocker.state!=='blocked')return;
   blocker.reset();
   if(officialAttempt)reportIncident('navigation');
 },[blocker,officialAttempt]);
 useEffect(()=>{if(!officialAttempt)return;
   let hidden=document.hidden,wasFullscreen=!!fullscreenElement(),captureUntil=0,restoreTimer;
   const panel=questionPanel.current;
   function protect(){
     if(panel)panel.toggleAttribute('data-concealed',document.hidden||!document.hasFocus()||Date.now()<captureUntil);
   }
   function screenChange(){
     const full=!!fullscreenElement();
     if(wasFullscreen&&!full)reportIncident('fullscreen');
     wasFullscreen=full;
   }
   protect();
   function incident(ev){
     if(ev.type==='visibilitychange'){
       protect();
       if(document.hidden && !hidden)reportIncident('hidden');
       hidden=document.hidden;
       return;
     }
     if(ev.type==='keydown'||ev.type==='keyup'){
       if(ev.type==='keydown' && (ev.ctrlKey||ev.metaKey) && !ev.altKey){
         const kind={KeyC:'copy',KeyV:'paste',KeyX:'cut'}[ev.code];
         if(kind){ev.preventDefault();if(!ev.repeat)reportIncident(kind);return}
       }
       if(!screenshotShortcut(ev))return;
       if(ev.cancelable)ev.preventDefault();
       const isPrint=ev.key==='PrintScreen'||ev.code==='PrintScreen'||ev.keyCode===44;
       if(isPrint && ev.type==='keyup' && printHeld.current){printHeld.current=false;return}
       if(isPrint)printHeld.current=ev.type==='keydown';
       captureUntil=Date.now()+1200;clearTimeout(restoreTimer);protect();
       restoreTimer=setTimeout(protect,1250);
       reportIncident('screenshot');return;
     }
     ev.preventDefault();reportIncident(ev.type);
   }
   const kinds=['visibilitychange','copy','paste','cut','keydown','keyup'];
   kinds.forEach(k=>document.addEventListener(k,incident,true));
   for(const k of ['focus','blur'])window.addEventListener(k,protect);
   for(const k of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(k,screenChange);
   return()=>{
     clearTimeout(restoreTimer);panel?.removeAttribute('data-concealed');
     kinds.forEach(k=>document.removeEventListener(k,incident,true));
     for(const k of ['focus','blur'])window.removeEventListener(k,protect);
     for(const k of ['fullscreenchange','webkitfullscreenchange'])document.removeEventListener(k,screenChange);
   };
 },[officialAttempt,state?.nonce,acknowledged]);
 function ready(){
   setMsg('');
   try{
     const C=window.AudioContext||window.webkitAudioContext;
     if(C&&localStorage.getItem('origin-countdown-sound')!=='off'){
       audio.current??=new C();
       audio.current.resume().catch(()=>{});
     }
   }catch{}
 }
 async function checkRegistration(){
   setBusy(true);
   try{
     const r=await api(path);
     setEligible(r.eligible);setChallenge(r.challenge);
     setMsg(r.eligible?'':'Please register and sign in with your registered email.');
   }catch(error){setMsg(error.message)}finally{setBusy(false)}
 }
 async function start(retry=false,captcha){
   if(e.mode!=='practice'&&!fullQuizWindow()){setMsg('Return to full screen, then verify again.');return}
   if(!captcha)ready();
   setBusy(true);
   try{apply(await api(path,{action:'start',retry,captcha}));setMsg('');setReview(null)}
   catch(error){setMsg(error.message)}
   finally{setBusy(false)}
 }
 async function answer(){if(busy||option===null||(officialAttempt&&!fullQuizWindow()))return;const shown=active.current;setBusy(true);await enqueue(async()=>{await flush(shown);apply(await api(path,{action:'answer',nonce:shown.nonce,index:shown.index,option}))});setBusy(false)}
 const now=Date.now()+clock.current;
 if(loading||authLoading||!loaded)return <p role="status">Loading competition…</p>;
 if(e?.archived)return <Navigate to="/competitions?view=history" replace/>;
 if(!e)return <section className="page"><h1>Competition unavailable</h1><Msg>{dirError}</Msg><Link to="/competitions">Browse competitions</Link></section>;
 const retrySync=active.current?.nonce?<button onClick={sync}>Reconnect to attempt</button>:null;
 return <section className="page narrow"><p className="eyebrow">{e.mode==='practice'?'Practice arena':'Official competition'}</p><h1>{e.title}</h1><Msg>{msg}</Msg>{msg&&retrySync}
 {state?.status==='countdown'?<div className="panel countdown" aria-live="polite"><h2>Get ready</h2><strong>{Math.max(0,Math.ceil((state.begins-now)/1000))||'GO!'}</strong></div>:state?.status==='active'?<div className="panel stack quiz"><div className="actions spread"><strong>Question {state.index+1} of {e.count}</strong><span className="time">{Math.max(0,Math.ceil((state.expires-now)/1000))} sec</span></div>
 <progress value={state.index} max={e.count} aria-label="Quiz progress"/>
 {officialAttempt && state.warnings>acknowledged && <Warning number={state.warnings} kind={state.lastIncident} onReturn={()=>{warningPending.current=false;setAcknowledged(state.warnings)}}/>}
 {state.warnings>0&&<p className="notice">Warnings used · {state.warnings}/2</p>}
 {officialAttempt&&!fullWindow&&<div className="stack" role="status"><h2>Return to full screen</h2><p>Close split screen and use the whole display to continue. Your timer is running.</p><button className="btn" onClick={enterFullscreen}>Return to full screen</button></div>}
 <div ref={questionPanel} className={officialAttempt?'official-questions stack':'stack'} hidden={officialAttempt&&!fullWindow}>
 {officialAttempt&&<small className="quiz-watermark">{profile?.username} · {id.slice(-6)}</small>}
 <fieldset disabled={busy||now>=state.expires||(officialAttempt&&!fullWindow)}><legend>{state.question.text}</legend>{state.question.options.map((o,i)=><label className={'choice '+(i===option?'chosen':'')} key={i}><input type="radio" name="answer" checked={i===option} onChange={()=>setOption(i)}/><span>{o}</span></label>)}</fieldset>
 <button className="btn bottom" disabled={busy||option===null||now>=state.expires} onClick={answer}>{busy?'Saving…':state.index+1===e.count?'Submit Quiz':'Next'}</button></div></div>:
 state?<div className="panel stack"><h2>{state.status==='completed'?'Quiz complete':state.status==='disqualified'?'Disqualified':'Attempt abandoned'}</h2>
 {state.status==='completed'?<><p className="score">{state.score} / {e.count}</p><p>Total time · {duration(state.elapsed)}</p><p>Your submission is saved.</p><button onClick={async()=>{try{const r=await api(path+'/review');setReview(r.questions);setMsg('')}catch(err){setMsg(err.message)}}}>View answer review</button>{review?.map((q,i)=><div className="review" key={i}><strong>{i+1}. {q.text}</strong><p>Your answer · {q.options[q.chosenIndex]||'Not answered'}</p><p>Correct answer · {q.options[q.correctIndex]}</p></div>)}</>:<p>{state.status==='disqualified'?'This competition is locked after repeated fair-play incidents.':'This attempt was not completed.'} This attempt is ineligible for rankings and certificates.</p>}
 {e.mode==='practice'?<button onClick={()=>start(true)} disabled={busy}>Practice again</button>:rankingPhase(e,directoryNow)==='final'?<Link className="btn" to={'/standings/'+id}>Final standings</Link>:<Link className="btn" to={'/leaderboard/'+id}>View live rankings</Link>}</div>:
 <div className="briefing panel stack"><h2>Before you start</h2>
 <div className="briefing-stats"><span><Layers aria-hidden="true"/>{e.count} questions</span><span><Timer aria-hidden="true"/>{e.seconds}s per question</span></div>
 <p>Choose an answer and tap Next. When time runs out, the quiz moves on.</p>
 {e.mode==='paid'&&<div className="stack"><p>{eligible===false?'Register for this paid event, then sign in with your registered email.':'For this paid event, sign in with your registered email.'}</p>{eligible!==true && e.registrationUrl && <a className="arena-text-link" href={e.registrationUrl} target="_blank" rel="noopener noreferrer">Open event registration</a>}</div>}
 {e.mode!=='practice' && <div className="fair-play"><ShieldAlert aria-hidden="true"/><p><strong>Fair play</strong>Use full screen and close split screen. Leaving full screen or the quiz tab, using the clipboard, or a detected screenshot shortcut earns a warning. A third incident ends your attempt.</p></div>}
 {directoryNow>=e.closes?<p>This quiz is over.</p>:
   directoryNow<e.opens?<p>Entry opens {date(e.opens)}.</p>:
   !profile?.fullName||!profile?.username||!profile?.phone?<Link className="btn" to={'/profile?required=1&next='+encodeURIComponent(path)}>Complete your profile</Link>:
   e.mode==='practice'?<button className="btn" onClick={()=>start()} disabled={busy}>Start Quiz</button>:
   e.mode==='paid'&&!eligible?<button className="btn" onClick={checkRegistration} disabled={busy}>Check registration</button>:
   <QuizCheck challenge={challenge} onReady={()=>{ready();return enterFullscreen()}} onVerified={token=>start(false,token)}/>}
 </div>}</section>
}
