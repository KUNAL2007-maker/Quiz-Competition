import React,{createContext,useCallback,useContext,useEffect,useRef,useState} from 'react';
import {Link,Navigate,useLocation,useNavigate,useParams,useSearchParams} from 'react-router-dom';
import {api,date,duration} from './client';
import {useAccount,Msg} from './account';
import {ArrowRight, ChevronDown, CalendarDays, Clock3, Flag, Layers, Medal, Timer, Trophy} from 'lucide-react';
import {formatRupees} from '../shared/money.js';
import ArenaHeader from './ArenaHeader';
import {directoryEvents,eventPhase,visibleRankings,nextBoundary} from './eventVisibility.js';
import {rankingPhase,resultsReleaseAt} from '../shared/results.js';
const Events=createContext(null);
export const useEvents=()=>useContext(Events);
export function EventsProvider({children}){
 const {user}=useAccount(),{pathname}=useLocation();
 const needsEvents=!!user || /^\/(leaderboard|standings)(\/|$)/.test(pathname);
 const [state,set]=useState({events:[],loading:true,error:''});
 const recentlyPublished=useRef(new Map());
 const serverOffset=useRef(0);
 const sorted=events=>events.sort((a,b)=>b.opens-a.opens);
 const onPublished=event=>{
   recentlyPublished.current.set(event.id,event);
   set(s=>({...s,events:sorted([event,...s.events.filter(e=>e.id!==event.id)]),loading:false}));
 };
 const onRemoved=id=>{recentlyPublished.current.delete(id);set(s=>({...s,events:s.events.filter(e=>e.id!==id)}))};
 const refresh=useCallback(async()=>{try{
   const r=await api('/events');
   if(Number.isFinite(r.serverNow))serverOffset.current=r.serverNow-Date.now();
   for(const event of r.events)recentlyPublished.current.delete(event.id);
   set({events:sorted([...r.events,...recentlyPublished.current.values()]),error:'',loading:false});
 }catch(e){set(s=>({...s,error:e.message,loading:false}))}},[]);
 useEffect(()=>{if(!needsEvents)return;refresh();const tick=()=>{if(document.visibilityState==='visible')refresh()};const id=setInterval(tick,60000);return()=>clearInterval(id)},[refresh,needsEvents]);
 const [,setClock]=useState(0);
 const now=Date.now()+serverOffset.current, boundary=nextBoundary(state.events,now);
 useEffect(()=>{
   const update=()=>setClock(n=>n+1);
   const onVisible=()=>{if(!document.hidden)update()};
   const timer=Number.isFinite(boundary)?setTimeout(update,Math.max(0,Math.min(2147483647,boundary-Date.now()-serverOffset.current))):null;
   document.addEventListener('visibilitychange',onVisible);
   window.addEventListener('pageshow',update);
   return ()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',onVisible);window.removeEventListener('pageshow',update)};
 },[boundary,now]);
 return <Events.Provider value={{...state,now,refresh,onPublished,onRemoved}}>{children}</Events.Provider>
}
const statusLabel = {open:'Open now', upcoming:'Upcoming', closed:'Ended'};
const entryLabel = {open:'Open entry', paid:'Paid event', practice:'Practice'};

function EventCard({event, status, now}) {
  const live = status === 'open';
  const provisional = rankingPhase(event,now)==='provisional';
  return <article className={'arena-ticket ' + (live ? 'ticket-live' : '')}>
    <div className="ticket-meta"><span className={'event-phase phase-' + status}>{statusLabel[status]}</span>{(event.mode==='paid'||status !== 'closed') && <span className={event.mode==='paid'?'ticket-paid':undefined}>{entryLabel[event.mode]}</span>}</div>
    <h2>{event.title}</h2>{event.mode==='paid'&&event.prizePool>0&&<div className="ticket-prize"><Trophy aria-hidden="true"/><span>Prize pool <strong>{formatRupees(event.prizePool)}</strong></span></div>}{event.description && <p>{event.description}</p>}
    <div className="ticket-specs"><span><Layers/>{event.count} questions</span><span><Timer/>{event.seconds}s each</span></div>
    <dl className="ticket-dates"><div><dt>Opens</dt><dd>{date(event.opens)}</dd></div><div><dt>Entry closes</dt><dd>{date(event.closes)}</dd></div></dl>
    <div className="ticket-actions">{status !== 'closed' && <Link className="btn" to={'/quiz/'+event.id}>{live?'Enter quiz':'View details'} <ArrowRight/></Link>}
      {status==='closed'&&provisional&&<Link className="arena-text-link" to={'/quiz/'+event.id}>Check my attempt</Link>}
      {event.mode !== 'practice' && status === 'closed' && <Link className="btn" to={(provisional?'/leaderboard/':'/standings/')+event.id}><Trophy/>{provisional?'Live rankings':'Final standings'}</Link>}
      {event.mode !== 'practice' && live && <Link className="arena-text-link" to={'/leaderboard/'+event.id}><Trophy/>Live rankings</Link>}</div>
  </article>;
}

