#!/usr/bin/env node
// Client CI du pont GitHub -> ADM. Source : valNg1/everboarding--adm/scripts/adm-sync (copie identique dans chaque dépôt relié).
// Commandes : check | sync | control. Aucun secret : identité OIDC du workflow.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const lang=await import(existsSync(new URL('./language.js',import.meta.url))?'./language.js':'../../supabase/functions/adm-sync/language.js');
const {parseCommit,parseFiche,writeKeys}=lang;
const ENDPOINT='https://tjcydtzgfojtdywnwkfb.supabase.co/functions/v1/adm-sync',BOT='adm-sync[bot]';
const git=(...a)=>execFileSync('git',a,{encoding:'utf8',maxBuffer:5e7}).trim();
const env=process.env;

export const isBot=n=>n===BOT;
export function inventoryFrom(files){
  const migrations=new Set(),functions=new Set();
  for(const f of files){let m;if((m=f.match(/^supabase\/migrations\/\d+_([\w-]+)\.sql$/)))migrations.add(m[1]);else if((m=f.match(/^supabase\/functions\/([\w-]+)\/index\.(ts|js)$/)))functions.add(m[1]);}
  return {migrations:[...migrations],functions:[...functions]};
}
export const versionMatches=(online,local)=>!!online&&online.version===local.version&&online.ts===local.ts;
export function vercelVerdict(statuses,context){
  const s=statuses.find(x=>x.context===context);
  if(!s||s.state==='pending')return {state:'pending'};
  return s.state==='success'?{state:'success',ref:s.target_url||'',verification:'Statut « '+context+' » : succès'}:{state:'failure',ref:s.target_url||'',verification:'Statut « '+context+' » : '+s.state};
}
export function pagesVerdict(runs,local,online){
  const d=runs.find(r=>r.name==='deploy');
  if(!d||d.status!=='completed'||d.conclusion==='cancelled')return {state:'pending'};
  if(d.conclusion!=='success')return {state:'failure',ref:d.html_url,verification:'Déploiement GitHub Pages : '+d.conclusion};
  return versionMatches(online,local)?{state:'success',ref:d.html_url,verification:'GitHub Pages déployé ; version.json en ligne = '+local.version}:{state:'pending'};
}
export function checkCommits(commits){
  const errors=[],warnings=[];
  for(const c of commits){const p=parseCommit(c.message),s=c.sha.slice(0,7);
    p.errors.forEach(e=>errors.push(s+' '+e));
    if(!p.linked)warnings.push(s+' sans ligne ADM : il sera « à rattacher »');else if(p.tool==='inconnu')warnings.push(s+' sans ligne Outil');}
  return {errors,warnings};
}
function commits(){
  const e=JSON.parse(readFileSync(env.GITHUB_EVENT_PATH,'utf8')),zero=/^0*$/;let range=['-1','HEAD'];
  if(e.before&&!zero.test(e.before)){try{git('cat-file','-e',e.before+'^{commit}');range=[e.before+'..HEAD'];}catch{}}
  const list=git('log','--reverse','--max-count=250','--format=%H',...range).split('\n').filter(Boolean);
  return list.map(sha=>({sha,author:git('show','-s','--format=%an',sha),message:git('show','-s','--format=%B',sha)})).filter(c=>!isBot(c.author));
}
async function call(body){
  const t=await fetch(env.ACTIONS_ID_TOKEN_REQUEST_URL+'&audience=adm-sync',{headers:{Authorization:'Bearer '+env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}});
  if(!t.ok)throw new Error('Jeton OIDC indisponible');
  const token=(await t.json()).value;console.log('::add-mask::'+token);
  for(let i=1;;i++){
    let r;try{r=await fetch(ENDPOINT,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});}catch(e){r={ok:false,status:599,text:async()=>e.message};}
    const text=await r.text();
    if(r.ok)return JSON.parse(text);
    if(r.status<500||i===3)throw new Error('ADM '+r.status+' : '+text.slice(0,300));
    await new Promise(x=>setTimeout(x,5000*i));
  }
}
const gh=async p=>{const r=await fetch(env.GITHUB_API_URL+'/repos/'+env.GITHUB_REPOSITORY+p,{headers:{Authorization:'Bearer '+env.GITHUB_TOKEN,Accept:'application/vnd.github+json'}});if(!r.ok)throw new Error('GitHub '+r.status+' '+p);return r.json();};
async function waitDeploy(sha){
  const mode=env.ADM_DEPLOY||'',end=Date.now()+15*60000;
  while(Date.now()<end){
    let v={state:'pending'};
    try{
      if(mode.startsWith('vercel:'))v=vercelVerdict((await gh('/commits/'+sha+'/status')).statuses,mode.slice(7));
      else if(mode.startsWith('pages:')){
        const online=await fetch(mode.slice(6)+'/version.json?t='+Date.now()).then(r=>r.ok?r.json():null).catch(()=>null);
        v=pagesVerdict((await gh('/commits/'+sha+'/check-runs?per_page=100')).check_runs,JSON.parse(readFileSync('version.json','utf8')),online);
      }else throw new Error('ADM_DEPLOY non défini');
    }catch(e){console.log('::warning::'+e.message);}
    if(v.state!=='pending')return v;
    await new Promise(r=>setTimeout(r,15000));
  }
  return {state:'timeout',ref:'',verification:'Aucune preuve de déploiement après 15 minutes'};
}
function pushKeys(fiches){
  const apply=()=>{const out=[];for(const f of fiches||[]){const t=readFileSync(f.path,'utf8'),n=writeKeys(t,f.us);if(n!==t){writeFileSync(f.path,n);out.push(f.path);}}return out;};
  git('config','user.name',BOT);git('config','user.email','adm-sync@users.noreply.github.com');
  for(let i=1;i<=3;i++){
    git('fetch','origin','main');git('reset','--hard','origin/main');
    const changed=apply();if(!changed.length)return;
    git('add',...changed);git('commit','-m','adm-sync : clés ADM attribuées ('+fiches.flatMap(f=>f.us.map(u=>u.key)).join(', ')+')');
    try{git('push','origin','HEAD:main');console.log('Clés écrites : '+changed.join(', '));return;}catch(e){if(i===3)throw e;}
  }
}
async function main(cmd){
  if(cmd==='control'){
    let functions=null;
    if(env.SUPABASE_ACCESS_TOKEN){
      const r=await fetch('https://api.supabase.com/v1/projects/tjcydtzgfojtdywnwkfb/functions',{headers:{Authorization:'Bearer '+env.SUPABASE_ACCESS_TOKEN}});
      if(!r.ok)throw new Error('Supabase '+r.status);functions=(await r.json()).map(f=>f.slug);
    }else console.log('::warning::SUPABASE_ACCESS_TOKEN absent : fonctions Edge non contrôlées');
    console.log(JSON.stringify(await call({kind:'control',functions}),null,1));return;
  }
  const list=commits();
  const r=checkCommits(list);r.warnings.forEach(w=>console.log('::warning::'+w));r.errors.forEach(e=>console.log('::error::'+e));
  if(cmd==='check'){if(r.errors.length)process.exitCode=1;return;}
  const paths=[...new Set(list.flatMap(c=>parseCommit(c.message).commands).filter(c=>c.file).map(c=>c.file))].filter(existsSync);
  const fiches=paths.map(path=>({path,text:readFileSync(path,'utf8')}));
  fiches.forEach(f=>parseFiche(f.text,f.path).errors.forEach(e=>console.log('::error file='+f.path+'::'+e)));
  const files=git('ls-files').split('\n'),out=await call({kind:'push',commits:list.map(({sha,message})=>({sha,message})),fiches,inventory:inventoryFrom(files)});
  console.log(JSON.stringify(out,null,1));
  if(out.pending>0){
    const sha=git('rev-parse','HEAD'),v=await waitDeploy(sha);
    console.log(JSON.stringify(await call({kind:'deploy',status:v.state,ref:v.ref,verification:v.verification,contains:git('rev-list','--max-count=1000','HEAD').split('\n')}),null,1));
    if(v.state!=='success')process.exitCode=1;
  }
  if(out.fiches?.length)pushKeys(out.fiches);
  if(r.errors.length||out.results?.some(x=>x.status==='refuse'))process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main(process.argv[2]);
