import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Award, KeyRound, LayoutDashboard, Menu, Search, Settings, ShieldAlert, Trophy, UserCheck, X } from 'lucide-react';
import { signOut } from 'firebase/auth';
import { auth, friendly } from './client';
import { isPublicPage } from './access';
import { useAccount } from './account.jsx';
import { eventPhase } from './eventVisibility.js';
import { useEvents } from './events.jsx';
import { NullOriginLogo } from './branding/NullOriginLogo';
import './index.css';
import './shell.css';
import Tagline from './branding/Tagline';

const mainNav = [
  ['/', 'Overview', LayoutDashboard],
  ['/competitions', 'Competitions', ShieldAlert],
  ['/leaderboard', 'Live Rankings', Trophy],
  ['/certification', 'Certification', Award],
];
const profileNav = [['/profile', 'My Profile', UserCheck], ['/settings', 'Settings', Settings]];
const titles = {
  '/': 'Overview', '/competitions': 'Competitions', '/leaderboard': 'Live Rankings', '/certification': 'Certification',
  '/profile': 'My Profile', '/settings': 'Settings', '/login': 'Null Origin', '/admin': 'Admin Console', '/quiz': 'Competition Arena',
  '/standings': 'Final Standings', '/about': 'About Us', '/terms': 'Terms & Conditions', '/privacy': 'Privacy Policy', '/refund': 'Refund Policy',
  '/auth': 'Account Verification', '/verify': 'Certificate Verification', '/results': 'Quiz Results',
};
function MenuContent({ close, admin }) {
  const groups = [['Command Network', mainNav], ['Operator Dossier', profileNav]];
  if (admin) groups.unshift(['Administration', [['/admin', 'Admin Console', KeyRound]]]);
  return <>
    <div className="origin-brand-row"><Link to="/" className="origin-brand" onClick={close}><NullOriginLogo /><span className="shell-wordmark">NULL ORIGIN<Tagline/></span></Link>
      {close && <button type="button" className="origin-icon" aria-label="Close navigation" onClick={close}><X /></button>}
    </div>
    <nav aria-label="Main navigation" className="origin-nav">
      {groups.map(([title, links]) => <div key={title}><div className="origin-nav-title">{title}</div>
        {links.map(([path, label, Icon]) => <NavLink key={path} to={path} end={path === '/'} onClick={close}
          className={({ isActive }) => isActive ? 'origin-nav-link selected' : 'origin-nav-link'}><Icon size={17} />{label}</NavLink>)}
      </div>)}
    </nav>
  </>;
}
function SearchContent({ close }) {
  const [query, setQuery] = useState('');
  const { events = [], now, error } = useEvents();
  const needle = query.trim().toLowerCase();
  const items = [...mainNav.map(([to, title]) => ({ to, title })), ...events.filter(event => eventPhase(event, now) !== 'closed').map(event => ({ to: '/quiz/' + event.id, title: event.title }))];
  const matches = needle ? items.filter(({ title }) => title.toLowerCase().includes(needle)).slice(0, 12) : [];
  return <><div className="origin-dialog-heading"><h2>Search Null Origin</h2><button type="button" className="origin-icon" aria-label="Close search" onClick={close}><X /></button></div>
    <label className="origin-search-field"><Search size={18} /><input type="search" autoFocus aria-label="Search pages and competitions"
      placeholder="Search pages and competitions" value={query} onChange={e => setQuery(e.target.value)} /></label>
    {needle && <div className="origin-search-results" aria-live="polite">
      {matches.map(item => <Link key={item.to} to={item.to} onClick={close}>{item.title}</Link>)}
      {!matches.length && <p>{error ? 'Competition search is temporarily unavailable.' : 'No matching pages or competitions.'}</p>}
    </div>}
  </>;
}
export default function Shell() {
  const { user, admin, loading, error, refresh } = useAccount();
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const [accountMessage, setAccountMessage] = useState('');
  const title = titles['/' + pathname.split('/')[1]] || 'Null Origin';
  const dialog = useRef(null);
  const [panel, setPanel] = useState(null);
  function close() { dialog.current?.close(); setPanel(null); }
  useEffect(() => {
    if (panel && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [panel]);
  useEffect(() => {
    dialog.current?.close();
    setPanel(null);
    document.title = pathname === '/login' ? 'Null Origin' : title + ' | Null Origin';
    window.scrollTo(0, 0);
  }, [pathname, title]);
  const privatePage=!isPublicPage(pathname);
  if (privatePage && loading) return <main className="page" role="status">Checking sign-in.</main>;
  if (privatePage && user && error) return <main className="page"><p role="alert">Your account could not be loaded.</p><button onClick={refresh}>Try again</button></main>;
  if (!user && privatePage) {
    const next = pathname === '/' ? '' : '?next=' + encodeURIComponent(pathname + search + hash);
    return <main className="page" role="status">
      Opening sign-in…
      <Navigate to={'/login' + next} replace/>
    </main>;
  }
  if (pathname.toLowerCase().replace(/\/+$/,'') === '/admin' && !admin) {
    return loading ? <main role="status">Checking access.</main> : <Navigate to="/" replace/>;
  }
  if (/^\/quiz\/[^/]+\/?$/i.test(pathname)) return <main id="origin-main" className="quiz-stage"><Outlet/></main>;
  async function logout() {
    try {
      await signOut(auth);
      close();
      navigate('/login', {replace:true});
    } catch (error) { setAccountMessage(friendly(error)); }
  }
  return <div className="origin-shell">
    <a className="origin-skip" href="#origin-main">Skip to content</a>
    {user && <aside className="origin-sidebar"><MenuContent admin={admin} /></aside>}
    <div className="origin-workspace">
      <header className="origin-header">
        <div className="origin-page-name">{user ? <button type="button" className="origin-icon origin-menu-trigger" aria-label="Open navigation" onClick={() => setPanel('menu')}><Menu /></button> : <Link to="/" className="origin-brand" aria-label="Null Origin home"><NullOriginLogo /></Link>}
          <span>{title}</span></div>
        {user && <button type="button" className="origin-search-trigger" aria-label="Search pages and competitions" onClick={() => setPanel('search')}><Search size={16} /><span>Search competitions or pages…</span></button>}
        <div className="origin-account-actions"><button type="button" className="origin-account" aria-label="Open profile menu" aria-haspopup="dialog" onClick={() => {setAccountMessage('');setPanel('account')}}><UserCheck size={16} /><span>Profile</span></button></div>
      </header>
      <main id="origin-main" tabIndex="-1" className="origin-main"><Outlet /></main>
      <footer className="origin-footer">
        <Link to="/" className="origin-brand"><NullOriginLogo /><span className="shell-wordmark">NULL ORIGIN<Tagline/></span></Link>
        <nav aria-label="Footer"><Link to="/about">About Us</Link><Link to="/privacy">Privacy Policy</Link><Link to="/terms">Terms & Conditions</Link><Link to="/refund">Refund Policy</Link></nav>
        <small>© {new Date().getFullYear()} Null Origin</small>
      </footer>
    </div>
    <dialog ref={dialog} className={panel === 'menu' ? 'origin-drawer' : 'origin-dialog'} aria-label={panel === 'menu' ? 'Navigation' : panel === 'account' ? 'Profile menu' : 'Site search'}
      onClose={() => setPanel(null)} onClick={event => {
        if (event.target === dialog.current) {
          const rect = dialog.current.getBoundingClientRect();
          if (event.clientX < rect.left || event.clientX >= rect.right || event.clientY < rect.top || event.clientY >= rect.bottom) close();
        }
      }}>
      {panel === 'menu' && user && <MenuContent admin={admin} close={close} />}
      {panel === 'account' && <div className="stack"><div className="origin-dialog-heading"><h2>Profile</h2><button className="origin-icon" aria-label="Close profile menu" onClick={close}><X /></button></div>
        {user ? <><Link to="/profile" onClick={close}>My Profile</Link><Link to="/settings" onClick={close}>Settings</Link><button className="btn" onClick={logout}>Sign out</button></> : <Link className="btn" to="/login" onClick={close}>Sign in</Link>}
        {accountMessage && <p role="alert">{accountMessage}</p>}</div>}
      {panel === 'search' && <SearchContent close={close} />}
    </dialog>
  </div>;
}
