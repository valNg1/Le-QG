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
 const failing=layerA.batch();failing.set(dataA.doc('will-not-exist'),{n:1});failing.set(dataA.doc('too-big'),{t:'x'.repeat(270000)});
 await assert.rejects(failing.commit());assert.equal((await dataA.doc('will-not-exist').get()).exists,false);
 await Promise.all(Array.from({length:20},(_,i)=>dataA.doc('concurrent').set({['f'+i]:{n:i}},{merge:true})));
 const merged=(await dataA.doc('concurrent').get()).data();for(let i=0;i<20;i++)assert.deepEqual(merged['f'+i],{n:i});
 const forged=await b.rpc('leg_apply_documents',{ops:[{op:'set',key:'forged-owner',payload:{},owner_id:uidA}]});assert.ok(forged.error,'owner smuggling must fail');
 assert.ok((await anonymous.rpc('leg_apply_documents',{ops:[{op:'set',key:'anon-write',payload:{}}]})).error,'anonymous RPC must fail');
 assert.ok((await anonymous.rpc('leg_jsonb_merge',{base:{},patch:{}})).error,'anonymous helper must fail');
 assert.deepEqual(ok(await b.from('leg_documents').select('document_key').eq('owner_id',uidA),'cross-owner after batches'),[]);
 console.log('PASS real document layer: merge, atomic batch rollback, ordered ranges, 20 concurrent merges, owner smuggling and anonymous RPC refused');
 await authA.signOut();await wait(1200);await authA.resetPassword(emailA);
 const recovery=await messageToken(emailA,'recovery');ok(await a.auth.verifyOtp({token_hash:recovery,type:'recovery'}),'verify reset link');
 const pwdNew=password();await authA.updatePassword(pwdNew);await authA.signOut();
 await assert.rejects(authA.signIn(emailA,pwdA));const signed=await authA.signIn(emailA,pwdNew);assert.equal(signed.user.id,uidA);
 await authA.signOut();await authB.signOut();
 console.log('PASS real local password reset; old password refused, new password accepted');
}
run().catch(e=>{console.error('RECIPE FAIL:',e.message);process.exitCode=1;});
