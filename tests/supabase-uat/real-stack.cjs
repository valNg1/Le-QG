/* End-to-end recipe: only an isolated loopback Supabase and Mailpit. No real accounts. */
'use strict';
const assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
const {createClient}=require('@supabase/supabase-js');
const {createAuthAdapter,createDocumentStore,createDocumentBackend}=require('../../supabase-uat/adapter.cjs');
const {createSupabaseDb}=require('../../supabase-uat/supabase-db.js');
function localUrl(raw){const u=new URL(raw);if(u.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(u.hostname)||u.username||u.password||u.pathname!=='/'||u.search||u.hash)throw new Error('Recipe must target loopback only');return u.origin;}
const api=localUrl(process.env.LEG_UAT_API_URL),mail=localUrl(process.env.LEG_UAT_MAIL_URL),key=process.env.LEG_UAT_PUBLIC_KEY;
if(!key||key.startsWith('sb_secret_'))throw new Error('A local publishable key is required');
if(key.split('.').length===3){const claims=JSON.parse(Buffer.from(key.split('.')[1],'base64url'));if(claims.role!=='anon')throw new Error('Expected anon key, never a service-role key');}
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const client=()=>createClient(api,key,options),wait=ms=>new Promise(r=>setTimeout(r,ms));
function ok(response,label){if(response.error)throw new Error(label+': '+(response.error.code||response.error.status||'request denied'));return response.data;}
// Compact JSON about 240 KB: the client lets it through, the server's stored text form exceeds 256 KiB and is refused.
const wideDoc=()=>{const o={};for(let i=0;i<22000;i++)o['k'+i]=1;return o;};
const password=()=>randomBytes(24).toString('base64url')+'Aa1!';
async function messageToken(email,kind){
 // The local testing SMTP server captures mail. No actual mail is sent.
 for(let i=0;i<60;i++){
  const res=await fetch(mail+'/view/latest.html?query='+encodeURIComponent('to:'+email));
  if(res.ok){const html=await res.text();for(const m of html.matchAll(/href=["']([^"']+)["']/gi)){
    const link=m[1].replace(/&amp;/g,'&');let u;try{u=new URL(link);}catch{continue;}
    if(u.protocol!=='http:'||!['localhost','127.0.0.1','[::1]'].includes(u.hostname)||u.port!==new URL(api).port||u.pathname!=='/auth/v1/verify')continue;
    if(u.searchParams.get('type')!==kind)continue;
    const token=u.searchParams.get('token');if(token)return token;
   }}else if(res.status!==404)throw new Error('Mailpit reply '+res.status);
  await wait(500);
 }
 throw new Error('Local email verification link not found: '+kind);
}
async function signUp(c,email,pwd){
 const auth=createAuthAdapter(c),result=await auth.signUp(email,pwd);
 assert.equal(result.session,null,'email must be verified before session');assert.ok(result.user?.id);
 const token=await messageToken(email,'signup');
 const verified=ok(await c.auth.verifyOtp({token_hash:token,type:'signup'}),'confirm email');assert.equal(verified.user.id,result.user.id);
 await auth.signOut();const signed=await auth.signIn(email,pwd);assert.equal(signed.user.id,result.user.id);
 return result.user.id;
}
async function run(){
 const nonce=randomUUID(),emailA=`recipe-a-${nonce}@example.test`,emailB=`recipe-b-${nonce}@example.test`,pwdA=password(),pwdB=password();
 const a=client(),b=client(),anonymous=client(),authA=createAuthAdapter(a),authB=createAuthAdapter(b);
 const uidA=await signUp(a,emailA,pwdA),uidB=await signUp(b,emailB,pwdB);assert.notEqual(uidA,uidB);
 console.log('PASS real signup, captured email confirmation, sign-in for two synthetic accounts');
 const storeA=createDocumentStore(a,uidA),storeB=createDocumentStore(b,uidB),doc='piliers-v1-2027-01-02';
 await storeA.put(doc,{synthetic:'A'});await storeB.put(doc,{synthetic:'B'});
 assert.deepEqual(await storeA.get(doc),{synthetic:'A'});assert.deepEqual(await storeB.get(doc),{synthetic:'B'});assert.equal(await storeA.get('missing'),null);
 await storeA.put(doc,{synthetic:'updated'});assert.deepEqual(await storeA.get(doc),{synthetic:'updated'});assert.deepEqual(await storeB.get(doc),{synthetic:'B'});
 assert.equal((await storeA.list('piliers-v1-')).length,1);
 await authA.signOut();await assert.rejects(storeA.get(doc),/Session changed/);await authA.signIn(emailA,pwdA);assert.deepEqual(await storeA.get(doc),{synthetic:'updated'});
 console.log('PASS real Data API persistence, independent accounts, logout, reconnect');
 // Exercise raw client, bypassing our UI/store guards to verify server authorization.
 const select=ok(await b.from('leg_documents').select('owner_id,payload').eq('owner_id',uidA),'cross-owner select');assert.deepEqual(select,[]);
 assert.ok((await b.from('leg_documents').insert({owner_id:uidA,document_key:'forged',payload:{synthetic:true}})).error,'foreign insert must fail');
 assert.deepEqual(ok(await b.from('leg_documents').update({payload:{synthetic:'bad'}}).eq('owner_id',uidA).select('document_key'),'cross-owner update'),[]);
 assert.deepEqual(ok(await b.from('leg_documents').delete().eq('owner_id',uidA).select('document_key'),'cross-owner delete'),[]);
 assert.ok((await a.from('leg_documents').update({owner_id:uidB}).eq('owner_id',uidA).eq('document_key',doc)).error,'owner move must fail');
 const publicResult=await anonymous.from('leg_documents').select('owner_id');assert.ok(publicResult.error||publicResult.data?.length===0,'anon must not read records');
 assert.deepEqual(await storeA.get(doc),{synthetic:'updated'});
 console.log('PASS real RLS: foreign select/insert/update/delete/owner change and anonymous reads refused');
 await ok(await a.from('leg_profiles').insert({owner_id:uidA,display_name:'Synthetic A'}),'insert profile A');
 await ok(await b.from('leg_profiles').insert({owner_id:uidB,display_name:'Synthetic B'}),'insert profile B');
 assert.deepEqual(ok(await b.from('leg_profiles').select('owner_id').eq('owner_id',uidA),'cross-owner profile read'),[]);
 await storeA.remove(doc);assert.equal(await storeA.get(doc),null);assert.deepEqual(await storeB.get(doc),{synthetic:'B'});
 console.log('PASS real profile isolation and owner-only document deletion');
 // LEG-0020 lot 2: the cockpit document layer (merge, atomic batches) on the real Data API, GoTrue sessions and RLS.
 const layerA=createSupabaseDb({backend:createDocumentBackend(a,uidA),account:uidA,getAccount:()=>uidA}),layerB=createSupabaseDb({backend:createDocumentBackend(b,uidB),account:uidB,getAccount:()=>uidB});
 const dataA=layerA.collection('users').doc(uidA).collection('data'),dataB=layerB.collection('users').doc(uidB).collection('data');
 await dataA.doc('piliers-v1-2027-01-02').set({sleep:{night:420},mental:{social:false}});
 await dataA.doc('piliers-v1-2027-01-02').set({mental:{social:true}},{merge:true});
 assert.deepEqual((await dataA.doc('piliers-v1-2027-01-02').get()).data(),{sleep:{night:420},mental:{social:true}});
 const batch=layerA.batch();batch.set(dataA.doc('piliers-v1-settings'),{target:420});batch.set(dataA.doc('piliers-v1-2027-01-03'),{n:1});await batch.commit();
 assert.deepEqual((await dataA.orderBy('id').startAt('piliers-v1-2027').endAt('piliers-v1-2027\uf8ff').get()).docs.map(d=>d.id),['piliers-v1-2027-01-02','piliers-v1-2027-01-03']);
 assert.deepEqual((await dataB.doc('piliers-v1-2027-01-02').get()).data(),{synthetic:'B'},'B keeps its own document, never A content');assert.equal((await dataB.doc('piliers-v1-settings').get()).exists,false);
 const failing=layerA.batch();failing.set(dataA.doc('will-not-exist'),{n:1});failing.set(dataA.doc('too-big'),wideDoc());
 await assert.rejects(failing.commit());assert.equal((await dataA.doc('will-not-exist').get()).exists,false);
 await Promise.all(Array.from({length:20},(_,i)=>dataA.doc('concurrent').set({['f'+i]:{n:i}},{merge:true})));
 const merged=(await dataA.doc('concurrent').get()).data();for(let i=0;i<20;i++)assert.deepEqual(merged['f'+i],{n:i});
 const forged=await b.rpc('leg_apply_documents',{ops:[{op:'set',key:'forged-owner',payload:{},owner_id:uidA}]});assert.ok(forged.error,'owner smuggling must fail');
 assert.ok((await anonymous.rpc('leg_apply_documents',{ops:[{op:'set',key:'anon-write',payload:{}}]})).error,'anonymous RPC must fail');
 assert.ok((await anonymous.rpc('leg_jsonb_merge',{base:{},patch:{}})).error,'anonymous helper must fail');
 assert.deepEqual(ok(await b.from('leg_documents').select('document_key').eq('owner_id',uidA),'cross-owner after batches'),[]);
 console.log('PASS real document layer: merge, atomic batch rollback, ordered ranges, 20 concurrent merges, owner smuggling and anonymous RPC refused');

 // LEG-0020 lot 3 (audit #13, P1-1 and P1-2): the same limits on every REAL write path, as an authenticated HTTP client.
 const SECRET='CONFIDENTIAL-MARKER-91ab',nest=n=>{let o={leaf:SECRET};for(let i=0;i<n;i++)o={a:o};return o;};
 const bad=[['forbidden name',JSON.parse('{"__proto__":{"n":"'+SECRET+'"}}'),'22023'],['nesting 17 levels',nest(17),'54001'],['size above 256 KiB',{p:'x'.repeat(262200),s:SECRET},'54000']];
 ok(await a.from('leg_documents').insert({owner_id:uidA,document_key:'lim-update',payload:{v:1}}),'seed for update');
 for(const [label,payload,code] of bad){
  const results={
   insert:await a.from('leg_documents').insert({owner_id:uidA,document_key:'lim-insert',payload}),
   upsert:await a.from('leg_documents').upsert({owner_id:uidA,document_key:'lim-upsert',payload},{onConflict:'owner_id,document_key'}),
   update:await a.from('leg_documents').update({payload}).eq('owner_id',uidA).eq('document_key','lim-update'),
   rpcSet:await a.rpc('leg_apply_documents',{ops:[{op:'set',key:'lim-rpc-set',payload}]}),
   rpcMerge:await a.rpc('leg_apply_documents',{ops:[{op:'merge',key:'lim-rpc-merge',payload}]}),
  };
  for(const [path,r] of Object.entries(results)){assert.equal(r.error?.code,code,label+' via '+path+': '+JSON.stringify(r.error));assert.ok(!JSON.stringify(r.error).includes(SECRET),label+' via '+path+': the error must not carry document content');}
 }
 assert.deepEqual(ok(await a.from('leg_documents').select('document_key,payload').like('document_key','lim-%'),'nothing persisted by refused writes'),[{document_key:'lim-update',payload:{v:1}}]);
 ok(await a.rpc('leg_apply_documents',{ops:[{op:'set',key:'lim-grow',payload:{base:'b'.repeat(200000)}}]}),'200 KB document');
 const grow=await a.rpc('leg_apply_documents',{ops:[{op:'merge',key:'lim-grow',payload:{more:'m'.repeat(100000)}}]});assert.equal(grow.error?.code,'54000','a merge that would push the stored document over the limit is refused');
 assert.equal(Object.keys(ok(await a.from('leg_documents').select('payload').eq('owner_id',uidA).eq('document_key','lim-grow').single(),'grow doc').payload).join(),'base');
 console.log('PASS real Data API and RPC: forbidden names, nesting and size refused on insert, upsert, update, set and merge, same SQLSTATE, no content in errors, merge growth bounded');

 // P2: concurrent HTTP writes from several INDEPENDENT clients (separate sessions), same account and different accounts.
 const independents=await Promise.all(Array.from({length:4},async()=>{const c=client();await createAuthAdapter(c).signIn(emailA,pwdA);return c;}));
 const bClients=await Promise.all(Array.from({length:2},async()=>{const c=client();await createAuthAdapter(c).signIn(emailB,pwdB);return c;}));
 const merge=(c,key,payload)=>c.rpc('leg_apply_documents',{ops:[{op:'merge',key,payload}]}).then(r=>ok(r,'concurrent merge'));
 await Promise.all([
  ...independents.flatMap((c,ci)=>Array.from({length:10},(_,i)=>merge(c,'multi',{['c'+ci+'_'+i]:{n:ci*100+i}}))),
  ...bClients.flatMap((c,ci)=>Array.from({length:10},(_,i)=>merge(c,'multi',{['b'+ci+'_'+i]:{n:i}}))),
 ]);
 const multiA=ok(await a.from('leg_documents').select('payload').eq('owner_id',uidA).eq('document_key','multi').single(),'multi A').payload,multiB=ok(await b.from('leg_documents').select('payload').eq('owner_id',uidB).eq('document_key','multi').single(),'multi B').payload;
 assert.equal(Object.keys(multiA).length,40,'no update lost across 4 independent sessions');assert.equal(Object.keys(multiB).length,20,'no update lost across 2 independent sessions of the other account');
 assert.ok(Object.keys(multiA).every(k=>k.startsWith('c'))&&Object.keys(multiB).every(k=>k.startsWith('b')),'the two accounts never see each other fields');
 const xy=[{op:'set',key:'ord-x',payload:{v:1}},{op:'set',key:'ord-y',payload:{v:1}}];
 await Promise.all(Array.from({length:24},(_,i)=>independents[i%4].rpc('leg_apply_documents',{ops:i%2?xy:[...xy].reverse()}).then(r=>ok(r,'opposite-order batch (no deadlock)'))));
 const mixed=await Promise.all(Array.from({length:16},(_,i)=>i%2?independents[i%4].rpc('leg_apply_documents',{ops:[{op:'set',key:'mix-bad-'+i,payload:{v:i}},{op:'set',key:'mix-huge-'+i,payload:wideDoc()}]}):independents[i%4].rpc('leg_apply_documents',{ops:[{op:'set',key:'mix-ok-'+i,payload:{v:i}}]})));
 mixed.forEach((r,i)=>{if(i%2)assert.equal(r.error?.code,'54000','failing batch '+i);else ok(r,'valid batch '+i);});
 const mixKeys=ok(await a.from('leg_documents').select('document_key').like('document_key','mix-%').order('document_key'),'mix keys').map(x=>x.document_key);
 assert.deepEqual(mixKeys,Array.from({length:8},(_,i)=>'mix-ok-'+i*2).sort(),'failing batches left no partial write, valid ones all landed');
 console.log('PASS real HTTP concurrency: 6 independent sessions, 60 merges without loss, opposite-order batches without deadlock, failing batches atomic, accounts isolated');

 // P2: session change, revocation and expiry during real operations.
 let current=uidA;const realBackend=createDocumentBackend(a,uidA);
 const flipping={get:k=>realBackend.get(k),range:(l,u)=>realBackend.range(l,u),async apply(ops){const p=realBackend.apply(ops);current=uidB;return p;}};
 const flipData=createSupabaseDb({backend:flipping,account:uidA,getAccount:()=>current}).collection('users').doc(uidA).collection('data');
 await assert.rejects(flipData.doc('flip').set({v:1}),/session/i);current=uidA;
 assert.deepEqual((await dataA.doc('flip').get()).data(),{v:1},'the write that was in flight landed in the original account only');
 assert.equal(ok(await b.from('leg_documents').select('document_key').eq('document_key','flip'),'flip not in B').length,0);
 const rvClient=independents[1],rvData=createSupabaseDb({backend:createDocumentBackend(rvClient,uidA),account:uidA,getAccount:()=>uidA}).collection('users').doc(uidA).collection('data');
 await rvData.doc('rev-before').set({v:1});
 const liveData=createSupabaseDb({backend:createDocumentBackend(independents[0],uidA),account:uidA,getAccount:()=>uidA}).collection('users').doc(uidA).collection('data');
 const staleSession=(await rvClient.auth.getSession()).data.session;
 ok(await independents[0].auth.signOut({scope:'others'}),'revoke the other sessions of the account');
 await assert.rejects(rvData.doc('rev-after').set({v:2}),/session/i);
 assert.equal((await liveData.doc('rev-after').get()).exists,false,'a revoked session cannot write through the layer');
 const stale=await fetch(api+'/rest/v1/leg_documents?select=owner_id&owner_id=eq.'+uidB,{headers:{apikey:key,Authorization:'Bearer '+staleSession.access_token}});
 assert.deepEqual(stale.ok?await stale.json():[],[],'a stale token never reads another account');
 console.log('INFO raw call with the access token of a revoked session: HTTP '+(await fetch(api+'/rest/v1/leg_documents?select=document_key&document_key=eq.rev-before',{headers:{apikey:key,Authorization:'Bearer '+staleSession.access_token}})).status+' (a stateless token is accepted by the data API until jwt_expiry; the layer verifies the session with the auth server before every write)');
 assert.ok((await rvClient.auth.refreshSession({refresh_token:staleSession.refresh_token})).error,'a revoked refresh token cannot mint a new token');
 const [h,p,sig]=staleSession.access_token.split('.'),claims=JSON.parse(Buffer.from(p,'base64url'));claims.exp=Math.floor(Date.now()/1000)-60;
 const expired=[h,Buffer.from(JSON.stringify(claims)).toString('base64url'),sig].join('.');
 const restored=await rvClient.auth.setSession({access_token:expired,refresh_token:staleSession.refresh_token});
 assert.ok(restored.error||!restored.data.session,'an expired session whose refresh token is revoked cannot be restored');
 await assert.rejects(rvData.doc('exp-after').set({v:3}),/session/i);
 assert.equal((await liveData.doc('exp-after').get()).exists,false);
 assert.deepEqual((await liveData.doc('rev-before').get()).data(),{v:1},'the write made before the revocation is intact');
 console.log('PASS real sessions: change during a write lands in the original account only; revoked and expired sessions are refused and write nothing');
 await authA.signOut();await wait(1200);await authA.resetPassword(emailA);
 const recovery=await messageToken(emailA,'recovery');ok(await a.auth.verifyOtp({token_hash:recovery,type:'recovery'}),'verify reset link');
 const pwdNew=password();await authA.updatePassword(pwdNew);await authA.signOut();
 await assert.rejects(authA.signIn(emailA,pwdA));const signed=await authA.signIn(emailA,pwdNew);assert.equal(signed.user.id,uidA);
 await authA.signOut();await authB.signOut();
 console.log('PASS real local password reset; old password refused, new password accepted');
}
run().catch(e=>{console.error('RECIPE FAIL:',e.message);process.exitCode=1;});
