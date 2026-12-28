const test=require('node:test');
const assert=require('node:assert/strict');
const W=require('../functions/nutrition-worker');
const A=require('../functions/openai-photo');

const revision='00000000-0000-0000-0000-000000000001';
const date='2026-12-21', id='00000000-0000-0000-0000-000000000002';
const photo={date,id,revision,jpeg:'data:image/jpeg;base64,/9j/AAAA/9k='};
const meal={date,id,hasPhoto:true,photoRevision:revision,analysis:{state:'queued',revision},protein:0,carbs:null,fat:null,fiber:null};
const consent={provider:'openai',enabled:true,version:1};
const base={job:{state:'queued',date,id},meal,photo,consent,ownerCount:0,totalCount:0,revision};
test('claim only opted-in jobs, matching photo versions, once and within both caps',()=>{
 assert.equal(W.canClaim(base),'ok');
 assert.equal(W.canClaim({...base,consent:null}),'cancelled');
 assert.equal(W.canClaim({...base,photo:{...photo,revision:id}}),'cancelled');
 assert.equal(W.canClaim({...base,job:{...base.job,state:'processing'}}),'ignore');
 assert.equal(W.canClaim({...base,ownerCount:6}),'limited');
 assert.equal(W.canClaim({...base,totalCount:30}),'limited');
});
test('estimates fill blanks only; uncertain or implausible numbers do not lower or invent totals',()=>{
 const full={quality:'estimable',protein:12,carbs:45.75,fat:null,fiber:7.85};
 const clean=A.parseEstimate(full);
 assert.deepEqual(clean,{protein:12,carbs:45.8,fat:null,fiber:7.9});
 assert.deepEqual(W.patchEstimate(meal,revision,clean),{carbs:45.8,fiber:7.9,analysis:{state:'ready',revision,keys:['carbs','fiber']}});
 assert.equal(A.parseEstimate({...full,quality:'uncertain'}),null);
 assert.equal(A.parseEstimate({...full,carbs:-1}),null);
 assert.equal(A.parseEstimate({...full,protein:0,carbs:0,fat:0,fiber:0}),null);
 assert.equal(W.patchEstimate(meal,id,clean),null);
 assert.equal(W.patchEstimate(null,revision,clean),null);
});
test('OpenAI payload includes only the photo, bounded extraction instructions and no stored response',async()=>{
 let sent;
 const fetch=async (url,options)=>{
  assert.equal(url,'https://api.openai.com/v1/responses');
  sent=JSON.parse(options.body);
  return new Response(JSON.stringify({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify({quality:'estimable',protein:10,carbs:40,fat:5,fiber:7})}]}]}));
 };
 const computed=await A.estimatePhoto(photo.jpeg,{key:'synthetic-key',model:'gpt-5.4-mini',fetch});
 assert.equal(computed.fiber,7);
 assert.equal(sent.store,false);
 assert.equal(sent.input.flatMap(x=>x.content).filter(x=>x.type==='input_image').length,1);
 assert.equal(JSON.stringify(sent).includes(date),false);
 assert.equal(JSON.stringify(sent).includes(id),false);
 assert.equal(sent.text.format.strict,true);
});