function EmptyState({icon: Icon, title, children}) {
  return <div className="arena-empty"><span className="arena-icon"><Icon aria-hidden="true"/></span>
    <h2>{title}</h2>{children && <p>{children}</p>}</div>;
}

export function Competitions() {
  const {events,loading,error,refresh,now} = useEvents();
  const [params,setParams] = useSearchParams();
  const filters = {all:'All',current:'Current & upcoming',open:'Open now',finished:'Finished',history:'History'};
  const view = params.get('view');
  const filter = Object.hasOwn(filters,view) ? view : 'all';
  const matching = directoryEvents(events,filter,now);
  return <section className="page arena-page"><ArenaHeader title="Competitions" icon={Flag}>Find a quiz, check the entry window and take your place.</ArenaHeader>
    {error && <div className="actions"><Msg>{error}</Msg><button onClick={refresh}>Try again</button></div>}
    {loading ? <p role="status">Loading competitions…</p> : events.length ? <>
      <div className="arena-filters" role="group" aria-label="Filter competitions">{Object.entries(filters).map(([key,label]) =>
        <button key={key} type="button" aria-pressed={key===filter} onClick={()=>setParams(key==='all'?{}:{view:key})}>{label}</button>)}</div>
      {matching.length ? <div className="arena-grid">{matching.map(e=><EventCard key={e.id} event={e} now={now} status={eventPhase(e,now)}/>)}</div> :
        <EmptyState icon={CalendarDays} title="No matching competitions">Choose another filter to see more events.</EmptyState>}
    </> : !error && <EmptyState icon={CalendarDays} title="No competitions scheduled">Upcoming quizzes will appear here.</EmptyState>}
  </section>;
}

function CompetitionBoard({event,finalView=false}) {
  const [result,setResult]=useState(null), [error,setError]=useState(''), [page,setPage]=useState(0), [retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true, pending=false, timer;
    async function refresh(){
      if(pending)return;
      pending=true;
      try{
        const data=await api('/board/'+event.id+(finalView?'/final':'/live'));
        if(active){setResult(data);setError('');if(data.final)clearInterval(timer);}
      }catch(err){if(active)setError(err.message);}
      finally{pending=false;}
    }
    timer=setInterval(()=>{if(document.visibilityState==='visible')refresh();},30000);
    refresh();
    return ()=>{active=false;clearInterval(timer);};
  },[event.id,finalView,retry]);
  const pendingFinal=finalView && result && !result.final;
  const list=result?.rows||[], pages=Math.max(1,Math.ceil(list.length/25)), current=Math.min(page,pages-1);
  return <section className="arena-board" aria-labelledby="board-title">
    <div className="board-head"><div><div className="board-kicker"><Trophy/>{finalView?'Final standings':'Live rankings'}</div>
      <h2 id="board-title">{event.title}</h2></div>{result && !pendingFinal && <span className="board-count">{list.length} {event.archived?'archived entries':list.length===1?'finisher':'finishers'}</span>}</div>
    {event.archived&&<p className="board-notice">{event.description}</p>}
    {error && <div className="board-notice"><Msg>{result?'Rankings could not be refreshed. The last available scores are shown.':'Rankings could not load. Select Retry rankings to try again.'}</Msg><button onClick={()=>setRetry(x=>x+1)}>Retry rankings</button></div>}
    {result?.stale&&!error&&<p role="status" className="board-notice">Rankings could not be refreshed. The last available scores are shown.</p>}
    {pendingFinal && <p className="board-notice" role="status">Results are being confirmed. Placements may change.</p>}
    {list.length ? <><table className="arena-table"><caption className="arena-sr">Rankings for {event.title}. Higher scores rank first. Faster times break ties.</caption>
      <thead><tr>{['Rank',event.showParticipantNames?'Participant':'Username','Score','Time'].map(col=><th scope="col" key={col}>{col}</th>)}</tr></thead>
      <tbody>{list.slice(current*25,current*25+25).map((row,i)=><tr key={current*25+i} className={row.rank===1?'first-place':''}>
        <td><span className={'rank-token rank-'+Math.min(row.rank,4)}>{row.rank<=3 && <Medal aria-hidden="true"/>}{row.rank}</span></td>
        <th scope="row">{row.displayName?<><span>{row.displayName}</span><small className="board-handle">@{row.username}</small></>:row.username}</th><td className="board-score">{row.score}<small>/{event.maxScore||event.count}</small></td><td>{duration(row.elapsed)}</td></tr>)}</tbody></table>
      {pages>1 && <nav className="board-pages" aria-label="Leaderboard pages"><button disabled={!current} onClick={()=>setPage(current-1)}>Previous</button><span>Page {current+1} of {pages}</span><button disabled={current+1===pages} onClick={()=>setPage(current+1)}>Next</button></nav>}
      </> : result && !pendingFinal ? <EmptyState icon={Medal} title={result.final?'No finishers':'No scores yet'}>{result.final?'No participants finished this competition.':'Rankings appear as participants finish.'}</EmptyState> : !error && !pendingFinal && <p className="board-notice" role="status">Loading rankings…</p>}
  </section>;
}

