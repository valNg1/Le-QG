/* An isolated local recipe store. Never a production auth or database implementation. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.MobileUatDb=factory();})(typeof self!=='undefined'?self:this,function(){
 'use strict';
 const nativeKey=k=>k.startsWith('piliers-hc-');
 // Same limits as the server (public.leg_document_payload_error). The server is the authority; this only fails fast.
 const MAX_DOCUMENT_BYTES=262144,MAX_DEPTH=16;
 const copy=x=>structuredClone(x);
 const keyOf=k=>{if(typeof k!=='string'||!/^[A-Za-z0-9._:-]{1,255}$/.test(k))throw Error('Invalid document key');return k;};
 const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
 function ensureJson(value,seen=new Set(),level=0){
  if(value===null||typeof value==='boolean'||typeof value==='string'||(typeof value==='number'&&Number.isFinite(value)))return;
  if(!value||typeof value!=='object'||seen.has(value))throw Error('Invalid payload');
  if(!Array.isArray(value)&&Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)throw Error('Invalid payload');
  if(level>MAX_DEPTH)throw Error('Document nesting too deep');
  seen.add(value);if(Array.isArray(value)){for(const v of value)ensureJson(v,seen,level+1);}else for(const [k,v] of Object.entries(value)){if(k==='__proto__'||k==='constructor'||k==='prototype')throw Error('Invalid field');ensureJson(v,seen,level+1);}seen.delete(value);
 }
 const ensureSize=value=>{if(new TextEncoder().encode(JSON.stringify(value)).length>MAX_DOCUMENT_BYTES)throw Error('Document too large');};
 function merge(a,b){const out=plain(a)?copy(a):{};for(const [k,v] of Object.entries(b)){
  if(k==='__proto__'||k==='constructor'||k==='prototype')throw Error('Invalid field');
  out[k]=plain(v)&&plain(out[k])?merge(out[k],v):copy(v);
 }return out;}
 function createUatDb({storage,account,getAccount}){
  if(!['A','B'].includes(account))throw Error('Invalid synthetic account');
  const bucket='lg-mobile-uat-v1-'+account,watchers=new Set(),preview=new Map();let closed=false;
  const guard=()=>{if(closed||getAccount()!==account)throw Error('Session terminée');};
  const readAll=()=>{guard();const raw=storage.getItem(bucket);const rows=raw===null?{}:JSON.parse(raw);if(!plain(rows))throw Error('Invalid local store');return rows;};
  const visible=()=>{const rows=readAll();for(const [k,v] of preview)rows[k]=copy(v);return rows;};
  const notify=()=>{for(const listener of watchers)queueMicrotask(()=>{if(watchers.has(listener))listener();});};
  const watch=(get,success,error)=>{guard();let live=true;const listener=()=>{if(!live||closed||getAccount()!==account)return;Promise.resolve().then(get).then(s=>{if(live&&!closed&&getAccount()===account)success(s);},e=>{if(live&&getAccount()===account)error?.(e);});};watchers.add(listener);queueMicrotask(listener);return()=>{live=false;watchers.delete(listener);};};
  function operation(ref,value,opts,kind){guard();if(ref?.owner!==account||ref?.tag!==tag)throw Error('Invalid owner/reference');const id=keyOf(ref.id);
   if(nativeKey(id)&&kind!=='delete')throw Error('Native preview is not persistent');if(kind==='set'){if(!plain(value))throw Error('Invalid payload');ensureJson(value);ensureSize(value);}return {id,kind,value:kind==='set'?copy(value):null,merge:opts?.merge===true};}
  function commit(ops){guard();let changed=false;const rows=readAll(),removed=[];for(const op of ops){if(nativeKey(op.id)){if(op.kind!=='delete')throw Error('Native preview is not persistent');removed.push(op.id);continue;}if(op.kind==='delete'){delete rows[op.id];changed=true;}else{rows[op.id]=op.merge?merge(rows[op.id],op.value):copy(op.value);changed=true;}}
   guard();if(changed)storage.setItem(bucket,JSON.stringify(rows));for(const id of removed)preview.delete(id);notify();}
  const tag=Symbol('local UAT only');
  function snap(id,rows){const exists=Object.hasOwn(rows,id),value=exists?copy(rows[id]):undefined;return {id,exists,ref:ref(id),data:()=>copy(value),metadata:{fromCache:false}};}
  function ref(id){guard();keyOf(id);const r={id,owner:account,tag,async get(){return snap(id,visible());},async set(value,opts){commit([operation(r,value,opts,'set')]);},async delete(){commit([operation(r,null,null,'delete')]);},onSnapshot(ok,err){return watch(()=>r.get(),ok,err);}};return Object.freeze(r);}
  function query(lower='',upper='\uffff'){
   return {startAt(v){return query(String(v),upper);},endAt(v){return query(lower,String(v));},async get(){let rows=visible();const docs=Object.keys(rows).filter(k=>k>=lower&&k<=upper).sort().map(k=>snap(k,rows));return {docs,forEach:cb=>docs.forEach(cb),metadata:{fromCache:false}};},onSnapshot(ok,err){return watch(()=>this.get(),ok,err);}};
  }
  return Object.freeze({collection(name){guard();if(name!=='users')throw Error('Unsupported collection');return{doc(id){guard();if(id!==account)throw Error('Invalid owner');return{collection(name){if(name!=='data')throw Error('Unsupported collection');return{doc:ref,orderBy:()=>query()};}};}};},batch(){guard();const ops=[];return{set(r,v,o){ops.push(operation(r,v,o,'set'));return this;},delete(r){ops.push(operation(r,null,null,'delete'));return this;},async commit(){commit(ops);}};},
   setNativePreview(day,value){guard();if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!plain(value))throw Error('Invalid native preview');preview.set('piliers-hc-'+day,copy(value));notify();},
   clearNativePreview(){guard();preview.clear();notify();},close(){closed=true;preview.clear();watchers.clear();}
  });
 }
 return {createUatDb};
});