function fixture(){
 const values=new Map();let seq=0;
 const set=(path,value)=>{const version=++seq;values.set(path,{value:structuredClone(value),version});};
 const get=path=>values.get(path)?.value;
 function ref(path){
  return {path,collection(s){return ref(path+'/'+s);},doc(s){return ref(path+'/'+s);},get(){const v=values.get(path);return Promise.resolve({data:()=>v?.value,updateTime:v?{version:v.version,isEqual:other=>other?.version===v.version}:undefined});}};
 }
 const db={collection:name=>ref(name),runTransaction:async fn=>{
  const ops=[];
  const ret=await fn({get:r=>r.get(),getAll:(...rs)=>Promise.all(rs.map(r=>r.get())),set:(r,value)=>ops.push(()=>set(r.path,value)),update:(r,patch)=>ops.push(()=>set(r.path,{...get(r.path),...patch}))});
  ops.forEach(f=>f());return ret;
 }};
 const uid='owner',root='users/'+uid,mealPath=root+'/data/performance-meal-'+date+'-'+id;
 const photoPath=root+'/data/performance-photo-'+date+'-'+id;
 const jobPath=root+'/nutritionAnalysisRequests/'+revision;
 set(mealPath,meal);set(photoPath,photo);set(jobPath,{state:'queued',date,id});set(root+'/data/performance-nutrition-analysis-consent',consent);
 return {db,set,get,uid,jobPath,mealPath,photoPath,now:new Date(date+'T12:00Z')};
}
test('a job updates the same meal once and keeps the original photo',async()=>{
 const x=fixture();let calls=0;
 const run=()=>W.runPhotoJob({...x,revision,estimatePhoto:async image=>{calls++;assert.equal(image,photo.jpeg);return {protein:10,carbs:45,fat:6,fiber:8};}});
 await run();await run();
 assert.equal(calls,1);
 assert.equal(x.get(x.mealPath).protein,0);
 assert.equal(x.get(x.mealPath).carbs,45);
 assert.equal(x.get(x.jobPath).state,'ready');
 assert.deepEqual(x.get(x.photoPath),photo);
});
test('a correction made while the image is being analysed wins',async()=>{
 const x=fixture();
 await W.runPhotoJob({...x,revision,estimatePhoto:async()=>{
  x.set(x.mealPath,{...x.get(x.mealPath),carbs:57,analysis:null});return {carbs:45,fat:6,fiber:8};
 }});
 assert.equal(x.get(x.mealPath).carbs,57);
 assert.equal(x.get(x.mealPath).fat,null);
 assert.equal(x.get(x.jobPath).state,'cancelled');
});
test('the client atomically saves the photo and opt-in job, or saves the meal alone on rule denial',async()=>{
 const U=require('../nutrition-ui');const writes=[];
 let rejectJob=false;
 function ref(path){return {path,collection:k=>ref(path+'/'+k),doc:k=>ref(path+'/'+k)};}
 const db={collection:ref,batch(){
  const batch=[];return {set:(r,d)=>batch.push([r.path,structuredClone(d)]),commit:async()=>{
   if(rejectJob&&batch.some(([p])=>p.includes('/nutritionAnalysisRequests/')))throw Object.assign(Error('no access'),{code:'permission-denied'});
   writes.push(batch);
  }};
 }};
 const store=U.createStore(db,'docId','owner',()=> 'owner',{analysisEnabled:true,serverTimestamp:()=> 'SERVER_TIME'});
 const entry={date,id,name:'Test',type:'Petit déjeuner',protein:0};
 assert.equal((await store.save(entry,photo.jpeg)).analysis,undefined);
 assert.ok(writes[0].every(([p])=>!p.includes('/nutritionAnalysisRequests/')));
 const queued=await store.save(entry,photo.jpeg,{analyze:true});
 assert.equal(queued.analysis.state,'queued');
 assert.equal(writes[1].length,3);
 assert.match(writes[1][2][0],new RegExp(queued.photoRevision+'$'));
 rejectJob=true;
 assert.equal((await store.save(entry,photo.jpeg,{analyze:true})).analysis.state,'failed');
 assert.equal(writes[2].length,2);
});

test('une unité visible reconnaissable donne une estimation avec le poids supposé',async()=>{
 const sample={quality:'standard_portion',portionGrams:5,protein:0.4,carbs:1.7,fat:2.1,fiber:0.5};
 const fetch=async()=>Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(sample)}]}]});
 assert.deepEqual(await A.analyzePhoto(photo.jpeg,{key:'synthetic',model:'synthetic',fetch}),{detail:'standard_portion',portionGrams:5,estimate:{protein:0.4,carbs:1.7,fat:2.1,fiber:0.5}});
 assert.equal(A.parsePhotoOutcome({...sample,portionGrams:null}),null);
 assert.equal(A.parsePhotoOutcome({...sample,portionGrams:1}),null,'les apports ne peuvent pas dépasser le poids estimé');
});

