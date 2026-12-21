'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const N=require('../nutrition-logic');
const d='2026-12-21', id='abcdeeee-1111-2222-3333-444444444444', revision='abcdeeee-1111-2222-3333-555555555555';
const meal=N.parseMeal(d,id,{name:'Déjeuner',protein:0,carbs:12,hasPhoto:true,photoRevision:revision,analysis:{state:'queued',revision}});
const result={state:'ready',revision,estimate:{protein:18,carbs:30,fat:5,fiber:1}};
test('une estimation complète uniquement les apports manquants et conserve les valeurs saisies',()=>{
 const next=N.applyPhotoAnalysis(meal,revision,result);
 assert.equal(next.protein,0);assert.equal(next.carbs,12);assert.equal(next.fat,5);
 assert.deepEqual(next.analysis,{state:'ready',revision,keys:['fat','fiber']});
});
test('ignore une ancienne photo et un statut déjà résolu',()=>{
 assert.equal(N.applyPhotoAnalysis(meal,id,result),null);
 assert.equal(N.applyPhotoAnalysis(meal,revision,{...result,revision:id}),null);
 assert.equal(N.applyPhotoAnalysis({...meal,analysis:{...meal.analysis,state:'ready'}},revision,result),null);
});
test('en cas d’incertitude ou d’erreur la photo reste accessible et les apports non renseignés',()=>{
 const next=N.applyPhotoAnalysis(meal,revision,{...result,estimate:{fat:-1,fiber:1000}});
 assert.equal(next.analysis.state,'uncertain');assert.equal(next.fat,null);assert.equal(next.hasPhoto,true);
 const failed=N.applyPhotoAnalysis(meal,revision,{state:'failed',revision});
 assert.equal(failed.analysis.state,'failed');assert.equal(failed.hasPhoto,true);
});
