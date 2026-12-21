const test=require('node:test');
const assert=require('node:assert/strict');
const P=require('../piliers-logic');
const N=require('../nutrition-logic');

test('aucune saisie : aucun score, aucun zéro fictif',()=>{
 const day=P.dayScore();
 assert.equal(day.total,null);
 assert.equal(day.normalized,null);
 assert.equal(day.possible,0);
 assert.deepEqual(Object.values(day.pillars).map(x=>[x.points,x.status]),Array(4).fill([null,'missing']));
});

test('la sieste réduit l’écart d’une nuit mesurée et le pilier manquant ne compte pas',()=>{
 const d=P.dayScore({sleep:{night:405,nap:20,target:450}});
 assert.equal(d.pillars.sleep.points,24);
 assert.equal(d.pillars.sleep.gapMinutes,25);
 assert.equal(d.pillars.mental.points,null);
 assert.equal(d.total,24);
 assert.equal(d.possible,25);
});

test('une sieste sans nuit connue est partielle et non notée',()=>{
 const s=P.dayScore({sleep:{nap:25,target:450}}).pillars.sleep;
 assert.equal(s.status,'partial');
 assert.equal(s.gapMinutes,null);
 assert.equal(s.points,null);
});

test('51/75 devient 68/100 provisoire ; le mental incomplet ne compte pas',()=>{
 const day=P.dayScore({sleep:{night:360,target:450},nutrition:{progress:[72,72,72,72]},mobility:{routine:true,plan:'force',done:false},mental:{social:true}});
 assert.deepEqual([day.total,day.possible,day.normalized,day.completed],[51,75,68,3]);
 assert.equal(day.pillars.mental.points,null);
});

test('la régularité sépare objectif atteint et couverture ; pas de pénalité reportée',()=>{
 const rows=[P.dayScore({sleep:{night:359,target:450}}),P.dayScore(),P.dayScore({sleep:{night:435,nap:15,target:450}}),P.dayScore({sleep:{night:470}}),P.dayScore({sleep:{night:449,target:450}})];
 assert.deepEqual(P.sleepRegularity(rows),{met:1,measured:3,tracked:4,days:5});
 assert.deepEqual(P.sleepRegularity([P.dayScore()]),{met:0,measured:0,tracked:0,days:1});
});

test('la nutrition réutilise les repères sans compter les photos seules ni récompenser les dépassements',()=>{
 const t=N.totals([{protein:200,carbs:null,fat:null,fiber:null,water:null,source:'estimate'},{hasPhoto:true}]);
 const progress=P.nutritionProgress(t,{mode:'workshop'});
 const s=P.dayScore({nutrition:{progress}}).pillars.nutrition;
 assert.equal(s.points,null);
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
 assert.deepEqual(P.dayScore({mental:{social:true,emotion:false,cognitive:null}}).pillars.mental,{points:null,status:'partial'});
});

test('le total est plafonné à 100, les dates futures sont exclues par le tableau de bord',()=>{
 const a=P.dayScore({sleep:{night:700,target:450},nutrition:{progress:[100,100,100,100]},mobility:{routine:true,plan:'force',done:true},mental:{social:true,emotion:true,cognitive:true}});
 const w=P.weekScore([a,P.dayScore()]);
 assert.equal(a.total,100);
 assert.equal(w.total,100);
 assert.equal(w.possible,100);
 assert.equal(w.normalized,100);
 assert.deepEqual(w.pillarCounts,{sleep:1,nutrition:1,mobility:1,mental:1});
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

test('un vrai 0 est mesuré ; la prochaine action privilégie la nuit manquante',()=>{
 const d=P.dayScore({mental:{social:false,emotion:false,cognitive:false}});
 assert.deepEqual([d.total,d.possible,d.normalized,d.completed],[0,25,0,1]);
 assert.equal(P.nextAction(d).id,'sleep-import');
 const s=P.dayScore({sleep:{night:480}});
 assert.equal(P.nextAction(s).id,'sleep-target');
 const full=P.dayScore({sleep:{night:480,target:450},nutrition:{progress:[100,100,100,100]},mobility:{routine:true},mental:{social:true,emotion:true,cognitive:false}});
 assert.equal(P.nextAction(full).id,'mental-practice');
 const all=P.dayScore({sleep:{night:480,target:450},nutrition:{progress:[100,100,100,100]},mobility:{routine:true},mental:{social:true,emotion:true,cognitive:true}});
 assert.equal(P.nextAction(all).id,'history');
});

test('les apports en cours de journée ne deviennent pas une contre-performance',()=>{
 const inputs={sleep:{night:480,target:480},nutrition:{progress:[12,20,16,16]},mobility:{routine:true},mental:{social:true,emotion:true,cognitive:true}};
 const score=P.dayScore(inputs);
 assert.equal(score.pillars.nutrition.points,4);
 assert.equal(score.normalized,79);
 assert.equal(P.nextAction(score,inputs).id,'history');
 const withRoutine={...inputs,mobility:{routine:false}};
 assert.equal(P.nextAction(P.dayScore(withRoutine),withRoutine).id,'mobility-practice');
});

test('la routine donne des points intermédiaires sans attribuer zéro à une séance inconnue',()=>{
 const routine={routine:true,plan:'endurance',done:null};
 assert.deepEqual(P.mobilityKpi(routine),{points:13,provisional:true});
 assert.equal(P.dayScore({mobility:routine}).pillars.mobility.points,null);
 assert.equal(P.dayScore({mobility:routine}).possible,0);
 assert.deepEqual(P.mobilityKpi({routine:true}),{points:25,provisional:false});
 assert.deepEqual(P.mobilityKpi({...routine,done:true}),{points:25,provisional:false});
 assert.deepEqual(P.mobilityKpi({...routine,done:false}),{points:13,provisional:false});
 assert.deepEqual(P.mobilityKpi({}),{points:null,provisional:false});
});
test('la lecture seule donne 8 points intermédiaires sans compléter le score global',()=>{
 const mental={cognitive:true};
 assert.deepEqual(P.mentalKpi(mental),{points:8,provisional:true});
 assert.deepEqual(P.mentalKpi({emotion:true,cognitive:true}),{points:17,provisional:true});
 assert.deepEqual(P.mentalKpi({social:false,cognitive:null}),{points:null,provisional:false});
 assert.deepEqual(P.mentalKpi({social:false,emotion:false,cognitive:true}),{points:8,provisional:false});
 assert.equal(P.dayScore({mental}).completed,0);
});
