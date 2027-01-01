import React,{useEffect,useRef,useState} from 'react';

let loading;
function loadTurnstile(){
  if(window.turnstile)return Promise.resolve(window.turnstile);
  if(!loading)loading=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    const fail=()=>{
      clearTimeout(timeout);
      script.onload=script.onerror=null;
      script.remove();
      loading=null;
      reject(new Error('Verification could not load.'));
    };
    const timeout=setTimeout(fail,15000);
    script.onerror=fail;
    script.onload=()=>{
      if(!window.turnstile)return fail();
      clearTimeout(timeout);
      resolve(window.turnstile);
    };
    document.head.appendChild(script);
  });
  return loading;
}

export default function QuizCheck({challenge,onReady,onVerified,disabled}){
  const container=useRef(null),preparing=useRef(false);
  const [running,setRunning]=useState(false);
  const [message,setMessage]=useState('');
  useEffect(()=>{
    if(!running)return;
    let widget,active=true,submitted=false;
    const fail=()=>{
      if(active && !submitted){setMessage('Verification was interrupted. Select Verify and start to try again.');setRunning(false)}
      return true;
    };
    loadTurnstile().then(turnstile=>{
      if(!active)return;
      widget=turnstile.render(container.current,{
        ...challenge,theme:'dark',size:container.current.clientWidth<300?'compact':'flexible',
        retry:'never','response-field':false,
        'error-callback':fail,'expired-callback':fail,'timeout-callback':fail,
        callback:async token=>{
          if(!active || submitted)return;
          submitted=true;
          setMessage('Confirming verification…');
          try{await onVerified(token)}
          finally{if(active){setRunning(false);setMessage('')}}
        }
      });
    }).catch(fail);
    return ()=>{active=false;if(widget!=null)window.turnstile.remove(widget)};
  },[running,challenge]);
  if(!challenge)return <div className="stack"><p role="status">Verification is unavailable. Reload the competition to try again.</p><button onClick={()=>location.reload()}>Reload competition</button></div>;
  return <div className="stack" aria-label="Quiz verification">
    {!running&&<p>The countdown starts automatically after verification.</p>}
    {running&&!message&&<p role="status">Waiting for verification. Complete the check when it appears.</p>}
    {message&&<p role="status">{message}</p>}
    {running?<div ref={container}/>:<button className="btn" disabled={disabled} onClick={async()=>{if(preparing.current)return;preparing.current=true;try{if(await onReady()){setMessage('');setRunning(true)}}finally{preparing.current=false}}}>Verify and start</button>}
  </div>;
}
