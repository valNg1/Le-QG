'use strict';
const {createHash}=require('node:crypto');
const {parsePhoto,mealId,photoId}=require('../nutrition-logic');
const {analyzePhoto,analyzeText}=require('../functions/openai-photo');

const origin='https://legeneral.org';
const project='le-qg-1a6e7';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const quotaScript=[
 "if redis.call('EXISTS',KEYS[3]) == 1 then return -1 end",
 "if tonumber(redis.call('GET',KEYS[1]) or '0') >= tonumber(ARGV[1]) then return 0 end",
 "if tonumber(redis.call('GET',KEYS[2]) or '0') >= tonumber(ARGV[2]) then return 0 end",
 "for i=1,2 do if redis.call('INCR',KEYS[i]) == 1 then redis.call('EXPIRE',KEYS[i],172800) end end",
 "redis.call('SET',KEYS[3],'1','EX',86400) return 1"
].join('\n');
const digest=text=>createHash('sha256').update(text).digest('hex');
const consentDoc='performance-nutrition-analysis-consent';

function makeEndpoint({ready,now,authenticate,read,reserve,estimate,estimateText}){
 return async function endpoint(req,res){
  const reply=(status,error)=>res.status(status).json({error});
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Vary','Origin');
  if(req.headers.origin!==origin)return reply(403,'origin_not_allowed');
  res.setHeader('Access-Control-Allow-Origin',origin);
  if(req.method==='OPTIONS'){
   res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
   res.setHeader('Access-Control-Allow-Headers','Authorization, Content-Type');
   return res.status(204).end();
  }
  if(req.method!=='POST'){res.setHeader('Allow','POST, OPTIONS');return reply(405,'method_not_allowed');}
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))return reply(415,'unsupported_type');
  if(!ready())return reply(503,'analysis_unavailable');
  const b=req.body;
  if(!b||typeof b!=='object'||Array.isArray(b))return reply(400,'invalid_request');
  const textMode=b.mode==='text',previewMode=b.mode==='photo_preview';
  let mealKey,photoKey,description,previewJpeg;
  if(textMode){
   if(Object.keys(b).length!==4||b.share!==true||typeof b.requestId!=='string'||!uuid.test(b.requestId)||
     typeof b.description!=='string'||b.description.length>160)return reply(400,'invalid_request');
   description=b.description.trim();
   if(description.length<2||/[\x00-\x1f\x7f]/.test(description))return reply(400,'invalid_request');
  }else if(previewMode){
   const withDescription=Object.hasOwn(b,'description');
   if(Object.keys(b).length!==(withDescription?5:4)||b.share!==true||typeof b.requestId!=='string'||!uuid.test(b.requestId))return reply(400,'invalid_request');
   try{previewJpeg=parsePhoto(b.jpeg);}catch(_){return reply(400,'invalid_photo');}
   if(withDescription){
    if(typeof b.description!=='string'||b.description.length>500)return reply(400,'invalid_request');
    description=b.description.trim();
    if(description.length<2||/[\x00-\x1f\x7f]/.test(description))return reply(400,'invalid_request');
   }
  }else{
   const withDescription=Object.hasOwn(b,'description')||Object.hasOwn(b,'share');
   if(withDescription){
    if(b.share!==true||typeof b.description!=='string'||b.description.length>500)return reply(400,'invalid_request');
    description=b.description.trim();
    if(description.length<2||/[\x00-\x1f\x7f]/.test(description))return reply(400,'invalid_request');
   }
   if(Object.keys(b).length!==(withDescription?5:3)||typeof b.id!=='string'||!uuid.test(b.id)||
     typeof b.revision!=='string'||!uuid.test(b.revision)||typeof b.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(b.date))return reply(400,'invalid_request');
   try{mealKey=mealId(b.date,b.id);photoKey=photoId(b.date,b.id);}
   catch(_){return reply(400,'invalid_request');}
  }
  const token=/^Bearer ([\w.-]{1,8192})$/.exec(req.headers.authorization||'')?.[1];
  if(!token)return reply(401,'authentication_required');
  try{
   const uid=await authenticate(token);
   if(!uid)return reply(401,'authentication_required');
   if(textMode){
    if(!estimateText)return reply(503,'analysis_unavailable');
    const usable=await reserve(uid,'text:'+b.requestId);
    if(usable===-1)return reply(409,'already_processed');
    if(usable===0)return reply(429,'quota_reached');
    if(usable!==1)return reply(503,'analysis_unavailable');
    const result=await estimateText(description);
    if(!result)return reply(503,'analysis_unavailable');
    return res.status(200).json({...result,state:result.estimate?'ready':'uncertain'});
   }
   const consent=await read(token,uid,consentDoc);
   if(consent?.enabled!==true||consent.provider!=='openai'||consent.version!==1)return reply(409,'consent_required');
   if(previewMode){
    const usable=await reserve(uid,'photo-preview:'+b.requestId);
    if(usable===-1)return reply(409,'already_processed');
    if(usable===0)return reply(429,'quota_reached');
    if(usable!==1)return reply(503,'analysis_unavailable');
    const result=await estimate(previewJpeg,description);
    if(!result)return reply(503,'analysis_unavailable');
    return res.status(200).json({...result,state:result.estimate?'ready':'uncertain'});
   }
   const meal=await read(token,uid,mealKey);
   if(meal?.date!==b.date||meal.id!==b.id||meal.hasPhoto!==true||meal.photoRevision!==b.revision||
      meal.analysis?.state!=='queued'||meal.analysis.revision!==b.revision)return reply(409,'photo_not_current');
   const photo=await read(token,uid,photoKey);
   const elapsed=now()-photo?.updated;
   if(photo?.revision!==b.revision||photo.id!==b.id||photo.date!==b.date||
      !Number.isFinite(elapsed)||elapsed< -10000||elapsed>300000)return reply(409,'photo_not_current');
   let jpeg;
   try{jpeg=parsePhoto(photo.jpeg);}catch(_){return reply(400,'invalid_photo');}
   const still=await read(token,uid,consentDoc);
   if(still?.enabled!==true||still.version!==1||still.provider!=='openai')return reply(409,'consent_required');
   const usable=await reserve(uid,b.revision);
   if(usable===-1)return reply(409,'already_processed');
   if(usable===0)return reply(429,'quota_reached');
   if(usable!==1)return reply(503,'analysis_unavailable');
   const result=await estimate(jpeg,description);
   if(!result)return reply(503,'analysis_unavailable');
   return res.status(200).json({...result,state:result.estimate?'ready':'uncertain',revision:b.revision});
  }catch(_){return reply(503,'analysis_unavailable');}
 };
}

