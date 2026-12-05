import {SecuritySettings,SecurityMonitor,readSecurity} from './SecuritySettings';
import React, {useEffect, useRef, useState} from 'react';
import {Link} from 'react-router-dom';
import {useAccount} from './account';
import {api} from './client';
import {useEvents} from './events';
import {blankQuestion, readQuestions, readyQuestions} from './adminQuestions';
import './admin.css';

const makeRow = (q = blankQuestion()) => ({...q, key: crypto.randomUUID()});
const letter = i => String.fromCharCode(65 + i);

function Question({question, number, update, remove}) {
  const {text, options, correctIndex, key} = question;
  return <fieldset className="admin-question">
    <legend>Question {number}</legend>
    <label>Question text<textarea rows="2" maxLength="1200" value={text}
      onChange={e => update({text: e.target.value})}/></label>
    <div className="admin-options">{options.map((option, i) =>
      <label key={i}>Option {letter(i)}<input maxLength="300" value={option}
        onChange={e => update({options: options.map((value, j) => i === j ? e.target.value : value)})}/></label>
    )}</div>
    <div className="admin-question-footer">
      <label>Correct answer<select value={correctIndex ?? ''}
        onChange={e => update({correctIndex: e.target.value === '' ? null : Number(e.target.value)})}>
        <option value="">Choose an option</option>
        {options.map((_, i) => <option key={i} value={i}>Option {letter(i)}</option>)}
      </select></label>
      <button type="button" aria-label={'Remove question ' + number} onClick={() => remove(key)}>Remove question</button>
    </div>
  </fieldset>;
}

