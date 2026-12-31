'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const N=require('../nutrition-logic');
const {createStore}=require('../nutrition-ui');
test('convertit les quatre apports indépendamment sans compter l’eau',()=>{
 const x=N.energySummary([{protein:40.5,carbs:140.5,fat:23.2,fiber:20,water:1000}]);
 assert.equal(x.total,973);
 assert.deepEqual(x.byNutrient,{protein:162,carbs:562,fat:209,fiber:40});
 assert.equal(x.partial,false);
});
test('distingue zéro, données absentes et estimation partielle',()=>{
 assert.equal(N.energySummary([]).total,null);
 assert.equal(N.energySummary([{protein:null,carbs:null,fat:null,fiber:null}]).total,null);
 assert.equal(N.energySummary([{protein:0,carbs:0,fat:0,fiber:0}]).total,0);
 const x=N.energySummary([{protein:10,carbs:null,fat:2,fiber:null}]);
 assert.equal(x.total,58);assert.equal(x.partial,true);assert.equal(x.byNutrient.carbs,null);
});
test('zone facultative et manuelle : bornes inclusives, aucune décision si les apports sont incomplets',()=>{
 assert.deepEqual(N.parseEnergyGoal({objective:'stability',weight:73}),{objective:'stability',weight:73,min:null,max:null});
 assert.throws(()=>N.parseEnergyGoal({min:2200,max:2000}));
 assert.throws(()=>N.parseEnergyGoal({min:2200}));
 const zone=N.parseEnergyGoal({min:'1900',max:'2200'});
 assert.equal(N.energyZone({total:1800,partial:false},zone),'below');
 assert.equal(N.energyZone({total:1900,partial:false},zone),'within');
 assert.equal(N.energyZone({total:2200,partial:false},zone),'within');
 assert.equal(N.energyZone({total:2201,partial:false},zone),'above');
 assert.equal(N.energyZone({total:2201,partial:true},zone),null);
 assert.equal(N.energyZone({total:2201,partial:false},N.parseEnergyGoal({})),null);
});
test('le repère est enregistré sous le compte courant et non dans le journal',async()=>{
 const rows=new Map();
 const ref=key=>({collection:k=>ref(key+'/'+k),doc:k=>ref(key+'/'+k),set:async value=>rows.set(key,value),get:async()=>({data:()=>rows.get(key)})});
 const db={collection:ref};let uid='a';
 const store=createStore(db,'__name__','a',()=>uid,{});
 const input={objective:'stability',weight:72,min:1950,max:2150};
 await store.saveEnergyGoal(input);
 assert.deepEqual(await store.getEnergyGoal(),input);
 assert.deepEqual([...rows.keys()],['users/a/data/performance-nutrition-energy-goal']);
 uid='b';
 const other=createStore(db,'__name__','b',()=>uid,{});
 assert.deepEqual(await other.getEnergyGoal(),{objective:'',weight:null,min:null,max:null});
 await assert.rejects(store.getEnergyGoal());
});

test('profil : conserve l’âge facultatif sans changer les anciens profils',()=>{
 assert.deepEqual(N.parseEnergyGoal({objective:'performance',weight:73,age:'23'}),{objective:'performance',weight:73,min:null,max:null,age:23});
 assert.deepEqual(N.parseEnergyGoal({objective:'performance',weight:73,age:''}),{objective:'performance',weight:73,min:null,max:null});
 for(const age of [0,121,22.5,'xx'])assert.throws(()=>N.parseEnergyGoal({age}));
});

test('la proposition adulte sportive reprend les bornes de comparaison de l’atelier, adaptées au poids',()=>{
 assert.deepEqual(N.suggestReference({objective:'performance',weight:73,age:23},{mode:'none'}),{mode:'custom',protein:110,carbs:292,fat:58,fiber:30});
 assert.deepEqual(N.suggestReference({objective:'performance',weight:80,age:42},{mode:'none'}),{mode:'custom',protein:120,carbs:320,fat:64,fiber:30});
});

test('aucune proposition hors profil sportif adulte documenté ou si un repère est déjà validé',()=>{
 for(const profile of [
  {objective:'performance',weight:73},
  {objective:'performance',weight:73,age:17},
  {objective:'performance',weight:73,age:65},
  {objective:'performance',weight:0,age:23},
  {objective:'performance',weight:500,age:23},
  {objective:'loss',weight:73,age:23},
  {objective:'gain',weight:73,age:23},
  {objective:'stability',weight:73,age:23},
 ])assert.equal(N.suggestReference(profile,{mode:'none'}),null);
 const profile={objective:'performance',weight:73,age:23};
 assert.equal(N.suggestReference(profile,{mode:'workshop'}),null);
 assert.equal(N.suggestReference(profile,{mode:'custom',protein:90,carbs:220,fat:55,fiber:30}),null);
});

