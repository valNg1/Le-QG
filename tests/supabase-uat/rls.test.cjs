const {test,before,beforeEach,after}=require('node:test');
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const fs=require('node:fs');
const path=require('node:path');
const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
let db;
const root=path.join(__dirname,'../..');
const file=fs.readdirSync(path.join(root,'supabase/migrations')).find(n=>n.endsWith('_leg_personal_store.sql'));
before(async()=>{
 db=new PGlite();await db.waitReady;
 // Minimal local identity harness: claims simulate PostgREST identity, not Supabase Auth.
 await db.exec(`create role anon nologin; create role authenticated nologin; create schema auth;
 create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;
 insert into auth.users(id) values ('${A}'),('${B}');`);
 await db.exec(fs.readFileSync(path.join(root,'supabase/migrations',file),'utf8'));
});
after(async()=>{if(db)await db.close();});
async function actor(uid,sql,params=[],role='authenticated'){
 await db.exec(`begin; set local role ${role}; select set_config('request.jwt.claim.sub','${uid||''}',true);`);
 try{const r=await db.query(sql,params);await db.exec('commit');return r;}
 catch(e){await db.exec('rollback');throw e;}
}
const insert=(id,key,data)=>actor(id,'insert into public.leg_documents(owner_id,document_key,payload) values ($1,$2,$3) returning document_key',[id,key,JSON.stringify(data)]);
beforeEach(async()=>{
 await db.exec('delete from public.leg_documents; delete from public.leg_profiles; delete from leg_private.legacy_identity_map;');
 await insert(A,'piliers-v1-2027-01-02',{synthetic:'A'});await insert(B,'piliers-v1-2027-01-02',{synthetic:'B'});
});
test('two users can own the same key without sharing data; absent key remains absent',async()=>{
 assert.deepEqual((await actor(A,'select owner_id,payload from public.leg_documents')).rows,[{owner_id:A,payload:{synthetic:'A'}}]);
 assert.deepEqual((await actor(B,'select owner_id,payload from public.leg_documents')).rows,[{owner_id:B,payload:{synthetic:'B'}}]);
 assert.equal((await actor(A,'select * from public.leg_documents where document_key=$1',['missing'])).rows.length,0);
});
test('RLS disallows cross-owner write, deletion, reassignment, unauthenticated access',async()=>{
 const key='piliers-v1-2027-01-02';
 await assert.rejects(actor(B,'insert into public.leg_documents(owner_id,document_key,payload) values ($1,$2,$3)',[A,'forged','{}']),/row-level security/);
 assert.equal((await actor(B,'update public.leg_documents set payload=$1 where owner_id=$2 and document_key=$3 returning owner_id',['{}',A,key])).rows.length,0);
 assert.equal((await actor(B,'delete from public.leg_documents where owner_id=$1 returning owner_id',[A])).rows.length,0);
 await assert.rejects(actor(A,'update public.leg_documents set owner_id=$1 where document_key=$2',[B,key]),/immutable|row-level security/);
 await assert.rejects(actor(A,'update public.leg_documents set document_key=$1 where document_key=$2',['other',key]),/immutable/);
 assert.equal((await actor(null,'select * from public.leg_documents')).rows.length,0);
 await assert.rejects(actor(null,'select * from public.leg_documents',[],'anon'),/permission denied/);
 assert.deepEqual((await actor(A,'select payload from public.leg_documents')).rows,[{payload:{synthetic:'A'}}]);
});
test('upsert updates only owner document; timestamp and malformed payload changes fail',async()=>{
 const key='piliers-v1-2027-01-02';
 const q='insert into public.leg_documents(owner_id,document_key,payload) values ($1,$2,$3) on conflict(owner_id,document_key) do update set owner_id=excluded.owner_id,document_key=excluded.document_key,payload=excluded.payload returning payload';
 assert.deepEqual((await actor(A,q,[A,key,'{"synthetic":"updated"}'])).rows,[{payload:{synthetic:'updated'}}]);
 assert.deepEqual((await actor(B,'select payload from public.leg_documents')).rows,[{payload:{synthetic:'B'}}]);
 await assert.rejects(actor(A,'update public.leg_documents set created_at=now()'),/permission denied/);
 await assert.rejects(insert(A,'invalid/key',{}),/check constraint/);
 await assert.rejects(insert(A,'valid-key',[]),/check constraint/);
 assert.equal((await actor(A,'delete from public.leg_documents where document_key=$1 returning document_key',[key])).rows.length,1);
 assert.equal((await actor(B,'select * from public.leg_documents')).rows.length,1);
});
test('profile is owner scoped and legacy identity mapping is server-private',async()=>{
 await actor(A,'insert into public.leg_profiles(owner_id,display_name) values ($1,$2)',[A,'Synthetic A']);
 await actor(B,'insert into public.leg_profiles(owner_id,display_name) values ($1,$2)',[B,'Synthetic B']);
 assert.deepEqual((await actor(B,'select owner_id,display_name from public.leg_profiles')).rows,[{owner_id:B,display_name:'Synthetic B'}]);
 await assert.rejects(actor(A,'update public.leg_profiles set owner_id=$1',[B]),/permission denied|immutable|row-level security/);
 await db.query('insert into leg_private.legacy_identity_map(firebase_uid,owner_id) values ($1,$2)',['synthetic-firebase-a',A]);
 await assert.rejects(actor(A,'select * from leg_private.legacy_identity_map'),/permission denied/);
 await assert.rejects(actor(null,'select * from public.leg_profiles',[],'anon'),/permission denied/);
});
