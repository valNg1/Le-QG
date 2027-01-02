/* LEG-0020 lot 2 — Firestore-shaped document layer over a Supabase backend.
   Same surface as mobile-app/src/uat-db.js (collection('users').doc(uid).collection('data'), batch, onSnapshot),
   so the cockpit (piliers-ui.js) keeps its code. Not loaded by production, not wired to a real project.
   The backend is injected: { get(key), range(lower, upper), apply(ops) } — see createDocumentBackend in adapter.cjs. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.SupabaseDb=factory();})(typeof self!=='undefined'?self:this,function(){
 'use strict';
 const MAX_OPS=50;
 // Same limits as the server (public.leg_document_payload_error). The server is the authority; this only fails fast.
 const MAX_DOCUMENT_BYTES=262144,MAX_DEPTH=16;
 const keyPattern=/^[A-Za-z0-9._:-]{1,255}$/;
 const nativeKey=k=>k.startsWith('piliers-hc-');
 const copy=x=>structuredClone(x);
 const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
 const keyOf=k=>{if(typeof k!=='string'||!keyPattern.test(k))throw Error('Invalid document key');return k;};
 function ensureJson(value,seen=new Set(),level=0){
  if(value===null||typeof value==='boolean'||typeof value==='string'||(typeof value==='number'&&Number.isFinite(value)))return;
  if(!value||typeof value!=='object'||seen.has(value))throw Error('Invalid payload');
  if(!Array.isArray(value)&&Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)throw Error('Invalid payload');
  if(level>MAX_DEPTH)throw Error('Document nesting too deep');
  seen.add(value);
  if(Array.isArray(value)){for(const v of value)ensureJson(v,seen,level+1);}
  else for(const [k,v] of Object.entries(value)){if(k==='__proto__'||k==='constructor'||k==='prototype')throw Error('Invalid field');ensureJson(v,seen,level+1);}
  seen.delete(value);
 }
 // Compact JSON is never larger than the server's stored text form, so this never refuses what the server accepts.
 const ensureSize=value=>{if(new TextEncoder().encode(JSON.stringify(value)).length>MAX_DOCUMENT_BYTES)throw Error('Document too large');};
 function createSupabaseDb({backend,account,getAccount}){
  if(!backend||typeof backend.get!=='function'||typeof backend.range!=='function'||typeof backend.apply!=='function')throw Error('Document backend required');
  if(typeof account!=='string'||!account)throw Error('Invalid account');
  const watchers=new Set(),preview=new Map();let closed=false,queue=Promise.resolve();
  const guard=()=>{if(closed||getAccount()!==account)throw Error('Session terminée');};
  const notify=()=>{for(const listener of watchers)queueMicrotask(()=>{if(watchers.has(listener))listener();});};
  const watch=(get,success,error)=>{guard();let live=true;
   const listener=()=>{if(!live||closed||getAccount()!==account)return;Promise.resolve().then(get).then(s=>{if(live&&!closed&&getAccount()===account)success(s);},e=>{if(live&&getAccount()===account)error?.(e);});};
   watchers.add(listener);queueMicrotask(listener);return()=>{live=false;watchers.delete(listener);};};
  const tag=Symbol('supabase document layer');
  function operation(ref,value,opts,kind){
   guard();if(ref?.owner!==account||ref?.tag!==tag)throw Error('Invalid owner/reference');const id=keyOf(ref.id);
   if(nativeKey(id)&&kind!=='delete')throw Error('Native preview is not persistent');
   if(kind==='set'){if(!plain(value))throw Error('Invalid payload');ensureJson(value);ensureSize(value);}
   return {id,kind,value:kind==='set'?copy(value):null,merge:opts?.merge===true};
  }
  async function commit(ops){
   guard();
   const remote=[],removed=[];
   for(const op of ops){
    if(nativeKey(op.id)){removed.push(op.id);continue;}
    remote.push(op.kind==='delete'?{op:'delete',key:op.id}:{op:op.merge?'merge':'set',key:op.id,payload:op.value});
   }
   // A batch is atomic on the server: it is sent whole or refused, never split.
   if(remote.length>MAX_OPS)throw Error('Batch too large ('+MAX_OPS+' operations maximum)');
   const run=queue.then(async()=>{guard();if(remote.length)await backend.apply(remote);guard();for(const id of removed)preview.delete(id);notify();});
   queue=run.catch(()=>{});
   return run;
  }
  async function readAll(lower,upper){
   guard();const rows=new Map();
   for(const {key,payload} of await backend.range(lower,upper))rows.set(key,copy(payload));
   guard();
   for(const [k,v] of preview)if(k>=lower&&(upper===null||k<=upper))rows.set(k,copy(v));
   return rows;
  }
  function snap(id,value){const exists=value!==undefined;return {id,exists,ref:ref(id),data:()=>copy(value),metadata:{fromCache:false}};}
  function ref(id){
   guard();keyOf(id);
   const r={id,owner:account,tag,
    async get(){guard();if(preview.has(id))return snap(id,preview.get(id));const p=await backend.get(id);guard();return snap(id,p===null||p===undefined?undefined:p);},
    async set(value,opts){await commit([operation(r,value,opts,'set')]);},
    async delete(){await commit([operation(r,null,null,'delete')]);},
    onSnapshot(ok,err){return watch(()=>r.get(),ok,err);}};
   return Object.freeze(r);
  }
  function query(lower='',upper=null){
   return {startAt(v){return query(String(v),upper);},endAt(v){return query(lower,String(v));},
    async get(){const rows=await readAll(lower,upper);const docs=[...rows.keys()].sort().map(k=>snap(k,rows.get(k)));return {docs,forEach:cb=>docs.forEach(cb),metadata:{fromCache:false}};},
    onSnapshot(ok,err){return watch(()=>this.get(),ok,err);}};
  }
  return Object.freeze({
   collection(name){guard();if(name!=='users')throw Error('Unsupported collection');return{doc(id){guard();if(id!==account)throw Error('Invalid owner');return{collection(name){if(name!=='data')throw Error('Unsupported collection');return{doc:ref,orderBy:()=>query()};}};}};},
   batch(){guard();const ops=[];return{set(r,v,o){ops.push(operation(r,v,o,'set'));return this;},delete(r){ops.push(operation(r,null,null,'delete'));return this;},async commit(){await commit(ops);}};},
   setNativePreview(day,value){guard();if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!plain(value))throw Error('Invalid native preview');preview.set('piliers-hc-'+day,copy(value));notify();},
   clearNativePreview(){guard();preview.clear();notify();},
   /* Re-read every open listener (foreground, reconnection). Cross-device push (Realtime) is a separate recipe. */
   refresh(){guard();notify();},
   close(){closed=true;preview.clear();watchers.clear();}
  });
 }
 return {createSupabaseDb,MAX_OPS};
});
