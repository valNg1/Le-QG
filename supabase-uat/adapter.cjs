/* LEG-0020 UAT interface; not loaded by production. Inject a configured Supabase client. */
'use strict';
const keyPattern=/^[A-Za-z0-9._:-]{1,255}$/;
const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const checked=({data,error})=>{if(error)throw new Error(error.message||'Supabase request failed');return data;};
function createAuthAdapter(client){
 if(!client?.auth)throw new TypeError('Supabase auth client required');
 const auth=client.auth;
 return Object.freeze({
  async signUp(email,password){return checked(await auth.signUp({email,password}));},
  async signIn(email,password){return checked(await auth.signInWithPassword({email,password}));},
  async resetPassword(email){return checked(await auth.resetPasswordForEmail(email));},
  async updatePassword(password){return checked(await auth.updateUser({password}));},
  async signOut(){checked(await auth.signOut());},
  async getSession(){return checked(await auth.getSession()).session;},
  onAuthStateChange(callback){const {data}=auth.onAuthStateChange(callback);return ()=>data.subscription.unsubscribe();}
 });
}
function ensureJson(value,seen=new Set()){
 if(value===null||typeof value==='boolean'||typeof value==='string'||(typeof value==='number'&&Number.isFinite(value)))return;
 if(!value||typeof value!=='object'||seen.has(value))throw new TypeError('Invalid JSON payload');
 if(!Array.isArray(value)&&Object.getPrototypeOf(value)!==Object.prototype&&Object.getPrototypeOf(value)!==null)throw new TypeError('Invalid JSON payload');
 seen.add(value);if(Array.isArray(value)){for(let i=0;i<value.length;i++)ensureJson(value[i],seen);}else for(const v of Object.values(value))ensureJson(v,seen);seen.delete(value);
}
// A revoked or replaced session still carries a token that the data API accepts until it expires, and getSession()
// only reads local storage. Before any write, ask the auth server whether this session still exists and is the owner's.
async function verifyWithServer(client,ownerId){
 const {data,error}=await client.auth.getUser();
 if(error||data?.user?.id!==ownerId)throw new Error('Session changed; reconnect before accessing documents.');
}
function createDocumentStore(client,ownerId){
 if(typeof ownerId!=='string'||!uuidPattern.test(ownerId))throw new TypeError('Invalid owner');
 const auth=createAuthAdapter(client);
 const keyOf=k=>{if(typeof k!=='string'||!keyPattern.test(k))throw new TypeError('Invalid document key');return k;};
 const assertSession=async()=>{if((await auth.getSession())?.user?.id!==ownerId)throw new Error('Session changed; reconnect before accessing documents.');};
 const request=async build=>{await assertSession();const result=await build();await assertSession();return checked(result);};
 const requestWrite=async build=>{await assertSession();await verifyWithServer(client,ownerId);const result=await build();await assertSession();return checked(result);};
 const table=()=>client.from('leg_documents');
 const scoped=()=>table().select('document_key,payload').eq('owner_id',ownerId);
 return Object.freeze({
  async get(key){keyOf(key);const data=await request(()=>table().select('payload').eq('owner_id',ownerId).eq('document_key',key).maybeSingle());return data?.payload??null;},
  async put(key,payload){keyOf(key);if(!payload||Array.isArray(payload)||typeof payload!=='object')throw new TypeError('Invalid JSON payload');ensureJson(payload);
   const data=await requestWrite(()=>table().upsert({owner_id:ownerId,document_key:key,payload},{onConflict:'owner_id,document_key'}).select('payload').single());return data.payload;},
  async remove(key){keyOf(key);await requestWrite(()=>table().delete().eq('owner_id',ownerId).eq('document_key',key));},
  async list(prefix=''){
   if(prefix!=='')keyOf(prefix);const all=[];let last=null;
   for(;;){const data=await request(()=>{let q=scoped();if(prefix)q=q.like('document_key',prefix.replaceAll('_','\\_')+'%');if(last!==null)q=q.gt('document_key',last);return q.order('document_key',{ascending:true}).limit(100);});
    if(!Array.isArray(data))throw new Error('Invalid document response');
    for(const row of data){if(typeof row.document_key!=='string'||!row.document_key.startsWith(prefix)||row.document_key===last)throw new Error('Invalid document result');all.push({key:row.document_key,payload:row.payload});}
    if(data.length<100)return all;last=data.at(-1).document_key;
   }
  }
 });
}
/* LEG-0020 lot 2: backend for supabase-db.js (range reads, atomic batches through leg_apply_documents). */
function createDocumentBackend(client,ownerId){
 if(typeof ownerId!=='string'||!uuidPattern.test(ownerId))throw new TypeError('Invalid owner');
 const auth=createAuthAdapter(client);
 const assertSession=async()=>{if((await auth.getSession())?.user?.id!==ownerId)throw new Error('Session changed; reconnect before accessing documents.');};
 const request=async build=>{await assertSession();const result=await build();await assertSession();return checked(result);};
 const requestWrite=async build=>{await assertSession();await verifyWithServer(client,ownerId);const result=await build();await assertSession();return checked(result);};
 const table=()=>client.from('leg_documents');
 const keyOf=k=>{if(typeof k!=='string'||!keyPattern.test(k))throw new TypeError('Invalid document key');return k;};
 return Object.freeze({
  async get(key){keyOf(key);const data=await request(()=>table().select('payload').eq('owner_id',ownerId).eq('document_key',key).maybeSingle());return data?.payload??null;},
  async range(lower,upper){
   if(lower!==''&&lower!==null)keyOf(lower);if(upper!==null&&upper!==undefined&&typeof upper!=='string')throw new TypeError('Invalid range');
   const all=[];let last=null;
   for(;;){
    const data=await request(()=>{let q=table().select('document_key,payload').eq('owner_id',ownerId);
     if(last!==null)q=q.gt('document_key',last);else if(lower)q=q.gte('document_key',lower);
     if(upper)q=q.lte('document_key',upper);
     return q.order('document_key',{ascending:true}).limit(100);});
    if(!Array.isArray(data))throw new Error('Invalid document response');
    for(const row of data){if(typeof row.document_key!=='string'||(lower&&row.document_key<lower)||(upper&&row.document_key>upper)||row.document_key===last)throw new Error('Invalid document result');all.push({key:row.document_key,payload:row.payload});}
    if(data.length<100)return all;last=data.at(-1).document_key;
   }
  },
  async apply(ops){
   if(!Array.isArray(ops)||ops.length<1||ops.length>50)throw new TypeError('Between 1 and 50 operations are required');
   for(const op of ops){
    if(!op||typeof op!=='object'||!['set','merge','delete'].includes(op.op))throw new TypeError('Invalid operation');
    keyOf(op.key);if(op.op==='delete'){if('payload' in op)throw new TypeError('Invalid operation');}
    else{if(!op.payload||Array.isArray(op.payload)||typeof op.payload!=='object')throw new TypeError('Invalid JSON payload');ensureJson(op.payload);}
   }
   const count=await requestWrite(()=>client.rpc('leg_apply_documents',{ops}));
   if(count!==ops.length)throw new Error('Unexpected batch result');
   return count;
  }
 });
}
module.exports={createAuthAdapter,createDocumentStore,createDocumentBackend};
