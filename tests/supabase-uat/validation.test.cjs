// LEG-0020 lot 3 (audit #13, P1-1 and P1-2): the same server-side limits on EVERY write path, applied to the
// FINAL persisted document. Synthetic accounts only, in-process PostgreSQL (PGlite). Nothing here is real data.
const {test,before,beforeEach,after}=require('node:test');
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const fs=require('node:fs');
const path=require('node:path');
const {merge}=require('./reference-merge.cjs');
const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
const root=path.join(__dirname,'../..');
const LIMIT=262144;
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
beforeEach(async()=>{await db.exec('delete from public.leg_documents');});

async function actor(uid,sql,params=[],role='authenticated'){
 await db.exec(`begin; set local role ${role}; select set_config('request.jwt.claim.sub','${uid||''}',true);`);
 try{const r=await db.query(sql,params);await db.exec('commit');return r;}
 catch(e){await db.exec('rollback');throw e;}
}
const apply=(uid,ops)=>actor(uid,'select public.leg_apply_documents($1::jsonb) as n',[JSON.stringify(ops)]);
const rows=async uid=>Object.fromEntries((await actor(uid,'select document_key,payload from public.leg_documents order by document_key')).rows.map(r=>[r.document_key,r.payload]));
const textSize=async json=>(await db.query('select octet_length($1::jsonb::text) as n',[json])).rows[0].n;
// A document of exactly `target` bytes in its stored text form, calibrated by the server itself.
async function sized(target,fill='a'){
 const probe=JSON.stringify({p:''});const base=await textSize(probe);
 const bytes=Buffer.byteLength(fill);
 const n=Math.floor((target-base)/bytes);
 let doc={p:fill.repeat(n)};let size=await textSize(JSON.stringify(doc));
 while(size<target){doc={p:doc.p+'a'};size=await textSize(JSON.stringify(doc));}
 assert.equal(size,target);return doc;
}
const nestObj=levels=>{let o={leaf:1};for(let i=0;i<levels;i++)o={a:o};return o;};          // containers at levels 0..levels
const nestArr=levels=>{let o=[1];for(let i=0;i<levels;i++)o=[o];return {x:o};};              // root + (levels+1) arrays
const SECRET='CONFIDENTIAL-MARKER-4f9a';

// Each entry is a JSON TEXT (so that escaped field names reach the server exactly as a client would send them).
const invalid=[
 ['top-level __proto__',JSON.stringify({ok:SECRET}).slice(0,-1)+',"__proto__":{"x":1}}','22023'],
 ['nested constructor','{"a":{"b":{"constructor":null,"s":"'+SECRET+'"}}}','22023'],
 ['prototype inside arrays','{"a":[{"b":[{"prototype":2}]}],"s":"'+SECRET+'"}','22023'],
 ['escaped __proto__ (unicode escapes)','{"\\u005f\\u005fproto\\u005f\\u005f":1,"s":"'+SECRET+'"}','22023'],
 ['object nesting 17 levels',JSON.stringify(nestObj(17)).replace('"leaf":1','"leaf":"'+SECRET+'"'),'54001'],
 ['array nesting 17 levels',JSON.stringify(nestArr(16)),'54001'],
];
const VALID_BOUNDARIES=[['object nesting 16 levels',()=>nestObj(16)],['array nesting at the limit',()=>nestArr(15)]];
const sqlstate=e=>e&&e.code;

// Every way a client can write a document, with the same input.
const paths={
 'Data API insert':(uid,key,json)=>actor(uid,'insert into public.leg_documents(owner_id,document_key,payload) values ($1,$2,$3::jsonb)',[uid,key,json]),
 'Data API upsert':(uid,key,json)=>actor(uid,'insert into public.leg_documents(owner_id,document_key,payload) values ($1,$2,$3::jsonb) on conflict (owner_id,document_key) do update set payload=excluded.payload',[uid,key,json]),
 'Data API update':async(uid,key,json)=>{await actor(uid,'insert into public.leg_documents(owner_id,document_key,payload) values ($1,$2,$3::jsonb) on conflict (owner_id,document_key) do nothing',[uid,key,'{"seed":1}']);return actor(uid,'update public.leg_documents set payload=$3::jsonb where owner_id=$1 and document_key=$2',[uid,key,json]);},
 'RPC set':(uid,key,json)=>actor(uid,'select public.leg_apply_documents($1::jsonb)',[JSON.stringify([{op:'set',key,payload:JSON.parse('null')}]).replace('null',json)]),
 'RPC merge':(uid,key,json)=>actor(uid,'select public.leg_apply_documents($1::jsonb)',[JSON.stringify([{op:'merge',key,payload:JSON.parse('null')}]).replace('null',json)]),
};