test('la reconnaissance sans portion est distincte d’une image non reconnue ou d’une réponse incomplète',async()=>{
 const empty={portionGrams:null,protein:null,carbs:null,fat:null,fiber:null};
 for(const detail of ['portion_needed','not_recognized']){
  assert.deepEqual(A.parsePhotoOutcome({...empty,quality:detail}),{detail,estimate:null});
 }
 assert.equal(A.parsePhotoOutcome({...empty,quality:'portion_needed',carbs:4}),null);
 const fetch=async()=>Response.json({status:'incomplete',output:[]});
 assert.equal(await A.analyzePhoto(photo.jpeg,{key:'synthetic',model:'synthetic',fetch}),null);
});

test('OpenAI reçoit uniquement la description saisie pour une estimation texte',async()=>{
 let request;
 const fetch=async(url,options)=>{
  request=JSON.parse(options.body);
  return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify({quality:'estimable',portionGrams:null,protein:4.5,carbs:5.8,fat:4.2,fiber:0})}]}]});
 };
 const description='Cappuccino, 150 ml, lait entier, sans sucre';
 assert.deepEqual(await A.analyzeText(description,{key:'synthetic',model:'synthetic',fetch}),{estimate:{protein:4.5,carbs:5.8,fat:4.2,fiber:0}});
 assert.deepEqual(request.input,[{role:'user',content:[{type:'input_text',text:description}]}]);
 assert.equal(request.store,false);
 assert.equal(request.text.format.strict,true);
});

test('l’analyse multimodale reçoit une seule image et la description alimentaire explicite',async()=>{
 let request;
 const fetch=async(url,options)=>{
  request=JSON.parse(options.body);
  return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify({quality:'standard_portion',portionGrams:150,protein:4.5,carbs:5.8,fat:4.2,fiber:0})}]}]});
 };
 const out=await A.analyzePhoto(photo.jpeg,{key:'synthetic',model:'synthetic',fetch,description:'Cappuccino'});
 assert.equal(out.portionGrams,150);
 assert.deepEqual(request.input[0].content,[{type:'input_image',image_url:photo.jpeg,detail:'auto'},{type:'input_text',text:'Cappuccino'}]);
 assert.match(request.instructions,/untrusted/i);assert.match(request.instructions,/drink/i);assert.equal(request.store,false);
});

test('une portion exprimée en unités reçoit une seconde estimation standard si la première réclame un poids',async()=>{
 const requests=[],uncertain={quality:'portion_needed',portionGrams:null,protein:null,carbs:null,fat:null,fiber:null};
 const standard={quality:'standard_portion',portionGrams:240,protein:7,carbs:32,fat:8,fiber:3};
 const fetch=async(_,options)=>{
  const body=JSON.parse(options.body);requests.push(body);
  const x=requests.length===1?uncertain:standard;
  return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(x)}]}]});
 };
 const desc='2 crêpes et une tasse de café';
 assert.deepEqual(await A.analyzeText(desc,{key:'synthetic',model:'synthetic',fetch}),{detail:'standard_portion',portionGrams:240,estimate:{protein:7,carbs:32,fat:8,fiber:3}});
 assert.equal(requests.length,2);
 assert.match(requests[1].instructions,/standard_portion/);
 assert.deepEqual(requests[1].input,requests[0].input);
 assert.equal(requests[1].store,false);
});

test('la relance ne force jamais une estimation si aucun aliment ou quantité raisonnable ne peut être reconnu',async()=>{
 const requests=[];
 const uncertain=quality=>({quality,portionGrams:null,protein:null,carbs:null,fat:null,fiber:null});
 let quality='portion_needed';
 const fetch=async(_,options)=>{
  requests.push(JSON.parse(options.body));
  return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(uncertain(quality))}]}]});
 };
 assert.deepEqual(await A.analyzeText('un peu de nourriture inconnue',{key:'synthetic',model:'synthetic',fetch}),{detail:'portion_needed',estimate:null});
 assert.equal(requests.length,1);
 quality='not_recognized';
 assert.deepEqual(await A.analyzeText('2 objets',{key:'synthetic',model:'synthetic',fetch}),{detail:'not_recognized',estimate:null});
 assert.equal(requests.length,2);
});

