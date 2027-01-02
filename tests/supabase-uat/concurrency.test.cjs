// Real PostgreSQL server (several connections): concurrency that PGlite (single connection) cannot exercise.
// Needs the PostgreSQL server binaries (initdb, postgres) and a non-root user.
//   PG_BIN=/usr/lib/postgresql/16/bin npm test --prefix tests/supabase-uat
// CI sets LEG_REQUIRE_PG=1 so that a missing server is a failure, not a silent skip.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {spawn,spawnSync}=require('node:child_process');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {Pool}=require('pg');
const A='11111111-1111-4111-8111-111111111111', B='22222222-2222-4222-8222-222222222222';
const root=path.join(__dirname,'../..');
const bin=process.env.PG_BIN||'/usr/lib/postgresql/16/bin';
const available=fs.existsSync(path.join(bin,'initdb'))&&fs.existsSync(path.join(bin,'postgres'))&&!(process.getuid&&process.getuid()===0);
const required=process.env.LEG_REQUIRE_PG==='1';
const skip=available?false:(required?false:'no PostgreSQL server binaries or running as root (set PG_BIN, run as a normal user)');
let dir,server,pool;
const port=54000+Math.floor(Math.random()*900);
async function as(uid,fn){
 const c=await pool.connect();
 try{await c.query('begin');await c.query('set local role authenticated');await c.query("select set_config('request.jwt.claim.sub',$1,true)",[uid]);const r=await fn(c);await c.query('commit');return r;}
 catch(e){await c.query('rollback').catch(()=>{});throw e;}
 finally{c.release();}
}
const apply=(c,ops)=>c.query('select public.leg_apply_documents($1::jsonb) as n',[JSON.stringify(ops)]);
const doc=async(uid,key)=>(await as(uid,c=>c.query('select payload from public.leg_documents where document_key=$1',[key]))).rows[0]?.payload;
before(async()=>{
 if(skip)return;
 assert.ok(available,'PostgreSQL server binaries are required (LEG_REQUIRE_PG=1)');
 dir=fs.mkdtempSync(path.join(os.tmpdir(),'leg-pg-'));
 const init=spawnSync(path.join(bin,'initdb'),['-D',path.join(dir,'data'),'-U','postgres','--auth=trust','--no-sync'],{encoding:'utf8'});
 assert.equal(init.status,0,init.stderr);
 server=spawn(path.join(bin,'postgres'),['-D',path.join(dir,'data'),'-p',String(port),'-k',dir,'-c','listen_addresses=127.0.0.1','-c','fsync=off','-c','max_connections=100'],{stdio:'ignore'});
 for(let i=0;i<100;i++){const r=spawnSync(path.join(bin,'pg_isready'),['-h','127.0.0.1','-p',String(port)]);if(r.status===0)break;await new Promise(r=>setTimeout(r,100));}
 pool=new Pool({host:'127.0.0.1',port,user:'postgres',database:'postgres',max:40});
 await pool.query(`create role anon nologin; create role authenticated nologin; create schema auth;
  create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;
  insert into auth.users(id) values ('${A}'),('${B}');`);
 for(const f of fs.readdirSync(path.join(root,'supabase/migrations')).sort())await pool.query(fs.readFileSync(path.join(root,'supabase/migrations',f),'utf8'));
});
after(async()=>{
 if(pool)await pool.end();
 if(server){server.kill('SIGTERM');await new Promise(r=>server.once('exit',r));}
 if(dir)fs.rmSync(dir,{recursive:true,force:true});
});

test('concurrent merges on one document never lose an update',{skip},async()=>{
 await as(A,c=>apply(c,[{op:'set',key:'shared',payload:{base:true}}]));
 await Promise.all(Array.from({length:30},(_,i)=>as(A,c=>apply(c,[{op:'merge',key:'shared',payload:{['f'+i]:{n:i},common:{['c'+i]:i}}}]))));
 const p=await doc(A,'shared');
 assert.equal(p.base,true);
 for(let i=0;i<30;i++){assert.deepEqual(p['f'+i],{n:i});assert.equal(p.common['c'+i],i);}
});
test('batches touching the same documents in opposite order never deadlock and stay atomic',{skip},async()=>{
 const jobs=[];
 for(let i=0;i<40;i++){
  const ops=i%2?[{op:'merge',key:'x1',payload:{['a'+i]:1}},{op:'merge',key:'x2',payload:{['a'+i]:1}}]:[{op:'merge',key:'x2',payload:{['a'+i]:1}},{op:'merge',key:'x1',payload:{['a'+i]:1}}];
  jobs.push(as(A,c=>apply(c,ops)));
 }
 await Promise.all(jobs);
 const [x1,x2]=[await doc(A,'x1'),await doc(A,'x2')];
 assert.equal(Object.keys(x1).length,40);assert.deepEqual(x1,x2);
});
test('failing batches running in parallel with valid ones leave no partial write',{skip},async()=>{
 const results=await Promise.allSettled(Array.from({length:30},(_,i)=>as(A,c=>apply(c,i%3===0?[{op:'set',key:'ok'+i,payload:{}},{op:'set',key:'bad key',payload:{}}]:[{op:'set',key:'ok'+i,payload:{}}]))));
 const keys=(await as(A,c=>c.query("select document_key from public.leg_documents where document_key like 'ok%'"))).rows.map(r=>r.document_key);
 results.forEach((r,i)=>assert.equal(keys.includes('ok'+i),r.status==='fulfilled',`ok${i} ${r.status}`));
 assert.equal(results.filter(r=>r.status==='rejected').length,10);
});
test('two accounts writing the same keys at once stay isolated and never wait for each other',{skip},async()=>{
 const slow=await pool.connect();
 await slow.query('begin');await slow.query('set local role authenticated');await slow.query("select set_config('request.jwt.claim.sub',$1,true)",[A]);
 await apply(slow,[{op:'set',key:'iso',payload:{who:'A'}}]);
 const started=Date.now();
 await as(B,c=>apply(c,[{op:'set',key:'iso',payload:{who:'B'}},{op:'merge',key:'iso',payload:{more:1}}]));
 assert.ok(Date.now()-started<2000,'B must not wait for the open transaction of A');
 await slow.query('commit');slow.release();
 assert.deepEqual(await doc(A,'iso'),{who:'A'});assert.deepEqual(await doc(B,'iso'),{who:'B',more:1});
});
test('a session cannot act as another account by changing the claim inside the batch',{skip},async()=>{
 await assert.rejects(as(A,async c=>{await apply(c,[{op:'set',key:'spoof',payload:{}}]);await c.query("select set_config('request.jwt.claim.sub',$1,true)",[B]);return c.query("insert into public.leg_documents(owner_id,document_key,payload) values ($1,'spoof2','{}')",[A]);}),/row-level security/);
 assert.equal(await doc(A,'spoof'),undefined);assert.equal(await doc(A,'spoof2'),undefined);
});
