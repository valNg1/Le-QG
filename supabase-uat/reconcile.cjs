'use strict';
/* LEG-0020 lot 3 — reconciliation helpers for the migration rehearsal (synthetic data only).
   Implements steps 3 and 4 of docs/architecture/leg-supabase-migration-plan.md:
   idempotent import in batches, and reconciliation by account and key prefix with a SHA-256 of the canonical JSON.
   Nothing here reads a real export, and nothing it returns or logs contains a document value: differences are
   listed by key only. Not loaded by production. */
const crypto=require('node:crypto');

const KEY_PATTERN=/^[A-Za-z0-9._:-]{1,255}$/;
const MAX_BATCH=50;

function canonical(value){
 if(value===null||typeof value!=='object'){
  if(value===undefined||(typeof value==='number'&&!Number.isFinite(value))||typeof value==='function'||typeof value==='symbol'||typeof value==='bigint')throw Error('Value not representable as JSON');
  return JSON.stringify(value);
 }
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)throw Error('Value not representable as JSON');
 return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k])).join(',')+'}';
}
const sha256=text=>crypto.createHash('sha256').update(text,'utf8').digest('hex');
const digest=value=>sha256(canonical(value));

// Key family, e.g. "piliers-v1-2027-01-02" and "piliers-v1-settings" both belong to "piliers-v1-".
function prefixOf(key){
 const undated=key.replace(/\d{4}-\d{2}-\d{2}$/,'');
 const m=/^(.*[-:])[^-:]*$/.exec(undated);
 return m&&m[1]?m[1]:undated;
}

// Firestore Timestamp -> ISO-8601 UTC string, explicit and listed by path (never by value).
function convertFirestoreValues(doc){
 const converted=[];
 const walk=(value,at)=>{
  if(value===undefined)throw Error('Unsupported value at '+at);
  if(typeof value==='number'&&!Number.isFinite(value))throw Error('Unsupported value at '+at);
  if(value instanceof Date)throw Error('Unsupported value at '+at);
  if(value===null||typeof value!=='object')return value;
  if(Array.isArray(value))return value.map((v,i)=>walk(v,at+'['+i+']'));
  const keys=Object.keys(value);
  const s=value._seconds??value.seconds,n=value._nanoseconds??value.nanoseconds;
  if(keys.length===2&&Number.isInteger(s)&&Number.isInteger(n)&&('_seconds' in value||'seconds' in value)){
   converted.push(at);return new Date(s*1000+Math.floor(n/1e6)).toISOString();
  }
  const out={};for(const k of keys)out[k]=walk(value[k],at?at+'.'+k:k);return out;
 };
 return {value:walk(doc,''),converted};
}

// rows: {key: payload}. Returns per-key digests plus per-prefix and whole-account summaries.
function summarize(rows){
 const perKey={},byPrefix={};
 for(const key of Object.keys(rows).sort()){
  if(!KEY_PATTERN.test(key))throw Error('Invalid document key');
  perKey[key]=digest(rows[key]);
  const p=prefixOf(key);(byPrefix[p]??=[]).push(key+'\u0000'+perKey[key]);
 }
 const fold=lines=>({count:lines.length,sha256:sha256(lines.join('\n'))});
 const prefixes={};for(const [p,lines] of Object.entries(byPrefix))prefixes[p]=fold(lines);
 return {perKey,total:fold(Object.keys(perKey).map(k=>k+'\u0000'+perKey[k])),prefixes};
}

// source/target: {accountLabel: {key: payload}}. Differences are keys with a kind, never values.
function reconcile(source,target){
 const labels=[...new Set([...Object.keys(source),...Object.keys(target)])].sort();
 const accounts=labels.map(owner=>{
  const s=summarize(source[owner]??{}),t=summarize(target[owner]??{});
  const diffs=[];
  for(const k of Object.keys(s.perKey))if(!(k in t.perKey))diffs.push({key:k,kind:'missing'});else if(s.perKey[k]!==t.perKey[k])diffs.push({key:k,kind:'changed'});
  for(const k of Object.keys(t.perKey))if(!(k in s.perKey))diffs.push({key:k,kind:'extra'});
  const prefixes=[...new Set([...Object.keys(s.prefixes),...Object.keys(t.prefixes)])].sort().map(p=>({prefix:p,source:s.prefixes[p]??{count:0,sha256:null},target:t.prefixes[p]??{count:0,sha256:null},equal:s.prefixes[p]?.sha256===t.prefixes[p]?.sha256}));
  return {owner,source:s.total,target:t.total,equal:s.total.sha256===t.total.sha256&&diffs.length===0,prefixes,diffs:diffs.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0)};
 });
 return {ok:accounts.every(a=>a.equal),accounts};
}

// Idempotent import: one `set` per key (upsert), at most 50 per call, sorted so that a resume is deterministic.
// `apply(owner, ops)` performs one atomic batch. `from` resumes after an interruption. The journal has counts only.
async function importAccount({apply,owner,docs,batchSize=MAX_BATCH,from=0,stopAfter=Infinity}){
 if(!Number.isInteger(batchSize)||batchSize<1||batchSize>MAX_BATCH)throw Error('Batch size must be between 1 and 50');
 const keys=Object.keys(docs).sort(),journal=[];
 let done=0;
 for(let i=from*batchSize,b=from;i<keys.length&&done<stopAfter;i+=batchSize,b++){
  const ops=keys.slice(i,i+batchSize).map(key=>({op:'set',key,payload:docs[key]}));
  const n=await apply(owner,ops);
  journal.push({owner,batch:b,documents:n});done++;
 }
 return {journal,nextBatch:from+done,finished:(from+done)*batchSize>=keys.length};
}
module.exports={canonical,digest,sha256,prefixOf,convertFirestoreValues,summarize,reconcile,importAccount,MAX_BATCH};