for(const [label,json,code] of invalid){
 test(`refused on every write path with the same error: ${label}`,async()=>{
  for(const [name,write] of Object.entries(paths)){
   await db.exec('delete from public.leg_documents');
   await assert.rejects(()=>write(A,'d1',json),e=>{
    assert.equal(sqlstate(e),code,`${name}: sqlstate`);
    assert.ok(!String(e.message).includes(SECRET),`${name}: message must not carry document content`);
    assert.ok(!String(e.detail||'').includes(SECRET),`${name}: detail must not carry document content`);
    return true;
   },name);
   const stored=await rows(A);
   assert.ok(!JSON.stringify(stored).includes(SECRET),name+': nothing persisted');
   assert.ok(!('__proto__' in (stored.d1||{}))||!Object.prototype.hasOwnProperty.call(stored.d1||{},'__proto__'),name);
  }
 });
}
for(const [label,make] of VALID_BOUNDARIES){
 test(`accepted on every write path at the documented boundary: ${label}`,async()=>{
  for(const [name,write] of Object.entries(paths)){
   await db.exec('delete from public.leg_documents');
   await write(A,'d1',JSON.stringify(make()));
   assert.equal(Object.keys(await rows(A)).length,1,name);
  }
 });
}

test('size is counted in bytes of the stored text: exactly 262144 is accepted, one more byte is refused, on every path',async()=>{
 const ok=JSON.stringify(await sized(LIMIT)),big=JSON.stringify(await sized(LIMIT+1));
 for(const [name,write] of Object.entries(paths)){
  await db.exec('delete from public.leg_documents');
  await write(A,'d1',ok);
  await assert.rejects(()=>write(A,'d2',big),e=>sqlstate(e)==='54000'&&!/aaaa/.test(e.message+(e.detail||'')),name);
 }
 const stored=await rows(A);
 assert.equal(await textSize(JSON.stringify(stored.d1)),LIMIT);
});
test('multi-byte text cannot slip under a character count: limit is in bytes',async()=>{
 const doc=await sized(LIMIT+1,'é');
 assert.ok(JSON.stringify(doc).length<LIMIT,'fewer characters than the limit, more bytes');
 for(const [name,write] of Object.entries(paths)){await db.exec('delete from public.leg_documents');await assert.rejects(()=>write(A,'d1',JSON.stringify(doc)),e=>sqlstate(e)==='54000',name);}
});
test('a non-object root (array, scalar, null) is refused on every path',async()=>{
 for(const json of ['[1,2]','"text"','12','null','true']){
  for(const [name,write] of Object.entries(paths)){await db.exec('delete from public.leg_documents');await assert.rejects(()=>write(A,'d1',json),e=>['22023','23502','23514'].includes(sqlstate(e)),name+' '+json);}
 }
});

