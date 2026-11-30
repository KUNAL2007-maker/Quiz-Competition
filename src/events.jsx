import React,{createContext,useCallback,useContext,useEffect,useRef,useState} from 'react';
import {Link,useLocation,useNavigate,useParams} from 'react-router-dom';
import {api,date,duration} from './client';
import {useAccount,Msg} from './account';
import {ArrowRight, ChevronDown, CalendarDays, Clock3, Flag, Layers, Medal, Timer, Trophy} from 'lucide-react';
import ArenaHeader from './ArenaHeader';
const Events=createContext(null);
export const useEvents=()=>useContext(Events);
export function EventsProvider({children}){
 const {user}=useAccount(),{pathname}=useLocation();
 const needsEvents=!!user || /^\/(leaderboard|standings)(\/|$)/.test(pathname);
 const [state,set]=useState({events:[],loading:true,error:''});
 const recentlyPublished=useRef(new Map());
 const sorted=events=>events.sort((a,b)=>b.opens-a.opens);
 const onPublished=event=>{
   recentlyPublished.current.set(event.id,event);
   set(s=>({...s,events:sorted([event,...s.events.filter(e=>e.id!==event.id)]),loading:false}));
 };
 const onRemoved=id=>{recentlyPublished.current.delete(id);set(s=>({...s,events:s.events.filter(e=>e.id!==id)}))};
 const refresh=useCallback(async()=>{try{
   const r=await api('/events');
   for(const event of r.events)recentlyPublished.current.delete(event.id);
   set({events:sorted([...r.events,...recentlyPublished.current.values()]),error:'',loading:false});
 }catch(e){set(s=>({...s,error:e.message,loading:false}))}},[]);
 useEffect(()=>{if(!needsEvents)return;refresh();const tick=()=>{if(document.visibilityState==='visible')refresh()};const id=setInterval(tick,60000);return()=>clearInterval(id)},[refresh,needsEvents]);
 return <Events.Provider value={{...state,refresh,onPublished,onRemoved}}>{children}</Events.Provider>
}
const statusLabel = {open:'Open now', upcoming:'Upcoming', closed:'Entry closed'};
const entryLabel = {open:'Open entry', paid:'Invitation only', practice:'Practice'};
const phase = (event, now) => now >= event.closes ? 'closed' : now < event.opens ? 'upcoming' : 'open';

function EventCard({event, status}) {
  const live = status === 'open';
  return <article className={'arena-ticket ' + (live ? 'ticket-live' : '')}>
    <div className="ticket-meta"><span className={'event-phase phase-' + status}>{statusLabel[status]}</span><span>{entryLabel[event.mode]}</span></div>
    <h2>{event.title}</h2>{event.description && <p>{event.description}</p>}
    <div className="ticket-specs"><span><Layers/>{event.count} questions</span><span><Timer/>{event.seconds}s each</span></div>
    <dl className="ticket-dates"><div><dt>Opens</dt><dd>{date(event.opens)}</dd></div><div><dt>Entry closes</dt><dd>{date(event.closes)}</dd></div></dl>
    <div className="ticket-actions">{!event.archived&&<Link className="btn" to={'/quiz/'+event.id}>{live?'Enter quiz':status==='upcoming'?'View details':'Attempt details'} <ArrowRight/></Link>}
      {event.mode !== 'practice' && <Link className={event.archived?'btn':'arena-text-link'} to={'/standings/'+event.id}><Trophy/>Standings</Link>}</div>
  </article>;
}

function EmptyState({icon: Icon, title, children}) {
  return <div className="arena-empty"><span className="arena-icon"><Icon aria-hidden="true"/></span>
    <h2>{title}</h2>{children && <p>{children}</p>}</div>;
}

export function Competitions() {
  const {events,loading,error,refresh} = useEvents();
  const [filter,setFilter] = useState('all');
  const now = Date.now();
  const matching = events.filter(e => filter === 'all' || phase(e,now) === filter);
  return <section className="page arena-page"><ArenaHeader title="Competitions" icon={Flag}>Find a quiz, check the entry window and take your place.</ArenaHeader>
    {error && <div className="actions"><Msg>{error}</Msg><button onClick={refresh}>Try again</button></div>}
    {loading ? <p role="status">Loading competitions…</p> : events.length ? <>
      <div className="arena-filters" role="group" aria-label="Filter competitions">{Object.entries({all:'All competitions', open:'Open now', upcoming:'Upcoming', closed:'History'}).map(([key,label]) =>
        <button key={key} type="button" aria-pressed={key===filter} onClick={()=>setFilter(key)}>{label}</button>)}</div>
      {matching.length ? <div className="arena-grid">{matching.map(e=><EventCard key={e.id} event={e} status={phase(e,now)}/>)}</div> :
        <EmptyState icon={CalendarDays} title="No matching competitions">Choose another filter to see more events.</EmptyState>}
    </> : !error && <EmptyState icon={CalendarDays} title="No competitions scheduled">Upcoming quizzes will appear here.</EmptyState>}
  </section>;
}

