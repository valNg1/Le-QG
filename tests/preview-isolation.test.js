// LEG-0020 lot 3 (audit #13, P1-3): what the repository itself can prove about preview isolation.
// It cannot prove the Vercel dashboard settings; docs/architecture/leg-preview-isolation.md says what remains.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const walk=(dir,out=[])=>{for(const e of fs.readdirSync(path.join(root,dir),{withFileTypes:true})){if(e.name==='node_modules'||e.name==='.git')continue;const p=dir+'/'+e.name;e.isDirectory()?walk(p,out):out.push(p);}return out;};
const workflows=fs.readdirSync(path.join(root,'.github/workflows')).filter(f=>/\.ya?ml$/.test(f)).map(f=>[f,read('.github/workflows/'+f)]);

test('no workflow that runs for a pull request gets a secret, a write token or a cloud identity',()=>{
 for(const [name,text] of workflows){
  assert.ok(!/pull_request_target|workflow_run/.test(text),name+': privileged PR triggers are forbidden');
  const onPr=/^\s*pull_request:/m.test(text);
  const otherSecrets=[...text.matchAll(/\$\{\{\s*secrets\.([A-Za-z0-9_]+)/g)].map(m=>m[1]).filter(n=>n!=='GITHUB_TOKEN');
  if(onPr){
   assert.deepEqual(otherSecrets,[],name+': secrets on a PR workflow');
   assert.ok(!/id-token:\s*write/.test(text)&&!/contents:\s*write/.test(text),name+': write permission on a PR workflow');
  }
 }
});
// Known and reported to the DT (not changed by this lot): android-apk.yml publishes the debug APK release from any branch
// that touches android-companion/**. It uses no secret and no identity token. Any OTHER workflow gaining a write or identity
// permission must be limited to pushes to main, or this test fails.
const KNOWN_WRITE_WORKFLOWS={'android-apk.yml':{secrets:false,identity:false}};
test('workflows with write or identity permissions run only on pushes to main, except the one known and reported',()=>{
 for(const [name,text] of workflows){
  if(!/id-token:\s*write|contents:\s*write/.test(text))continue;
  if(KNOWN_WRITE_WORKFLOWS[name]){
   assert.ok(!/id-token:\s*write/.test(text)&&!/\$\{\{\s*secrets\.(?!GITHUB_TOKEN)/.test(text),name+': the known exception must stay free of identity tokens and secrets');
   assert.ok(!/^\s*pull_request:/m.test(text),name+': never on a pull request');
   continue;
  }
  assert.match(text,/on:\s*\n\s*push:\s*\n\s*branches:\s*\[main\]/,name);
  assert.ok(!/^\s*pull_request:/m.test(text)&&!/workflow_dispatch/.test(text),name);
 }
});
test('no workflow declares a secret of its own: the recipes use a disposable local stack and public keys only',()=>{
 for(const [name,text] of workflows)assert.ok(!/\$\{\{\s*secrets\.(?!GITHUB_TOKEN)/.test(text),name);
 const ci=read('.github/workflows/leg-supabase-uat.yml');
 assert.match(ci,/no remote link, no production secrets/);assert.ok(!/supabase (link|db push|login)|SUPABASE_ACCESS_TOKEN|SUPABASE_DB_PASSWORD/.test(ci));
});
test('the UAT recipes never point at a hosted Supabase project and refuse a secret key',()=>{
 for(const f of [...walk('tests/supabase-uat'),...walk('supabase-uat'),...walk('mobile-app/src')].filter(f=>/\.(cjs|js|mjs|json|sql|py)$/.test(f)&&!/package-lock/.test(f))){
  const text=read(f);
  assert.ok(!/[a-z0-9]{20}\.supabase\.(co|in)/i.test(text),f+': hosted project URL');
  assert.ok(!/service_role|SUPABASE_SERVICE/i.test(text.replace(/\/\/.*$|--.*$/gm,'').replace(/'service_role'/g,'')),f+': service role reference');
 }
 assert.match(read('tests/supabase-uat/real-stack.cjs'),/sb_secret_/);
});
test('code deployed by Vercel does not load the UAT Supabase layer or the mobile recipe',()=>{
 for(const f of [...walk('api'),...walk('news-relay')].filter(f=>/\.(js|cjs|mjs|html|json)$/.test(f))){
  const text=read(f);
  assert.ok(!/supabase|uat-db|mobile-app|LEG_UAT/i.test(text),f);
 }
 for(const f of ['index.html','sw.js','manifest.json','vercel.json','deploy/vercel-api.json','news-relay/vercel.json'])assert.ok(!/supabase-uat|uat-db|LEG_UAT/i.test(read(f)),f+': UAT layer reachable from a deployed page');
});
test('the set of environment variables read by the serverless functions is fixed and reviewed',()=>{
 const found=new Set();
 for(const f of ['api/coros-sleep.js','api/nutrition-analyze.js','news-relay/api/news.js'])for(const m of read(f).matchAll(/config\.([A-Z][A-Z0-9_]+)/g))found.add(m[1]);
 assert.deepEqual([...found].sort(),['COROS_LIVE_ENABLED','COROS_SESSION_KEY','KV_REST_API_TOKEN','KV_REST_API_URL','NEWSDATA_API_KEY','NUTRITION_FIREBASE_WEB_API_KEY','NUTRITION_LIVE_ENABLED','NUTRITION_OPENAI_MODEL','OPENAI_API_KEY','UPSTASH_REDIS_REST_TOKEN','UPSTASH_REDIS_REST_URL'],
  'a new variable means a new secret to scope: update docs/architecture/leg-preview-isolation.md and have the DT check its Vercel scope');
});
test('live mode of the serverless functions is off unless explicitly enabled by a flag',()=>{
 assert.match(read('api/nutrition-analyze.js'),/NUTRITION_LIVE_ENABLED==='1'/);
 assert.match(read('api/coros-sleep.js'),/COROS_LIVE_ENABLED==='1'/);
});