function ManageCompetition({id, onSaved, onDeleted, onCopy}) {
  const [record,setRecord]=useState(null), [rows,setRows]=useState([]), [error,setError]=useState(''), [busy,setBusy]=useState(false);
  const [reload,setReload]=useState(0), [confirm,setConfirm]=useState(''), [message,setMessage]=useState('');
  const [fastResults,setFastResults]=useState(null),[gradingQuestion,setGradingQuestion]=useState(0);
  async function reviewTiming(){
    setBusy(true);setError('');
    try{
      const {rows}=await api('/board/'+id);
      setFastResults(rows.filter(r=>r.score>=5 && r.elapsed<500*r.score));
    }catch(error){setError(error.message)}
    finally{setBusy(false)}
  }
  useEffect(()=>{
    let active=true;setRecord(null);setError('');setConfirm('');setGradingQuestion(0);
    api('/admin/events/'+id).then(r=>{if(active){setRecord(r);setRows(r.questions.map(makeRow));}})
      .catch(e=>active&&setError(e.message));
    return ()=>{active=false};
  },[id,reload]);
  const localDate=ms=>{const d=new Date(ms);return new Date(ms-d.getTimezoneOffset()*60000).toISOString().slice(0,16)};
  async function save(action,fields){
    if(busy)return;setBusy(true);setError('');setMessage('');
    try{
      const body={action,revision:record.revision};
      if(action==='adminOpen')body.enabled=fields;
      if(action==='extend')body.closes=new Date(fields.get('closes')).getTime();
      if(action==='grading')Object.assign(body,{question:gradingQuestion,accepted:fields.getAll('accepted').map(Number),reason:fields.get('reason')});
      if(action==='registration')Object.assign(body,{emails:fields.get('emails').split(/[\s,;]+/).filter(Boolean),prizePool:fields.get('prizePool'),registrationUrl:fields.get('registrationUrl')});
      if(action==='restoreEmails')body.emails=fields.get('emails').split(/[\s,;]+/).filter(Boolean);
      if(action==='edit')Object.assign(body,{title:fields.get('title'),description:fields.get('description'),
        opens:new Date(fields.get('opens')).getTime(),closes:new Date(fields.get('closes')).getTime(),
        security:readSecurity(fields),seconds:Number(fields.get('seconds')),questions:readyQuestions(rows)});
      const r=await api('/admin/events/'+id,body);
      if(action==='adminOpen'){
        setRecord(old=>({...old,adminOpen:r.adminOpen,revision:r.revision}));
        setMessage(r.adminOpen?'Admin testing enabled.':'Admin testing disabled.');return;
      }
      if(r.deleted){onDeleted(id);return;}
      onSaved(r.event);setMessage(action==='stop'?'Entry stopped. Current participants can finish.':'Changes saved.');
      setReload(x=>x+1);
    }catch(e){setError(e.message)}finally{setBusy(false);setConfirm('')}
  }
  const locked=record&&(record.locked||record.stopped||Date.now()>=record.event.closes);
  return <div className="stack">{message&&<p role="status">{message}</p>}{error&&<p role="alert" className="notice">{error}</p>}
    {!record?(error?<button type="button" onClick={()=>setReload(x=>x+1)}>Retry</button>:<p role="status">Loading questions…</p>):<>
      <h3>{record.event.title}</h3>
      {!record.event.archived&&<section className="admin-form stack">
        <label className="choice"><input type="checkbox" disabled={busy} checked={!!record.adminOpen} onChange={e=>save('adminOpen',e.target.checked)}/>Admin Open</label>
        <small>Run private tests before, during, or after this competition.</small>
        {record.adminOpen&&<Link className="btn" to={'/quiz/'+id+'?hostTest=1'}>Open test quiz</Link>}
      </section>}
      {!record.event.archived&&<SecurityMonitor id={id}/>}
      {!record.event.archived&&record.event.mode!=='practice'&&Date.now()>=record.event.closes&&Date.now()<record.event.closes+12*3600000&&<form className="admin-form stack" onSubmit={ev=>{ev.preventDefault();save('grading',new FormData(ev.currentTarget))}}>
        <h3>Correct an answer key</h3><p>The accepted answers apply to every completed attempt in this competition.</p>
        <label>Question<select value={gradingQuestion} onChange={ev=>setGradingQuestion(Number(ev.target.value))}>{rows.map((q,i)=><option key={i} value={i}>{i+1}. {q.text}</option>)}</select></label>
        <fieldset key={gradingQuestion}><legend>Accepted answers</legend>{rows[gradingQuestion]?.options.map((v,i)=><label className="choice" key={i}><input type="checkbox" name="accepted" value={i} defaultChecked={(record.grading?.[gradingQuestion]||[rows[gradingQuestion].correctIndex]).includes(i)}/>{v}</label>)}</fieldset>
        <label>Reason<textarea required minLength={5} maxLength={500} name="reason"/></label><button disabled={busy}>Apply correction to all results</button>
      </form>}
      {record.locked&&!record.event.archived&&!record.stopped&&Date.now()<record.event.closes&&<form className="admin-form stack" onSubmit={ev=>{ev.preventDefault();save('extend',new FormData(ev.currentTarget))}}>
        <h3>Extend entry</h3><label>New closing time<input type="datetime-local" name="closes" required min={localDate(record.event.closes)} /></label>
        <p>Students already taking the quiz keep their original question timers.</p><button disabled={busy}>Extend entry window</button>
      </form>}
      {record.registration && <section className="admin-form stack" aria-label="Paid registrations">
        <h3>Paid registrations ({record.registration.emails.length+record.registration.legacyCount})</h3>
        {record.registration.emails.length>0?<ul className="paid-roster">{record.registration.emails.map(email=><li key={email}>{email}</li>)}</ul>:!record.registration.legacyCount&&<p>No registrations yet.</p>}
        {record.registration.legacyCount>0&&<form className="stack" onSubmit={e=>{e.preventDefault();save('restoreEmails',new FormData(e.currentTarget))}}>
          <p>{record.registration.legacyCount} earlier {record.registration.legacyCount===1?'registration was':'registrations were'} saved without a readable email. Paste the original list to display matching addresses.</p>
          <label>Original email list<textarea rows={2} name="emails" required/></label>
          <button disabled={busy}>Match earlier registrations</button>
        </form>}
      </section>}
      {record.locked&&!record.event.archived&&record.event.mode!=='practice'&&<section className="stack">
        <button type="button" disabled={busy} onClick={reviewTiming}>Review unusually fast results</button>
        {fastResults && <div role="status">
          <p>Review only. These finishers scored at least five points in under half a second per point on average. Timing alone cannot establish cheating.</p>
          {fastResults.length?<ul>{fastResults.map((r,i)=><li key={i}>{r.username} · {r.score} points · {(r.elapsed/1000).toFixed(2)} seconds</li>)}</ul>:<p>No matching results.</p>}
        </div>}
      </section>}
      <form onSubmit={e=>{e.preventDefault();save('edit',new FormData(e.currentTarget))}}>
        <fieldset className="admin-form stack" disabled={busy || locked}>
          {!locked&&<><label>Competition title<input name="title" defaultValue={record.event.title} required maxLength={120}/></label>
          <label>Description<textarea name="description" defaultValue={record.event.description} maxLength={1500}/></label>
          <div className="form-split"><label>Entry opens<input name="opens" type="datetime-local" defaultValue={localDate(record.event.opens)} required/></label>
          <label>Last entry<input name="closes" type="datetime-local" defaultValue={localDate(record.event.closes)} required/></label></div>
          <label>Seconds per question<input name="seconds" type="number" min="5" max="300" defaultValue={record.event.seconds} required/></label></>}
          {locked?rows.map((q,i)=><details key={q.key} className="admin-read"><summary>{i+1}. {q.text}</summary>
            <ol type="A">{q.options.map((o,j)=><li key={j}>{o}{j===q.correctIndex&&<strong> · Correct answer</strong>}</li>)}</ol></details>):
            rows.map((q,i)=><Question key={q.key} number={i+1} question={q} update={patch=>setRows(v=>v.map(a=>a.key===q.key?{...a,...patch}:a))}
              remove={key=>setRows(v=>v.filter(a=>a.key!==key))}/>)}
          {record.security&&<SecuritySettings initial={record.security}/>}
          {!locked&&<div className="actions"><button type="button" disabled={rows.length>=100} onClick={()=>setRows(v=>[...v,makeRow()])}>Add question</button><button className="btn">Save changes</button></div>}
        </fieldset>
      </form>
      {locked&&<p>{record.event.archived?'Historical question bank.':'Questions are read-only after the first attempt or the close of entry.'}</p>}
      {record.event.mode==='paid'&&!record.stopped&&Date.now()<record.event.closes &&
        <form className="admin-form stack" onSubmit={e=>{e.preventDefault();save('registration',new FormData(e.currentTarget))}}>
          <h3>Paid registration</h3>
          <label>Prize pool in ₹ (optional)<input type="number" min="0.01" max="999999999.99" step="0.01" name="prizePool" defaultValue={record.event.prizePool??''} placeholder="e.g. 5000"/></label>
          <label>Registration link<input type="url" name="registrationUrl" defaultValue={record.event.registrationUrl||''} placeholder="https://" /></label>
          <label>Add registered emails<textarea name="emails" rows={3} placeholder="One email per line"/></label>
          <button className="btn" disabled={busy}>Save registration changes</button>
        </form>}
      <button type="button" disabled={busy} onClick={()=>onCopy(rows)}>Copy questions to new competition</button>
      {!record.event.archived&&<div className="actions">{!confirm?<>{record.event.closes>Date.now()&&<button disabled={busy} onClick={()=>setConfirm('stop')}>Stop entry</button>}
        <button disabled={busy} onClick={()=>setConfirm('delete')}>Delete competition</button></>:<>
        <p>{confirm==='stop'?'Close entry now? Students already taking the quiz can finish.':record.event.mode==='practice'?'Remove this practice quiz from the directory?':'Delete this competition? Deleting it before the 12-hour certificate release cancels all awards. Deleting it at or after release preserves eligible certificates and their verification links.'}</p>
        <button disabled={busy} onClick={()=>save(confirm)}>{confirm==='stop'?'Confirm stop':'Confirm deletion'}</button>
        <button disabled={busy} onClick={()=>setConfirm('')}>Cancel</button></>}</div>}
    </>}</div>;
}

