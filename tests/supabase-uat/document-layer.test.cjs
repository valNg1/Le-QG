// Contract tests of the cockpit document layer: the local recipe store (uat-db.js) and the Supabase-backed
// layer (supabase-db.js) must behave the same; the latter runs on a real PostgreSQL engine (PGlite) with
// the versioned migrations, as the `authenticated` role with an account claim.
const {test,before,after,beforeEach}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const {createSupabaseDb,MAX_OPS}=require('../../supabase-uat/supabase-db.js');
const {createUatDb}=require('../../mobile-app/src/uat-db.js');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const root=path.join(__dirname,'../..');
let pg;
before(async()=>{
 pg=new PGlite();await pg.waitReady;
 await pg.exec(`create role anon nologin; create role authenticated nologin; create schema auth;
 create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;
 insert into auth.users(id) values ('${A}'),('${B}');`);
 for(const f of fs.readdirSync(path.join(root,'supabase/migrations')).sort())await pg.exec(fs.readFileSync(path.join(root,'supabase/migrations',f),'utf8'));
});
after(async()=>{if(pg)await pg.close();});
beforeEach(async()=>{await pg.exec('delete from public.leg_documents');});
const sql=async(uid,text,params=[])=>{
 await pg.exec(`begin; set local role authenticated; select set_config('request.jwt.claim.sub','${uid}',true);`);
 try{const r=await pg.query(text,params);await pg.exec('commit');return r;}catch(e){await pg.exec('rollback');throw e;}
};
// Backend exactly shaped like createDocumentBackend (adapter.cjs), executed against PostgreSQL.
const pgBackend=(uid,hooks={})=>({
 async get(key){await hooks.before?.();const r=await sql(uid,'select payload from public.leg_documents where owner_id=auth.uid() and document_key=$1',[key]);return r.rows[0]?.payload??null;},
 async range(lower,upper){await hooks.before?.();const r=await sql(uid,'select document_key,payload from public.leg_documents where owner_id=auth.uid() and document_key>=$1 and ($2::text is null or document_key<=$2) order by document_key',[lower||'',upper??null]);return r.rows.map(x=>({key:x.document_key,payload:x.payload}));},
 async apply(ops){await hooks.before?.();return (await sql(uid,'select public.leg_apply_documents($1::jsonb) as n',[JSON.stringify(ops)])).rows[0].n;}
});
const storage=()=>{const map=new Map();return {getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),map};};
// Each flavour: fresh "device" for an account; ids are the account identifiers of the flavour.
const flavours={
 'local recipe store (uat-db)':()=>{const s=storage();const state={acct:'A'};return {ids:{a:'A',b:'B'},state,make:acct=>{state.acct=acct;return createUatDb({storage:s,account:acct,getAccount:()=>state.acct});},persisted:()=>[...s.map.values()].join('|')};},
 'Supabase layer on PostgreSQL':()=>{const state={acct:A};return {ids:{a:A,b:B},state,make:acct=>{state.acct=acct;return createSupabaseDb({backend:pgBackend(acct),account:acct,getAccount:()=>state.acct});},persisted:async()=>JSON.stringify((await pg.query('select document_key,payload from public.leg_documents')).rows)};}
};
const data=(db,id)=>db.collection('users').doc(id).collection('data');
const tick=()=>new Promise(r=>setImmediate(r));
const settle=async()=>{for(let i=0;i<30;i++)await tick();};
const day='2027-01-02';
const sleep={date:day,night:450,source:'health-connect',rem:60};
for(const [name,flavour] of Object.entries(flavours)){
 test(`[${name}] documents beyond the documented limits are refused before anything is stored (parity with the server)`,async()=>{
  const f=flavour(),{a}=f.ids;const db=f.make(a),d=data(db,a);
  const nest=n=>{let o={leaf:1};for(let i=0;i<n;i++)o={a:o};return o;};
  await d.doc('deep-ok').set(nest(16));
  await assert.rejects(d.doc('deep').set(nest(17)),/nesting/i);
  await assert.rejects(d.doc('deep-merge').set(nest(17),{merge:true}),/nesting/i);
  await assert.rejects(d.doc('big').set({p:'a'.repeat(262144)}),/too large/i);
  const bad=db.batch();bad.set(d.doc('good'),{x:1});assert.throws(()=>bad.set(d.doc('big2'),{p:'é'.repeat(140000)}),/too large/i);
  assert.equal((await d.doc('good').get()).exists,false);assert.equal((await d.doc('deep').get()).exists,false);assert.equal((await d.doc('big').get()).exists,false);
  await d.doc('size-ok').set({p:'a'.repeat(262000)});assert.equal((await d.doc('size-ok').get()).exists,true);
 });
 test(`[${name}] set, merge, delete, batch persist per account and stay isolated`,async()=>{
  const f=flavour(),{a,b}=f.ids;const db=f.make(a),d=data(db,a);
  await d.doc('piliers-v1-'+day).set({sleep:{night:420}});await d.doc('piliers-v1-'+day).set({mental:{social:true}},{merge:true});
  assert.deepEqual((await d.doc('piliers-v1-'+day).get()).data(),{sleep:{night:420},mental:{social:true}});
  const batch=db.batch();batch.set(d.doc('piliers-v1-settings'),{target:420});batch.set(d.doc('other'),{x:1});await batch.commit();
  const again=f.make(a);assert.equal((await data(again,a).doc('other').get()).data().x,1);
  await d.doc('other').delete();assert.equal((await d.doc('other').get()).exists,false);
  f.state.acct=b;assert.throws(()=>data(db,a),/session|owner/i);
  const other=f.make(b);assert.equal((await data(other,b).doc('piliers-v1-settings').get()).exists,false);assert.throws(()=>data(other,a),/owner/i);
 });
 test(`[${name}] a batch with an invalid operation writes nothing`,async()=>{
  const f=flavour(),{a}=f.ids;const db=f.make(a),d=data(db,a);
  const bad=db.batch();bad.set(d.doc('good'),{x:1});assert.throws(()=>bad.set(d.doc('piliers-hc-'+day),{night:450}),/native preview/i);
  assert.throws(()=>bad.set(d.doc('also-bad'),{when:new Date()}),/payload|field/i);assert.throws(()=>bad.set(d.doc('bad key'),{}),/key|./);
  assert.equal((await d.doc('good').get()).exists,false);
 });
 test(`[${name}] prefix ranges return exactly the prefixed documents in key order`,async()=>{
  const f=flavour(),{a}=f.ids;const db=f.make(a),d=data(db,a);
  const b=db.batch();for(const k of ['piliers-v1-2027-01-10','piliers-v1-2027-01-02','piliers-xx-2027-01-02','piliers_x','zz'])b.set(d.doc(k),{k});await b.commit();
  const docs=(await d.orderBy('id').startAt('piliers-v1-').endAt('piliers-v1-\uf8ff').get()).docs;
  assert.deepEqual(docs.map(x=>x.id),['piliers-v1-2027-01-02','piliers-v1-2027-01-10']);
  assert.deepEqual((await d.orderBy('id').get()).docs.map(x=>x.id),['piliers-v1-2027-01-02','piliers-v1-2027-01-10','piliers-xx-2027-01-02','piliers_x','zz']);
 });
 test(`[${name}] native preview is observable, never persisted, cleared by deletion and account change`,async()=>{
  const f=flavour(),{a,b}=f.ids;const db=f.make(a),d=data(db,a);let rows=[];
  const off=d.orderBy('id').startAt('piliers-hc-').endAt('piliers-hc-\uf8ff').onSnapshot(snap=>{rows=[];snap.forEach(doc=>rows.push(doc.data()));});
  db.setNativePreview(day,sleep);await settle();assert.equal(rows[0]?.rem,60);assert.doesNotMatch(String(await f.persisted()),/health-connect|450/);
  assert.equal((await d.doc('piliers-hc-'+day).get()).data().night,450);
  await assert.rejects(d.doc('piliers-hc-'+day).set(sleep),/native preview/i);
  await d.doc('piliers-hc-'+day).delete();await settle();assert.deepEqual(rows,[]);off();
  db.setNativePreview(day,sleep);f.state.acct=b;assert.throws(()=>db.setNativePreview(day,sleep),/session/i);
 });
 test(`[${name}] a missing day stays missing: no value is invented`,async()=>{
  const f=flavour(),{a}=f.ids;const db=f.make(a),d=data(db,a);
  const s=await d.doc('piliers-v1-'+day).get();assert.equal(s.exists,false);assert.equal(s.data(),undefined);
  await d.doc('piliers-v1-'+day).set({sleep:{night:400}});await d.doc('piliers-v1-'+day).set({sleep:{night:400}},{merge:true});
  assert.equal((await d.doc('piliers-v1-'+day).get()).data().sleep.rem,undefined);
 });
}
test('[Supabase layer] batch limit: 50 operations go through whole, 51 are refused before any write',async()=>{
 const state={acct:A},db=createSupabaseDb({backend:pgBackend(A),account:A,getAccount:()=>state.acct}),d=data(db,A);
 const many=n=>{const b=db.batch();for(let i=0;i<n;i++)b.set(d.doc('k'+i),{i});return b;};
 await many(MAX_OPS).commit();assert.equal((await d.orderBy('id').get()).docs.length,50);
 await pg.exec('delete from public.leg_documents');
 await assert.rejects(many(MAX_OPS+1).commit(),/too large/);assert.equal((await d.orderBy('id').get()).docs.length,0);
});
test('[Supabase layer] a server-side refusal inside a batch rolls everything back and surfaces the error',async()=>{
 const state={acct:A},db=createSupabaseDb({backend:pgBackend(A),account:A,getAccount:()=>state.acct}),d=data(db,A);
 await d.doc('keep').set({v:1});
 // Compact JSON is about 240 KB (the client lets it through); the server's stored text form is larger, so only the server can refuse it.
 const wide={};for(let i=0;i<22000;i++)wide['k'+i]=1;
 assert.ok(new TextEncoder().encode(JSON.stringify(wide)).length<262144);
 const b=db.batch();b.set(d.doc('new'),{v:2});b.set(d.doc('huge'),wide);
 await assert.rejects(b.commit(),/too large/);
 assert.deepEqual((await d.orderBy('id').get()).docs.map(x=>x.id),['keep']);assert.deepEqual((await d.doc('keep').get()).data(),{v:1});
});
test('[Supabase layer] merges that each pass the client but would grow the stored document past the limit are refused by the server, whole',async()=>{
 const state={acct:A},db=createSupabaseDb({backend:pgBackend(A),account:A,getAccount:()=>state.acct}),d=data(db,A);
 await d.doc('grow').set({p:'a'.repeat(200000)});
 const b=db.batch();b.set(d.doc('sibling'),{v:1});b.set(d.doc('grow'),{extra:'b'.repeat(100000)},{merge:true});
 await assert.rejects(b.commit(),/too large/);
 assert.deepEqual((await d.orderBy('id').get()).docs.map(x=>x.id),['grow']);assert.equal((await d.doc('grow').get()).data().extra,undefined);
});
test('[Supabase layer] an account change is refused before sending; during a request the write can only land in the original account',async()=>{
 const state={acct:A};let switchNow=false;
 const db=createSupabaseDb({backend:pgBackend(A,{before:async()=>{if(switchNow){switchNow=false;state.acct=B;}}}),account:A,getAccount:()=>state.acct}),d=data(db,A);
 state.acct=B;assert.throws(()=>d.doc('never'),/session|owner/i);assert.throws(()=>db.batch(),/session/i);
 state.acct=A;switchNow=true;await assert.rejects(d.doc('x').set({v:1}),/session/i);
 assert.deepEqual((await sql(B,'select document_key from public.leg_documents')).rows,[]);
 state.acct=A;await d.doc('y').set({v:2});assert.deepEqual((await sql(A,'select document_key from public.leg_documents order by 1')).rows.map(r=>r.document_key),['x','y']);
});
test('[Supabase layer] writes keep their order, listeners refetch after own writes and on refresh()',async()=>{
 const state={acct:A},db=createSupabaseDb({backend:pgBackend(A),account:A,getAccount:()=>state.acct}),d=data(db,A);let seen=[];
 const off=d.doc('counter').onSnapshot(s=>seen.push(s.exists?s.data().n:null));await settle();
 await Promise.all([1,2,3,4,5].map(n=>d.doc('counter').set({n})));await settle();
 assert.equal((await d.doc('counter').get()).data().n,5);assert.equal(seen.at(-1),5);
 await sql(A,`update public.leg_documents set payload='{"n":9}' where document_key='counter'`);seen=[];db.refresh();await settle();assert.equal(seen.at(-1),9);
 off();seen=[];await d.doc('counter').set({n:6});await settle();assert.deepEqual(seen,[]);
});
test('[Supabase layer] closed layer refuses every call; nothing leaks across accounts',async()=>{
 const state={acct:A},db=createSupabaseDb({backend:pgBackend(A),account:A,getAccount:()=>state.acct});await data(db,A).doc('a-only').set({v:1});db.close();
 assert.throws(()=>data(db,A),/session/i);assert.throws(()=>db.batch(),/session/i);
 const other=createSupabaseDb({backend:pgBackend(B),account:B,getAccount:()=>B});assert.equal((await data(other,B).doc('a-only').get()).exists,false);
 assert.deepEqual((await data(other,B).orderBy('id').get()).docs,[]);
});