test('profil existant + repas estimé : le score n’apparaît qu’après la confirmation du repère',async()=>{
 const rows=new Map();
 const ref=key=>({collection:k=>ref(key+'/'+k),doc:k=>ref(key+'/'+k),set:async value=>rows.set(key,value),get:async()=>({exists:rows.has(key),data:()=>rows.get(key)})});
 const db={collection:ref};let uid='fiction';
 const store=createStore(db,'__name__',uid,()=>uid,{});
 const P=require('../piliers-logic');
 const meals=[{type:'Déjeuner',protein:30,carbs:80,fat:20,fiber:8,source:'estimate'}];
 await store.saveEnergyGoal({objective:'performance',weight:73,age:23});
 const initial=await store.getReference();
 assert.equal(P.nutritionMealPlan(meals,initial).score,null);
 const proposal=N.suggestReference(await store.getEnergyGoal(),initial);
 assert.deepEqual([...rows.keys()],['users/fiction/data/performance-nutrition-energy-goal']);
 await store.saveReference(proposal);
 assert.deepEqual(await store.getReference(),proposal);
 assert.equal(P.nutritionMealPlan(meals,await store.getReference()).score,6.1);
 assert.equal(N.suggestReference(await store.getEnergyGoal(),await store.getReference()),null);
 uid='other';
 await assert.rejects(store.getReference());
});

test('vin 150 mL 13 % : alcool séparé, calories et fibres sans double comptage',()=>{
 const A=require('../functions/openai-photo');
 const wine=A.parsePhotoOutcome({quality:'estimable',portionGrams:null,volumeMl:150,abv:13,alcohol:15,protein:.1,carbs:3.5,fat:0,fiber:0});
 assert.equal(wine.estimate.alcohol,15.4);
 assert.equal(wine.estimate.volumeMl,150);
 const row=N.parseMeal('2026-12-29','00000000-0000-0000-0000-000000000001',{type:'Boisson',...wine.estimate});
 assert.equal(row.alcohol,15.4);
 assert.equal(row.volumeMl,150);
 const e=N.energySummary([row]);assert.equal(e.total,122);assert.equal(e.byNutrient.alcohol,108);assert.equal(e.partial,false);
 assert.equal(N.energySummary([{protein:1,carbs:10,fat:0,fiber:5,alcohol:0}]).total,54);
 assert.equal(N.chartModel(N.totals([row])).bars.length,4);
});
test('bière, spiritueux, cocktail, eau : volume distinct, alcool calculé, zéro explicite',()=>{
 const A=require('../functions/openai-photo');
 for(const [volumeMl,abv,alcohol,carbs,kcal] of [[330,5,13,12,139],[40,40,12.6,0,88],[150,12,14.2,12,147],[250,0,0,0,0]]){
  const r=A.parsePhotoOutcome({quality:'estimable',portionGrams:null,volumeMl,abv,alcohol:null,protein:0,carbs,fat:0,fiber:0});
  assert.equal(r.estimate.alcohol,alcohol);assert.equal(r.estimate.volumeMl,volumeMl);
  assert.equal(N.energySummary([r.estimate]).total,kcal);
 }
 assert.equal(A.parsePhotoOutcome({quality:'estimable',portionGrams:null,volumeMl:100,abv:120,alcohol:1,protein:0,carbs:1,fat:0,fiber:0}),null);
 assert.equal(N.energySummary([{type:'Boisson',protein:0,carbs:4,fat:0,fiber:0,alcohol:null,volumeMl:150}]).partial,true);
});
test('les champs de boisson traversent la simulation et les photos sans écraser un apport manuel',()=>{
 const draft={protein:'',carbs:'',fat:'',fiber:'',alcohol:'',volumeMl:''};
 const e={protein:0,carbs:4,fat:0,fiber:0,alcohol:15.4,volumeMl:150};
 assert.deepEqual(N.textSuggestion(draft,e),e);
 const revision='00000000-0000-0000-0000-000000000002',id='00000000-0000-0000-0000-000000000001';
 const row=N.parseMeal('2026-12-29',id,{type:'Boisson',alcohol:12,hasPhoto:true,photoRevision:revision,analysis:{state:'queued',revision}});
 const next=N.applyPhotoAnalysis(row,revision,{state:'ready',revision,estimate:e});
 assert.equal(next.alcohol,12);assert.equal(next.volumeMl,150);assert.ok(next.analysis.keys.includes('volumeMl'));
});
test('excès énergétique : cap proportionnel sans bonus, sans double malus, historique inchangé',()=>{
 const P=require('../piliers-logic');
 const ref={mode:'custom',protein:100,carbs:200,fat:60,fiber:30};
 const meals=[['Petit déjeuner',.25],['Déjeuner',.35],['Dîner',.3],['Collation',.1]].map(([type,p])=>({type,protein:100*p,carbs:200*p,fat:60*p,fiber:30*p,alcohol:0}));
 const wine={type:'Boisson',protein:0,carbs:0,fat:0,fiber:0,alcohol:20,volumeMl:200};
 const all=[...meals,wine];const goal={min:1400,max:1800};
 assert.equal(P.nutritionMealPlan(all,ref,{dailyExcess:true}).score,25);
 const plan=P.nutritionMealPlan(all,ref,{dailyExcess:true,energyGoal:goal});
 assert.equal(plan.score,23.2);assert.equal(plan.energyExcess.total,1940);
 assert.equal(Math.round(plan.slots.reduce((a,s)=>a+s.points,0)*100)/100,plan.score);
 assert.equal(P.nutritionMealPlan(meals,ref,{dailyExcess:true,energyGoal:goal}).score,25);
 const partial=[...all,{type:'Boisson',protein:null,carbs:null,fat:null,fiber:null,alcohol:null}];
 assert.equal(P.nutritionMealPlan(partial,ref,{dailyExcess:true,energyGoal:goal}).score,23.2);
 const excess=[...all,{type:'Boisson',protein:100,carbs:0,fat:0,fiber:0,alcohol:0}];
 const macro=P.nutritionMealPlan(excess,ref,{dailyExcess:true});
 const combined=P.nutritionMealPlan(excess,ref,{dailyExcess:true,energyGoal:{max:2000}});
 assert.equal(combined.score,Math.round(Math.min(macro.score,25*2000/2340)*100)/100);
 assert.equal(P.nutritionMealPlan([{...wine,protein:0,carbs:0,fat:0,fiber:0}],ref,{dailyExcess:true,energyGoal:goal}).score,null);
});

