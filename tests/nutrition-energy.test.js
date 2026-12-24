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
