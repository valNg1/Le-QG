/* Run with Playwright available: node --test tests/coros-auto.browser.cjs */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const {chromium}=require('playwright');
const scripts=['health-logic','nutrition-logic','nutrition-ui','piliers-logic','coros-logic','sleep-dashboard','piliers-ui'];

async function open(t,{enabled=true,replies}){
 const server=http.createServer((req,res)=>{
  const file=new URL(req.url,'http://localhost').pathname.slice(1);
  if(!file){res.setHeader('content-type','text/html; charset=utf-8');return res.end('<!doctype html><div id="lg"></div>'+scripts.map(s=>`<script src="${s}.js"></script>`).join(''));}
  if(!scripts.includes(file.replace(/\.js$/,''))){res.writeHead(404);return res.end();}
  res.setHeader('content-type','text/javascript; charset=utf-8');res.end(fs.readFileSync(file));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>server.close());
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});t.after(()=>browser.close());
 const page=await browser.newPage();page.setDefaultTimeout(5000);
 await page.clock.install({time:new Date('2026-10-15T07:00:00')});
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.evaluate(({enabled,replies})=>{
  window.calls=[];
  window.fetch=async(_,o)=>{
   const {action,date}=JSON.parse(o.body);calls.push(action);
   const reply=(replies[action]||[]).shift();
   if(reply==='network')throw new TypeError('offline');
   if(reply?.error)return new Response(JSON.stringify(reply),{status:409});
   if(action==='status')return new Response('{"connected":true}');
   return new Response(JSON.stringify({sleep:reply==='night'?{date,source:'coros',night:440}:null}));
  };
  const store=new Map([['d/piliers-coros-settings',{enabled}]]);window.store=store;
  const snap=(id,v)=>({id,exists:v!==undefined,data:()=>v});
  const ref=path=>{const r={doc:n=>ref('d/'+n),collection:()=>ref('d'),orderBy:()=>r,startAt:()=>r,endAt:()=>r,where:()=>r,limit:()=>r,onSnapshot:()=>()=>{},
   async set(v){store.set(path,v);},async get(){return {...snap(path,store.get(path)),docs:[],empty:true,forEach(){}};}};return r;};
  const db={collection:ref,async runTransaction(fn){const w=[];const out=await fn({get:r=>r.get(),set:(r,v)=>w.push([r,v])});for(const [r,v] of w)await r.set(v);return out;}};
  window.firebase={auth:()=>({currentUser:{uid:'u',getIdToken:async()=>'t'}}),firestore:{FieldValue:{serverTimestamp:()=>null}}};
  window.api=PiliersUI.mount(document.getElementById('lg'),{db,uid:'u',getUid:()=>'u',documentId:'__name__'});
 },{enabled,replies});
 const count=async(action,n)=>{await page.waitForFunction(([a,n])=>calls.filter(x=>x===a).length>=n,[action,n]);assert.equal(await page.evaluate(a=>calls.filter(x=>x===a).length,action),n);};
 const settle=()=>page.evaluate(async()=>{for(let i=0;i<50;i++)await Promise.resolve();});
 const back=async()=>{await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));await settle();};
 const total=()=>page.evaluate(()=>calls.length);
 return {page,count,back,settle,total};
}

test('nuit arrivée après l’ouverture : importée au retour dans l’appli, puis plus aucun appel',async t=>{
 const {page,count,back,settle,total}=await open(t,{replies:{sync:['none','night']}});
 await count('sync',1);await settle();
 await back();await count('sync',1);
 await page.clock.setSystemTime(new Date('2026-10-15T07:16:00'));
 await back();await count('sync',2);await settle();
 assert.equal(await page.evaluate(()=>store.get('d/piliers-coros-2026-10-15')?.night),440);
 const before=await total();
 await page.clock.setSystemTime(new Date('2026-10-15T08:00:00'));
 await back();assert.equal(await total(),before);
});

test('écran laissé ouvert : nouvelle tentative sans action',async t=>{
 const {page,count,settle}=await open(t,{replies:{sync:['none','night']}});
 await count('sync',1);await settle();
 await page.clock.runFor(16*60000);await count('sync',2);
});

test('réseau absent à l’ouverture : la connexion est revérifiée puis la nuit importée',async t=>{
 const {page,count,back,settle}=await open(t,{replies:{status:['network'],sync:['night']}});
 await count('status',1);await settle();
 await page.clock.setSystemTime(new Date('2026-10-15T07:16:00'));
 await back();await count('status',2);await count('sync',1);
});

test('jamais d’appel sans consentement, après fermeture ou si COROS exige une reconnexion',async t=>{
 const off=await open(t,{enabled:false,replies:{}});
 await off.settle();await off.page.clock.setSystemTime(new Date('2026-10-15T09:00:00'));await off.back();assert.equal(await off.total(),0);
 const expired=await open(t,{replies:{sync:[{error:'reconnect_required'}]}});
 await expired.count('sync',1);await expired.settle();
 await expired.page.clock.setSystemTime(new Date('2026-10-15T09:00:00'));await expired.back();await expired.count('sync',1);
 const closed=await open(t,{replies:{sync:['none']}});
 await closed.count('sync',1);await closed.settle();await closed.page.evaluate(()=>api.close());
 await closed.page.clock.runFor(40*60000);await closed.back();await closed.count('sync',1);
});