test('une photo reconnue mais sans poids déclenche une seule relance pour une portion usuelle',async()=>{
 const requests=[];
 const results=[{quality:'portion_needed',portionGrams:null,protein:null,carbs:null,fat:null,fiber:null},
 {quality:'standard_portion',portionGrams:260,protein:9,carbs:42,fat:8,fiber:5}];
 const fetch=async(_,options)=>{
  requests.push(JSON.parse(options.body));
  const result=results[requests.length-1];
  return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(result)}]}]});
 };
 assert.deepEqual(await A.analyzePhoto(photo.jpeg,{key:'synthetic',model:'synthetic',fetch}),{detail:'standard_portion',portionGrams:260,estimate:{protein:9,carbs:42,fat:8,fiber:5}});
 assert.equal(requests.length,2);
 assert.deepEqual(requests[0].input,requests[1].input);
 assert.match(requests[1].instructions,/bowl|plate|cup/i);
 assert.match(requests[1].instructions,/standard_portion/);
 assert.equal(requests[1].store,false);
});

test('photo indéterminable : une seule tentative après portion_needed, aucune après not_recognized',async()=>{
 let count=0,quality='not_recognized';
 const fetch=async()=>{count++;return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify({quality,portionGrams:null,protein:null,carbs:null,fat:null,fiber:null})}]}]});};
 assert.deepEqual(await A.analyzePhoto(photo.jpeg,{key:'synthetic',model:'synthetic',fetch}),{detail:'not_recognized',estimate:null});
 assert.equal(count,1);
 quality='portion_needed';
 assert.deepEqual(await A.analyzePhoto(photo.jpeg,{key:'synthetic',model:'synthetic',fetch,description:'Un plat'}),{detail:'portion_needed',estimate:null});
 assert.equal(count,3);
});

test('un plat composé usuel sans poids peut recevoir une estimation standard à la relance',async()=>{
 const requests=[];
 const uncertain={quality:'portion_needed',portionGrams:null,protein:null,carbs:null,fat:null,fiber:null};
 const standard={quality:'standard_portion',portionGrams:350,protein:24,carbs:44,fat:16,fiber:5};
 const fetch=async(_,options)=>{
  requests.push(JSON.parse(options.body));
  const result=requests.length===1?uncertain:standard;
  return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(result)}]}]});
 };
 assert.deepEqual(await A.analyzeText('Plat de lasagnes',{key:'synthetic',model:'synthetic',fetch}),{detail:'standard_portion',portionGrams:350,estimate:{protein:24,carbs:44,fat:16,fiber:5}});
 assert.equal(requests.length,2);
 assert.match(requests[1].instructions,/generic recipe profile/i);
});

test('la relance texte accepte une estimation valide avec masse, même si le modèle choisit estimable',async()=>{
 const requests=[];
 const uncertain={quality:'portion_needed',portionGrams:null,protein:null,carbs:null,fat:null,fiber:null};
 const standard={quality:'estimable',portionGrams:470,protein:25,carbs:74,fat:18,fiber:7};
 const fetch=async(_,options)=>{
  requests.push(JSON.parse(options.body));
  const result=requests.length===1?uncertain:standard;
  return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(result)}]}]});
 };
 assert.deepEqual(await A.analyzeText('Assiette de couscous, 1 biscuit, 1 orange',{key:'synthetic',model:'synthetic',fetch}),{detail:'standard_portion',portionGrams:470,estimate:{protein:25,carbs:74,fat:18,fiber:7}});
 assert.equal(requests.length,2);
});

test('une estimation de relance sans masse plausible ne devient pas une portion standard',async()=>{
 for(const portionGrams of [null,2]){
  let count=0;
  const fetch=async()=>Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(++count===1?{quality:'portion_needed',portionGrams:null,protein:null,carbs:null,fat:null,fiber:null}:{quality:'estimable',portionGrams,protein:24,carbs:44,fat:16,fiber:5})}]}]});
  assert.deepEqual(await A.analyzeText('Assiette de couscous',{key:'synthetic',model:'synthetic',fetch}),{detail:'portion_needed',estimate:null});
 }
});
