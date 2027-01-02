import React,{useState} from 'react';
import {defaultSecurity} from '../shared/security.js';
import {api,date} from './client';
const flags={tab:'Tab changes',fullscreen:'Full-screen exits',split:'Multi-window signals',clipboard:'Clipboard protection',shuffleQuestions:'Shuffle independent questions',shuffleOptions:'Shuffle independent options',watermark:'Question watermark',logging:'Security log'};
export function SecuritySettings({initial=defaultSecurity}){
  return <fieldset className="admin-form stack"><legend>Competition security settings</legend>
    <label>Full-screen mode<select name="modeSecurity" defaultValue={initial.mode}><option value="adaptive">Adaptive · allow normal mode</option><option value="strict">Strict · full screen required</option><option value="disabled">Disabled · normal mode</option></select></label>
    <div className="form-split"><label>Grace period (seconds)<input type="number" required min="1" max="30" name="grace" defaultValue={initial.grace}/></label><label>Violations before disqualification<input type="number" required min="2" max="5" name="threshold" defaultValue={initial.threshold}/></label></div>
    {Object.entries(flags).map(([key,label])=><label key={key} className="choice"><input type="checkbox" name={key} defaultChecked={initial[key]}/>{label}</label>)}
    <small>Turn off shuffling when a question or option depends on its position.</small>
  </fieldset>
}
export function readSecurity(fields){
  return {mode:fields.get('modeSecurity'),grace:Number(fields.get('grace')),threshold:Number(fields.get('threshold')),...Object.fromEntries(Object.keys(flags).map(key=>[key,fields.has(key)]))};
}
const filters={All:()=>true,Clean:r=>!r.warnings,Warned:r=>r.warnings>0,Disqualified:r=>r.status==='disqualified',Fallback:r=>['fallback','accessible'].includes(r.screen),Suspicious:r=>r.log.some(x=>['resize','shortcut'].includes(x.kind)),Interruptions:r=>r.log.some(x=>!x.qualifies),'Needs review':r=>(r.status==='disqualified'&&!r.reviews.length)||r.log.filter(x=>x.kind==='recovered').length>=3};
export function SecurityMonitor({id}){
  const [rows,setRows]=useState(null),[next,setNext]=useState(null),[filter,setFilter]=useState('All'),[busy,setBusy]=useState(false),[error,setError]=useState('');
  async function load(more=false){
    setBusy(true);setError('');
    try{const r=await api('/admin/events/'+id,{action:'monitor',after:more?next:null});setRows(old=>more?[...old,...r.rows]:r.rows);setNext(r.next)}
    catch(e){setError(e.message)}finally{setBusy(false)}
  }
  async function review(ev,attempt,name){
    ev.preventDefault();const f=new FormData(ev.currentTarget);if(f.get('decision')==='replacement'&&!window.confirm('Reset the attempt of '+name+' and approve one retake? Their current score will be removed from the leaderboard.'))return;setBusy(true);setError('');
    try{await api('/admin/events/'+id,{action:'review',attempt,decision:f.get('decision'),reason:f.get('reason')});await load()}
    catch(e){setError(e.message)}finally{setBusy(false)}
  }
  return <section className="admin-form stack"><h3>Attempt review</h3><button disabled={busy} onClick={()=>load()}>{rows?'Refresh attempts':'View attempts'}</button>{error&&<p role="alert">{error}</p>}
    {rows&&<><label>Show attempts<select value={filter} onChange={e=>setFilter(e.target.value)}>{Object.keys(filters).map(k=><option key={k}>{k}</option>)}</select></label>
      {!rows.some(filters[filter])&&<p>No matching attempts on the loaded pages.</p>}
      {rows.filter(filters[filter]).map(r=><details key={r.id}><summary>{r.name} · {r.username} · {r.status}</summary><p>{r.id} · {r.mode} · {r.screen} · {r.warnings} qualifying · {r.log.filter(x=>!x.qualifies).length} logged signals</p>
        {r.status==='disqualified'&&<p>Last qualifying activity: {r.reason}</p>}
        <ul>{r.log.map(x=><li key={x.id}>{date(x.at)} · {x.kind}{Number.isInteger(x.index)?' · Q'+(x.index+1):''} · {(x.duration/1000).toFixed(1)} s · {x.qualifies?'qualifying':'non-penalized'}</li>)}</ul>
        {r.reviews.map((v,i)=><p key={i}>{date(v.at)} · Manual review · {v.decision} · {v.reason}</p>)}
        <form className="stack" onSubmit={e=>review(e,r.id,r.name+' ('+r.username+')')}><label>Decision<select name="decision"><option value="note">Record a technical review</option>{<option value="replacement">Reset attempt — approve retake (technical issue)</option>}{r.status==='disqualified'&&<><option value="uphold">Uphold disqualification</option><option value="overturn">Overturn and apply original timer</option></>}</select></label><label>Reason<textarea required minLength={5} maxLength={500} name="reason"/></label><button disabled={busy}>Record decision</button></form>
      </details>)}{next&&<button disabled={busy} onClick={()=>load(true)}>Load more attempts</button>}</>}
    </section>
}
