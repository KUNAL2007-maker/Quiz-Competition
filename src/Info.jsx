import React from 'react';
import {Link, useLocation} from 'react-router-dom';
import {ArrowRight, Award, Receipt, Eye, Fingerprint, Flag, KeyRound, ListChecks, Mail, ScanLine, ShieldCheck, Timer, Trophy, UserRound} from 'lucide-react';
import ArenaHeader from './ArenaHeader';

const pages = {
  about: {
    title:'About Null Origin', intro:'A quiz arena for students. Enter a timed competition, challenge your peers and earn a certificate.',
    icon:Flag, sections:[
      [Timer,'Compete','Pick an open quiz and answer each question before its timer runs out.'],
      [Trophy,'Climb the leaderboard','Your score sets your rank. When scores tie, the faster finisher takes the lead.'],
      [Award,'Earn a certificate','Finish an official quiz in good standing to earn a certificate in your full name.'],
    ],
  },
  refund: {
    title:'Refund Policy', intro:'Refunds for paid competition entries.', icon:Receipt, sections:[
      [Receipt,'When you receive a full refund','If the organizer cancels the competition or a Null Origin platform fault prevents you from participating, your entry fee qualifies for a full refund. If you paid twice for the same entry, the duplicate payment qualifies for a full refund.'],
      [Flag,'When an entry is ineligible','No-shows, changes of mind and fair-play disqualifications do not qualify for a refund.'],
      [Mail,'Request a refund','Email support with the competition name, your registered email, your payment reference and the reason for the request.'],
    ],
  },
  privacy: {
    title:'Privacy Policy', intro:'What we collect, why we use it and what other people can see.',
    icon:Fingerprint, sections:[
      [UserRound,'Your account','We store your sign-in email, full name, username and WhatsApp number in your account and profile. Your email identifies your entry and, for invitation-only events, confirms eligibility.'],
      [ListChecks,'Your attempt','We record answers, timing, completion and fair-play warnings to score quizzes and determine eligibility.'],
      [Fingerprint,'Quiz verification','Cloudflare Turnstile checks browser and network signals to help prevent automated entries. We send an event-specific account reference and limit repeated verification attempts.'],
      [Eye,'What others can see','Public standings show your username, rank, score and time. Your certificate uses your full name. Anyone you share its verification link with can check the award.'],
    ],
  },
  terms: {
    title:'Terms & Conditions', intro:'The rules for entering, competing and earning a certificate.',
    icon:ShieldCheck, sections:[
      [KeyRound,'Entry','Use a verified email and complete your profile. You get one attempt per official quiz. Invitation-only events require a registered email.'],
      [Timer,'Timing','Start before entry closes to get your full quiz time. Questions move forward only. An answer counts when you confirm it before the timer ends.'],
      [ScanLine,'Fair play','Work independently and keep questions private. You can read the warning limit before starting an official competition. You can request a review of a technical interruption. Practice quizzes allow retakes.'],
      [Award,'Results','Every eligible finisher earns a ranking and certificate, including a zero score. Abandoned or disqualified attempts are ineligible. Official answer keys open after the competition finishes. Certificates are released 12 hours after an official competition ends. If the organizer deletes it before release, no certificates are issued. After release, eligible certificates remain available to download and verify.'],
    ],
  },
};

export default function Info(){
  const key=useLocation().pathname.split('/')[1], page=pages[key]||pages.about;
  const about=key==='about';
  const action=about && <Link className="arena-cta" to="/competitions">Browse competitions <ArrowRight aria-hidden="true" size={17}/></Link>;
  return <article className="page arena-page info-page">
    <ArenaHeader title={page.title} icon={page.icon} action={action}>{page.intro}</ArenaHeader>
    <div className={about?'about-cards':'policy-rows'}>{page.sections.map(([Icon,title,body])=>
      <section key={title} className="info-block"><span className="arena-icon"><Icon aria-hidden="true"/></span><div><h2>{title}</h2><p>{body}</p></div></section>)}</div>
    <aside className="info-contact"><Mail aria-hidden="true"/><div><h2>{key==='privacy'?'Privacy questions':key==='refund'?'Refund support':'Contact Null Origin'}</h2><a href="mailto:contact@nullorigin.live">contact@nullorigin.live</a></div></aside>
  </article>;
}
