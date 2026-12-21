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
 assert.throws(()=>N.parseMeal(D,ID,{name:'x'.repeat(161)}));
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
test('le graphique reste en grammes sans repère ; les valeurs absentes ne deviennent pas zéro',()=>{
 const meal=N.parseMeal(D,ID,{name:'Repas',protein:0,carbs:40});
 const chart=N.chartModel(N.totals([meal]),N.parseReference());
 assert.equal(chart.unit,'g');assert.equal(chart.target,null);
 assert.equal(chart.bars[0].value,0);assert.equal(chart.bars[1].value,40);
 assert.equal(chart.bars[2].value,null);assert.ok(chart.max>=40);
});
test('repère de l’atelier uniquement sur choix explicite, ligne à 100 et valeurs au-delà visibles',()=>{
 const meal=N.parseMeal(D,ID,{name:'Repas',protein:73,carbs:196,fat:75,fiber:10,source:'estimate'});
 const chart=N.chartModel(N.totals([meal]),N.parseReference({mode:'workshop'}));
 assert.equal(chart.unit,'%');assert.equal(chart.target,100);assert.ok(chart.max>129);
 assert.deepEqual(chart.bars.map(b=>b.value),[66,67,129,33]);
 assert.equal(chart.bars[2].total,75);assert.equal(chart.bars[2].reference,58);
 assert.deepEqual(chart.bars.map(b=>b.count),[1,1,1,1]);
 assert.equal(chart.bars[0].estimated,1);
});
test('les repères personnalisés doivent tous être positifs et explicitement saisis',()=>{
 assert.throws(()=>N.parseReference({mode:'custom',protein:0,carbs:200,fat:60,fiber:30}));
 assert.throws(()=>N.parseReference({mode:'custom',protein:100,carbs:200,fat:60}));
 const ref=N.parseReference({mode:'custom',protein:100,carbs:200,fat:60,fiber:30});
 const chart=N.chartModel(N.totals([N.parseMeal(D,ID,{name:'Repas',protein:20})]),ref);
 assert.equal(chart.bars[0].value,20);assert.equal(chart.bars[1].value,null);
 assert.throws(()=>N.parseReference({mode:'unexpected'}));
});
test('l’axe n’explose pas en nombre de graduations avec des valeurs atypiques',()=>{
 const ref=N.parseReference({mode:'custom',protein:0.1,carbs:200,fat:60,fiber:30});
 const chart=N.chartModel(N.totals([N.parseMeal(D,ID,{name:'Repas',protein:9999})]),ref);
 assert.ok(chart.max>=chart.bars[0].value);
 assert.ok(chart.ticks.length<=8);
});
test('le rendu fusionne quatre barres, légende et repère sans plafonner les apports',()=>{
 const {chartMarkup}=require('../nutrition-ui');
 const ref=N.parseReference({mode:'workshop'}), model=N.chartModel(N.totals([N.parseMeal(D,ID,{name:'Repas',protein:73,carbs:196,fat:75,fiber:10})]),ref);
 const html=chartMarkup(model,ref,1);
 assert.equal((html.match(/class="pn-chart-bar"/g)||[]).length,4);
 assert.match(html,/129%/);
 assert.match(html,/Repère de comparaison · 100 %/);
 assert.match(html,/75 g/);
 assert.match(html,/58 g/);
 for(const color of ['#6199df','#e6ae4b','#ab85df','#59b88b'])assert.ok(html.includes(color));
 const noData=chartMarkup(N.chartModel(N.totals([]),{mode:'none'}),{mode:'none'},0);
 assert.ok(!noData.includes('class="pn-chart-bar"'));assert.ok(!noData.includes('class="pn-chart-target"'));assert.match(noData,/non renseigné/);
});

test('les apports issus de la photo sont identifiés champ par champ',()=>{
 const date='2026-12-21',id='00000000-0000-0000-0000-000000000001',revision='00000000-0000-0000-0000-000000000002';
 const input={date,id,name:'Petit déjeuner',type:'Petit déjeuner',source:'label',protein:12,carbs:57,photoRevision:revision,hasPhoto:true,analysis:{state:'ready',revision,keys:['carbs','water']}};
 const r=N.readMeal(date,id,input);
 assert.deepEqual(r.analysis.keys,['carbs']);
 const t=N.totals([r]);
 assert.equal(t.carbs.estimated,1);
 assert.equal(t.protein.estimated,0);
 assert.equal(t.fiber.total,null);
 assert.equal(N.readMeal(date,id,{...input,photoRevision:id}).analysis,undefined);
});

test('enregistre un repas sans titre et conserve le titre personnalisé',()=>{
 assert.equal(N.parseMeal(D,ID,{type:'Déjeuner'}).name,'Déjeuner');
 assert.equal(N.parseMeal(D,ID,{type:'Collation',name:'   '}).name,'En-cas');
 assert.equal(N.parseMeal(D,ID,{type:'Collation',name:' Clémentine '}).name,'Clémentine');
});
