const {test,before,beforeEach,after}=require('node:test');
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const fs=require('node:fs');
const path=require('node:path');
const {merge}=require('./reference-merge.cjs');
const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
const root=path.join(__dirname,'../..');
let db;
before(async()=>{
 db=new PGlite();await db.waitReady;
 await db.exec(`create role anon nologin; create role authenticated nologin; create schema auth;
 create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;
 insert into auth.users(id) values ('${A}'),('${B}');`);
 for(const f of fs.readdirSync(path.join(root,'supabase/migrations')).sort())await db.exec(fs.readFileSync(path.join(root,'supabase/migrations',f),'utf8'));
});
after(async()=>{if(db)await db.close();});
async function actor(uid,sql,params=[],role='authenticated'){
 await db.exec(`begin; set local role ${role}; select set_config('request.jwt.claim.sub','${uid||''}',true);`);
 try{const r=await db.query(sql,params);await db.exec('commit');return r;}
 catch(e){await db.exec('rollback');throw e;}
}
const apply=(uid,ops,role)=>actor(uid,'select public.leg_apply_documents($1::jsonb) as n',[JSON.stringify(ops)],role);
const rows=async uid=>Object.fromEntries((await actor(uid,'select document_key,payload from public.leg_documents order by document_key')).rows.map(r=>[r.document_key,r.payload]));
beforeEach(async()=>{await db.exec('delete from public.leg_documents');});

