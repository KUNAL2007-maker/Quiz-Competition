import React, {useEffect,useState} from 'react';
import {Link,useParams} from 'react-router-dom';
import {ArrowUpRight,Award,BadgeCheck,FileQuestion,RefreshCw,ShieldCheck} from 'lucide-react';
import {api,duration} from './client';
import Tagline from './branding/Tagline';
import './verify.css';

const formatDay = value => new Intl.DateTimeFormat('en-IN',{
  day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Kolkata'
}).format(value);

function Record({record,id}){
  const title=record.type==='excellence'?'Certificate of Excellence':'Certificate of Participation';
  const details=[
    ['Competition',record.eventTitle],['Issued by','Team Null Origin'],
    ['Competition ended',record.eventEndedAt && formatDay(record.eventEndedAt)],
    ['Issued on',record.issuedAt && formatDay(record.issuedAt)],
    ['Placement',record.type==='excellence' ? record.rankLabel || (Number.isInteger(record.rank)?'#'+record.rank:null) : null],
    ['Score',Number.isInteger(record.score)?record.score+' / '+record.maxScore:null],
    ['Completion time',Number.isFinite(record.elapsed)?duration(record.elapsed):null],
  ].filter(([,value])=>value!=null);
  return <article className="credential-card">
    <div className="credential-band"><span className="credential-wordmark">NULL ORIGIN <Tagline/></span>
      <span className="credential-status"><ShieldCheck size={16} aria-hidden="true"/>Verified</span></div>
    <div className="credential-award"><span className="credential-medal"><Award aria-hidden="true"/></span>
      <div><h2>{title}</h2><p>{record.holder?'Awarded to':'Leaderboard username'}</p>
      <strong>{record.holder||record.username}</strong></div></div>
    <dl className="credential-facts">{details.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      <div className="credential-id"><dt>Certificate ID</dt><dd><code>{record.id||id}</code></dd></div></dl>
    <div className="credential-foot"><p><BadgeCheck aria-hidden="true" size={18}/>Matched to the issuer’s award record.</p>
      {record.eventId&&<Link to="/competitions?view=history">Competition history <ArrowUpRight size={16} aria-hidden="true"/></Link>}</div>
  </article>;
}

function Lookup({id}){
  const [state,set]=useState({kind:'loading'}),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let active=true;
    set({kind:'loading'});
    api('/verify/'+encodeURIComponent(id)).then(record=>{
      if(active)set(record.valid===true?{kind:'verified',record}:{kind:'unavailable'});
    }).catch(err=>{if(active)set({kind:err.status===404?'missing':'unavailable'});});
    return ()=>{active=false};
  },[id,attempt]);
  return <section className="page verify-page"><header><h1>Certificate verification</h1><p>Check the details on your certificate against the Null Origin record.</p></header>
    <div aria-live="polite" aria-busy={state.kind==='loading'}>
      {state.kind==='verified'?<Record record={state.record} id={id}/>:<section className="credential-card credential-message">
        <FileQuestion aria-hidden="true"/><h2>{state.kind==='loading'?'Checking certificate…':state.kind==='missing'?'Certificate not found':'Verification temporarily unavailable'}</h2>
        {state.kind==='missing'&&<><p>No issued record matches this ID. Scan the original QR code again or contact the issuer.</p><code>{id}</code><a href="mailto:contact@nullorigin.live">Contact Null Origin</a></>}
        {state.kind==='unavailable'&&<><p>We couldn’t check the issuer’s record. Try again to confirm this certificate.</p><button onClick={()=>setAttempt(x=>x+1)}><RefreshCw size={15}/> Retry verification</button></>}
      </section>}
    </div></section>;
}
export default function Verify(){const {id}=useParams();return <Lookup key={id} id={id}/>}
