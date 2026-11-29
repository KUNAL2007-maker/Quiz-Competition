import React,{createContext,useCallback,useContext,useEffect,useRef,useState} from 'react';
import {Link,useLocation,useParams} from 'react-router-dom';
import {api,date,duration} from './client';
import {useAccount,Msg} from './account';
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
 const refresh=useCallback(async()=>{try{
   const r=await api('/events');
   for(const event of r.events)recentlyPublished.current.delete(event.id);
   set({events:sorted([...r.events,...recentlyPublished.current.values()]),error:'',loading:false});
 }catch(e){set(s=>({...s,error:e.message,loading:false}))}},[]);
 useEffect(()=>{if(!needsEvents)return;refresh();const tick=()=>{if(document.visibilityState==='visible')refresh()};const id=setInterval(tick,60000);return()=>clearInterval(id)},[refresh,needsEvents]);
 return <Events.Provider value={{...state,refresh,onPublished}}>{children}</Events.Provider>
}
export function Competitions(){
 const {events,loading,error,refresh}=useEvents();
 return <section className="page"><p className="eyebrow">Tournament directory</p><h1>Competitions</h1><Msg>{error}</Msg>{error&&<button onClick={refresh}>Retry directory</button>}{loading?<p>Loading competitions…</p>:!events.length&&!error?<div className="panel"><h2>No competitions scheduled</h2><p>Published events will appear here.</p></div>:<div className="cards">{events.map(e=><article key={e.id} className="panel stack"><small>{e.mode==='paid'?'Registered entrants':e.mode==='practice'?'Practice':'Open entry'}</small><h2>{e.title}</h2><p>{e.description}</p><p>{e.count} questions · {e.seconds} sec each</p><p>Opens {date(e.opens)}<br/>Entry closes {date(e.closes)}</p><div className="actions bottom"><Link className="btn" to={'/quiz/'+e.id}>{Date.now()>=e.closes?'Attempt details':'Enter quiz'}</Link>{e.mode!=='practice'&&<Link to={'/standings/'+e.id}>Standings</Link>}</div></article>)}</div>}</section>
}
export function Leaderboard(){
 const {id}=useParams(),{events,loading,error}=useEvents();const [rows,setRows]=useState(null),[msg,setMsg]=useState(''),[page,setPage]=useState(0),[retry,setRetry]=useState(0);
 const now=Date.now(),official=events.filter(e=>e.mode!=='practice');
 const event=id?official.find(e=>e.id===id):official.find(e=>now>=e.opens&&now<e.closes+e.count*e.seconds*1000);
 useEffect(()=>{let alive=true,busy=false,timer;setRows(null);setMsg('');setPage(0);
 async function fetchBoard(){if(!event||busy)return;busy=true;try{const r=await api('/board/'+event.id);if(alive){setRows(r);setMsg('');if(r.final)clearInterval(timer)}}catch(err){if(alive)setMsg(err.message)}finally{busy=false}}
 fetchBoard();timer=setInterval(()=>{if(document.visibilityState==='visible')fetchBoard()},30000);return()=>{alive=false;clearInterval(timer)}},[event?.id,retry]);
 const list=rows?.rows||[];return <section className="page"><p className="eyebrow">Rankings ledger</p><h1>{id&&rows?.final?'Final standings':'Live leaderboard'}</h1><Msg>{error||msg}</Msg>{msg&&<button onClick={()=>setRetry(n=>n+1)}>Retry rankings</button>}
 {event?<div className="panel stack"><h2>{event.title}</h2><p>{rows?.final?'Final rankings':('Completed attempts · refreshes approximately every 30 seconds')}{rows?.updatedAt?' · Updated '+date(rows.updatedAt):''}</p>
 {list.length?<><div className="score-table" role="region" aria-label="Tournament rankings"><table><thead><tr><th>Rank</th><th>Username</th><th>Score</th><th>Time</th></tr></thead><tbody>{list.slice(page*25,page*25+25).map((r,i)=><tr key={i}><td>#{r.rank}</td><td>{r.username}</td><td>{r.score}/{event.count}</td><td>{duration(r.elapsed)}</td></tr>)}</tbody></table></div><p>{list.length} eligible finishers</p>{list.length>25&&<div className="actions"><button disabled={!page} onClick={()=>setPage(page-1)}>Previous</button><button disabled={(page+1)*25>=list.length} onClick={()=>setPage(page+1)}>Next page</button></div>}</>:<p>{rows?'Waiting for the first eligible finisher.':'Loading rankings…'}</p>}</div>:<div className="panel">{loading?'Loading events…':id?'Competition unavailable.':'Standby · No live tournament.'}</div>}
 {official.length>0&&<div className="panel stack"><h2>Tournament standings</h2>{official.map(e=><Link to={'/standings/'+e.id} key={e.id}>{e.title}</Link>)}</div>}</section>
}
