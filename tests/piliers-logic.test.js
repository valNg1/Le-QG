const test=require('node:test');
const assert=require('node:assert/strict');
const P=require('../piliers-logic');
const N=require('../nutrition-logic');

test('aucune saisie: zéro et statut manquant dans chaque pilier',()=>{
 const day=P.dayScore();
 assert.equal(day.total,0);
 assert.deepEqual(Object.values(day.pillars).map(x=>[x.points,x.status]),Array(4).fill([0,'missing']));
});

test('la sieste réduit le déficit du jour sans masquer un autre pilier manquant',()=>{
 const d=P.dayScore({sleep:{night:405,nap:20,target:450}});
 assert.equal(d.pillars.sleep.points,24);
 assert.equal(d.pillars.sleep.gapMinutes,25);
 assert.equal(d.pillars.mental.points,0);
 assert.equal(d.total,24);
});

test('une sieste sans nuit connue est partielle et ne crée pas de dette',()=>{
 const s=P.dayScore({sleep:{nap:25,target:450}}).pillars.sleep;
 assert.equal(s.status,'partial');
 assert.equal(s.gapMinutes,null);
 assert.equal(s.balance,0);
});

test('un écart sommeil se réduit uniquement par du sommeil ultérieur dans la semaine',()=>{
 const a=P.dayScore({sleep:{night:360,target:450}});
 const b=P.dayScore({nutrition:{progress:[200,200,200,200]}});
 const c=P.dayScore({sleep:{night:486,target:450}});
 assert.equal(P.weekScore([a,b]).sleepDebt,5);
 assert.equal(P.weekScore([a,b,c]).sleepDebt,3);
 assert.equal(a.pillars.sleep.points,20);
 assert.equal(c.pillars.sleep.points,25);
 assert.equal(P.weekScore([c,a]).sleepDebt,5);
});

test('la nutrition réutilise les repères sans compter les photos seules ni récompenser les dépassements',()=>{
 const t=N.totals([{protein:200,carbs:null,fat:null,fiber:null,water:null,source:'estimate'},{hasPhoto:true}]);
 const progress=P.nutritionProgress(t,{mode:'workshop'});
 const s=P.dayScore({nutrition:{progress}}).pillars.nutrition;
 assert.equal(s.points,6);
 assert.equal(s.status,'partial');
 assert.equal(P.dayScore({nutrition:{progress:P.nutritionProgress(N.totals([{hasPhoto:true}]),{mode:'workshop'})}}).pillars.nutrition.status,'missing');
 assert.equal(P.nutritionProgress(t,{mode:'none'}),null);
});

test('mobilité: une séance non prévue ne pénalise pas, une séance prévue compte à part',()=>{
 assert.equal(P.dayScore({mobility:{routine:true}}).pillars.mobility.points,25);
 assert.equal(P.dayScore({mobility:{routine:true,plan:'endurance',done:false}}).pillars.mobility.points,13);
 assert.equal(P.dayScore({mobility:{routine:false,plan:'vo2',done:true}}).pillars.mobility.points,13);
});

test('mental: zéro déclaré est distinct de manquant et aucun point négatif',()=>{
 assert.deepEqual(P.dayScore({mental:{social:false,emotion:false,cognitive:false}}).pillars.mental,{points:0,status:'recorded'});
 assert.deepEqual(P.dayScore({mental:{social:true,emotion:false,cognitive:null}}).pillars.mental,{points:8,status:'partial'});
});

test('le total est plafonné à 100, les dates futures sont exclues par le tableau de bord',()=>{
 const a=P.dayScore({sleep:{night:700,target:450},nutrition:{progress:[100,100,100,100]},mobility:{routine:true,plan:'force',done:true},mental:{social:true,emotion:true,cognitive:true}});
 const w=P.weekScore([a,P.dayScore()]);
 assert.equal(a.total,100);
 assert.equal(w.total,100);
 assert.equal(w.possible,200);
 assert.equal(w.pillars.sleep,25);
});

test('compteur P1: seules les tâches personnelles étoilées et ouvertes comptent',()=>{
 assert.equal(P.openP1([{star:true,done:false},{star:true,done:true},{star:false,done:false}]),1);
});

test('Santé Connect imports one duration without overwriting manual night or nap',()=>{
 const {useImportedSleep,dayScore}=require('../piliers-logic');
 const imported={night:420,target:480};
 assert.deepEqual(useImportedSleep({nap:20,target:480},imported),{night:420,nap:20,target:480,imported:true});
 assert.equal(dayScore({sleep:useImportedSleep({nap:20},imported)}).pillars.sleep.points,23);
 assert.equal(useImportedSleep({night:0,nap:30,target:480},imported).night,0);
 assert.equal(useImportedSleep({night:390,nap:30,target:480},imported).imported,false);
 assert.equal(useImportedSleep(null,null).imported,false);
 assert.equal(useImportedSleep(undefined,{night:1441}).night,undefined);
 assert.equal(useImportedSleep(undefined,{night:420,target:450},510).target,450);
 assert.equal(useImportedSleep(undefined,{night:420},510).target,510);
});
