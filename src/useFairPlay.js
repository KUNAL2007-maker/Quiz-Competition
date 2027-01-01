import {useEffect,useRef,useState} from 'react';
import {fullscreenElement,fullQuizWindow,screenshotShortcut,quizSignalId} from './quizSignals.js';

export function useFairPlay({active,nonce,policy,screen,report,signal,enter,waiting}){
  const [interrupted,setInterrupted]=useState(false);
  const episode=useRef(null),callbacks=useRef(null),timer=useRef(null);
  callbacks.current={report,signal,enter,waiting};
  useEffect(()=>{
    if(!active){episode.current=null;setInterrupted(false);return}
    const key='quiz-interruption:'+nonce;
    const persist=()=>{try{sessionStorage.setItem(key,JSON.stringify(episode.current))}catch{}};
    function qualify(){
      const ep=episode.current;if(!ep||ep.sent)return;
      const duration=Date.now()-ep.at;
      if(duration>=policy.grace*1000){ep.sent=true;persist();callbacks.current.report(ep.kind,ep.id,duration)}
    }
    function begin(kind){
      if(callbacks.current.waiting()||episode.current)return;
      episode.current={kind,id:quizSignalId(),at:Date.now(),sent:false};persist();
      setInterrupted(true);timer.current=setTimeout(qualify,policy.grace*1000+10);
    }
    const visibility=()=>{
      if(document.hidden){if(policy.tab)begin('hidden');return}
      const ep=episode.current;if(!ep)return;
      qualify();
      if(ep.kind==='hidden'&&!ep.sent&&(screen!=='fullscreen'||fullscreenElement())){
        callbacks.current.signal('recovered',Date.now()-ep.at);episode.current=null;clearTimeout(timer.current);
        persist();setInterrupted(false);
      }
    };
    const full=()=>{if(policy.fullscreen&&screen==='fullscreen'&&!fullscreenElement())begin('fullscreen')};
    const hide=()=>{callbacks.current.signal('interruption')};
    let split=false;
    const size=()=>{if(!policy.split||!fullscreenElement())return;const small=!fullQuizWindow();
      if(small&&!split)callbacks.current.signal('resize');split=small};
    const shortcut=e=>{if(screenshotShortcut(e))callbacks.current.signal('shortcut')};
    try{const saved=JSON.parse(sessionStorage.getItem(key));if(saved?.id&&['hidden','fullscreen'].includes(saved.kind)&&Number.isFinite(saved.at)){
      episode.current=saved;setInterrupted(true);qualify();if(!saved.sent)timer.current=setTimeout(qualify,Math.max(0,policy.grace*1000-Date.now()+saved.at)+10)
    }}catch{}
    if(document.hidden)visibility();
    if(!episode.current&&screen==='fullscreen'&&policy.fullscreen&&!fullscreenElement()){
      episode.current={id:quizSignalId(),kind:'restore',at:Date.now(),sent:true};setInterrupted(true)
    }
    document.addEventListener('visibilitychange',visibility);
    for(const name of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(name,full);
    window.addEventListener('pagehide',hide);window.addEventListener('pageshow',visibility);
    window.addEventListener('resize',size);document.addEventListener('keyup',shortcut,true);document.addEventListener('keydown',shortcut,true);
    return ()=>{clearTimeout(timer.current);document.removeEventListener('visibilitychange',visibility);
      for(const name of ['fullscreenchange','webkitfullscreenchange'])document.removeEventListener(name,full);
      window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',visibility);
      window.removeEventListener('resize',size);document.removeEventListener('keyup',shortcut,true);document.removeEventListener('keydown',shortcut,true)};
  },[active,nonce,policy.grace,policy.fullscreen,policy.tab,policy.split,screen]);
  async function resume(){
    const ep=episode.current;if(!ep)return true;
    if(document.hidden)return false;
    const elapsed=Date.now()-ep.at;
    clearTimeout(timer.current);
    if(screen==='fullscreen'&&!fullscreenElement()&&!await callbacks.current.enter()){
      if(!ep.sent)timer.current=setTimeout(()=>{if(!ep.sent){ep.sent=true;callbacks.current.report(ep.kind,ep.id,Date.now()-ep.at)}},Math.max(1,policy.grace*1000-Date.now()+ep.at));return false
    }
    if(!ep.sent&&elapsed>=policy.grace*1000){ep.sent=true;callbacks.current.report(ep.kind,ep.id,elapsed)}
    else if(!ep.sent)callbacks.current.signal('recovered',elapsed);
    if(ep.sent)callbacks.current.signal('returned',elapsed);
    clearTimeout(timer.current);episode.current=null;
    try{sessionStorage.removeItem('quiz-interruption:'+nonce)}catch{}
    setInterrupted(false);return true;
  }
  return {interrupted,resume};
}
