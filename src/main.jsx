import React,{Suspense,lazy,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {createBrowserRouter,createRoutesFromElements,RouterProvider,Link,Navigate,Route} from 'react-router-dom';
import {AccountProvider,Profile,Login,EmailAction} from './account';
import {EventsProvider,Competitions,Leaderboard,FinalStandings} from './events';
import {Settings2, Volume2} from 'lucide-react';
import ArenaHeader from './ArenaHeader';
import Shell from './Shell';
import Home from './Home';
import Info from './Info';
import Quiz from './Quiz';
import {countdownSound,saveCountdownSound} from './browserStorage.js';
import './forms.css';
import './arena.css';
const Admin=lazy(()=>import('./Admin'));
const Certificates=lazy(()=>import('./Certificates'));
const Verify=lazy(()=>import('./Verify'));
function Settings(){
  const [audio,setAudio]=useState(countdownSound);
  const [temporary,setTemporary]=useState(false);
  return <section className="page narrow arena-page"><ArenaHeader title="Settings" icon={Settings2}/><div className="panel stack"><h2 className="board-kicker"><Volume2 aria-hidden="true"/>Quiz audio</h2><label className="choice"><input type="checkbox" checked={audio} onChange={e=>{setAudio(e.target.checked);setTemporary(!saveCountdownSound(e.target.checked))}}/>Play countdown sounds</label>{temporary&&<p role="status">This setting will reset when you reload the page.</p>}<Link to="/profile">Manage your profile</Link></div></section>;
}
function PageRecovery(){return <main className="page panel stack"><h1>This page could not load</h1><p>Reload this page to continue. If you were taking a quiz, reopen it with the same account to check your attempt.</p><button onClick={()=>location.reload()}>Reload page</button><a href="mailto:contact@nullorigin.live">Contact Null Origin</a></main>}
function Missing(){return <div className="panel stack"><h1>Page not found</h1><Link to="/">Return to overview</Link></div>}
class Boundary extends React.Component{
 state={failed:false};static getDerivedStateFromError(){return {failed:true}}
 render(){return this.state.failed?<PageRecovery/>:this.props.children}
}
const router=createBrowserRouter(createRoutesFromElements(<Route errorElement={<PageRecovery/>} element={<AccountProvider><EventsProvider><Suspense fallback={<p role="status">Loading.</p>}><Shell/></Suspense></EventsProvider></AccountProvider>}>
 <Route index element={<Home/>}/><Route path="competitions" element={<Competitions/>}/><Route path="arena" element={<Navigate to="/competitions" replace/>}/><Route path="quiz" element={<Competitions/>}/><Route path="quiz/:id" element={<Quiz/>}/><Route path="leaderboard" element={<Leaderboard/>}/><Route path="leaderboard/:id" element={<Leaderboard/>}/><Route path="standings" element={<Navigate to="/competitions?view=history" replace/>}/><Route path="standings/:id" element={<FinalStandings/>}/><Route path="login" element={<Login/>}/><Route path="profile" element={<Profile/>}/><Route path="results" element={<Navigate to="/profile" replace/>}/><Route path="auth/action" element={<EmailAction/>}/><Route path="certification" element={<Certificates/>}/><Route path="verify/:id" element={<Verify/>}/><Route path="admin" element={<Admin/>}/><Route path="settings" element={<Settings/>}/>{['about','terms','privacy','refund'].map(p=><Route key={p} path={p} element={<Info/>}/>)}
 <Route path="*" element={<Missing/>}/></Route>));
createRoot(document.querySelector('#root')).render(<Boundary><RouterProvider router={router}/></Boundary>);