function CompetitionBoard({event}) {
  const [result,setResult]=useState(null), [error,setError]=useState(''), [page,setPage]=useState(0), [retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true, pending=false, timer;
    async function refresh(){
      if(pending)return;
      pending=true;
      try{
        const data=await api('/board/'+event.id);
        if(active){setResult(data);setError('');if(data.final)clearInterval(timer);}
      }catch(err){if(active)setError(err.message);}
      finally{pending=false;}
    }
    timer=setInterval(()=>{if(document.visibilityState==='visible')refresh();},30000);
    refresh();
    return ()=>{active=false;clearInterval(timer);};
  },[event.id,retry]);
  const list=result?.rows||[], pages=Math.max(1,Math.ceil(list.length/25)), current=Math.min(page,pages-1);
  return <section className="arena-board" aria-labelledby="board-title">
    <div className="board-head"><div><div className="board-kicker"><Trophy/>{result?.final?'Final standings':Date.now()<event.opens?'Upcoming competition':'Competition standings'}</div>
      <h2 id="board-title">{event.title}</h2></div>{result && <span className="board-count">{list.length} {event.archived?'archived entries':list.length===1?'finisher':'finishers'}</span>}</div>
    {event.archived&&<p className="board-notice">{event.description}</p>}
    {error && <div className="board-notice"><Msg>{error}</Msg><button onClick={()=>setRetry(x=>x+1)}>Retry rankings</button></div>}
    {list.length ? <><table className="arena-table"><caption className="arena-sr">Rankings for {event.title}. Higher scores rank first. Faster times break ties.</caption>
      <thead><tr>{['Rank',event.showParticipantNames?'Participant':'Username','Score','Time'].map(col=><th scope="col" key={col}>{col}</th>)}</tr></thead>
      <tbody>{list.slice(current*25,current*25+25).map((row,i)=><tr key={current*25+i} className={row.rank===1?'first-place':''}>
        <td><span className={'rank-token rank-'+Math.min(row.rank,4)}>{row.rank<=3 && <Medal aria-hidden="true"/>}{row.rank}</span></td>
        <th scope="row">{row.displayName?<><span>{row.displayName}</span><small className="board-handle">@{row.username}</small></>:row.username}</th><td className="board-score">{row.score}<small>/{event.maxScore||event.count}</small></td><td>{duration(row.elapsed)}</td></tr>)}</tbody></table>
      {pages>1 && <nav className="board-pages" aria-label="Leaderboard pages"><button disabled={!current} onClick={()=>setPage(current-1)}>Previous</button><span>Page {current+1} of {pages}</span><button disabled={current+1===pages} onClick={()=>setPage(current+1)}>Next</button></nav>}
      </> : result ? <EmptyState icon={Medal} title={result.final?'No finishers':'No scores yet'}>{result.final?'No participants finished this competition.':'Rankings appear as participants finish.'}</EmptyState> : !error && <p className="board-notice" role="status">Loading rankings…</p>}
  </section>;
}

export function Leaderboard() {
  const {id}=useParams(), navigate=useNavigate(), {events,loading,error,refresh}=useEvents();
  const now=Date.now(), official=events.filter(e=>e.mode!=='practice');
  const live=official.find(e=>now>=e.opens && now<e.closes+3000+e.count*e.seconds*1000);
  const selected=id?official.find(e=>e.id===id):live;
  return <section className="page arena-page"><ArenaHeader title="Leaderboard" icon={Trophy}>Choose a competition to see its rankings.</ArenaHeader>
    {official.length>0 && <div className="ranking-filter"><label htmlFor="ranking-event">Competition</label><span className="ranking-select"><select id="ranking-event" value={selected?.id||''} onChange={e=>navigate(e.target.value?'/standings/'+e.target.value:'/leaderboard')}>
        {!selected && <option value="">Select a competition</option>}
        {official.map(e=><option key={e.id} value={e.id}>{e.title}</option>)}
      </select><ChevronDown aria-hidden="true" size={15}/></span></div>}
    {error&&<div className="actions"><Msg>{error}</Msg><button onClick={refresh}>Try again</button></div>}
    {selected?<CompetitionBoard key={selected.id} event={selected}/> : loading?<p role="status">Loading competitions…</p> : !error &&
      <EmptyState icon={Clock3} title={id?'Competition unavailable':'No live competition'}>{official.length?'Select a competition above to view its standings.':'Rankings will appear when a competition opens.'}</EmptyState>}
  </section>;
}