test('le contrat des analyses texte et photo réclame volume, alcool et ABV, et conserve une portion liquide standard',async()=>{
 const A=require('../functions/openai-photo');
 const sample={quality:'standard_portion',portionGrams:null,volumeMl:150,abv:13,alcohol:15,protein:.1,carbs:3.5,fat:0,fiber:0};
 let calls=0;
 const fetch=async (url,options)=>{
  calls++;const body=JSON.parse(options.body),schema=body.text.format.schema;
  for(const field of ['volumeMl','abv','alcohol'])assert.ok(schema.required.includes(field));
  assert.match(body.instructions,/excluding fiber|excluding alcohol and fibre/);
  assert.match(body.instructions,/0.789/);
  return Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(sample)}]}]});
 };
 const opts={key:'synthetic',model:'synthetic',fetch};
 const text=await A.analyzeText('Vin rouge 150 mL 13 %',opts);
 const photo=await A.analyzePhoto('data:image/jpeg;base64,/9j/2Q==',{...opts,description:'Vin rouge 150 mL 13 %'});
 assert.equal(calls,2);assert.deepEqual(text,photo);
 assert.deepEqual(text,{detail:'standard_portion',estimate:{protein:.1,carbs:3.5,fat:0,fiber:0,alcohol:15.4,volumeMl:150}});
 const mixed=A.parsePhotoOutcome({...sample,volumeMl:200,abv:null,alcohol:12.6,carbs:25,protein:0});
 assert.equal(mixed.estimate.alcohol,12.6);
 const unknown=A.parsePhotoOutcome({...sample,abv:null,alcohol:null});
 assert.equal(unknown.estimate.alcohol,null);
});

test('un aliment solide ne perd pas ses apports si le modèle renvoie alcool ou degré à zéro sans boisson',()=>{
 const A=require('../functions/openai-photo');
 const food={quality:'standard_portion',portionGrams:120,protein:1.3,carbs:24,fat:0.3,fiber:3,alcohol:0,volumeMl:null,abv:0};
 assert.deepEqual(A.parsePhotoOutcome(food),{detail:'standard_portion',portionGrams:120,estimate:{protein:1.3,carbs:24,fat:0.3,fiber:3,alcohol:0,volumeMl:null}});
 assert.deepEqual(A.parsePhotoOutcome({...food,volumeMl:0}),A.parsePhotoOutcome(food));
 assert.equal(A.parsePhotoOutcome({...food,abv:13}),null,'ne pas déduire une dose alcoolique sans volume');
 assert.equal(A.parsePhotoOutcome({...food,volumeMl:0,alcohol:5}),null,'contradiction : alcool positif et volume zéro');
});

test('une réponse IA inexploitable est diagnostiquée sans enregistrer son contenu',async()=>{
 const A=require('../functions/openai-photo');const reasons=[];
 const modelResponse={status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'{"private":"not a nutrition estimate"}'}]}]};
 const result=await A.analyzeText('Repas fictif',{key:'synthetic',model:'synthetic',fetch:async()=>Response.json(modelResponse),report:reason=>reasons.push(reason)});
 assert.equal(result,null);
 assert.deepEqual(reasons,['invalid_estimate']);
});

test('un repas composé reçoit une seule relance si la réponse structurée est invalide',async()=>{
 const A=require('../functions/openai-photo');let calls=0;
 const first={quality:'standard_portion',portionGrams:1,protein:15,carbs:45,fat:10,fiber:5,alcohol:0,volumeMl:200,abv:0};
 const second={...first,portionGrams:350};
 const fetch=async()=>Response.json({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(++calls===1?first:second)}]}]});
 assert.deepEqual(await A.analyzeText('Un bol de céréales, un fruit et du thé',{key:'synthetic',model:'synthetic',fetch}),{detail:'standard_portion',portionGrams:350,estimate:{protein:15,carbs:45,fat:10,fiber:5,alcohol:0,volumeMl:200}});
 assert.equal(calls,2);
});
