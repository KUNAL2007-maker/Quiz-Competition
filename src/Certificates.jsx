import React,{useEffect,useRef,useState} from 'react';
import {Link} from 'react-router-dom';
import {api,date} from './client';
import {useAccount,Msg} from './account';
import {CertificateArtwork,awardName,makeCertificatePdf} from './certificates/CertificateArtwork';
import {Award} from 'lucide-react';
import ArenaHeader from './ArenaHeader';
import {useEvents} from './events';
import {rankingPhase} from '../shared/results.js';
function HistoricalCard({cert}){
 return <article className="panel stack">
   <h2>{cert.eventTitle}</h2>
   <p>{awardName(cert.type)} · {cert.fullName}</p>
   {cert.type==='excellence' && cert.rankLabel && <p>{cert.rankLabel}</p>}
   <p>Competition ended {date(cert.eventEndedAt)}</p>
   <p>Certificate ID <code>{cert.id}</code></p>
   <Link className="arena-text-link" to={'/verify/'+encodeURIComponent(cert.id)}>Verify certificate</Link>
 </article>
}
function Card({cert}){const ref=useRef(null),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false);
 return <article className="panel stack"><h2>{cert.eventTitle}</h2><p>{awardName(cert.type)} · {date(cert.issuedAt)}</p><div className="certificate-frame"><CertificateArtwork cert={cert} ref={ref}/></div>
 <button className="btn" disabled={busy} onClick={async()=>{setBusy(true);try{const pdf=await makeCertificatePdf(ref.current,cert);pdf.save('Null-Origin-'+cert.id+'.pdf');setMsg('Your PDF is ready.')}catch{setMsg('Your PDF could not be prepared. Select Download certificate to try again.')}finally{setBusy(false)}}}>{busy?'Preparing PDF…':'Download certificate'}</button><Msg>{msg}</Msg></article>
}
export default function Certificates(){const {user,loading}=useAccount(),{events,now}=useEvents(),[list,setList]=useState(null),[err,setErr]=useState(''),[retry,setRetry]=useState(0);
 const published=events.filter(e=>!e.archived && rankingPhase(e,now)==='final').map(e=>e.id).sort().join(',');
 useEffect(()=>{let live=true;setList(null);setErr('');if(user)api('/certificates').then(data=>live&&setList({uid:user.uid,items:data.certificates,partial:data.partial})).catch(e=>live&&setErr(e.message));return()=>{live=false}},[user?.uid,retry,published]);
 return <section className="page arena-page"><ArenaHeader title="My certificates" icon={Award}>View the certificates you’ve earned.</ArenaHeader>{list?.uid===user?.uid&&list?.partial&&<div className="board-notice"><p>Some awards are still being confirmed. Check again for updates.</p><button onClick={()=>setRetry(x=>x+1)}>Check awards again</button></div>}{loading?'Loading account…':!user?<div className="panel stack"><p>Sign in to see certificates earned by your account.</p><Link className="btn" to="/login?next=/certification">Sign in</Link></div>:err?<div className="panel"><Msg>{err}</Msg><button onClick={()=>setRetry(x=>x+1)}>Retry</button></div>:list?.uid!==user.uid?'Loading certificates…':list.items.length?list.items.map(c=>c.archived?<HistoricalCard key={c.id} cert={c}/>:<Card key={c.id} cert={c}/>):list.partial?null:<div className="arena-empty"><span className="arena-icon"><Award aria-hidden="true"/></span><h2>No certificates yet</h2><p>Participation and winner certificates become available 12 hours after an official competition ends.</p><Link className="arena-text-link" to="/competitions">Browse competitions</Link></div>}</section>
}
