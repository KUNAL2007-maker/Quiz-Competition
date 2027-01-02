import {countdownSound} from './browserStorage.js';
import {formatRupees} from '../shared/money.js';
import React,{useEffect,useRef,useState} from 'react';
import {Link,Navigate,useBlocker,useParams,useSearchParams} from 'react-router-dom';
import {useAccount,Msg} from './account';
import {rankingPhase} from '../shared/results.js';
import {useEvents} from './events';
import {api,date,duration} from './client';
import {Layers, ShieldAlert, Timer} from 'lucide-react';
import QuizCheck from './QuizCheck';
import {fullscreenElement,quizSignalId} from './quizSignals.js';
import {defaultSecurity} from '../shared/security.js';
import {useFairPlay} from './useFairPlay.js';
function Warning({number,limit,kind,message,onReturn}){
 const dialog=useRef(null);
 useEffect(()=>{if(typeof dialog.current.showModal==='function')dialog.current.showModal();else dialog.current.setAttribute('open','')},[]);
 const reason={hidden:'The quiz tab was hidden.',fullscreen:'The quiz left full screen.',navigation:'You tried to leave the quiz.',copy:'Copying is blocked.',paste:'Pasting is blocked.',cut:'Cutting is blocked.'};
 return <dialog className="quiz-warning" ref={dialog} role="alertdialog" aria-labelledby="warning-title" aria-describedby="warning-body" onCancel={e=>e.preventDefault()}>
   <ShieldAlert aria-hidden="true" size={30}/>
   <h2 id="warning-title">Fair play warning · {number} of {limit}</h2>
   <p id="warning-body">{reason[kind]} {limit-number===1?'Another qualifying incident will end your attempt.':'Stay in the quiz to continue.'} The timer is running.</p>
   {message&&<p role="status">{message}</p>}
   <button className="btn" onClick={onReturn}>Resume quiz</button>
 </dialog>;
}
function Support(){return <p>If a technical issue affected your attempt, email <a className="arena-text-link" href="mailto:contact@nullorigin.live">contact@nullorigin.live</a> with the competition name and approximate time.</p>}
function sound(ctx,frequency){if(!ctx||ctx.state!=='running')return;const tone=ctx.createOscillator(),gain=ctx.createGain();tone.type='sine';tone.frequency.value=frequency;gain.gain.setValueAtTime(.055,ctx.currentTime);gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.17);tone.connect(gain);gain.connect(ctx.destination);tone.start();tone.stop(ctx.currentTime+.18)}
export default function Quiz(){
 const {id}=useParams(),{user,admin}=useAccount(),[params]=useSearchParams();
 const hostTest=params.get('hostTest')==='1';
 if(hostTest&&!admin)return <Navigate to="/competitions" replace/>;
 return <QuizSession key={[id,user?.uid,hostTest].join(':')} id={id} hostTest={hostTest}/>;
}
function QuizSession({id,hostTest}){
 const [issue,setIssue]=useState(null);
 const [rechecked,setRechecked]=useState(false);
 function recover(error){
   // Remount once to fetch the student's current attempt. Never replay a
   // start, answer or warning from the old session against a different one.
   if(!hostTest&&error.status===409&&!rechecked)setRechecked(true);
   else setIssue(error);
 }
 if(!issue)return <Attempt key={String(rechecked)} id={id} hostTest={hostTest} onIssue={recover}/>;
 const conflict=issue.status===409;
 if(!hostTest)return <section className="page quiz-page">
   <h1>{issue.title||'Your quiz'}</h1>
   <div className="panel stack">
     <p role="alert">{conflict?'Your attempt has changed. Reconnect to check your saved progress.':issue.message}</p>
     <button className="btn" onClick={()=>setIssue(null)}>Reconnect to attempt</button>
     <Link to="/competitions">Back to competitions</Link>
   </div>
 </section>;
 return <section className="page quiz-page">
   <Link className="quiz-back" to="/admin">Back to admin console</Link>
   <p className="eyebrow">Private admin test</p>
   <h1>{issue.title||'Test unavailable'}</h1>
   <div className="panel stack">
     <p role="alert">{conflict?'This page is out of sync. Open the current test to check for a saved attempt.':issue.message}</p>
     {conflict&&<button className="btn" onClick={()=>setIssue(null)}>Open current test</button>}
   </div>
 </section>;
}
function Attempt({id,hostTest,onIssue}){
 const {user,profile,loading:authLoading}=useAccount(),{events,now:directoryNow,error:dirError,loading}=useEvents();
 const [testEvent,setTestEvent]=useState(null);
 const e=hostTest?testEvent:events.find(x=>x.id===id)||testEvent;
 const [state,setState]=useState(null),[loaded,setLoaded]=useState(false),[option,setOption]=useState(null),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false),[,setTick]=useState(0),[review,setReview]=useState(null);
 const active=useRef(null),clock=useRef(0),chain=useRef(Promise.resolve()),mounted=useRef(true),nextSync=useRef(0),audio=useRef(null),beep=useRef(-1),inFlight=useRef(false);
 const path=(hostTest?'/admin/test/':'/quiz/')+id;
 const [acknowledged,setAcknowledged]=useState(0),ackAttempt=useRef(null);
 const ackKey=nonce=>'quiz-warning-read:'+user.uid+':'+id+':'+nonce;
 function acknowledge(count){setAcknowledged(count);try{sessionStorage.setItem(ackKey(state.nonce),String(count))}catch{}}
 const [reporting,setReporting]=useState(false);
 const warningPending=useRef(false);
 const ownsFullscreen=useRef(false),questionPanel=useRef(null),screen=useRef('unknown'),signalQueue=useRef([]);
 const [prePolicy,setPrePolicy]=useState(defaultSecurity),[rules,setRules]=useState(false),[compat,setCompat]=useState(''),[online,setOnline]=useState(navigator.onLine);
 const policy=state?.policy||prePolicy;
 const fairPlayRules=[policy.tab&&'Keep the quiz tab visible.',policy.fullscreen&&policy.mode!=='disabled'&&'Stay in full screen when it is in use.',policy.clipboard&&'Do not copy, cut or paste quiz content.'].filter(Boolean).join(' ');
 function signal(kind,duration=0){
   if(!policy.logging||signalQueue.current.length>=12||signalQueue.current.some(s=>s.kind===kind&&Date.now()-s.when<1000))return;
   signalQueue.current.push({id:quizSignalId(),kind,duration,index:active.current?.index,when:Date.now()})
 }
 async function sendAction(body){
   const signals=signalQueue.current.slice();
   const result=await api(path,{...body,...(signals.length?{signals}:{})});
   signalQueue.current=signalQueue.current.filter(x=>!signals.includes(x));return result;
 }
 useEffect(()=>{const change=()=>{setOnline(navigator.onLine);if(!navigator.onLine)signal('offline')};
   window.addEventListener('online',change);window.addEventListener('offline',change);
   return()=>{window.removeEventListener('online',change);window.removeEventListener('offline',change)}
 },[policy.logging]);
 const [eligible,setEligible]=useState(null),[challenge,setChallenge]=useState(null);
 const [entryRetry,setEntryRetry]=useState(0),[entryFailed,setEntryFailed]=useState(false);
 const [confirming,setConfirming]=useState(false);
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
   if(policy.mode==='disabled'){screen.current='disabled';return true}
   try{
     const root=document.documentElement,request=root.requestFullscreen||root.webkitRequestFullscreen;
     if(fullscreenElement()!==root){
       if(!request)throw Error();
       await request.call(root);
       ownsFullscreen.current=true;
       await new Promise(resolve=>{requestAnimationFrame(()=>requestAnimationFrame(resolve))});
     }
     if(fullscreenElement()!==root)throw Error();
     screen.current='fullscreen';setCompat('');setMsg('');return true;
   }catch{
     if(policy.mode==='strict'){setMsg('This event requires full screen. Allow full screen or try a supported browser.');return false}
     screen.current='fallback';setCompat('Your browser will continue the quiz in this window.');return true
   }
 }
 const apply=r=>{if(!mounted.current)return;
   // Keep the last good view until a complete, timed question is available.
   const q=r.question;
   if(!r.nonce||!Number.isFinite(r.serverNow)||
      (r.status==='countdown'&&!Number.isFinite(r.begins))||
      (r.status==='active'&&(!Number.isFinite(r.expires)||!Number.isInteger(r.index)||
       typeof q?.text!=='string'||!q.text.trim()||!Array.isArray(q.options)||q.options.length<2||
       !q.options.every(o=>typeof o==='string'&&o.trim())))||
      !['countdown','active','completed','disqualified','abandoned'].includes(r.status)){
     throw Error('The quiz response was incomplete. Reconnect to check your progress.');
   }
   if(ackAttempt.current!==r.nonce){ackAttempt.current=r.nonce;let count=0;try{count=Number(sessionStorage.getItem(ackKey(r.nonce)))||0}catch{}setAcknowledged(Math.min(r.warnings||0,count))}
   clock.current=r.serverNow-performance.now();if(r.index!==active.current?.index||r.nonce!==active.current?.nonce)setOption(null);active.current=r;setState(r)};
 const pendingKey=(a)=>'no-incidents:'+user.uid+':'+id+':'+a.nonce;
 function pending(a){try{return JSON.parse(sessionStorage.getItem(pendingKey(a))||'[]')}catch{return []}}
 async function flush(a){
   const key=pendingKey(a);
   for(const incident of pending(a)){const response=await api(path,{action:'incident',nonce:a.nonce,...incident});apply(response);
     sessionStorage.setItem(key,JSON.stringify(pending(a).filter(i=>i.incident!==incident.incident)));if(response.status!=='active')break}
   if(!pending(a).length && warningPending.current){warningPending.current=false;setReporting(false)}
 }
 function handleActionError(err,duringRun=false){
   if(!mounted.current)return;
   if((hostTest||duringRun)&&[403,404,409].includes(err.status)){
     onIssue({status:err.status,message:err.message,title:e?.title});
   }else setMsg(err.message);
 }
 function enqueue(task){
   chain.current=chain.current.then(async()=>{if(!mounted.current)return;try{setMsg('');await task()}catch(err){handleActionError(err,true)}});
   return chain.current;
 }
 function sync(){
   if(inFlight.current)return;inFlight.current=true;
   return enqueue(async()=>{const a=active.current;if(a?.nonce){await flush(a);apply(await sendAction({action:'sync',nonce:a.nonce}))}}).finally(()=>{inFlight.current=false});
 }
 useEffect(()=>{mounted.current=true;let alive=true;
   if(user && !e?.archived){api(path).then(async r=>{if(!alive)return;setEntryFailed(false);if(r.event)setTestEvent(r.event);setEligible(r.eligible);setChallenge(r.challenge);setPrePolicy(r.policy||defaultSecurity);if(r.attempt){signal('resumed');active.current=r.attempt;await sync()}}).catch(err=>{if(alive){setEntryFailed(true);setMsg(err.message)}}).finally(()=>alive&&setLoaded(true))}else setLoaded(true);
   return()=>{mounted.current=false;alive=false;audio.current?.close().catch(()=>{})}},[id,user?.uid,entryRetry]);
 useEffect(()=>{if(!['active','countdown'].includes(state?.status))return;
  const timer=setInterval(()=>{const now=performance.now()+clock.current;setTick(n=>n+1);
   const remaining=(state.status==='countdown'?state.begins:state.expires)-now;
   if(state.status==='countdown'){const n=Math.ceil(remaining/1000);if(n!==beep.current&&n>=0){beep.current=n;sound(audio.current,n?480:880)}}
   if(remaining<=0&&navigator.onLine&&Date.now()>nextSync.current){nextSync.current=Date.now()+2500;sync()}
  },200);
  const online=()=>{nextSync.current=0;sync()};window.addEventListener('online',online);return()=>{clearInterval(timer);window.removeEventListener('online',online)}
 },[state?.index,state?.status,state?.nonce]);
 function reportIncident(kind,incident=quizSignalId(),duration=0){
     const a=active.current;
     if(!officialAttempt || !a?.question || a.status!=='active' || warningPending.current || a.warnings>acknowledged)return;
     warningPending.current=true;setReporting(true);
     const value={incident,kind,duration};
     let stored=false;
     try{sessionStorage.setItem(pendingKey(a),JSON.stringify([...pending(a).filter(x=>x.incident!==incident),value]));stored=true}catch{}
     enqueue(async()=>{
       if(stored)await flush(a);
       else apply(await api(path,{action:'incident',nonce:a.nonce,...value}));
     }).finally(()=>{if(!pending(a).length){warningPending.current=false;setReporting(false)}});
   }
 useEffect(()=>{
   if(blocker.state!=='blocked')return;
   blocker.reset();
   setMsg('Your quiz is still open. Continue with the current question.');
 },[blocker,officialAttempt]);
 const guard=useFairPlay({active:officialAttempt,nonce:state?.nonce,policy,screen:screen.current==='unknown'?state?.screen:screen.current,report:reportIncident,signal,enter:enterFullscreen,waiting:()=>warningPending.current||active.current?.warnings>acknowledged});
 const renderedQuestion=useRef('');
 const warned=officialAttempt&&state.warnings>acknowledged;
 const covered=officialAttempt&&(guard.interrupted||warned||reporting);
 useEffect(()=>{if(state?.status==='active'&&!covered){const key=state.nonce+':'+state.index;
   if(renderedQuestion.current!==key){renderedQuestion.current=key;signal('displayed',Math.max(0,e.seconds*1000-(state.expires-(performance.now()+clock.current))))}
   questionPanel.current?.querySelector('legend')?.focus({preventScroll:true});window.scrollTo(0,0)}},[state?.status,state?.index,covered]);
 function clipboard(ev){
   if(!officialAttempt||!policy.clipboard||covered)return;
   let kind=ev.type;
   if(kind==='keydown'){
     if(!(ev.ctrlKey||ev.metaKey)||ev.altKey||ev.repeat)return;
     kind={KeyC:'copy',KeyV:'paste',KeyX:'cut'}[ev.code];if(!kind)return
   }
   ev.preventDefault();
   if(['copy','cut','paste'].includes(kind))reportIncident(kind)
 }
 function prepare(){
   if(!rules||!navigator.onLine){setMsg('Accept the rules and connect to the internet before starting.');return false}
   ready();return enterFullscreen();
 }
 function ready(){
   setMsg('');
   try{
     const C=window.AudioContext||window.webkitAudioContext;
     if(C&&countdownSound()){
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
   if(e.mode!=='practice'&&screen.current==='fullscreen'&&!fullscreenElement()){setMsg('Return to full screen and verify again.');return}
   if(!captcha)ready();
   setBusy(true);
   try{apply(await api(path,{action:'start',delivery:true,retry,captcha,screen:screen.current,...(retry&&state?{previous:state.nonce}:{})}));setMsg('');setReview(null)}
   catch(error){
     if(retry||error.status!==409)handleActionError(error);
     else setMsg(error.message);
     if(!error.status||error.status>=500){setLoaded(false);setEntryRetry(n=>n+1)}
   }
   finally{setBusy(false)}
 }
 async function startTest(retry=false){
   if(busy||!online)return;
   if(e.mode!=='practice'){
     if(!retry&&!rules)return;
     ready();if(!await enterFullscreen())return;
   }
   await start(retry);
 }
 async function answer(){
   if(busy||option===null||covered||!online)return;
   const confirm=result=>{apply(result);if(result.answerReceipt==='expired')setMsg('Time expired before your answer was received. This question was recorded as unanswered.')};
   const shown=active.current,body={action:'answer',nonce:shown.nonce,index:shown.index,option};
   setBusy(true);
   await enqueue(async()=>{
     await flush(shown);
     try{confirm(await sendAction(body))}
     catch(error){
       if(error.status && error.status<500)throw error;
       setConfirming(true);
       try{confirm(await sendAction(body))}
       catch(error){
         if(hostTest&&error.status&&error.status<500)throw error;
         setMsg('Your answer could not be confirmed. Select Reconnect to attempt to check your progress.')
       }
       finally{setConfirming(false)}
     }
   });
   setBusy(false)
 }
 // The public directory can still have the question count from before a host edit.
 const questionCount=state?.count??testEvent?.count??e?.count;
 const now=performance.now()+clock.current;
 if((!hostTest&&loading&&!e)||authLoading||!loaded)return <p role="status">Loading competition…</p>;
 if(e?.archived)return <Navigate to="/competitions?view=history" replace/>;
 if(entryFailed)return <section className="page panel stack"><h1>Competition could not load</h1><Msg>{msg}</Msg><button onClick={()=>{setLoaded(false);setEntryRetry(n=>n+1)}}>Retry competition</button><Support/></section>;
 if(!state&&active.current?.nonce)return <section className="page panel stack"><h1>Checking your attempt</h1><p>Reconnect to see your saved progress.</p><Msg>{msg}</Msg><button onClick={sync}>Reconnect to attempt</button><Support/></section>;
 if(!e)return <section className="page"><h1>Competition unavailable</h1><Msg>{msg||dirError}</Msg><Link to="/competitions">Browse competitions</Link></section>;
 const retrySync=active.current?.nonce&&(!state||['countdown','active'].includes(state.status))&&msg!=='Your quiz is still open. Continue with the current question.'?<button onClick={sync}>Reconnect to attempt</button>:null;
 return <section className="page quiz-page">{(!state||!['active','countdown'].includes(state.status))&&<Link className="quiz-back" to={hostTest?"/admin":"/competitions"}>{hostTest?"Back to admin console":"Back to competitions"}</Link>}<p className="eyebrow">{hostTest?'Private admin test':e.mode==='practice'?'Practice arena':'Official competition'}</p><h1>{e.title}</h1><Msg>{msg}</Msg>{msg&&retrySync}{confirming&&<p role="status">Checking whether your answer was saved. Keep this page open.</p>}{!online&&<p role="status" className="notice">{['countdown','active'].includes(state?.status)?'Connection lost. Your timer continues. Keep this page open while you reconnect.':'You are offline. Reconnect to continue.'}</p>}
 {state?.status==='countdown'?<div className="panel countdown" aria-live="polite">
   {now<state.begins?<><h2>Get ready</h2><strong>{Math.ceil((state.begins-now)/1000)}</strong></>:
     !online?<h2>Waiting for your connection</h2>:
     msg?<h2>Reconnecting to your quiz</h2>:
     <><h2>Opening your first question</h2><p role="status">Keep this page open. Your question will appear automatically.</p></>}
 </div>:state?.status==='active'?<div className="panel stack quiz"><div className="actions spread"><strong>Question {state.index+1} of {questionCount}</strong><span className="time">{Math.max(0,Math.ceil((state.expires-now)/1000))} sec</span></div>
 {now>=state.expires&&<p role="status">Time is up. Checking your progress.</p>}
 <progress value={state.index} max={questionCount} aria-label="Quiz progress"/>
 {warned && <Warning number={state.warnings} limit={policy.threshold} message={msg} kind={state.lastIncident} onReturn={async()=>{if(await guard.resume() && (!policy.fullscreen || screen.current!=='fullscreen' || fullscreenElement() || await enterFullscreen())){warningPending.current=false;acknowledge(state.warnings)}}}/>}
 {state.warnings>0&&<p className="notice">Warnings used · {state.warnings}/{policy.threshold}</p>}
 {reporting&&!warned&&!guard.interrupted&&<p role="status">Checking your attempt. Keep this page open. The timer continues.</p>}
 {guard.interrupted&&!warned&&<div className="quiz-recovery stack" role="status"><h2>Resume your quiz</h2><p>Select Resume quiz to return to your question. The timer continues.</p><button autoFocus className="btn" onClick={guard.resume}>Resume quiz</button></div>}
 <div ref={questionPanel} className={officialAttempt?'official-questions stack':'stack'} hidden={covered} data-protected={officialAttempt&&policy.clipboard} onCopy={clipboard} onCut={clipboard} onPaste={clipboard} onContextMenu={clipboard} onDragStart={clipboard} onKeyDown={clipboard}>
 {officialAttempt&&policy.watermark&&<small className="quiz-watermark">Null Origin · {profile?.username||'Official competition'}</small>}
 <fieldset disabled={busy||now>=state.expires||covered}><legend tabIndex="-1">{state.question.text}</legend>{state.question.options.map((o,i)=><label className={'choice '+(i===option?'chosen':'')} key={i}><input type="radio" name="answer" checked={i===option} onChange={()=>setOption(i)}/><span>{o}</span></label>)}</fieldset>
 <button className="btn bottom" disabled={busy||!online||covered||option===null||now>=state.expires} onClick={answer}>{busy?'Saving…':state.index+1===questionCount?'Submit Quiz':'Next'}</button></div></div>:
 state?<div className="panel stack"><h2>{state.status==='completed'?'Quiz complete':state.status==='disqualified'?'Disqualified':'Attempt abandoned'}</h2>
 {state.status==='completed'?<><p className="score">{state.score} / {questionCount}</p><p>Total time · {duration(state.elapsed)}</p><p>{hostTest?'Test run complete.':e.mode==='practice'?'Your practice quiz is complete.':'Your submission is saved. Your score will appear in this competition’s rankings.'}</p>{!hostTest&&e.mode!=='practice'&&<Support/>}<button onClick={async()=>{try{const r=hostTest?await api(path,{action:'review',nonce:state.nonce}):await api(path+'/review');setReview(r.questions);setMsg('')}catch(err){setMsg(err.message)}}}>View answer review</button>{review?.map((q,i)=><div className="review" key={i}><strong>{i+1}. {q.text}</strong><p>Your answer · {q.options[q.chosenIndex]||'Not answered'}</p><p>Correct answer · {(q.accepted||[q.correctIndex]).map(i=>q.options[i]).join(' / ')}</p></div>)}</>:<>
   <p>{state.status==='disqualified'?'This competition is locked after repeated fair-play incidents.':'This attempt was not completed.'} This attempt is ineligible for rankings and certificates.</p>
   {state.status==='abandoned'&&<Support/>}
   {state.status==='disqualified'&&<p>If you think this is a mistake, reach out to us at <a className="arena-text-link" href="mailto:contact@nullorigin.live">contact@nullorigin.live</a>.</p>}
 </>}
 {state.replacementApproved&&directoryNow<e.closes&&<div className="stack"><p>A replacement attempt has been approved. Complete verification to begin.</p><QuizCheck challenge={challenge} disabled={!online||busy} onReady={async()=>{ready();return enterFullscreen()}} onVerified={token=>start(true,token)}/></div>}
 {hostTest?<button className="btn" onClick={()=>startTest(true)} disabled={busy||!online}>Run test again</button>:e.mode==='practice'?<button onClick={()=>start(true)} disabled={busy}>Practice again</button>:rankingPhase(e,directoryNow)==='final'?<Link className="btn" to={'/standings/'+id}>Final standings</Link>:<Link className="btn" to={'/leaderboard/'+id}>View live rankings</Link>}</div>:
 <div className="briefing panel stack"><h2>Before you start</h2>
 <div className="briefing-stats"><span><Layers aria-hidden="true"/>{questionCount} questions</span><span><Timer aria-hidden="true"/>{e.seconds}s per question</span></div>
 {e.mode==='paid'&&<p className="ticket-prize">Paid event{e.prizePool>0&&<strong>Prize pool {formatRupees(e.prizePool)}</strong>}</p>}
 <p>Select an answer and choose Next. On the last question, choose Submit Quiz. When a question times out, it is recorded as unanswered.</p>
 {!hostTest&&e.mode==='paid'&&<div className="stack"><p>{eligible===true?'Your registration is confirmed for this competition.':'Register for this paid event, then sign in with your registered email.'}</p>{eligible!==true && e.registrationUrl && <a className="arena-text-link" href={e.registrationUrl} target="_blank" rel="noopener noreferrer">Open event registration</a>}</div>}
 {e.mode!=='practice'&&<div className="stack">
   <section className="fair-play" aria-labelledby="fair-play-title">
     <ShieldAlert aria-hidden="true"/>
     <div>
       <h3 id="fair-play-title">Fair play</h3>
       <ul style={{margin:'.45rem 0 0',paddingInlineStart:'1.2rem',lineHeight:1.65,listStyleType:'disc'}}>
         <li>Work independently and keep questions private. {fairPlayRules}</li>
         <li>The timer keeps running during interruptions.</li>
         <li>Your attempt ends after <b>{policy.threshold} qualifying incidents</b>.</li>
         <li>If a technical issue affects your attempt, you can request a review.</li>
       </ul>
     </div>
   </section>
 <label className="choice"><input type="checkbox" checked={rules} onChange={ev=>setRules(ev.target.checked)}/>I agree to the competition rules.</label>
 {(compat||policy.mode==='strict')&&<small role="status">{compat||'Full screen is required for this event.'}</small>}</div>}
 {hostTest?<button className="btn" disabled={busy||!online||(e.mode!=='practice'&&!rules)} onClick={()=>startTest()}>Start test quiz</button>:directoryNow>=e.closes?<p>This quiz is over.</p>:
   directoryNow<e.opens?<p>Entry opens {date(e.opens)}.</p>:
   !profile?.fullName||!profile?.username||!profile?.phone?<Link className="btn" to={'/profile?required=1&next='+encodeURIComponent(path)}>Complete your profile</Link>:
   e.mode==='practice'?<button className="btn" onClick={()=>start()} disabled={busy}>Start Quiz</button>:
   e.mode==='paid'&&!eligible?<button className="btn" onClick={checkRegistration} disabled={busy}>Check registration</button>:
   <QuizCheck challenge={challenge} disabled={!online||!rules} onReady={prepare} onVerified={token=>start(false,token)}/>}
 </div>}</section>
}
