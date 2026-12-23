'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createStore}=require('../nutrition-ui');
const N=require('../nutrition-logic');
const date='2026-12-21', id='abcdeeee-1111-2222-3333-444444444444', revision='abcdeeee-1111-2222-3333-555555555555';
const path='users/u/data/', meal=path+N.mealId(date,id), photo=path+N.photoId(date,id), consent=path+'performance-nutrition-analysis-consent';
const jpeg='data:image/jpeg;base64,/9j/2Q==';
function setup(state,enabled=true){
 const rows=new Map([[meal,N.parseMeal(date,id,{name:'En-cas',type:'Collation',hasPhoto:true,photoRevision:revision,protein:0,...(state?{analysis:{state,revision,keys:[]}}:{})})],
 [photo,{date,id,jpeg,revision}],[consent,{enabled,provider:'openai',version:1}]]);
 const ref=(key)=>({key,collection:k=>ref(key+'/'+k),doc:k=>ref(key+'/'+k),get:async()=>({exists:rows.has(key),data:()=>rows.get(key)})});
 const tx=()=>{const ops=[];return {get:r=>r.get(),set:(r,value)=>ops.push(()=>rows.set(r.key,value)),delete:r=>ops.push(()=>rows.delete(r.key)),commit:async()=>ops.forEach(f=>f())};};
 const db={collection:ref,batch:tx,async runTransaction(fn){const t=tx();const out=await fn(t);await t.commit();return out;}};
 const calls=[];
 const store=createStore(db,'__name__','u',()=> 'u',{analysisEnabled:true,analyzePhoto:async input=>{calls.push(input);return {state:'ready',revision:input.revision,estimate:{protein:4,carbs:5.5,fat:0,fiber:1}};}});
 return {rows,store,calls};
}
test('reprend la photo existante, sans nouveau repas ni écraser un apport saisi',async()=>{
 const {rows,store,calls}=setup();
 await store.analyzeExisting(date,id);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.length,1);assert.equal(calls[0].id,id);
 assert.notEqual(calls[0].revision,revision);
 assert.equal(rows.get(meal).protein,0);assert.equal(rows.get(meal).carbs,5.5);
 assert.equal(rows.get(photo).jpeg,jpeg);assert.equal(rows.size,3);
 assert.equal(rows.get(meal).analysis.state,'ready');
});
test('refuse la reprise sans consentement ou si une analyse est en cours',async()=>{
 for(const a of [setup(null,false),setup('queued')]){
  await assert.rejects(a.store.analyzeExisting(date,id));
  assert.equal(a.calls.length,0);assert.equal(a.rows.get(photo).revision,revision);
 }
});
test('une modification du nom pendant l’analyse ne supprime pas le statut en cours',async()=>{
 const {rows,store}=setup('queued');
 await store.save({...rows.get(meal),name:'Clémentine'});
 assert.equal(rows.get(meal).analysis.state,'queued');
 assert.equal(rows.get(meal).analysis.revision,revision);
});
test('une photo fraîche lit le consentement courant au lieu d’un état ancien dans l’onglet',async()=>{
 const {rows,store,calls}=setup();
 await store.save(rows.get(meal),jpeg,{analyze:false});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.length,1);
});

test('la reprise avec note explicitement partagée réutilise la même photo et la note uniquement',async()=>{
 const {rows,store,calls}=setup('uncertain');
 rows.set(meal,{...rows.get(meal),notes:'Cappuccino'});
 await store.analyzeExisting(date,id,{shareNote:true});
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.length,1);
 assert.equal(calls[0].description,'Cappuccino');assert.equal(calls[0].share,true);
 assert.equal(rows.get(meal).notes,'Cappuccino');assert.equal(rows.get(photo).jpeg,jpeg);
 assert.equal(rows.get(meal).protein,0);assert.equal(rows.get(meal).carbs,5.5);
});
test('une nouvelle photo transmet la note uniquement lorsque le partage est explicite',async()=>{
 for(const shareNote of [false,true]){
  const {rows,store,calls}=setup();
  await store.save({...rows.get(meal),notes:'Cappuccino'},jpeg,{analyze:true,shareNote});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.length,1);
  assert.equal(calls[0].description,shareNote?'Cappuccino':undefined);
  assert.equal(calls[0].share,shareNote?true:undefined);
 }
});