function production(config=process.env,fetcher=globalThis.fetch,now=Date.now,report=entry=>console.warn('nutrition_upstream_failure',JSON.stringify(entry))){
 // Only allowlisted stage and HTTP status; never log credentials, bodies, identifiers, or user content.
 const rawFetch=fetcher;
 fetcher=async(url,options)=>{
  const host=new URL(url).hostname;
  const stage=host==='api.openai.com'?'openai':host==='identitytoolkit.googleapis.com'?'authentication':host==='firestore.googleapis.com'?'firestore':host.endsWith('.upstash.io')?'quota':'unknown';
  try{
   const response=await rawFetch(url,options);
   if(!response.ok)report({stage,status:response.status});
   return response;
  }catch(error){
   report({stage,status:'transport_error'});
   throw error;
  }
 };
 const authorize=()=>typeof config.NUTRITION_FIREBASE_WEB_API_KEY==='string'&&config.NUTRITION_FIREBASE_WEB_API_KEY.length>0;
 const headers={Accept:'application/json','Content-Type':'application/json'};
 const redisToken=()=>config.UPSTASH_REDIS_REST_TOKEN||config.KV_REST_API_TOKEN;
 const safeRedisUrl=()=>{
  const u=new URL(config.UPSTASH_REDIS_REST_URL||config.KV_REST_API_URL);
  if(u.protocol!=='https:'||!u.hostname.endsWith('.upstash.io')||u.port||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw Error();
  return u.href;
 };
 return makeEndpoint({
  ready:()=>{
   try{return config.NUTRITION_LIVE_ENABLED==='1'&&authorize()&&!!config.OPENAI_API_KEY&&!!config.NUTRITION_OPENAI_MODEL&&!!redisToken()&&!!safeRedisUrl();}
   catch(_){return false;}
  },now,
  authenticate:async token=>{
   const url=new URL('https://identitytoolkit.googleapis.com/v1/accounts:lookup');url.searchParams.set('key',config.NUTRITION_FIREBASE_WEB_API_KEY);
   const r=await fetcher(url,{method:'POST',headers,body:JSON.stringify({idToken:token}),redirect:'error',signal:AbortSignal.timeout(4500)});
   if(r.status===400||r.status===401||r.status===403)return null;
   if(!r.ok)throw Error();
   const users=(await r.json()).users;
   if(!Array.isArray(users)||users.length!==1||users[0]?.disabled===true)return null;
   const uid=users[0]?.localId;
   return typeof uid==='string'&&uid.length>0&&uid.length<=128&&!uid.includes('/')?uid:null;
  },
  read:async(token,uid,doc)=>{
   const path='https://firestore.googleapis.com/v1/projects/'+project+'/databases/(default)/documents/users/'+encodeURIComponent(uid)+'/data/'+encodeURIComponent(doc);
   const r=await fetcher(path,{headers:{Authorization:'Bearer '+token,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(4500)});
   if(r.status===404||r.status===401||r.status===403)return null;
   if(!r.ok)throw Error();
   const d=await r.json(),f=d.fields||{},a=f.analysis?.mapValue?.fields||{};
   return {id:f.id?.stringValue,date:f.date?.stringValue,hasPhoto:f.hasPhoto?.booleanValue,
    photoRevision:f.photoRevision?.stringValue,analysis:{state:a.state?.stringValue,revision:a.revision?.stringValue},
    enabled:f.enabled?.booleanValue,provider:f.provider?.stringValue,version:Number(f.version?.integerValue),
    revision:f.revision?.stringValue,jpeg:f.jpeg?.stringValue,updated:Date.parse(d.updateTime)};
  },
  reserve:async(uid,revision)=>{
   const key='le-general:nutrition:v1:',day=new Date(now()).toISOString().slice(0,10),user=digest(uid);
   const r=await fetcher(safeRedisUrl(),{method:'POST',
    headers:{...headers,Authorization:'Bearer '+redisToken()},
    body:JSON.stringify(['EVAL',quotaScript,3,key+'global:'+day,key+'user:'+day+':'+user,key+'revision:'+user+':'+revision,40,10]),
    redirect:'error',signal:AbortSignal.timeout(3500)});
   if(!r.ok)throw Error();
   return (await r.json()).result;
  },
  estimateText:async description=>{
   const result=await analyzeText(description,{key:config.OPENAI_API_KEY,model:config.NUTRITION_OPENAI_MODEL,fetch:fetcher,report:reason=>report({stage:'openai',status:reason})});
   if(!result)report({stage:'openai',status:'invalid_response'});
   return result;
  },
  estimate:async(jpeg,description)=>{
   const result=await analyzePhoto(jpeg,{key:config.OPENAI_API_KEY,model:config.NUTRITION_OPENAI_MODEL,fetch:fetcher,description,report:reason=>report({stage:'openai',status:reason})});
   if(!result)report({stage:'openai',status:'invalid_response'});
   return result;
  },
 });
}
module.exports=production();
module.exports.makeEndpoint=makeEndpoint;
module.exports.production=production;
module.exports.quotaScript=quotaScript;
