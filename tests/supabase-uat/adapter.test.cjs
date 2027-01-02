const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createClient}=require('@supabase/supabase-js');
const {createAuthAdapter,createDocumentStore}=require('../../supabase-uat/adapter.cjs');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json'}});
const base64=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const jwt=id=>`${base64({alg:'HS256',typ:'JWT'})}.${base64({sub:id,exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})}.synthetic`;
function harness(){
 const calls=[];let handler=null;
 const fetch=async(input,init)=>{
  const url=new URL(typeof input==='string'?input:input.url);const method=init?.method||'GET';const body=init?.body?JSON.parse(init.body):null;
  const call={url,method,body,headers:new Headers(init?.headers)};calls.push(call);
  if(handler){const response=await handler(call);if(response)return response;}
  if(url.pathname==='/auth/v1/token'){
   if(body.password==='wrong')return json({error_code:'invalid_credentials',msg:'Invalid login credentials'},400);
   const id=body.email.startsWith('a@')?A:B;
   return json({access_token:jwt(id),refresh_token:'synthetic-refresh-'+id,expires_in:3600,token_type:'bearer',user:{id,email:body.email,aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:'2027-01-02T00:00:00Z'}});
  }
  if(url.pathname==='/auth/v1/signup')return json({id:A,email:body.email,aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:'2027-01-02T00:00:00Z'});
  if(url.pathname==='/auth/v1/recover')return json({});
  if(url.pathname==='/auth/v1/user'&&method==='PUT')return json({id:A,email:'a@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:'2027-01-02T00:00:00Z'});
  if(url.pathname==='/auth/v1/user'&&method==='GET'){
   const token=(call.headers.get('authorization')||'').replace(/^Bearer /,'');const sub=JSON.parse(Buffer.from(token.split('.')[1]||'e30','base64url').toString()).sub;
   return sub?json({id:sub,email:'x@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:'2027-01-02T00:00:00Z'}):json({msg:'invalid'},401);
  }
  if(url.pathname==='/auth/v1/logout')return new Response(null,{status:204});
  if(url.pathname==='/rest/v1/leg_documents'){
   if(method==='POST')return json({payload:body.payload},201);
   if(method==='DELETE')return new Response(null,{status:204});
   if(url.searchParams.get('document_key')==='eq.missing')return json([]);
   if(url.searchParams.get('select')==='document_key,payload')return json([{document_key:'piliers-v1-2027-01-02',payload:{synthetic:true}}]);
   return json([{payload:{synthetic:true}}]);
  }
  return json({message:'unexpected test endpoint'},500);
 };
 const client=createClient('https://synthetic.invalid','synthetic-publishable-not-a-real-key',{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{fetch}});
 return {client,calls,setHandler:f=>{handler=f;}};
}
const login=(auth,email='a@example.invalid')=>auth.signIn(email,'synthetic-password');
test('Auth adapter forwards sign-in, signup, reset and logout; errors are not swallowed',async()=>{
 const {client,calls}=harness(),auth=createAuthAdapter(client);
 assert.equal((await auth.signIn('a@example.invalid','synthetic-password')).user.id,A);
 assert.equal((await auth.getSession()).user.id,A);
 await assert.rejects(auth.signIn('a@example.invalid','wrong'),/Invalid login credentials/);
 await auth.resetPassword('a@example.invalid');assert.ok(calls.some(c=>c.url.pathname==='/auth/v1/recover'));
 await auth.updatePassword('new-synthetic-password');assert.ok(calls.some(c=>c.url.pathname==='/auth/v1/user'&&c.method==='PUT'));
 const events=[];const unsubscribe=auth.onAuthStateChange(event=>events.push(event));
 await auth.signOut();assert.equal(await auth.getSession(),null);assert.ok(events.includes('SIGNED_OUT'));unsubscribe();
 const signUp=await auth.signUp('a@example.invalid','synthetic-password');assert.equal(signUp.session,null);assert.equal(signUp.user.id,A);
});
test('real Supabase JS query contract includes owner constraints and exact key, upserts and paginated lists',async()=>{
 const {client,calls}=harness(),auth=createAuthAdapter(client);await login(auth);
 const store=createDocumentStore(client,A);
 assert.deepEqual(await store.get('piliers-v1-2027-01-02'),{synthetic:true});
 assert.equal(await store.get('missing'),null);
 assert.deepEqual(await store.put('piliers-v1-2027-01-02',{synthetic:'updated'}),{synthetic:'updated'});
 assert.deepEqual(await store.list('piliers-v1-'),[{key:'piliers-v1-2027-01-02',payload:{synthetic:true}}]);
 await store.remove('piliers-v1-2027-01-02');
 const docs=calls.filter(c=>c.url.pathname==='/rest/v1/leg_documents');
 for(const c of docs.filter(c=>c.method!=='POST'))assert.equal(c.url.searchParams.get('owner_id'),'eq.'+A);
 const put=docs.find(c=>c.method==='POST');assert.equal(put.url.searchParams.get('on_conflict'),'owner_id,document_key');assert.equal(put.body.owner_id,A);
 assert.equal(docs.find(c=>c.url.searchParams.get('select')==='document_key,payload').url.searchParams.get('document_key'),'like.piliers-v1-%');
 assert.ok(docs.find(c=>c.method==='DELETE').url.searchParams.get('document_key').startsWith('eq.'));
 await assert.rejects(store.put('bad/key',{}),/invalid document key/i);
 await assert.rejects(store.put('valid-key',[]),/payload/i);
});
test('session guard fails before request, and after an in-flight account change',async()=>{
 const {client,calls,setHandler}=harness(),auth=createAuthAdapter(client),store=createDocumentStore(client,A);
 await assert.rejects(store.get('valid-key'),/session changed/i);
 assert.equal(calls.filter(c=>c.url.pathname==='/rest/v1/leg_documents').length,0);
 await login(auth);
 let release,started;const began=new Promise(r=>started=r);
 setHandler(async c=>{if(c.url.pathname==='/rest/v1/leg_documents'){started();await new Promise(r=>release=r);return json([{payload:{synthetic:'old account'}}]);}});
 const pending=store.get('valid-key');await began;await login(auth,'b@example.invalid');release();await assert.rejects(pending,/session changed/i);
 await assert.rejects(store.remove('valid-key'),/session changed/i);
});
test('server authorization error surfaces without fallback or false success',async()=>{
 const {client,setHandler}=harness(),auth=createAuthAdapter(client);await login(auth);
 setHandler(async c=>c.url.pathname==='/rest/v1/leg_documents'?json({code:'42501',message:'permission denied'},403):null);
 const store=createDocumentStore(client,A);await assert.rejects(store.get('valid-key'),/permission denied/);
 await assert.rejects(store.put('valid-key',{}),/permission denied/);
});

test('list uses keyset pagination and escapes underscores; invalid JSON never leaves the client',async()=>{
 const {client,calls,setHandler}=harness(),auth=createAuthAdapter(client);await login(auth);const store=createDocumentStore(client,A);
 const rows=Array.from({length:101},(_,i)=>({document_key:'prefix_'+String(i).padStart(3,'0'),payload:{n:i}}));
 setHandler(async c=>{if(c.url.pathname!='/rest/v1/leg_documents')return null;const gt=c.url.searchParams.getAll('document_key').find(x=>x.startsWith('gt.'));return json(gt?rows.slice(100):rows.slice(0,100));});
 assert.equal((await store.list('prefix_')).length,101);
 assert.ok(calls.some(c=>c.url.searchParams.getAll('document_key').includes('like.prefix\\_%')));
 assert.ok(calls.some(c=>c.url.searchParams.getAll('document_key').includes('gt.prefix_099')));
 const before=calls.length;await assert.rejects(store.put('key',{n:NaN}),/payload/i);await assert.rejects(store.put('key',{n:undefined}),/payload/i);await assert.rejects(store.put('key',{n:new Date()}),/payload/i);assert.equal(calls.length,before);
});

const {createDocumentBackend}=require('../../supabase-uat/adapter.cjs');
test('document backend: batch goes through the leg_apply_documents RPC only, validated before sending',async()=>{
 const {client,calls,setHandler}=harness(),auth=createAuthAdapter(client);await login(auth);const backend=createDocumentBackend(client,A);
 setHandler(async c=>c.url.pathname==='/rest/v1/rpc/leg_apply_documents'?json(c.body.ops.length):null);
 const ops=[{op:'set',key:'a',payload:{x:1}},{op:'merge',key:'b',payload:{y:{z:2}}},{op:'delete',key:'c'}];
 assert.equal(await backend.apply(ops),3);
 const rpc=calls.filter(c=>c.url.pathname==='/rest/v1/rpc/leg_apply_documents');assert.equal(rpc.length,1);assert.deepEqual(rpc[0].body,{ops});
 assert.equal(calls.filter(c=>c.url.pathname==='/rest/v1/leg_documents'&&c.method!=='GET').length,0,'no per-document write outside the atomic RPC');
 const before=calls.length;
 for(const bad of [[],Array.from({length:51},(_,i)=>({op:'set',key:'k'+i,payload:{}})),[{op:'set',key:'bad key',payload:{}}],[{op:'merge',key:'a',payload:[1]}],[{op:'delete',key:'a',payload:{}}],[{op:'set',key:'a',payload:{d:new Date()}}],[{op:'upsert',key:'a',payload:{}}],[{op:'set',key:'a',payload:{n:undefined}}],null])
  await assert.rejects(backend.apply(bad),/operation|payload|key/i);
 assert.equal(calls.length,before,'invalid batches never reach the network');
 setHandler(async c=>c.url.pathname==='/rest/v1/rpc/leg_apply_documents'?json(1):null);await assert.rejects(backend.apply(ops),/Unexpected batch result/);
});
test('document backend: owner-scoped range reads with inclusive bounds and keyset paging; server errors surface',async()=>{
 const {client,calls,setHandler}=harness(),auth=createAuthAdapter(client);await login(auth);const backend=createDocumentBackend(client,A);
 const rows=Array.from({length:101},(_,i)=>({document_key:'p-'+String(i).padStart(3,'0'),payload:{n:i}}));
 setHandler(async c=>{if(c.url.pathname!=='/rest/v1/leg_documents')return null;const keys=c.url.searchParams.getAll('document_key');return json(keys.some(x=>x.startsWith('gt.'))?rows.slice(100):rows.slice(0,100));});
 assert.equal((await backend.range('p-','p-\uf8ff')).length,101);
 const reads=calls.filter(c=>c.url.pathname==='/rest/v1/leg_documents');assert.equal(reads.length,2);
 for(const c of reads){assert.equal(c.url.searchParams.get('owner_id'),'eq.'+A);assert.ok(c.url.searchParams.getAll('document_key').includes('lte.p-\uf8ff'));assert.equal(c.url.searchParams.get('order'),'document_key.asc');}
 assert.ok(reads[0].url.searchParams.getAll('document_key').includes('gte.p-'));assert.ok(reads[1].url.searchParams.getAll('document_key').includes('gt.p-099'));
 setHandler(async c=>c.url.pathname==='/rest/v1/leg_documents'?json([{document_key:'zzz',payload:{}}]):null);
 await assert.rejects(backend.range('p-','p-~'),/Invalid document result/);
 setHandler(async c=>c.url.pathname==='/rest/v1/rpc/leg_apply_documents'?json({code:'42501',message:'permission denied for function'},403):null);
 await assert.rejects(backend.apply([{op:'set',key:'a',payload:{}}]),/permission denied/);
});
test('document backend: session guard before and after a request, including the RPC',async()=>{
 const {client,calls,setHandler}=harness(),auth=createAuthAdapter(client),backend=createDocumentBackend(client,A);
 await assert.rejects(backend.apply([{op:'set',key:'a',payload:{}}]),/session changed/i);assert.equal(calls.filter(c=>c.url.pathname.startsWith('/rest/')).length,0);
 await login(auth);let release,started;const began=new Promise(r=>started=r);
 setHandler(async c=>{if(c.url.pathname==='/rest/v1/rpc/leg_apply_documents'){started();await new Promise(r=>release=r);return json(1);}});
 const pending=backend.apply([{op:'set',key:'a',payload:{}}]);await began;await login(auth,'b@example.invalid');release();await assert.rejects(pending,/session changed/i);
 assert.throws(()=>createDocumentBackend(client,'not-a-uuid'),/owner/i);
});

test('revoked session: writes are refused before any data request, reads keep the local guard, no silent fallback',async()=>{
 const {client,calls,setHandler}=harness(),auth=createAuthAdapter(client);await login(auth,'a@example.invalid');
 const store=createDocumentStore(client,A);
 setHandler(call=>call.url.pathname==='/auth/v1/user'&&call.method==='GET'?json({code:403,error_code:'session_not_found',msg:'Session from session_id claim in JWT does not exist'},403):null);
 const before=calls.filter(c=>c.url.pathname.startsWith('/rest/')).length;
 await assert.rejects(store.put('valid-key',{synthetic:true}),/session changed/i);
 await assert.rejects(store.remove('valid-key'),/session changed/i);
 assert.equal(calls.filter(c=>c.url.pathname.startsWith('/rest/')).length,before,'no data request was sent for a revoked session');
 const backend=createDocumentBackend(client,A);
 await assert.rejects(backend.apply([{op:'set',key:'a',payload:{}}]),/session changed/i);
 assert.equal(calls.filter(c=>c.url.pathname.startsWith('/rest/')).length,before);
});
test('a session of another account is refused for writes even if the local store still shows the owner',async()=>{
 const {client,calls,setHandler}=harness(),auth=createAuthAdapter(client);await login(auth,'a@example.invalid');
 const store=createDocumentStore(client,A);
 setHandler(call=>call.url.pathname==='/auth/v1/user'&&call.method==='GET'?json({id:B,email:'b@example.invalid',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},created_at:'2027-01-02T00:00:00Z'}):null);
 await assert.rejects(store.put('valid-key',{synthetic:true}),/session changed/i);
 assert.equal(calls.filter(c=>c.url.pathname.startsWith('/rest/')).length,0);
});
