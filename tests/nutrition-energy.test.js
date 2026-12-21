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