function DirectoryError({error,refresh}) {
  return error && <div className="actions"><Msg>{error}</Msg><button onClick={refresh}>Try again</button></div>;
}

export function Leaderboard() {
  const {id}=useParams(), navigate=useNavigate(), {events,now,loading,error,refresh}=useEvents();
  const live=visibleRankings(events,now);
  const selected=id?live.find(event=>event.id===id):live[0];
  if(id && !loading && !error && !selected) return <Navigate to="/leaderboard" replace/>;
  return <section className="page arena-page"><ArenaHeader title="Live Rankings" icon={Trophy}>Follow competition scores as participants finish.</ArenaHeader>
    {live.length>1 && <div className="ranking-filter"><label htmlFor="ranking-event">Competition</label><span className="ranking-select"><select id="ranking-event" value={selected?.id||''} onChange={e=>navigate('/leaderboard/'+e.target.value)}>
      {live.map(e=><option key={e.id} value={e.id}>{e.title}</option>)}
    </select><ChevronDown aria-hidden="true" size={15}/></span></div>}
    <DirectoryError error={error} refresh={refresh}/>
    {selected && rankingPhase(selected,now)==='provisional' && <p className="board-notice">Entry has closed. Final standings and certificates open on {date(resultsReleaseAt(selected))}.</p>}
    {selected?<CompetitionBoard key={selected.id} event={selected}/> : loading?<p role="status">Loading competitions.</p> : !error &&
      <EmptyState icon={Clock3} title="No live competition">Rankings will appear when the next competition opens.</EmptyState>}
  </section>;
}

export function FinalStandings() {
  const {id}=useParams(), {events,now,loading,error,refresh}=useEvents();
  const event=events.find(e=>e.id===id && e.mode!=='practice');
  const recentlyFinished=event && directoryEvents([event],'finished',now).length>0;
  if(event && ['live','provisional'].includes(rankingPhase(event,now))) return <Navigate to={'/leaderboard/'+id} replace/>;
  return <section className="page arena-page"><ArenaHeader title="Final Standings" icon={Trophy}>Competition results and final placings.</ArenaHeader>
    <Link className="arena-text-link" to={recentlyFinished?'/competitions?view=finished':'/competitions?view=history'}>{recentlyFinished?'Finished competitions':'Competition history'}</Link>
    <DirectoryError error={error} refresh={refresh}/>
    {event && eventPhase(event,now)==='closed'?<CompetitionBoard key={event.id} event={event} finalView/> :
      loading?<p role="status">Loading competition.</p> : !error && <EmptyState icon={Medal} title="Final standings unavailable">Choose a completed competition from History.</EmptyState>}
  </section>;
}