test('P1-2: repeated merges that are each small cannot grow the stored document beyond the limit',async()=>{
 let last=0,refused=0;
 for(let i=0;i<12;i++){
  try{await apply(A,[{op:'merge',key:'grow',payload:{['k'+i]:'x'.repeat(30000)}}]);}
  catch(e){assert.equal(sqlstate(e),'54000');refused++;}
  const doc=(await rows(A)).grow;const size=doc?await textSize(JSON.stringify(doc)):0;
  assert.ok(size<=LIMIT,`stored document is ${size} bytes after merge ${i}`);assert.ok(size>=last,'a refused merge leaves the document unchanged');last=size;
 }
 assert.ok(refused>0,'the limit was reached and enforced');
 assert.equal(Object.keys((await rows(A)).grow).length,Math.floor(LIMIT/30010),'only the merges that fit were kept');
});
test('P1-2: a merge that would push a 200 KB document over the limit is refused whole and leaves it intact',async()=>{
 const base=await sized(200000);await apply(A,[{op:'set',key:'big',payload:base}]);
 await assert.rejects(()=>apply(A,[{op:'set',key:'fresh',payload:{v:1}},{op:'merge',key:'big',payload:{extra:'y'.repeat(100000)}}]),e=>sqlstate(e)==='54000');
 const stored=await rows(A);
 assert.deepEqual(Object.keys(stored),['big'],'the earlier valid operation of the same batch is rolled back too');
 assert.deepEqual(stored.big,base);
});
test('P1-2: merging keeps the nesting bound on the merged result, and the merged value equals the reference merge',async()=>{
 await apply(A,[{op:'set',key:'n',payload:nestObj(16)}]);
 await apply(A,[{op:'merge',key:'n',payload:{sibling:nestObj(15)}}]);
 assert.equal(JSON.stringify((await rows(A)).n.sibling),JSON.stringify(nestObj(15)));
 await assert.rejects(()=>apply(A,[{op:'merge',key:'n',payload:{sibling:nestObj(16)}}]),e=>sqlstate(e)==='54001','a patch reaching level 17 under the root is refused');
 await assert.rejects(()=>apply(A,[{op:'merge',key:'n',payload:{list:[[[[[[[[[[[[[[[[[1]]]]]]]]]]]]]]]]]}}]),e=>sqlstate(e)==='54001','deep arrays are refused too');
});
test('P1-2: the helper callable as an RPC is bounded on its own (no unbounded work for any authenticated caller)',async()=>{
 const big=JSON.stringify(await sized(LIMIT+1));
 await assert.rejects(()=>actor(A,'select public.leg_jsonb_merge($1::jsonb,$2::jsonb)',['{}',big]),e=>sqlstate(e)==='54000');
 await assert.rejects(()=>actor(A,'select public.leg_jsonb_merge($1::jsonb,$2::jsonb)',[big,'{"a":1}']),e=>sqlstate(e)==='54000');
 const wide={};for(let i=0;i<9000;i++)wide['key'+i]=i;   // many keys: must not take one document copy per key
 const t=Date.now();const r=await actor(A,'select public.leg_jsonb_merge($1::jsonb,$2::jsonb) as m',[JSON.stringify(wide),JSON.stringify(wide)]);
 assert.equal(Object.keys(r.rows[0].m).length,9000);assert.ok(Date.now()-t<5000,'merge of a wide document stays linear');
});
test('merge result equals the reference merge on 300 seeded random shapes (objects, arrays, nulls, scalars)',async()=>{
 let seed=20270103;const rnd=()=>{seed=(seed*1103515245+12345)&0x7fffffff;return seed/0x7fffffff;};
 const val=d=>{const r=rnd();if(d<=0||r<0.3)return [1,'s',null,true,2.5][Math.floor(rnd()*5)];if(r<0.45)return Array.from({length:Math.floor(rnd()*3)},()=>val(d-1));const o={};for(let i=0;i<1+Math.floor(rnd()*3);i++)o[String.fromCharCode(97+Math.floor(rnd()*4))]=val(d-1);return o;};
 const obj=()=>{const o={};for(let i=0;i<1+Math.floor(rnd()*4);i++)o[String.fromCharCode(97+Math.floor(rnd()*4))]=val(4);return o;};
 for(let i=0;i<300;i++){
  const base=obj(),patch=obj();
  const r=await actor(A,'select public.leg_jsonb_merge($1::jsonb,$2::jsonb) as m',[JSON.stringify(base),JSON.stringify(patch)]);
  assert.deepEqual(r.rows[0].m,merge(base,patch),JSON.stringify([base,patch]));
 }
});

test('the column constraint holds even if the trigger were disabled (defence in depth)',async()=>{
 await db.exec('begin');
 try{
  await db.exec('drop trigger leg_documents_payload_guard on public.leg_documents');
  await db.exec(`set local role authenticated; select set_config('request.jwt.claim.sub','${A}',true)`);
  await assert.rejects(()=>db.query('insert into public.leg_documents(owner_id,document_key,payload) values ($1,$2,$3::jsonb)',[A,'d1',JSON.stringify(nestObj(17))]),e=>sqlstate(e)==='23514');
 }finally{await db.exec('rollback');}
 const t=await db.query(`select count(*)::int n from pg_trigger where tgname='leg_documents_payload_guard'`);
 assert.equal(t.rows[0].n,1,'the rollback restored the trigger');
});
test('validation does not weaken isolation: B cannot write into A, anonymous cannot write, owner stays auth.uid()',async()=>{
 await apply(A,[{op:'set',key:'mine',payload:{v:1}}]);
 await assert.rejects(()=>actor(B,'insert into public.leg_documents(owner_id,document_key,payload) values ($1,$2,$3::jsonb)',[A,'x','{"v":2}']),e=>sqlstate(e)==='42501');
 await assert.rejects(()=>actor(null,'insert into public.leg_documents(owner_id,document_key,payload) values ($1,$2,$3::jsonb)',[A,'x','{"v":2}'],'anon'),e=>sqlstate(e)==='42501');
 await apply(B,[{op:'merge',key:'mine',payload:{v:3}}]);
 assert.deepEqual(await rows(A),{mine:{v:1}});assert.deepEqual(await rows(B),{mine:{v:3}});
});
