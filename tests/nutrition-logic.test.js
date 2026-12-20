const test=require('node:test');
const assert=require('node:assert/strict');
const N=require('../nutrition-logic');
const D='2026-12-20',ID='123e4567-e89b-42d3-a456-426614174000';
test('un repas peut être déclaré sans aucune estimation, et 0 est différent d’une donnée absente',()=>{
 const row=N.parseMeal(D,ID,{name:'Petit déjeuner',protein:0,water:200});
 assert.equal(row.protein,0);assert.equal(row.fiber,null);assert.equal(row.water,200);
 assert.equal(row.hasPhoto,false);assert.equal(row.name,'Petit déjeuner');
});
test('les compteurs additionnent les portions du jour, distinguent le manque et les estimations',()=>{
 const rows=[N.parseMeal(D,ID,{name:'Matin',protein:19.5,fiber:5,water:300,source:'label'}),N.parseMeal(D,'123e4567-e89b-42d3-a456-426614174001',{name:'Midi',protein:24.4,source:'estimate'}),N.parseMeal(D,'123e4567-e89b-42d3-a456-426614174002',{name:'Collation'})];
 const x=N.totals(rows);
 assert.deepEqual(x.protein,{total:43.9,count:2,estimated:1});
 assert.deepEqual(x.fiber,{total:5,count:1,estimated:0});
 assert.deepEqual(x.carbs,{total:null,count:0,estimated:0});
 assert.equal(x.water.total,300);
});
test('rejette date, identifiant, texte et valeurs invalides',()=>{
 for(const bad of [-1,Infinity,'abc',true,100001])assert.throws(()=>N.parseMeal(D,ID,{name:'Repas',protein:bad}));
 assert.throws(()=>N.parseMeal('2026-02-31',ID,{name:'Repas'}));
 assert.throws(()=>N.parseMeal(D,'../x',{name:'Repas'}));
 assert.throws(()=>N.parseMeal(D,ID,{name:' '}));
 assert.throws(()=>N.parseMeal(D,ID,{name:'Repas',source:'invalid'}));
});
test('identifiants distincts et photos JPEG bornées',()=>{
 assert.equal(N.mealId(D,ID),'performance-meal-'+D+'-'+ID);
 assert.equal(N.photoId(D,ID),'performance-photo-'+D+'-'+ID);
 assert.deepEqual(N.parseId(N.mealId(D,ID),'meal'),{date:D,id:ID});
 assert.equal(N.parseId('performance-meal-fake','meal'),null);
 assert.throws(()=>N.parsePhoto('data:image/svg+xml;base64,abc'));
 assert.throws(()=>N.parsePhoto('data:image/jpeg;base64,'+'A'.repeat(350001)));
 assert.equal(N.parsePhoto('data:image/jpeg;base64,/9j/2Q=='),'data:image/jpeg;base64,/9j/2Q==');
});
