import {GoogleAuth,OAuth2Client} from 'google-auth-library';
import {createHash,createPrivateKey} from 'node:crypto';
import {Fault,requireThat} from './domain.js';
export const project=()=>process.env.FIREBASE_PROJECT_ID;
let auth,certs,certsUntil=0;
const verifier=new OAuth2Client();
export function readSigningKey(raw) {
  // The dashboard may receive a PEM, a JSON string, or the copied private_key property.
  let source = raw.trim();
  try {
    if (source.startsWith('{')) source = JSON.parse(source).private_key;
  } catch {
    source = '';
  }
  const pem = typeof source === 'string' && source.match(/-----BEGIN PRIVATE KEY-----([\s\S]+?)-----END PRIVATE KEY-----/);
  if (pem) {
    const body = pem[1].replace(/\\+[rn]|\s/g, '');
    if (/^[A-Za-z0-9+/]+={0,2}$/.test(body)) {
      try {
        const key = createPrivateKey({key: Buffer.from(body, 'base64'), format: 'der', type: 'pkcs8'});
        if (key.asymmetricKeyType === 'rsa') return key.export({format: 'pem', type: 'pkcs8'});
      } catch {
        // Report only the configuration field. Parser exceptions can contain input details.
      }
    }
  }
  console.error('Firebase configuration: FIREBASE_PRIVATE_KEY needs a complete RSA PKCS8 PEM.');
  throw new Fault(503, 'Competitions are temporarily unavailable. Please try again.');
}
export async function token(){
  requireThat(project()&&process.env.FIREBASE_CLIENT_EMAIL&&process.env.FIREBASE_PRIVATE_KEY,503,'Competitions are temporarily unavailable. Please try again.');
  auth??=new GoogleAuth({credentials:{client_email:process.env.FIREBASE_CLIENT_EMAIL.trim().replace(/^"|"[,]?$/g,''),private_key:readSigningKey(process.env.FIREBASE_PRIVATE_KEY)},scopes:['https://www.googleapis.com/auth/cloud-platform','https://www.googleapis.com/auth/identitytoolkit']});
  return auth.getAccessToken();
}
export function isQuizHost(claims, expected = process.env.HOST_EMAIL_SHA256) {
  if (!expected || claims.email_verified !== true || typeof claims.email !== 'string') return false;
  if (!['google.com', 'password'].includes(claims.firebase?.sign_in_provider)) return false;
  return createHash('sha256').update(claims.email.trim().toLowerCase()).digest('hex') === expected;
}
export async function confirmHost(user,lookup=lookupHost){
  const current=await lookup(user.uid);
  requireThat(current?.localId===user.uid && current.emailVerified===true && !current.disabled &&
    current.email?.toLowerCase()===user.email.toLowerCase() &&
    user.authTime>=Number(current.validSince??0),401,'Please sign in again.');
}
async function lookupHost(uid){
  const response=await fetch('https://identitytoolkit.googleapis.com/v1/projects/'+project()+'/accounts:lookup',{
    method:'POST',headers:{Authorization:'Bearer '+await token(),'Content-Type':'application/json'},
    body:JSON.stringify({localId:[uid]}),signal:AbortSignal.timeout(8000)
  });
  requireThat(response.ok,503,'Account verification is temporarily unavailable.');
  return (await response.json()).users?.[0];
}
export function validSignIn(claims){
  return ['google.com','password'].includes(claims.firebase?.sign_in_provider)
    && Number.isSafeInteger(claims.auth_time) && claims.auth_time>0
    && claims.auth_time<=Date.now()/1000+60;
}
export async function identify(req){
  const raw=req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
  if(!raw)return null;
  requireThat(project(),503,'Sign-in is temporarily unavailable. Please try again.');
  if(Date.now()>certsUntil){
    const res=await fetch('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',{signal:AbortSignal.timeout(8000)});
    requireThat(res.ok,503,'Sign-in verification is temporarily unavailable.');
    certs=await res.json();certsUntil=Date.now()+1000*Number(res.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1]||300);
  }
  try{
    const header=JSON.parse(Buffer.from(raw.split('.')[0],'base64url'));
    if(header.alg!=='RS256'||!Object.hasOwn(certs,header.kid))throw Error();
    const ticket=await verifier.verifySignedJwtWithCertsAsync(raw,certs,project(),['https://securetoken.google.com/'+project()]);
    const p=ticket.getPayload();
    if(!p.sub||!p.email||!validSignIn(p))throw Error();
    return {uid:p.sub,email:p.email,verified:p.email_verified===true,admin:isQuizHost(p),provider:p.firebase?.sign_in_provider,authTime:p.auth_time,raw};
  }catch{throw new Fault(401,'Your sign-in expired. Please sign in again.')}
}
const root=()=>'projects/'+project()+'/databases/(default)/documents';
const base='https://firestore.googleapis.com/v1/';
function encode(x){
  if(x&&typeof x==='object'&&Object.keys(x).length===1&&typeof x.timestamp==='string')return {timestampValue:x.timestamp};
  if(x===null)return {nullValue:null};
  if(typeof x==='string')return {stringValue:x};
  if(typeof x==='boolean')return {booleanValue:x};
  if(typeof x==='number')return Number.isInteger(x)?{integerValue:String(x)}:{doubleValue:x};
  if(Array.isArray(x))return {arrayValue:{values:x.map(encode)}};
  return {mapValue:{fields:fields(x)}};
}
const fields=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,encode(v)]));
function decode(v){
  const [k,x]=Object.entries(v)[0];
  if(k==='integerValue')return Number(x);
  if(k==='arrayValue')return (x.values||[]).map(decode);
  if(k==='mapValue')return unpack(x.fields);
  return x;
}
const unpack=f=>Object.fromEntries(Object.entries(f||{}).map(([k,v])=>[k,decode(v)]));
async function call(path,body){
  const res=await fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+await token(),'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(10000)});
  const json=await res.json();
  if(!res.ok){
    if(!body&&res.status===404)return null;
    const error=(Array.isArray(json)?json[0]:json)?.error;
    if(['ALREADY_EXISTS','ABORTED','FAILED_PRECONDITION'].includes(error?.status)&&path.endsWith(':commit'))throw new Fault(409,'Concurrent change. Please retry.');
    console.error('firestore',res.status,error?.status);
    const fault=new Fault(503,'This service is temporarily unavailable. Please try again.');
    if(error?.status==='FAILED_PRECONDITION'){
      const link=error.message?.match(/https:\/\/console\.firebase\.google\.com\/[^\s]+/);
      if(link)fault.indexUrl=link[0];
    }
    throw fault;
  }
  return json;
}
export const db={
  documentName:path=>root()+'/'+path,
  async get(path){const doc=await call(root()+'/'+path);return doc?{data:unpack(doc.fields),version:doc.updateTime}:null},
  async write(changes,transaction){
    const writes=changes.map(({path,data,version,remove,timestampField})=>{
      if(remove)return {delete:root()+'/'+path,currentDocument:{updateTime:version}};
      const stamp=timestampField||(path.startsWith('attempts/')&&data.status==='completed'?'publishedAt':null);
      return {update:{name:root()+'/'+path,fields:fields(data)},currentDocument:version?{updateTime:version}:{exists:false},
        ...(stamp?{updateTransforms:[{fieldPath:stamp,setToServerValue:'REQUEST_TIME'}]}:{})};
    });
    return call(root()+':commit',{writes,...(transaction?{transaction}:{})});
  },
  async admit(event,changes) {
    const path='decks/'+event.id;
    for(let retry=0;retry<4;retry++){
      const {transaction}=await call(root()+':beginTransaction',{options:{readWrite:{}}});
      try{
        const [row]=await call(root()+':batchGet',{documents:[root()+'/'+path],transaction});
        const doc=row?.found, current=unpack(doc?.fields);
        requireThat(doc&&!current.deleted&&!current.stoppedAt&&(current.revision||0)===(event.revision||0),409,'Entry changed. Reopen the competition.');
        const writes=current.started?changes:[...changes,{path,data:{...current,started:true},version:doc.updateTime}];
        return await db.write(writes,transaction);
      }catch(error){
        await call(root()+':rollback',{transaction}).catch(()=>{});
        if(error.status!==409||!error.message.startsWith('Concurrent change')||retry===3)throw error;
      }
    }
  },
  async query(collection,filters=[],order=[],limit=500,select,after){
    const where=filters.map(([key,op,value])=>({fieldFilter:{field:{fieldPath:key},op,value:encode(value)}}));
    const query={from:[{collectionId:collection}],limit};
    if(after)query.startAt={values:after,before:false};
    if(where.length)query.where=where.length===1?where[0]:{compositeFilter:{op:'AND',filters:where}};
    if(order.length)query.orderBy=order.map(([fieldPath,direction])=>({field:{fieldPath},direction}));
    if(select)query.select={fields:select.map(fieldPath=>({fieldPath}))};
    const rows=await call(root()+':runQuery',{structuredQuery:query});
    return rows.filter(r=>r.document).map(r=>({...unpack(r.document.fields),_id:r.document.name.split('/').pop()}));
  }
};
export async function mutate(path,update){
  for(let i=0;i<5;i++){
    const old=await db.get(path);
    const value=await update(old?.data);
    if(!value)return old?.data;
    try{await db.write([{path,data:value,version:old?.version}]);return value}
    catch(e){if(e.status!==409||i===4)throw e}
  }
}
