'use strict';
const {randomBytes,createHash,createCipheriv,createDecipheriv}=require('node:crypto');
const C=require('../coros-logic');
const ORIGIN='https://legeneral.org', REDIRECT=ORIGIN+'/', COROS='https://mcpeu.coros.com', RESOURCE=COROS+'/mcp';
const STATE=/^lgc_[A-Za-z0-9_-]{43}$/, codeOk=v=>typeof v==='string'&&v.length>0&&v.length<=4096&&!/[\x00-\x20]/.test(v);
const digest=s=>createHash('sha256').update(s).digest('hex');
const random=()=>randomBytes(32).toString('base64url');
function sealer(secret){
 const key=Buffer.from(secret||'','base64');if(key.length!==32)throw Error('key configuration');
 const aad=uid=>Buffer.from('le-general:coros:v1:'+uid);
 return {pack(uid,obj){const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',key,iv);c.setAAD(aad(uid));const payload=Buffer.concat([c.update(JSON.stringify(obj),'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),payload]).toString('base64url');},
 unpack(uid,raw){const p=Buffer.from(raw,'base64url');if(p.length<29)throw Error();const d=createDecipheriv('aes-256-gcm',key,p.subarray(0,12));d.setAAD(aad(uid));d.setAuthTag(p.subarray(12,28));return JSON.parse(Buffer.concat([d.update(p.subarray(28)),d.final()]).toString('utf8'));}};
}
function parseMcp(raw,id){
 if(typeof raw!=='string'||raw.length>250000)throw Error('invalid MCP');
 let messages=[];
 try{messages=[JSON.parse(raw)];}catch(_){
  for(const event of raw.split(/\r?\n\r?\n/)){const data=event.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n');if(data)messages.push(JSON.parse(data));}
 }
 const m=messages.find(x=>x?.id===id&&x.jsonrpc==='2.0');if(!m||m.error||!m.result||m.result.isError)throw Error('MCP result unavailable');
 return m.result;
}
class CorosError extends Error{constructor(status,error){super(error);this.status=status;this.publicError=error;}}
function validBody(b){
 if(!b||typeof b!=='object'||Array.isArray(b))return false;
 const keys=Object.keys(b).length;
 if(['begin','status','disconnect'].includes(b.action))return keys===1;
 if(b.action==='finish')return keys===3&&STATE.test(b.state||'')&&codeOk(b.code);
 if(b.action==='sync')return keys===2&&C.validDate(b.date);
 return false;
}
function makeEndpoint({ready,authenticate,execute}){
 return async function(req,res){
  const reply=(status,error)=>res.status(status).json({error});
  res.setHeader('Cache-Control','no-store');res.setHeader('Vary','Origin');
  if(req.headers.origin!==ORIGIN)return reply(403,'origin_not_allowed');
  res.setHeader('Access-Control-Allow-Origin',ORIGIN);
  if(req.method==='OPTIONS'){res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');return res.status(204).end();}
  if(req.method!=='POST')return reply(405,'method_not_allowed');
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return reply(415,'unsupported_type');
  if(!validBody(req.body))return reply(400,'invalid_request');
  if(!ready())return reply(503,'coros_unavailable');
  const token=/^Bearer ([\w.-]{1,8192})$/.exec(req.headers.authorization||'')?.[1];
  if(!token)return reply(401,'authentication_required');
  try{const uid=await authenticate(token);if(!uid)return reply(401,'authentication_required');return res.status(200).json(await execute(uid,req.body));}
  catch(e){return e instanceof CorosError?reply(e.status,e.publicError):reply(503,'coros_unavailable');}
 };
}
function production(config=process.env,fetcher=globalThis.fetch,now=Date.now){
 const hdr={Accept:'application/json','Content-Type':'application/json'};
 const token=()=>config.UPSTASH_REDIS_REST_TOKEN||config.KV_REST_API_TOKEN;
 const redisUrl=()=>{const u=new URL(config.UPSTASH_REDIS_REST_URL||config.KV_REST_API_URL);if(u.protocol!=='https:'||!u.hostname.endsWith('.upstash.io')||u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error();return u.href;};
 const vault=()=>sealer(config.COROS_SESSION_KEY);
 const ready=()=>{try{return config.COROS_LIVE_ENABLED==='1'&&!!config.NUTRITION_FIREBASE_WEB_API_KEY&&!!redisUrl()&&!!token()&&!!vault();}catch(_){return false;}};
 async function redis(...command){
  const r=await fetcher(redisUrl(),{method:'POST',headers:{...hdr,Authorization:'Bearer '+token()},body:JSON.stringify(command),redirect:'error',signal:AbortSignal.timeout(6000)});
  if(!r.ok)throw Error();const j=await r.json();if(j.error)throw Error();return j.result;
 }
 async function authenticate(idToken){
  const u=new URL('https://identitytoolkit.googleapis.com/v1/accounts:lookup');u.searchParams.set('key',config.NUTRITION_FIREBASE_WEB_API_KEY);
  const r=await fetcher(u,{method:'POST',headers:hdr,body:JSON.stringify({idToken}),redirect:'error',signal:AbortSignal.timeout(5000)});
  if([400,401,403].includes(r.status))return null;if(!r.ok)throw Error();
  const users=(await r.json()).users,uid=users?.[0]?.localId;
  return Array.isArray(users)&&users.length===1&&!users[0]?.disabled&&typeof uid==='string'&&uid.length>0&&uid.length<=128&&!uid.includes('/')?uid:null;
 }
 async function corosPost(path,body,form=false){
  const r=await fetcher(COROS+path,{method:'POST',headers:{Accept:'application/json','Content-Type':form?'application/x-www-form-urlencoded':'application/json'},body:form?new URLSearchParams(body):JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(15000)});
  if(!r.ok){if([400,401,403].includes(r.status)&&path==='/oauth2/token')throw new CorosError(409,'reconnect_required');throw Error();}
  return path==='/oauth2/revoke'?true:r.json();
 }
 const key=(uid,suffix)=>'le-general:coros:v1:'+digest(uid)+':'+suffix;
 async function save(uid,credentials){
  const ttl=credentials.refresh_token?180*86400:Math.max(1,Math.min(30*86400,Math.floor((credentials.expiresAt-now())/1000)));
  await redis('SET',key(uid,'connection'),vault().pack(uid,credentials),'EX',ttl);
 }
 function normalizeTokens(response,client,prior={}){
  if(!codeOk(response?.access_token)||!/^(bearer)$/i.test(response.token_type||'Bearer'))throw Error();
  const seconds=Number(response.expires_in);
  return {client_id:client,access_token:response.access_token,refresh_token:codeOk(response.refresh_token)?response.refresh_token:prior.refresh_token||null,expiresAt:now()+(Number.isFinite(seconds)&&seconds>0?Math.min(seconds,30*86400):3600)*1000};
 }
 async function locked(uid,fn){
  const lock=key(uid,'lock'),nonce=random();
  if(await redis('SET',lock,nonce,'NX','EX',120)!=='OK')throw new CorosError(409,'busy');
  try{return await fn();}finally{try{await redis('EVAL',"if redis.call('GET',KEYS[1]) == ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",1,lock,nonce);}catch(_){}}
 }
 async function querySleep(access,date,deadline){
  let session,protocol='2025-03-26';
  async function rpc(method,params,id,timeout=15000){
   const headers={Authorization:'Bearer '+access,'Content-Type':'application/json',Accept:'application/json, text/event-stream','MCP-Protocol-Version':protocol};
   if(session)headers['Mcp-Session-Id']=session;
   const body={jsonrpc:'2.0',method,params};if(id!==undefined)body.id=id;
   const r=await fetcher(RESOURCE,{method:'POST',headers,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(timeout)});
   if(r.status===401||r.status===403)throw new CorosError(409,'reconnect_required');
   if(!r.ok)throw Error();session=r.headers.get('mcp-session-id')||session;
   if(id===undefined)return null;return parseMcp(await r.text(),id);
  }
  const init=await rpc('initialize',{protocolVersion:protocol,capabilities:{},clientInfo:{name:'Le Général',version:'1.0'}},1);
  if(typeof init.protocolVersion!=='string'||!/^20\d\d-\d\d-\d\d$/.test(init.protocolVersion))throw Error();
  protocol=init.protocolVersion;await rpc('notifications/initialized',{},undefined);
  const day=date.replace(/-/g,'');
  const result=await rpc('tools/call',{name:'querySleepOverview',arguments:{startDate:day,endDate:day}},2);
  const texts=(Array.isArray(result.content)?result.content:[]).filter(x=>x?.type==='text'&&typeof x.text==='string').map(x=>x.text);
  // No raw provider content, no other metrics, no prompt execution.
  const text=texts.join('\n');
  const parsed=C.parseOverview(text,date);
  if(!parsed)return {sleep:null,reason:C.emptyReason(text,date)};
  // Overview is authoritative. Stages are optional and bounded: a provider
  // error or unknown presentation must not prevent the existing import.
  const remaining=deadline-now()-7000;
  if(parsed?.startLocal&&parsed?.endLocal&&remaining>=1000)try{
   const detail=await rpc('tools/call',{name:'querySleepStages',arguments:{startDate:day,endDate:day}},3,Math.min(5000,remaining));
   const structured=C.parseStages(detail.structuredContent,parsed);
   const stageText=(Array.isArray(detail.content)?detail.content:[]).filter(x=>x?.type==='text'&&typeof x.text==='string').map(x=>x.text).join('\n');
   const timeline=structured||C.parseStages(stageText,parsed);
   if(timeline)parsed.timeline=timeline;
  }catch(_){}
  // Missing response vs unknown format: no invented results, keep previous data.
  return {sleep:parsed};
 }
 async function execute(uid,b){
  const connKey=key(uid,'connection'),deadline=now()+45000;
  if(b.action==='status')return {connected:!!await redis('GET',connKey)};
  return locked(uid,async()=>{
   const stored=await redis('GET',connKey);
   if(b.action==='begin'){
    if(stored)throw new CorosError(409,'already_connected');
    if(await redis('SET',key(uid,'begin-rate'),'1','NX','EX',60)!=='OK')throw new CorosError(429,'rate_limited');
    const registration=await corosPost('/connect/register',{client_name:'Le Général',redirect_uris:[REDIRECT],token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token'],response_types:['code'],scope:'mcp.tools offline_access'});
    if(!codeOk(registration.client_id)||registration.token_endpoint_auth_method&&registration.token_endpoint_auth_method!=='none')throw Error();
    const verifier=random(),state='lgc_'+random();
    await redis('SET',key(uid,'state:'+digest(state)),vault().pack(uid,{client_id:registration.client_id,verifier}),'EX',900);
    const u=new URL(COROS+'/oauth2/authorize');
    u.search=new URLSearchParams({response_type:'code',client_id:registration.client_id,redirect_uri:REDIRECT,scope:'mcp.tools offline_access',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256',resource:RESOURCE}).toString();
    return {authorizationUrl:u.href};
   }
   if(b.action==='finish'){
    if(stored)throw new CorosError(409,'already_connected');
    const state=await redis('GETDEL',key(uid,'state:'+digest(b.state)));if(!state)throw new CorosError(409,'invalid_state');
    const {client_id,verifier}=vault().unpack(uid,state);
    const response=await corosPost('/oauth2/token',{grant_type:'authorization_code',code:b.code,client_id,redirect_uri:REDIRECT,code_verifier:verifier,resource:RESOURCE},true);
    await save(uid,normalizeTokens(response,client_id));return {connected:true};
   }
   if(b.action==='disconnect'){
    let revoked=true;
    if(stored){const c=vault().unpack(uid,stored);for(const [hint,t] of [['refresh_token',c.refresh_token],['access_token',c.access_token]])if(t)try{await corosPost('/oauth2/revoke',{client_id:c.client_id,token:t,token_type_hint:hint},true);}catch(_){revoked=false;}}
    await redis('DEL',connKey);return {connected:false,revoked};
   }
   if(!stored)throw new CorosError(409,'reconnect_required');
   if(await redis('SET',key(uid,'sync-rate'),'1','NX','EX',30)!=='OK')throw new CorosError(429,'rate_limited');
   let c=vault().unpack(uid,stored);
   if(c.expiresAt<=now()+60000){
    if(!c.refresh_token)throw new CorosError(409,'reconnect_required');
    const response=await corosPost('/oauth2/token',{grant_type:'refresh_token',client_id:c.client_id,refresh_token:c.refresh_token,resource:RESOURCE},true);
    c=normalizeTokens(response,c.client_id,c);await save(uid,c);
   }
   return {connected:true,...await querySleep(c.access_token,b.date,deadline)};
  });
 }
 return makeEndpoint({ready,authenticate,execute});
}
module.exports=production();
module.exports.makeEndpoint=makeEndpoint;
module.exports.sealer=sealer;
module.exports.parseMcp=parseMcp;
module.exports.production=production;