export default function Admin() {
  const {admin, user, loading} = useAccount();
  const {events,onPublished,onRemoved} = useEvents();
  const [managed,setManaged]=useState(''),[deleted,setDeleted]=useState('');
  const [mode, setMode] = useState('open');
  const [source, setSource] = useState('manual');
  const [rows, setRows] = useState(() => [makeRow()]);
  const [json, setJson] = useState('');
  const [emails, setEmails] = useState('');
  const [error, setError] = useState('');
  const [published, setPublished] = useState(null);
  const [busy, setBusy] = useState('');
  const pending = useRef(false);
  const submission = useRef(null);

  if (loading) return <p>Checking access.</p>;
  if (!admin) return <section className="page"><h1>Admin console</h1><p>Administrator sign-in required.</p>{!user && <Link to="/login">Sign in</Link>}</section>;

  function switchSource(next) {
    if (source === next) return;
    try {
      if (next === 'manual') setRows((json.trim() ? readQuestions(json) : []).map(q => makeRow(q)));
      else setJson(JSON.stringify(rows.map(({text, options, correctIndex}) => ({text, options, correctIndex})), null, 2));
      setError('');
      setSource(next);
    } catch (err) { setError(err.message); }
  }

  async function readFile(input, kind) {
    const file = input.files[0];
    if (!file || pending.current) return;
    const isQuiz = kind === 'questions';
    const setDraft = isQuiz ? setJson : setEmails;
    pending.current = true;
    setBusy('Reading file…');
    setError('');
    setDraft('');
    try {
      if (file.size > (isQuiz ? 450000 : 250000)) throw Error(isQuiz ? 'Choose a question file up to 450 KB.' : 'Choose an email list up to 250 KB.');
      const contents = await file.text();
      setDraft(contents);
      if (isQuiz) readQuestions(contents);
    } catch (err) { setError(err.message); }
    finally { input.value = ''; pending.current = false; setBusy(''); }
  }

  async function publish(e) {
    e.preventDefault();
    if (pending.current) return;
    const form = e.currentTarget;
    const fields = new FormData(form);
    pending.current = true;
    setBusy('Publishing…');
    setError('');
    setPublished(null);
    try {
      const questions = readyQuestions(source === 'manual' ? rows : readQuestions(json));
      const opens = new Date(fields.get('opens')).getTime();
      const closes = new Date(fields.get('closes')).getTime();
      if (!(opens < closes)) throw Error('Last entry must be later than the opening time.');
      const body = {title: fields.get('title'), description: fields.get('description'), opens, closes, mode,
        adminOpen:fields.has('adminOpen'), security:readSecurity(fields), seconds: Number(fields.get('seconds')), questions, ...(mode==='paid'?{prizePool:fields.get('prizePool'),registrationUrl:fields.get('registrationUrl')} : {}), emails: mode === 'paid' ? emails.split(/[\s,;]+/).filter(Boolean) : []};
      const snapshot = JSON.stringify(body);
      if (submission.current?.snapshot !== snapshot) submission.current = {snapshot, requestId: crypto.randomUUID()};
      const {event} = await api('/admin/events', {...body, requestId: submission.current.requestId});
      onPublished(event);
      setPublished(event);
      submission.current = null;
      form.reset();
      setRows([makeRow()]); setJson(''); setSource('manual'); setEmails(''); setMode('open');
      window.scrollTo({top: 0, behavior: 'instant'});
    } catch (err) { setError(err.message); }
    finally { pending.current = false; setBusy(''); }
  }

  return <section className="page narrow admin-page">
    <p className="eyebrow">Tournament operations</p><h1>Admin console</h1>
    <section className="panel stack"><h2>Manage competitions</h2>
      <label>Published competition<select value={managed} onChange={e=>{setManaged(e.target.value);setDeleted('')}}><option value="">Choose a competition</option>
        {events.map(e=><option key={e.id} value={e.id}>{e.title}</option>)}</select></label>
      {deleted&&<p role="status">{deleted}</p>}
      {managed&&<ManageCompetition key={managed} id={managed} onSaved={onPublished} onCopy={items=>{setRows(items.map(({text,options,correctIndex})=>makeRow({text,options:[...options],correctIndex})));setSource('manual');setError('');document.getElementById('competition-create').scrollIntoView();}} onDeleted={id=>{onRemoved(id);setManaged('');setDeleted('Competition removed from the directory.')}}/>}
    </section>
    {published && <div className="panel stack" role="status"><h2>{published.title} published</h2>
      <p>{published.count} {published.count === 1 ? 'question' : 'questions'} · {published.seconds} seconds each</p>
      <Link to={'/quiz/' + published.id}>View competition</Link></div>}
    <form id="competition-create" onSubmit={publish}><fieldset className="admin-form stack" disabled={!!busy}>
      <section className="panel stack"><h2>Competition details</h2>
        <label>Competition title<input required name="title" maxLength="120"/></label>
        <label>Description<textarea name="description" maxLength="1500"/></label>
        <label>Entry type<select value={mode} onChange={e => setMode(e.target.value)}>
          <option value="open">Open competition</option><option value="paid">Paid · invitation list</option><option value="practice">Practice · unlimited retakes</option>
        </select></label>
        {mode === 'paid' && <><label>Prize pool in ₹ (optional)<input type="number" min="0.01" max="999999999.99" step="0.01" name="prizePool" placeholder="e.g. 5000"/></label><label>Registration link<input name="registrationUrl" type="url" placeholder="https://" required/></label><label>Paid entry list (CSV or TXT)<input type="file" accept=".csv,.txt" onChange={e => readFile(e.currentTarget, 'emails')}/></label>
          <label>Allowed emails<textarea value={emails} rows="4" onChange={e => setEmails(e.target.value)} placeholder="One per line, or comma-separated"/></label></>}
        <div className="form-split"><label>Entry opens<input type="datetime-local" name="opens" required/></label>
          <label>Last entry<input type="datetime-local" name="closes" required/></label></div>
        <small>Times use your current time zone ({Intl.DateTimeFormat().resolvedOptions().timeZone}).</small>
        <label>Seconds per question<input type="number" name="seconds" min="5" max="300" defaultValue="30" required/></label>
      </section>
      <label className="choice"><input type="checkbox" name="adminOpen"/>Admin Open · Allow private host test runs</label>
      <SecuritySettings/>
      <section className="panel stack"><h2>Questions</h2>
        <div className="actions" role="group" aria-label="Question entry method">
          <button type="button" aria-pressed={source === 'manual'} onClick={() => switchSource('manual')}>Manual entry</button>
          <button type="button" aria-pressed={source === 'json'} onClick={() => switchSource('json')}>JSON import</button>
        </div>
        {source === 'manual' ? <>
          {rows.map((q, i) => <Question key={q.key} number={i + 1} question={q}
            update={patch => setRows(current => current.map(row => row.key === q.key ? {...row, ...patch} : row))}
            remove={key => setRows(current => current.filter(row => row.key !== key))}/>)}
          <div className="actions spread"><button type="button" disabled={rows.length >= 100} onClick={() => setRows(current => [...current, makeRow()])}>Add question</button>
            <small>{rows.length} / 100 questions</small></div>
        </> : <>
          <label>Question file (JSON)<input type="file" accept=".json,application/json" onChange={e => readFile(e.currentTarget, 'questions')}/></label>
          <label>Question list<textarea rows="9" value={json} spellCheck={false} onChange={e => setJson(e.target.value)}/></label>
          <small>Upload or paste an array with text, options and correctIndex for each question. Use 0 for option A. Switch to manual entry to review or edit your import.</small>
        </>}
        <p>Check the schedule and correct answers before publishing. You can edit questions until the first participant starts or entry closes.</p>
        {error && <p className="notice" role="alert">{error}</p>}
        <button type="submit" className="btn">{busy || 'Publish competition'}</button>
      </section>
    </fieldset></form>
  </section>;
}
