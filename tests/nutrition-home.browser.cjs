/* Run with Playwright available: node --test tests/nutrition-home.browser.cjs */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const {chromium,devices}=require('playwright');

test('the real home markup replaces transport, but keeps air quality',()=>{
 const html=fs.readFileSync('index.html','utf8');
 assert.match(html,/<div id="view-accueil"[^>]*>[\s\S]*?<div id="lg-cockpit"[^>]*><\/div>[\s\S]*?<div id="widgets-zone"><\/div>/);
 assert.doesNotMatch(html,/Transports IDF|transport-card/);
 assert.doesNotMatch(html,/Autres outils du Général/);
 assert.doesNotMatch(html,/tdf2026\.html|module-tdf_mod|id:\s*"tdf"|tdf:true/);
 assert.match(html,/Qualité de l'air/);
 assert.match(html,/PiliersUI\.mount\(root,/);
});

test('from a phone-width nutrition card, choose meal, open rear camera, save and update the chart',async t=>{
 const server=http.createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  const file=path==='/'?'index.html':path.slice(1);
  if(!/^[a-z0-9._-]+$/i.test(file)||!fs.existsSync(file)){res.writeHead(404);return res.end();}
  const mime=file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':file.endsWith('.js')?'text/javascript':'application/octet-stream';
  res.setHeader('content-type',mime+'; charset=utf-8');
  return res.end(fs.readFileSync(file));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>server.close());
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
 t.after(()=>browser.close());
 const page=await browser.newPage({...devices['iPhone 13'],browserName:undefined,serviceWorkers:'block'});
 page.setDefaultTimeout(5000);
 const origin='http://127.0.0.1:'+server.address().port;
 let allowResult;
 const resultGate=new Promise(resolve=>{allowResult=resolve;});
 const apiCalls=[], textCalls=[];
 await page.route('**/*',async route=>{
  const request=route.request(),url=request.url();
  if(url.startsWith(origin))return route.continue();
  if(url!=='https://le-general-nutrition-api.vercel.app/api/nutrition-analyze')return route.abort();
  const headers={'access-control-allow-origin':origin,'access-control-allow-headers':'authorization,content-type','access-control-allow-methods':'POST,OPTIONS'};
  if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
  const body=request.postDataJSON();
  if(body.mode==='text'){
   textCalls.push({body,authorization:request.headers().authorization});
   return route.fulfill({status:200,headers,json:{state:'ready',estimate:{protein:4.5,carbs:5.8,fat:4.2,fiber:0}}});
  }
  apiCalls.push({body,authorization:request.headers().authorization});
  await resultGate;
  return route.fulfill({status:200,headers,json:{state:'ready',revision:body.revision,...(apiCalls.length===1?{detail:'standard_portion',portionGrams:120}:{}),estimate:{protein:11,carbs:45,fat:6,fiber:8}}});
 });
 await page.addInitScript(()=>{
  localStorage.setItem('legeneral_state_v2',JSON.stringify({name:'Test',onboarded:true,tachesPerso:[{id:'p1',title:'Priorité',star:true,done:false}],widgets:{env:true},annivs:[],events:[],mur:[],diner:{},teamIds:[],podcastIds:[]}));
  const auth={currentUser:{uid:'fake-user',getIdToken:async()=> 'synthetic-browser-token'},onAuthStateChanged(fn){this.callback=fn;fn(this.currentUser);}};
  const day=()=>window.HealthLogic.lastDays(new Date(),1)[0];
  const id='00000000-0000-0000-0000-000000000001';
  const base='users/fake-user/data/';
  let tasks=JSON.parse(sessionStorage.getItem('uat-tasks')||'[{"id":"p1","title":"Priorité","star":true,"done":false}]');
  const saveTasks=items=>{tasks=items;sessionStorage.setItem('uat-tasks',JSON.stringify(items));};
  const yesterday=()=>HealthLogic.lastDays(new Date(),2)[0];
  const meals=new Map(JSON.parse(sessionStorage.getItem('uat-meals')||'[]')), journal=new Map(JSON.parse(sessionStorage.getItem('uat-journal')||'[]'));
  const persistFixture=()=>{sessionStorage.setItem('uat-meals',JSON.stringify([...meals]));sessionStorage.setItem('uat-journal',JSON.stringify([...journal]));};
  const saved=window.saved=[];
  const scoreWrite=new Promise(resolve=>{window.finishScoreWrite=resolve;});
  const referenceWatchers=new Set(), sleepWatchers=new Set(), mealWatchers=new Set(), imported=new Map(), photos=new Map();
  let consent=false;
  const sleepDocs=()=>list([...imported].map(([key,value])=>snap('piliers-hc-'+key,value)));
  const notifySleep=()=>sleepWatchers.forEach(fn=>fn(sleepDocs()));
  window.syncNight=()=>{imported.set(day(),{night:420,target:480});notifySleep();};
  let referenceMode='none';
  window.changeReferenceFromAnotherSession=(mode,notify=true)=>{referenceMode=mode;if(notify)for(const listener of referenceWatchers)listener({metadata:{fromCache:false}});};
  const snap=(id,value)=>({id,exists:value!==undefined,data:()=>value});
  const list=docs=>({docs,empty:!docs.length,forEach:cb=>docs.forEach(cb)});
  function ref(path){
   let start='',end='￿';
   const r={path,collection:n=>ref(path+'/'+n),doc:n=>ref(path+'/'+n),orderBy:()=>r,where:()=>r,limit:()=>r,
    startAt(k){start=k;return r;},endAt(k){end=k;return r;},
    async set(value){if(path.startsWith(base+'performance-photo-'))photos.set(path.slice(base.length),value);if(path.startsWith(base+'performance-meal-')){meals.set(path.slice(base.length),value);persistFixture();mealWatchers.forEach(f=>f(list([])));}if(path===base+'tachesPerso')saveTasks(value.items);if(path===base+'performance-nutrition-energy-goal')sessionStorage.setItem('test-energy-zone',JSON.stringify(value));if(path===base+'performance-nutrition-analysis-consent')consent=value.enabled;if(value.nutrition)await scoreWrite;if(path.startsWith(base+'piliers-v1-'))journal.set(path,{...journal.get(path),...value});}, async update(){},async delete(){if(path.startsWith(base+'piliers-hc-')){imported.delete(path.slice((base+'piliers-hc-').length));notifySleep();}},onSnapshot(fn){if(start.startsWith('performance-meal-')){mealWatchers.add(fn);return ()=>mealWatchers.delete(fn);}if(start.startsWith('piliers-hc-')){sleepWatchers.add(fn);fn(sleepDocs());return ()=>sleepWatchers.delete(fn);}if(path===base+'performance-nutrition-reference'){referenceWatchers.add(fn);return ()=>referenceWatchers.delete(fn);}fn(list([]));return ()=>{};},
    async get(){
     if(path.startsWith(base+'performance-meal-'))return snap('',meals.get(path.slice(base.length)));
     if(path.startsWith(base+'performance-photo-'))return snap('',photos.get(path.slice(base.length)));
     if(path===base+'tachesPerso')return snap('tachesPerso',{items:tasks});
     if(path==='users/fake-user')return snap('fake-user',{});
     if(path==='users/fake-user/memberships')return list([snap('FOYER01',{role:'member',status:'active'})]);
     if(path===base+'performance-nutrition-analysis-consent')return snap('',{enabled:consent,provider:'openai',version:1});
     if(path===base+'performance-nutrition-reference')return snap('',{mode:referenceMode});
     if(path===base+'performance-nutrition-energy-goal')return snap('',JSON.parse(sessionStorage.getItem('test-energy-zone')||'null')||undefined);
     if(path===base.slice(0,-1)){
      const sample=NutritionLogic.parseMeal(day(),id,{name:'Petit déjeuner',type:'Petit déjeuner',protein:16,carbs:133,fat:21,fiber:5,source:'estimate'});
      const older=NutritionLogic.parseMeal(yesterday(),id,{name:'Repas de la veille',type:'Dîner',protein:20});
      const rows=[[NutritionLogic.mealId(day(),id),sample],[NutritionLogic.mealId(yesterday(),id),older],[`piliers-v1-${yesterday()}`,{sleep:{target:450,night:420,nap:0},mobility:{routine:true},mental:{social:true,emotion:true,cognitive:false}}],...meals.entries(),...[...journal].map(([p,v])=>[p.slice(base.length),v])].filter(([key])=>key>=start&&key<=end);
      return list(rows.map(([key,value])=>snap(key,value)));
     }
     return {...list([]),...snap('',journal.get(path))};
    }
   };return r;
  }
  const database={collection:ref,async runTransaction(fn){const writes=[];const result=await fn({get:r=>r.get(),set:(r,value)=>writes.push([r,value])});for(const [r,value] of writes)await r.set(value);return result;},batch(){
   const ops=[];return {set(r,value){ops.push([r.path,value]);},async commit(){
    for(const [path,value] of ops){if(path.startsWith(base+'performance-meal-'))meals.set(path.slice(base.length),value);if(path.startsWith(base+'performance-photo-'))photos.set(path.slice(base.length),value);if(path.startsWith(base+'piliers-v1-'))journal.set(path,{...journal.get(path),...value});else saved.push({path,value});}
    persistFixture();
   }};
  }};
  const firestore=Object.assign(()=>database,{FieldPath:{documentId:()=> '__name__'},FieldValue:{serverTimestamp:()=>null,arrayUnion:()=>null}});
  window.firebase={initializeApp(){},auth:()=>auth,firestore};
 });
 await page.goto(origin);
 await page.getByRole('heading',{name:'Performance durable'}).waitFor();
 const nav=page.getByRole('navigation',{name:'Les quatre piliers'});
 assert.deepEqual(await nav.getByRole('button').allTextContents(),['Accueil','Sommeil','Nutrition','Mobilité','Mental']);
 assert.equal(await nav.evaluate(el=>getComputedStyle(el).position),'fixed');
 assert.equal(await page.locator('.bottom-nav').isVisible(),false);

 assert.equal(await page.locator('#lg-p1').textContent(),'1');
 const taskKpi=page.getByRole('button',{name:/Tâches P1 ouvertes/});
 await taskKpi.focus();
 await page.keyboard.press('Enter');
 const todo=page.getByRole('dialog',{name:'Mes tâches'});
 await todo.getByText('Priorité',{exact:true}).waitFor({timeout:3000});
 const status=todo.getByLabel('Statut : Priorité',{exact:true});
 await status.selectOption('doing');
 await todo.getByText('Tâche enregistrée.',{exact:true}).waitFor();
 assert.equal(await page.locator('#lg-p1').textContent(),'1');
 await status.selectOption('done');
 await todo.getByText('Aucune tâche dans cette vue.',{exact:true}).waitFor();
 assert.equal(await page.locator('#lg-p1').textContent(),'0');
 await todo.getByRole('button',{name:'Terminées',exact:true}).click();
 await todo.getByText('Priorité',{exact:true}).waitFor();
 await todo.getByLabel('Nouvelle tâche',{exact:true}).fill('Préparer la semaine');
 await todo.getByRole('checkbox',{name:'Prioritaire (P1)'}).check();
 await todo.getByRole('button',{name:'Ajouter',exact:true}).click();
 await todo.getByText('Préparer la semaine',{exact:true}).waitFor();
 assert.equal(await page.locator('#lg-p1').textContent(),'1');
 assert.equal(await todo.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
 await page.keyboard.press('Escape');
 assert.equal(await taskKpi.evaluate(el=>document.activeElement===el),true);
 await page.reload();
 await page.getByRole('button',{name:/Tâches P1 ouvertes/}).click();
 await todo.getByText('Préparer la semaine',{exact:true}).waitFor();
 await todo.getByRole('button',{name:'Retour à l’accueil',exact:true}).click();
 const gauge=page.locator('.lg-gauge');
 await gauge.getByText('—',{exact:true}).waitFor();
 await page.getByText('6 % renseigné',{exact:true}).waitFor();
 const firstAction=page.getByRole('button',{name:'Renseigner ma nuit',exact:true});
 const [firstActionBox,navBox]=await Promise.all([firstAction.boundingBox(),nav.boundingBox()]);
 assert.ok(firstActionBox.y+firstActionBox.height<navBox.y,'the first action is above the navigation on a phone');
 await firstAction.click();
 await page.getByRole('heading',{name:'Sommeil',exact:true}).waitFor();
 await page.getByText('Santé Connect sur Android',{exact:true}).waitFor();
 assert.equal(await page.getByRole('link',{name:'Ouvrir l’appli Android',exact:true}).count(),0);
 await page.evaluate(()=>Object.defineProperty(navigator,'userAgent',{configurable:true,value:'Chrome Android'}));
 await nav.getByRole('button',{name:'Accueil',exact:true}).click();
 await page.getByRole('button',{name:'Renseigner ma nuit',exact:true}).click();
 const deepLink=await page.getByRole('link',{name:'Ouvrir l’appli Android',exact:true}).getAttribute('href');
 assert.match(deepLink,/^intent:\/\/sleep#Intent;scheme=legeneral;package=org\.legeneral\.pas;/);
 assert.ok(decodeURIComponent(deepLink).includes('github.com/valNg1/Le-QG/releases/download/pas-debug/le-general-android.apk'));
 await page.getByRole('button',{name:'Saisir à la main',exact:true}).click();
 assert.equal(await page.locator('[name=night]').evaluate(el=>document.activeElement===el),true);

 await nav.getByRole('button',{name:'Accueil',exact:true}).click();
 const shortcuts=page.getByRole('group',{name:'Saisie rapide'});
 assert.deepEqual(await shortcuts.getByRole('button').allTextContents().then(x=>x.map(s=>s.trim())),['Nuit','Repas','Mobilité','Mental']);
 await shortcuts.getByRole('button',{name:'Repas',exact:true}).click();
 await page.getByRole('heading',{name:'Déclarer un repas',exact:true}).waitFor();
 await page.getByRole('button',{name:'Annuler',exact:true}).click();
 await page.locator('#pn-list').getByText('Petit déjeuner',{exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'+ Repas / boisson',exact:true}).isEnabled(),true);
 await page.evaluate(()=>window.finishScoreWrite());
 await nav.getByRole('button',{name:'Accueil',exact:true}).click();

 const dietCard=page.locator('.lg-tile.nutrition');
 await dietCard.locator('[data-lg-energy]').getByText(/795 kcal/).waitFor();
 await dietCard.getByText('Repère à définir',{exact:true}).waitFor();
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.evaluate(()=>window.changeReferenceFromAnotherSession('workshop'));
 await dietCard.getByText('Provisoire',{exact:true}).waitFor();
 assert.match(await dietCard.innerText(),/4,8\/25/);
 const motion=await dietCard.locator('.lg-bubble').evaluate(el=>({reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,name:getComputedStyle(el).animationName,changed:el.classList.contains('lg-bubble-animated')}));
 assert.deepEqual(motion,{reduced:true,name:'none',changed:true});
 await page.emulateMedia({reducedMotion:'no-preference'});

 const quadrant=page.getByRole('group',{name:'Quadrant des quatre piliers'});
 assert.equal(await quadrant.locator('.lg-gauge').count(),1);
 await page.getByText('Nutrition : jusqu’à 6,25 points par repas.').waitFor();
 assert.equal(await shortcuts.locator('svg').count(),4);
 await quadrant.locator(".lg-tile.nutrition .lg-bubble").evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished.catch(()=>{}))));
 const geometry=await quadrant.locator('.lg-tile').evaluateAll(nodes=>nodes.map(el=>{
  const r=el.getBoundingClientRect(),bubble=el.querySelector('.lg-bubble');
  return {x:r.x,y:r.y,w:bubble.getBoundingClientRect().width,style:getComputedStyle(bubble).borderTopStyle};
 }));
 assert.equal(geometry.length,4);
 assert.equal(geometry[0].y,geometry[1].y);
 assert.equal(geometry[0].x,geometry[2].x);
 assert.ok(geometry[2].y>geometry[0].y);
 assert.ok(geometry[1].x>geometry[0].x);
 assert.ok(geometry[1].w>geometry[0].w);
 assert.equal(geometry[0].style,'dashed');
 assert.equal(geometry[1].style,'solid');
 await quadrant.getByRole('button',{name:/Sommeil.*Non renseigné/}).click();
 await page.getByRole('heading',{name:'Sommeil',exact:true}).waitFor();
 await nav.getByRole('button',{name:'Accueil',exact:true}).click();
 await dietCard.getByText('Provisoire',{exact:true}).waitFor();
 for(const [key,name] of [['nutrition','Nutrition'],['mobility','Mobilité'],['mental','Mental']]){
  await quadrant.locator('.lg-tile.'+key).click();
  await page.getByRole('heading',{name,exact:true}).waitFor();
  if(key==='nutrition'){await page.getByRole('button',{name:'+ Repas / boisson',exact:true}).and(page.locator(':enabled')).waitFor();await page.getByText(/Points par repas/).click();await page.getByText(/Petit déjeuner ·.*6,25/).waitFor();}
  await nav.getByRole('button',{name:'Accueil',exact:true}).click();
 }

 await page.evaluate(()=>{window.changeReferenceFromAnotherSession('none',false);window.dispatchEvent(new Event('pageshow'));});
 await dietCard.getByText('Repère à définir',{exact:true}).waitFor();
 await page.evaluate(()=>{window.changeReferenceFromAnotherSession('workshop',false);window.dispatchEvent(new Event('focus'));});
 await dietCard.getByText('Provisoire',{exact:true}).waitFor();

 await page.getByRole('button',{name:'30 jours',exact:true}).click();
 assert.equal(await page.locator('[data-lg-history-point]').count(),30);
 assert.ok(await page.locator('[data-lg-history-point][data-missing]').count()>0);
 await page.getByRole('button',{name:'7 jours',exact:true}).click();
 assert.equal(await page.locator('[data-lg-history-point]').count(),7);
 assert.deepEqual(await page.locator('.lg-history-legend li').allTextContents(),['Sommeil','Nutrition','Mobilité','Mental']);
 const oldDay=page.locator('[data-lg-history-point]').nth(5);
 const lastDay=page.locator('[data-lg-history-point]').last();
 assert.ok(await lastDay.locator('[data-lg-segment="nutrition"]').count());
 assert.ok(await oldDay.locator('[data-lg-segment="sleep"]').count());
 assert.match(await lastDay.locator('.lg-history-pct').textContent(),/%/);
 assert.equal(await page.locator('[data-lg-history-point][data-missing] [data-lg-segment]').count(),0);
 await page.getByLabel('Série du graphique').selectOption('sleep');
 assert.equal(await page.locator('.lg-trend.sleep').count(),1);
 assert.equal(await page.locator('[data-lg-history-point]:not([data-missing])').count(),1);
 await page.getByLabel('Série du graphique').selectOption('global');

 await page.getByRole('button',{name:'Semaine',exact:true}).click();
 assert.equal(await page.getByRole('button',{name:'Semaine',exact:true}).getAttribute('aria-pressed'),'true');
 await page.getByRole('button',{name:'Sommeil',exact:true}).click();
 await page.locator('input[name=target]').fill('450');
 await page.locator('input[name=night]').fill('405');
 await page.locator('input[name=nap]').fill('20');
 await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
 await page.getByText('24 / 25 · Déclaré').waitFor();
 const yesterday=await page.evaluate(()=>HealthLogic.lastDays(new Date(),2)[0]);
 await page.getByLabel('Journée',{exact:true}).fill(yesterday);
 assert.equal(await page.locator('input[name=night]').inputValue(),'420');
 assert.equal(await page.locator('input[name=night]').isEnabled(),false);
 await page.getByRole('button',{name:'Aujourd’hui',exact:true}).click();
 assert.equal(await page.locator('input[name=night]').inputValue(),'405');

 await page.getByRole('button',{name:'Mental',exact:true}).click();
 await page.locator('select[name=cognitive]').selectOption('yes');
 await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
 await page.getByText('8 / 25 · Provisoire',{exact:true}).waitFor({timeout:4000});
 await nav.getByRole('button',{name:'Accueil',exact:true}).click();
 const mentalTile=page.locator('.lg-tile.mental');
 assert.match(await mentalTile.innerText(),/8\/25/);
 await mentalTile.getByText('Provisoire',{exact:true}).waitFor();
 await nav.getByRole('button',{name:'Mobilité',exact:true}).click();
 await page.locator('select[name=routine]').selectOption('yes');
 await page.locator('select[name=plan]').selectOption('endurance');
 await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
 await page.getByText('13 / 25 · Provisoire',{exact:true}).waitFor();
 await page.getByText('Routine enregistrée : faite. Séance d’endurance à renseigner pour finaliser le score.',{exact:true}).waitFor();
 await nav.getByRole('button',{name:'Accueil',exact:true}).click();
 await page.locator('.lg-tile.mobility').getByText('Routine enregistrée',{exact:true}).waitFor();
 assert.match(await page.locator('.lg-tile.mobility').innerText(),/13\/25/);
 await page.locator('.lg-tile.mobility').getByText('Provisoire',{exact:true}).waitFor();
 await page.getByText('52 % renseigné',{exact:true}).waitFor();
 await page.getByRole('button',{name:'7 jours',exact:true}).click();
 const stack=await lastDay.locator('[data-lg-segment]').evaluateAll(parts=>parts.map(p=>({height:p.getBoundingClientRect().height,top:p.getBoundingClientRect().top,color:getComputedStyle(p).getPropertyValue('--lg-accent').trim()})));
 assert.ok(stack.length>=2);
 assert.ok(stack.every(p=>p.height>0));
 assert.ok(stack[0].top>stack[1].top,'Sommeil et Nutrition sont empilés, pas juxtaposés');
 assert.notEqual(stack[0].color,stack[1].color);

 const points=Number((await dietCard.locator('.lg-bubble strong').innerText()).split('/')[0].replace(',','.'));
 assert.equal(await gauge.locator('strong').innerText(),new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1}).format(24+13+8+points));
 assert.deepEqual(await page.locator('[data-lg-task]').evaluateAll(nodes=>nodes.map(el=>el.dataset.lgTask)),['session','mental-social','mental-emotion']);
 assert.match(await page.locator('[data-lg-nutrition-trend]').innerText(),/Glucides : au-dessus/);
 await page.getByRole('button',{name:'Séance prévue : Endurance',exact:true}).click();
 assert.equal(await page.locator('[name=done]').evaluate(el=>document.activeElement===el),true);
 await nav.getByRole('button',{name:'Accueil',exact:true}).click();

 await nav.getByRole('button',{name:'Mobilité',exact:true}).click();
 assert.equal(await page.locator('[name=routine]').inputValue(),'yes');
 await page.locator('[name=done]').selectOption('yes');
 await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
 await page.getByText('25 / 25 · Déclaré').waitFor();

 await page.getByRole('button',{name:'Nutrition',exact:true}).click();
 await page.getByText('Repère de comparaison · 100 %').waitFor();
 assert.equal(await page.locator('.pn-chart-bar').count(),4);
 assert.equal(await page.locator('.pn-chart-bar').evaluateAll(bars=>new Set(bars.map(x=>x.style.background)).size),4);
 assert.equal(await page.locator('#pn-camera-file').getAttribute('capture'),'environment');
 const photoButton=page.getByRole('button',{name:'Prendre une photo',exact:false});
 await photoButton.click({timeout:3000});
 for(const type of ['Petit-déjeuner','Déjeuner','En-cas','Dîner']){
  await page.getByRole('button',{name:type,exact:true}).waitFor();
 }
 const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.getByRole('button',{name:'Déjeuner',exact:true}).click()]);
 assert.equal(await chooser.element().getAttribute('id'),'pn-camera-file');
 assert.equal(await page.locator('#pn-type').inputValue(),'Déjeuner');
 assert.equal(await page.locator('#pn-name').inputValue(),'');
 assert.equal(await page.locator('#pn-name').isVisible(),false);
 await chooser.setFiles({name:'test.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')});
 await page.getByAltText('Photo du repas sélectionnée').waitFor();
 await page.locator('#pn-protein').fill('11');
 await page.getByRole('button',{name:'Enregistrer le repas'}).click();
 await page.getByText('Repas enregistré · compteurs actualisés.').waitFor();
 assert.equal(await page.getByText('27 g',{exact:true}).count(),1);
 const [meal,photo]=await page.evaluate(()=>window.saved);
 assert.match(meal.path,/^users\/fake-user\/data\/performance-meal-/);
 assert.match(photo.path,/^users\/fake-user\/data\/performance-photo-/);
 assert.equal(meal.value.type,'Déjeuner');
 assert.equal(meal.value.name,'Déjeuner');
 assert.match(photo.value.jpeg,/^data:image\/jpeg;base64,/);
 assert.equal(await page.locator('#home-nutrition-root').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
 await page.locator('#home-nutrition-root #pn-list').getByText('Déjeuner',{exact:true}).waitFor();
 await page.getByRole('button',{name:'+ Repas / boisson',exact:true}).click();
 await page.getByText('Ajouter un nom (facultatif)',{exact:true}).click();
 await page.locator('#pn-name').fill('En-cas saisi à la main');
 await page.getByRole('button',{name:'Enregistrer le repas'}).click();
 await page.locator('#pn-list').getByText('En-cas saisi à la main',{exact:true}).waitFor();
 await page.getByLabel('Journée',{exact:true}).fill(yesterday);
 await page.locator('#pn-list').getByText('Repas de la veille',{exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:'+ Repas / boisson',exact:true}).isVisible(),false);
 await page.getByRole('button',{name:'Aujourd’hui',exact:true}).click();
 await page.locator('#pn-list').getByText('En-cas saisi à la main',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Sommeil',exact:true}).click();
 await page.getByText('24 / 25 · Déclaré').waitFor();
 await page.getByRole('button',{name:'Nutrition',exact:true}).click();
 await page.locator('#home-nutrition-root').getByText('27 g',{exact:true}).waitFor();
 await nav.getByRole('button',{name:'Sommeil',exact:true}).click();
 await page.locator('[name=target]').fill('480');
 await page.locator('[name=night]').fill('');
 await page.locator('[name=nap]').fill('20');
 await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
 await page.getByText('Enregistré.',{exact:true}).waitFor();
 await page.evaluate(()=>window.syncNight());
 await page.getByText('7 h 00 · Santé Connect',{exact:true}).waitFor();
 assert.equal(await page.locator('[name=night]').inputValue(),'');
 assert.equal(await page.locator('[name=nap]').inputValue(),'20');
 assert.match(await page.locator('#lg-detail-score').innerText(),/23 \/ 25/);
 await nav.getByRole('button',{name:'Accueil',exact:true}).click();
 assert.match(await page.locator('.lg-tile.sleep').innerText(),/23\/25/);
 assert.equal(await page.locator('.lg-hero-text').getByText('Points acquis',{exact:true}).count(),1);
 assert.match(await page.locator('.lg-completeness').innerText(),/Progression des saisies/);
 assert.equal(await page.locator('[data-lg-regularity]').count(),0);
 assert.equal(await page.getByText('Régularité sommeil · 7 jours',{exact:false}).count(),0);
 assert.equal(await page.locator('#lg-cockpit').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
 for(const [width,height] of [[320,640],[360,640],[412,780],[430,844]]){
  await page.setViewportSize({width,height});
  await page.evaluate(()=>window.scrollTo(0,0));
  const [action,navEdge]=await Promise.all([page.locator('.lg-today-action button').first().boundingBox(),nav.boundingBox()]);
  assert.ok(action.y+action.height<=navEdge.y,'first action visible before scroll at '+width+'×'+height);
  assert.equal(await page.locator('#lg-cockpit').evaluate(el=>el.scrollWidth<=el.clientWidth),true,'no cockpit overflow at '+width);
  const boxes=await page.locator('.lg-quadrant .lg-tile,.lg-gauge').evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom};}));
  for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){
   const a=boxes[i],b=boxes[j];
   assert.ok(a.right<=b.x||b.right<=a.x||a.bottom<=b.y||b.bottom<=a.y,'no overlapping controls at '+width);
  }
 }
 await page.setViewportSize({width:390,height:844});
 if(process.env.LG_V2_SCREENSHOT){
  await page.evaluate(()=>window.scrollTo(0,0));
  await page.locator('#app-splash').waitFor({state:'hidden',timeout:8000});
  await page.locator('.lg-quadrant').evaluate(el=>Promise.all(el.getAnimations({subtree:true}).map(a=>a.finished.catch(()=>{}))));
  await page.screenshot({path:process.env.LG_V2_SCREENSHOT,fullPage:true});
 }

 await nav.getByRole('button',{name:'Sommeil',exact:true}).click();
 await page.locator('[name=night]').fill('400');
 await page.getByRole('button',{name:'Enregistrer',exact:true}).click();
 await page.getByText('Enregistré.',{exact:true}).waitFor();
 await page.getByText('Saisie manuelle prioritaire.',{exact:false}).waitFor();
 assert.match(await page.locator('#lg-detail-score').innerText(),/22 \/ 25/);
 page.once('dialog',d=>d.accept());
 await page.getByRole('button',{name:'Supprimer l’import'}).click();
 await page.getByText('Import supprimé.',{exact:true}).waitFor();
 assert.equal(await page.locator('[name=night]').inputValue(),'400');

 await nav.getByRole('button',{name:'Nutrition',exact:true}).click();
 await page.locator('#pn-analysis-settings summary').click();
 page.once('dialog',d=>d.accept());
 await page.getByRole('button',{name:'Activer l’analyse automatique',exact:true}).click();
 await page.getByText('Analyse activée pour les prochaines photos.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Prendre une photo',exact:false}).click();
 const [analysisChooser]=await Promise.all([page.waitForEvent('filechooser'),page.getByRole('button',{name:'Petit-déjeuner',exact:true}).click()]);
 await analysisChooser.setFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')});
 await page.getByAltText('Photo du repas sélectionnée').waitFor();
 await page.getByRole('button',{name:'Enregistrer le repas'}).click();
 await page.getByText('Photo enregistrée · analyse en cours.',{exact:true}).waitFor();
 const jobs=await page.evaluate(()=>saved.filter(x=>x.path.includes('/nutritionAnalysisRequests/')));
 assert.equal(jobs.length,0);
 allowResult();
 await page.getByText('Analyse terminée · graphique actualisé.',{exact:true}).waitFor();
 assert.equal(apiCalls.length,1);
 assert.equal(apiCalls[0].authorization,'Bearer synthetic-browser-token');
 assert.deepEqual(Object.keys(apiCalls[0].body).sort(),['date','id','revision']);
 await page.locator('#pn-chart').getByText('38 g',{exact:true}).waitFor();
 await page.locator('#pn-list').getByText('Apports estimés pour une portion standard (env. 120 g) · modifiables',{exact:true}).waitFor();
 const priorPhoto=page.locator('#pn-list .pn-meal').filter({has:page.getByText('Déjeuner',{exact:true})});
 const mealCountBefore=await page.locator('#pn-list .pn-meal').count();
 await priorPhoto.getByRole('button',{name:'Analyser la photo',exact:true}).click();
 await priorPhoto.getByText('Apports estimés d’après la photo',{exact:true}).waitFor();
 assert.equal(apiCalls.length,2);
 assert.equal(apiCalls[1].body.id,meal.value.id);
 assert.equal(await page.locator('#pn-list .pn-meal').count(),mealCountBefore);
 assert.match(await priorPhoto.innerText(),/Protéines 11 g/);
 // Vérifie la relecture depuis le stockage : pas seulement le rendu de la session en cours.
 await page.reload();
 await nav.getByRole('button',{name:'Sommeil',exact:true}).click();
 await page.locator('input[name=night]:enabled').waitFor();
 assert.equal(await page.locator('[name=night]').inputValue(),'400');
 await nav.getByRole('button',{name:'Mobilité',exact:true}).click();
 assert.equal(await page.locator('[name=routine]').inputValue(),'yes');
 assert.equal(await page.locator('[name=done]').inputValue(),'yes');
 await nav.getByRole('button',{name:'Mental',exact:true}).click();
 await page.getByText('1 réponse sur 3 enregistrée. Les réponses manquantes ne valent pas zéro.',{exact:true}).waitFor();
 assert.equal(await page.locator('[name=cognitive]').inputValue(),'yes');
 assert.equal(await page.locator('[name=social]').inputValue(),'');
 assert.equal(await page.locator('[name=emotion]').inputValue(),'');
 await page.getByText('8 / 25 · Provisoire',{exact:true}).waitFor();
 await nav.getByRole('button',{name:'Nutrition',exact:true}).click();
 await page.locator('#pn-chart').getByText('38 g',{exact:true}).waitFor();
 await page.locator('#pn-list').getByText('Apports estimés pour une portion standard (env. 120 g) · modifiables',{exact:true}).waitFor();
 const energy=page.getByRole('region',{name:'Énergie du jour'});
 await energy.getByText('Estimation partielle', {exact:false}).waitFor();
 const scoreBefore=await page.locator('#lg-detail-score').textContent();
 await energy.getByText('Ma zone calorique (facultative)',{exact:true}).click();
 await energy.getByLabel('Objectif',{exact:true}).selectOption('stability');
 await energy.getByLabel('Poids de forme (kg)',{exact:true}).fill('73');
 await energy.getByLabel('Bas de la zone (kcal/j)',{exact:true}).fill('1900');
 await energy.getByLabel('Haut de la zone (kcal/j)',{exact:true}).fill('2200');
 await energy.getByRole('button',{name:'Enregistrer mon repère calorique'}).click();
 await energy.getByText('Repère calorique enregistré.',{exact:true}).waitFor();
 await energy.getByText(/Ta zone : .*kcal\/j/).waitFor();
 assert.equal(await energy.getByText('Sous ta zone',{exact:false}).count(),0);
 assert.equal(await page.locator('#lg-detail-score').textContent(),scoreBefore);
 await page.reload();
 await nav.getByRole('button',{name:'Nutrition',exact:true}).click();
 await energy.getByText(/Ta zone : .*kcal\/j/).waitFor();
 await energy.getByText('Ma zone calorique (facultative)',{exact:true}).click();
 assert.equal(await energy.getByLabel('Poids de forme (kg)',{exact:true}).inputValue(),'73');
 await nav.getByRole('button',{name:'Accueil',exact:true}).click();
 await dietCard.locator('[data-lg-energy]').getByText(/1\s?383 kcal/).waitFor();
 assert.equal(await dietCard.locator('[data-lg-energy]').getByText('Partiel',{exact:true}).count(),1);
 await nav.getByRole('button',{name:'Nutrition',exact:true}).click();
 await page.getByRole('button',{name:'+ Repas / boisson',exact:true}).click();
 await page.locator('#pn-type').selectOption('Collation');
 await page.getByText('Ajouter un nom (facultatif)',{exact:true}).click();
 await page.locator('#pn-name').fill('Cappuccino');
 await page.locator('#pn-protein').fill('0');
 await page.getByRole('button',{name:'Enregistrer le repas',exact:true}).click();
 const cappuccino=page.locator('#pn-list .pn-meal').filter({has:page.getByText('Cappuccino',{exact:true})});
 await cappuccino.getByText(/Protéines 0 g/).waitFor();
 const chartBeforeText=await page.locator('#pn-chart').innerText();
 await cappuccino.getByRole('button',{name:'Modifier',exact:true}).click();
 await page.getByText('Estimer sans photo',{exact:true}).click();
 const description='Cappuccino, 150 ml, lait entier, sans sucre';
 await page.locator('#pn-text-description').fill(description);
 await page.getByRole('button',{name:'Envoyer la description et estimer',exact:true}).click();
 await page.getByText('Estimation proposée. Vérifie les valeurs, puis enregistre le repas.',{exact:true}).waitFor();
 assert.equal(await page.locator('#pn-protein').inputValue(),'0');
 assert.equal(await page.locator('#pn-carbs').inputValue(),'5.8');
 assert.equal(await page.locator('#pn-chart').innerText(),chartBeforeText);
 assert.equal(await cappuccino.getByText(/Glucides/).count(),0);
 assert.equal(textCalls.length,1);
 assert.equal(textCalls[0].authorization,'Bearer synthetic-browser-token');
 assert.deepEqual(Object.keys(textCalls[0].body).sort(),['description','mode','requestId','share']);
 assert.equal(textCalls[0].body.description,description);
 await page.locator('#pn-carbs').fill('6');
 await page.getByRole('button',{name:'Enregistrer le repas',exact:true}).click();
 await cappuccino.getByText(/Glucides 6 g/).waitFor();
 assert.equal(await cappuccino.count(),1);
 assert.notEqual(await page.locator('#pn-chart').innerText(),chartBeforeText);
 await page.reload();
 await nav.getByRole('button',{name:'Nutrition',exact:true}).click();
 await cappuccino.getByText(/Glucides 6 g/).waitFor();
 assert.equal(await cappuccino.getByText(description,{exact:true}).count(),0);
 await page.evaluate(()=>{const auth=firebase.auth();auth.currentUser=null;return auth.callback(null);});
 assert.equal(await page.locator('#home-nutrition-root .pn-panel').count(),0);
});

test('Android exposes a sleep-first companion and two independent permissions',()=>{
 const app=fs.readFileSync('android-companion/app/src/main/java/org/legeneral/pas/MainActivity.kt','utf8');
 const manifest=fs.readFileSync('android-companion/app/src/main/AndroidManifest.xml','utf8');
 assert.match(manifest,/android:label="Le Général"/);
 assert.match(manifest,/android\.intent\.category\.BROWSABLE/);
 assert.match(manifest,/android:scheme="legeneral" android:host="sleep"/);
 assert.match(manifest,/READ_SLEEP/);
 assert.match(manifest,/READ_STEPS/);
 assert.doesNotMatch(manifest,/<uses-permission[^>]*READ_HEALTH_DATA_IN_BACKGROUND/);
 assert.match(app,/root\.addView\(btnSleep\)[\s\S]*root\.addView\(btnStepsOptions\)/);
 assert.match(app,/permissionLauncher\.launch\(setOf\(readSleep\)\)/);
 assert.match(app,/permissionLauncher\.launch\(setOf\(readSteps\)\)/);
});
