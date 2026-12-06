import {item,settings} from './integrity.js';
import {db,identify,mutate,confirmHost} from './cloud.js';
import {emailKey,digest,requireThat,profileData,eventData,publicEvent,Fault,canEnterPaid} from './domain.js';
import {deck,play,publish,board,standings,verify,stage,attemptId} from './competition.js';
import {accountAwards} from './accountAwards.js';
import {archiveDirectory,archiveSummary,archivedEvent,archivedBoard,verifyHistorical} from './archive.js';
import {manage} from './manage.js';
import {adminTest} from './adminTest.js';
import {mailRoute} from './mail.js';
import {quizChallenge} from './quizCheck.js';
import {rankingPhase,resultsReleaseAt} from '../shared/results.js';
async function parse(req){
  if(req.body!==undefined){const s=typeof req.body==='string'?req.body:JSON.stringify(req.body);requireThat(Buffer.byteLength(s)<600000,413,'Upload is too large.');return JSON.parse(s)}
  const chunks=[];let len=0;
  for await(const b of req){len+=b.length;requireThat(len<600000,413,'Upload is too large.');chunks.push(b)}
  return JSON.parse(Buffer.concat(chunks).toString()||'{}');
}
export async function dispatch(method,path,b,user,ip,receivedAt=Date.now()){
  const parts=path.split('/').filter(Boolean);
  requireThat(parts.length<=3,404,'Page not found.');
  const [key,id,op]=parts;
  const get=method==='GET',post=method==='POST';
  if(key==='events'&&get&&!id)return {events:[...await db.query('events',[],[['opens','DESCENDING']],500),...archiveDirectory()].sort((a,b)=>b.opens-a.opens)};
  if(key==='board'&&get){
    const archive=archivedEvent(id),e=archive?archiveSummary(archive):await deck(id);
    const phase=rankingPhase(e,Date.now());
    requireThat(!e.deleted && phase!=='unavailable' && phase!=='upcoming',404,'Rankings unavailable.');
    requireThat(!op || op==='live' || op==='final',404,'Rankings unavailable.');
    requireThat(op!=='live' || phase!=='final',404,'Live rankings have ended.');
    requireThat(op!=='final' || phase==='final',409,'Final standings are not available yet.');
    if(archive)return archivedBoard(archive);
    const s=await board(e);
    requireThat(op!=='live' || Date.now()<resultsReleaseAt(e),404,'Live rankings have ended.');
    return {rows:standings(s),stale:s.stale===true,final:s.final,releaseAt:resultsReleaseAt(e),updatedAt:s.checked};
  }
  if(key==='verify'&&get)return /^NO26-/i.test(id)?verifyHistorical(id):verify(id);
  if(key==='mail'&&id==='reset'&&post){await mailRoute(id,b,null,ip);return {ok:true}}
  requireThat(user,401,'Sign in to continue.');
  if(key==='mail'&&post&&id==='verify'){await mailRoute(id,b,user,ip);return {ok:true}}
  requireThat(user.verified,403,'Verify your email and sign in again to continue.');
  if(key==='me'&&get)return {admin:user.admin,profile:(await db.get('profiles/'+digest(user.uid)))?.data||null};
  if(key==='profile'&&post){const data=profileData(b,user.uid);await mutate('profiles/'+digest(user.uid),()=>data);return {profile:data}}
  if(key==='mail'&&post&&['link','confirm'].includes(id)){await mailRoute(id,b,user,ip);return {ok:true}}
  if(key==='admin'){
    requireThat(user.admin===true,403,'Access unavailable.');
    if(id==='test'&&op){
      requireThat(get||post,405,'Method not allowed.');
      return adminTest(op,user,get?null:b);
    }
    requireThat(id==='events',404,'Page not found.');
    requireThat(post || (get && op),405,'Method not allowed.');
    if(!op)return {event:await publish(eventData(b),b.requestId)};
    const archive=archivedEvent(op);
    if(archive){requireThat(get,409,'This historical competition is read-only.');return {event:archiveSummary(archive),questions:archive.questions,locked:true,stopped:true,revision:0};}
    return manage(op,get?null:b,user);
  }
  if(key==='certificates'&&get)return accountAwards(user);
  if(key==='quiz'&&id){
    const e=await deck(id);
    if(post && !op)return play(e,user,b,receivedAt,changes=>db.admit(e,changes));
    if(get && op==='review'){
      const a=(await db.get('attempts/'+attemptId(id,user.uid)))?.data;
      requireThat(a?.status==='completed'&&(a.practice||await stage(e)),403,'Answer review opens after the event finishes.');
      return {questions:e.questions.map((_,i)=>({...item(a,e,i).q,accepted:e.grading?.[a.assignment?.[i]?.question??i],chosenIndex:a.answers[i]}))};
    }
    if(get && !op){
      const a=(await db.get('attempts/'+attemptId(id,user.uid)))?.data;
      requireThat(!e.deleted||a,404,'Competition unavailable.');
      return {event:publicEvent(e),policy:settings(e.security),attempt:a?{status:a.status,nonce:a.nonce}:null,eligible:canEnterPaid(e,user),
        challenge:(!a||a.replacementApproved) && e.mode!=='practice'?quizChallenge(e,user):null};
    }
  }
  throw new Fault(404,'Page not found.');
}
export default async function handler(req,res){
  res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','private, no-store');
  try{
    const url=new URL(req.url,'http://localhost');
    const route=(url.searchParams.get('route')||url.pathname.replace(/^\/api\/?/,'')).replace(/^\/+|\/+$/g,'');
    const pub=req.method==='GET'&&['events','board','verify'].includes(route.split('/')[0]);
    requireThat(['GET','POST'].includes(req.method),405,'Method not allowed.');
    if(req.method==='POST')requireThat(req.headers['content-type']?.includes('application/json'),415,'Send JSON data.');
    let b={};if(req.method==='POST'){try{b=await parse(req)}catch(e){if(e.status)throw e;throw new Fault(400,'Invalid request data.')}}
    requireThat(b&&typeof b==='object'&&!Array.isArray(b),400,'Invalid request data.');
    const receivedAt=Date.now();
    const user=pub?null:await identify(req);
    if(user?.admin && ['me','admin'].includes(route.split('/')[0]))await confirmHost(user);
    const result=await dispatch(req.method,route,b,user,req.headers['x-vercel-forwarded-for']||req.socket?.remoteAddress||'unknown',receivedAt);
    if(pub){
      const ttl=route==='events'?10:15;
      const remaining=result.releaseAt?Math.max(0,Math.floor((result.releaseAt-Date.now())/1000)):ttl;
      res.setHeader('Cache-Control','public, max-age=0, s-maxage='+(result.final?ttl:Math.min(ttl,remaining)));
    }
    res.statusCode=200;res.end(JSON.stringify({...result,serverNow:Date.now()}));
  }catch(err){res.statusCode=err.status||503;if(!err.status)console.error('api failure',err.code||err.name);res.end(JSON.stringify({error:err.status?err.message:'Temporarily unavailable. Please try again.'}))}
}