test('set replaces, merge deep-merges like Firestore, delete removes; one call is one batch',async()=>{
 assert.equal((await apply(A,[{op:'set',key:'d1',payload:{a:{x:1,y:2},list:[1,2]}},{op:'merge',key:'d1',payload:{a:{y:3,z:4},list:[9]}},{op:'set',key:'d2',payload:{k:1}},{op:'delete',key:'d2'}])).rows[0].n,4);
 assert.deepEqual(await rows(A),{d1:{a:{x:1,y:3,z:4},list:[9]}});
 await apply(A,[{op:'merge',key:'d1',payload:{a:{x:null}}}]);
 assert.deepEqual((await rows(A)).d1.a,{x:null,y:3,z:4});
 await apply(A,[{op:'merge',key:'fresh',payload:{n:{m:1}}}]);assert.deepEqual((await rows(A)).fresh,{n:{m:1}});
 await apply(A,[{op:'merge',key:'d1',payload:{a:5}}]);assert.equal((await rows(A)).d1.a,5);
 await apply(A,[{op:'merge',key:'d1',payload:{a:{deep:1}}}]);assert.deepEqual((await rows(A)).d1.a,{deep:1});
 await apply(A,[{op:'delete',key:'never-existed'}]);
});
test('SQL merge equals the reference merge used by the local recipe store (many shapes)',async()=>{
 const cases=[[{},{a:1}],[{a:{b:1}},{a:{c:2}}],[{a:[1,2]},{a:[3]}],[{a:{b:{c:1}}},{a:{b:{d:2},e:null}}],[{a:null},{a:{b:1}}],[{a:1},{a:{b:1}}],[{a:{b:1}},{a:null}],[{a:{b:1}},{a:[]}],[{s:'x',n:1.5,t:true},{s:{o:1},n:null,t:false}],[{a:{}},{a:{}}]];
 for(const [base,patch] of cases){
  await apply(A,[{op:'set',key:'m',payload:base},{op:'merge',key:'m',payload:patch}]);
  assert.deepEqual((await rows(A)).m,merge(base,patch),JSON.stringify([base,patch]));
 }
});
test('a failing operation rolls the whole batch back, including earlier valid operations',async()=>{
 await apply(A,[{op:'set',key:'keep',payload:{v:1}}]);
 const bad=[[{op:'set',key:'new1',payload:{v:2}},{op:'merge',key:'keep',payload:{v:9}},{op:'set',key:'bad key',payload:{}}],[{op:'set',key:'new2',payload:{v:2}},{op:'merge',key:'keep',payload:[1]}],[{op:'set',key:'new3',payload:{v:2}},{op:'merge',key:'keep',payload:{__proto__x:1,constructor:{a:1}}}],[{op:'set',key:'new4',payload:{}},{op:'explode',key:'x'}],[{op:'set',key:'new5',payload:{}},{op:'delete',key:'keep',payload:{}}]];
 for(const ops of bad)await assert.rejects(apply(A,ops));
 assert.deepEqual(await rows(A),{keep:{v:1}});
});
test('forbidden field names, unknown fields, owner smuggling and bounds are refused',async()=>{
 await assert.rejects(apply(A,[{op:'merge',key:'d',payload:{constructor:{x:1}}}]),/invalid field/);
 await assert.rejects(actor(A,'select public.leg_apply_documents($1::jsonb)',['[{"op":"merge","key":"d","payload":{"a":{"__proto__":1}}}]']),/invalid field/);
 await assert.rejects(apply(A,[{op:'set',key:'d',payload:{},owner_id:B}]),/unknown operation field/);
 await assert.rejects(apply(A,[{op:'set',key:'d',payload:{},owner:B}]),/unknown operation field/);
 await assert.rejects(apply(A,[]),/between 1 and 50/);
 await assert.rejects(apply(A,Array.from({length:51},(_,i)=>({op:'set',key:'k'+i,payload:{}}))),/between 1 and 50/);
 assert.equal((await apply(A,Array.from({length:50},(_,i)=>({op:'set',key:'k'+i,payload:{}})))).rows[0].n,50);
 await assert.rejects(apply(A,[{op:'set',key:'big',payload:{t:'x'.repeat(262200)}}]),/too large/);
 await assert.rejects(apply(A,Array.from({length:5},(_,i)=>({op:'set',key:'b'+i,payload:{t:'x'.repeat(250000)}}))),/too large/);
 await assert.rejects(apply(A,'not-an-array'),/JSON array/);
 await assert.rejects(apply(A,[42]),/JSON object/);
 await assert.rejects(apply(A,[{op:'set',key:'x'.repeat(256),payload:{}}]),/invalid document key/);
 await assert.rejects(apply(A,[{op:'set',key:'a/b',payload:{}}]),/invalid document key/);
 await assert.rejects(apply(A,[{op:'set',key:'d',payload:[1]}]),/payload must be/);
 let deep={};for(let i=0;i<20;i++)deep={n:deep};
 await apply(A,[{op:'set',key:'deep',payload:{n:{}}}]);await assert.rejects(apply(A,[{op:'merge',key:'deep',payload:deep}]),/too deep/);
 const left=await rows(A);assert.deepEqual(Object.keys(left).filter(k=>!/^k\d+$/.test(k)&&k!=='deep'),[]);assert.deepEqual(left.deep,{n:{}});
});
test('the owner is always the caller: A never reads or changes B, even with the same keys',async()=>{
 await apply(B,[{op:'set',key:'shared-key',payload:{who:'B'}}]);
 await apply(A,[{op:'set',key:'shared-key',payload:{who:'A'}},{op:'merge',key:'shared-key',payload:{more:1}},{op:'delete',key:'only-b'}]);
 assert.deepEqual(await rows(B),{'shared-key':{who:'B'}});assert.deepEqual(await rows(A),{'shared-key':{who:'A',more:1}});
 await apply(A,[{op:'delete',key:'shared-key'}]);assert.deepEqual(await rows(B),{'shared-key':{who:'B'}});
});
test('anonymous, PUBLIC and unauthenticated callers cannot run the functions or the helper',async()=>{
 await assert.rejects(apply(null,[{op:'set',key:'x',payload:{}}],'anon'),/permission denied/);
 await assert.rejects(actor(null,`select public.leg_jsonb_merge('{}','{}')`,[],'anon'),/permission denied/);
 await assert.rejects(apply('',[{op:'set',key:'x',payload:{}}]),/authentication required/);
 assert.deepEqual(await db.query(`select has_function_privilege('public','public.leg_apply_documents(jsonb)','execute') p, has_function_privilege('anon','public.leg_apply_documents(jsonb)','execute') a, has_function_privilege('authenticated','public.leg_apply_documents(jsonb)','execute') u`).then(r=>r.rows[0]),{p:false,a:false,u:true});
});
test('policy audit: RLS on, no SECURITY DEFINER, no anon rights, C collation for ordered ranges',async()=>{
 const t=await db.query(`select c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','leg_private') and c.relkind='r' order by 1`);
 assert.ok(t.rows.length>=3);for(const r of t.rows)assert.equal(r.relrowsecurity,true,r.relname);
 assert.equal((await db.query(`select count(*)::int n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','leg_private') and p.prosecdef`)).rows[0].n,0);
 assert.equal((await db.query(`select count(*)::int n from information_schema.role_table_grants where grantee in ('anon','PUBLIC') and table_schema in ('public','leg_private')`)).rows[0].n,0);
 assert.equal((await db.query(`select count(*)::int n from information_schema.routine_privileges where grantee in ('anon','PUBLIC') and routine_schema in ('public','leg_private')`)).rows[0].n,0);
 assert.equal((await db.query(`select collation_name from information_schema.columns where table_schema='public' and table_name='leg_documents' and column_name='document_key'`)).rows[0].collation_name,'C');
 // Allowlist: the three pure or invoker-security functions. leg_document_payload_error is called by the row trigger, which runs as the caller.
 assert.deepEqual((await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and has_function_privilege('authenticated',p.oid,'execute') order by 1`)).rows.map(r=>r.proname),['leg_apply_documents','leg_document_payload_error','leg_jsonb_merge']);
});
test('key order is byte-wise: prefix ranges return exactly the prefixed keys',async()=>{
 const keys=['piliers-v1-2027-01-02','piliers-hc-2027-01-02','piliers_x','piliers-v1-2027-01-10','Piliers-v1','zz'];
 await apply(A,keys.map(key=>({op:'set',key,payload:{}})));
 const r=await actor(A,`select document_key from public.leg_documents where document_key>=$1 and document_key<=$2 order by document_key`,['piliers-v1-','piliers-v1-\uf8ff']);
 assert.deepEqual(r.rows.map(x=>x.document_key),['piliers-v1-2027-01-02','piliers-v1-2027-01-10']);
 assert.deepEqual((await actor(A,'select document_key from public.leg_documents order by document_key')).rows.map(x=>x.document_key),[...keys].sort());
});
