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

test('50,5/75 devient 67/100 provisoire ; le mental incomplet ne compte pas',()=>{
 const day=P.dayScore({sleep:{night:360,target:450},nutrition:{progress:[72,72,72,72]},mobility:{routine:true,plan:'force',done:false},mental:{social:true}});
 assert.deepEqual([day.total,day.possible,day.normalized,day.completed],[50.5,75,67,3]);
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

test('mobilité: 12,5 points par action réalisée, sans crédit automatique de séance',()=>{
 assert.equal(P.dayScore({mobility:{routine:true}}).pillars.mobility.points,12.5);
 assert.equal(P.dayScore({mobility:{routine:true,plan:'endurance',done:false}}).pillars.mobility.points,12.5);
 assert.equal(P.dayScore({mobility:{routine:false,plan:'vo2',done:true}}).pillars.mobility.points,12.5);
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
 const full=P.dayScore({sleep:{night:480,target:450},nutrition:{progress:[100,100,100,100]},mobility:{routine:true,plan:'yoga',done:true},mental:{social:true,emotion:true,cognitive:false}});
 assert.equal(P.nextAction(full).id,'mental-practice');
 const all=P.dayScore({sleep:{night:480,target:450},nutrition:{progress:[100,100,100,100]},mobility:{routine:true,plan:'yoga',done:true},mental:{social:true,emotion:true,cognitive:true}});
 assert.equal(P.nextAction(all).id,'history');
});

test('les apports en cours de journée ne deviennent pas une contre-performance',()=>{
 const inputs={sleep:{night:480,target:480},nutrition:{progress:[12,20,16,16]},mobility:{routine:true,plan:'yoga',done:true},mental:{social:true,emotion:true,cognitive:true}};
 const score=P.dayScore(inputs);
 assert.equal(score.pillars.nutrition.points,4);
 assert.equal(score.normalized,79);
 assert.equal(P.nextAction(score,inputs).id,'history');
 const withRoutine={...inputs,mobility:{routine:false}};
 assert.equal(P.nextAction(P.dayScore(withRoutine),withRoutine).id,'mobility-practice');
});

test('la routine donne des points intermédiaires sans attribuer zéro à une séance inconnue',()=>{
 const routine={routine:true,plan:'endurance',done:null};
 assert.deepEqual(P.mobilityKpi(routine),{points:12.5,provisional:true});
 assert.equal(P.dayScore({mobility:routine}).pillars.mobility.points,null);
 assert.equal(P.dayScore({mobility:routine}).possible,0);
 assert.deepEqual(P.mobilityKpi({routine:true}),{points:12.5,provisional:false});
 assert.deepEqual(P.mobilityKpi({...routine,done:true}),{points:25,provisional:false});
 assert.deepEqual(P.mobilityKpi({...routine,done:false}),{points:12.5,provisional:false});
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

test('la jauge additionne les quatre bulles et la barre suit les saisies partielles',()=>{
 const input={
  sleep:{night:432,target:450},
  nutrition:{progress:[16,16,16,16],mealPlan:{score:4,logged:1}},
  mobility:{routine:true,plan:'endurance',done:null},
  mental:{cognitive:true},
 };
 const c=P.cockpitScore(input);
 assert.equal(c.total,48.5);
 assert.equal(c.coverage,52);
 assert.deepEqual(c.tracking,{sleep:1,nutrition:0.25,mobility:0.5,mental:1/3});
 assert.equal(P.cockpitScore().total,null);
 assert.equal(P.cockpitScore({mental:{social:false,emotion:false,cognitive:false}}).total,0);
});

test('les parts de repères diffèrent mais chaque type de repas rapporte au maximum 6,25',()=>{
 const ref={mode:'custom',protein:100,carbs:200,fat:100,fiber:40};
 const split={'Petit déjeuner':.25,'Déjeuner':.35,'Dîner':.30,'Collation':.10};
 const meals=Object.entries(split).map(([type,p])=>({type,protein:100*p,carbs:200*p,fat:100*p,fiber:40*p}));
 const plan=P.nutritionMealPlan([...meals,{type:'Boisson',carbs:30}],ref);
 assert.deepEqual(plan.slots.map(x=>x.points),[6.25,6.25,6.25,6.25]);
 assert.equal(plan.logged,4);
 assert.equal(plan.score,25);
 assert.equal(P.nutritionMealPlan([{type:'Petit déjeuner',hasPhoto:true}],ref).score,null);
 assert.equal(P.nutritionMealPlan(meals,{mode:'none'}).score,null);
});

test('un repas fractionné ne compte qu’une fois et inconnus distincts des apports mesurés',()=>{
 const ref={mode:'custom',protein:100,carbs:200,fat:100,fiber:40};
 const plan=P.nutritionMealPlan([
  {type:'Petit déjeuner',protein:12.5,carbs:25},
  {type:'Petit déjeuner',protein:12.5,carbs:25},
  {type:'Dîner',protein:0},
 ],ref);
 assert.equal(plan.logged,2);
 assert.equal(plan.slots[0].points,3.13);
 assert.equal(plan.slots[0].values.filter(x=>x.total!==null).length,2);
 assert.equal(plan.slots[1].points,null);
 assert.equal(plan.slots[2].points,0);
 assert.equal(plan.score,3.13);
 assert.equal(plan.trends.find(x=>x.key==='carbs').status,'aligned');
 assert.equal(plan.trends.find(x=>x.key==='fat').status,'unknown');
});

test('les seules actions listées correspondent aux choses restant à faire',()=>{
 const input={sleep:{night:432,target:450},mobility:{routine:true,plan:'endurance'},mental:{cognitive:true}};
 const actions=P.remainingActions(input);
 assert.deepEqual(actions.map(s=>s.id),['session','mental-social','mental-emotion']);
 assert.match(actions[0].label,/endurance/i);
 assert.equal(actions[0].focus,'plan');
 const empty=P.remainingActions({});
 assert.equal(empty.find(a=>a.id==='routine').label,'Prévoir mon éveil du corps');
 assert.equal(empty.find(a=>a.id==='session-plan').label,'Noter un entraînement');
 assert.deepEqual(P.remainingActions({sleep:input.sleep,mobility:{routine:true,plan:'endurance',done:true},mental:{social:true,emotion:true,cognitive:true}}),[]);
});

test('la To Do lit les anciennes tâches sans migration et le compteur garde les P1 en cours',()=>{
 const Todo=require('../todo-ui');
 const tasks=[{id:1,title:'Tâche existante',star:true,done:false,date:'2026-12-24'},{id:2,title:'Terminée',done:true}];
 assert.deepEqual(tasks.map(Todo.statusOf),['todo','done']);
 const working=Todo.change(tasks,{kind:'status',id:1,status:'doing'},123);
 assert.equal(working[0].date,'2026-12-24');
 assert.equal(P.openP1(working),1);
 const completed=Todo.change(working,{kind:'status',id:1,status:'done'},456);
 assert.equal(completed[0].doneAt,456);
 assert.equal(P.openP1(completed),0);
 const reopened=Todo.change(completed,{kind:'status',id:1,status:'todo'},459);
 assert.equal(P.openP1(reopened),1);
 assert.equal(reopened[0].doneAt,undefined);
 assert.equal(tasks[0].status,undefined);
 const withNew=Todo.change(reopened,{kind:'add',title:'  Nouvelle tâche  ',star:false},2);
 assert.equal(withNew.at(-1).title,'Nouvelle tâche');
 assert.equal(withNew.at(-1).id,3);
 assert.equal(P.openP1(withNew),1);
 assert.throws(()=>Todo.change(withNew,{kind:'status',id:100,status:'done'}),/plus disponible/);
});

test('une séance de récupération yoga suit le même barème que les autres séances',()=>{
 const pending={routine:true,plan:'yoga',done:null};
 assert.ok(P.SESSION_TYPES.includes('yoga'));
 for(const done of [null,false,true]){
  const yoga={...pending,done},endurance={...yoga,plan:'endurance'};
  assert.deepEqual(P.mobilityKpi(yoga),P.mobilityKpi(endurance));
  assert.deepEqual(P.dayScore({mobility:yoga}).pillars.mobility,P.dayScore({mobility:endurance}).pillars.mobility);
  assert.deepEqual(P.cockpitScore({mobility:yoga}).pillars.mobility,P.cockpitScore({mobility:endurance}).pillars.mobility);
 }
 const action=P.remainingActions({mobility:pending}).find(x=>x.id==='session');
 assert.equal(action.label,'Entraînement à confirmer : Assouplissement / Yoga');
 assert.equal(P.dayScore({mobility:{routine:true,plan:'',done:null}}).pillars.mobility.points,12.5);
});

test('cas Valéry : routine seule, puis yoga réalisé, sur tous les calculs',()=>{
 const routine={routine:true,plan:'',done:null};
 const initial=P.cockpitScore({mobility:routine});
 assert.equal(initial.pillars.mobility.points,12.5);
 assert.equal(initial.total,12.5);
 assert.equal(P.historySegments(initial).find(p=>p.key==='mobility').value,12.5);
 assert.equal(P.cockpitScore({mobility:{...routine,plan:'yoga'}}).total,12.5);
 assert.equal(P.cockpitScore({mobility:{...routine,plan:'yoga',done:true}}).total,25);
 assert.equal(P.cockpitScore({mobility:{plan:'yoga',done:true}}).total,12.5);
 assert.equal(P.cockpitScore({mobility:{}}).total,null);
});

test('Mental v2 : quatre actions à 6,25 points, données absentes provisoires, historique inchangé',()=>{
 const version=2;
 assert.deepEqual(P.mentalKpi({version,meditation:true}),{points:6.25,provisional:true});
 assert.equal(P.cockpitScore({mental:{version,social:true,emotion:true,meditation:true}}).pillars.mental.points,18.75);
 assert.equal(P.cockpitScore({mental:{version,social:true,emotion:true,cognitive:true,meditation:true}}).pillars.mental.points,25);
 assert.equal(P.cockpitScore({mental:{version,social:false,emotion:false,cognitive:false,meditation:false}}).pillars.mental.points,0);
 assert.equal(P.cockpitScore({mental:{version,social:false,emotion:false,cognitive:false}}).pillars.mental.points,null);
 assert.equal(P.cockpitScore({mental:{version,meditation:true}}).tracking.mental,.25);
 assert.equal(P.cockpitScore({mental:{social:true,emotion:true,cognitive:true}}).pillars.mental.points,25);
 assert.ok(P.remainingActions({mental:{version}}).some(a=>a.id==='mental-meditation'&&a.focus==='meditation'));
 assert.ok(!P.remainingActions({mental:{version,meditation:true}}).some(a=>a.id==='mental-meditation'));
 assert.ok(!P.remainingActions({mental:{}}).some(a=>a.id==='mental-meditation'));
});

const excessRef={mode:'custom',protein:100,carbs:200,fat:100,fiber:40};
const excessMeals=(p=1,c=1,f=1,fi=1)=>[['Petit déjeuner',.25],['Déjeuner',.35],['Dîner',.30],['Collation',.10]].map(([type,part])=>({type,protein:100*part*p,carbs:200*part*c,fat:100*part*f,fiber:40*part*fi}));
const dailyPlan=(meals,ref=excessRef)=>P.nutritionMealPlan(meals,ref,{dailyExcess:true});
test('LEG-0016 : 100 % sans sanction, dépassement progressif par apport sans double peine',()=>{
 assert.equal(dailyPlan(excessMeals()).score,25);
 const modest=dailyPlan(excessMeals(1.1)),high=dailyPlan(excessMeals(1.5));
 assert.equal(modest.score,24.43);
 assert.equal(high.score,22.92);
 assert.equal(modest.dailyExcesses[0].key,'protein');
 assert.equal(modest.dailyExcesses[0].target,100);
 assert.equal(modest.dailyExcesses[0].total,110);
 assert.equal(modest.dailyExcesses[0].penalty,.57);
 assert.ok(high.slots.every(s=>s.points<=6.25));
 assert.equal(P.nutritionMealPlan(excessMeals(1.1),excessRef).score,25,'historical v1 stays intact');
});
test('LEG-0016 : boissons incluses, fibres sans plafond, référence indicative inchangée',()=>{
 const meals=excessMeals();
 const plan=dailyPlan([...meals,{type:'Boisson',carbs:50}]);
 assert.equal(plan.score,23.75);
 assert.equal(plan.dailyExcesses[0].key,'carbs');
 assert.equal(plan.dailyExcesses[0].total,250);
 assert.equal(plan.trends.find(x=>x.key==='carbs').status,'above');
 assert.equal(dailyPlan(excessMeals(1,1,1,2)).score,25);
 const workshop={mode:'workshop'};
 assert.deepEqual(dailyPlan(meals,workshop),P.nutritionMealPlan(meals,workshop));
});
test('LEG-0016 : apports manquants préservés, pas de compensation ni de points inventés',()=>{
 const meals=excessMeals(1.1,1,0,1).map(({fat,...rest})=>rest);
 const plan=dailyPlan(meals);
 assert.equal(plan.score,18.18);
 assert.ok(plan.slots.every(s=>s.values.find(v=>v.key==='fat').total===null));
 assert.equal(dailyPlan([{type:'Petit déjeuner',hasPhoto:true}]).score,null);
 assert.equal(dailyPlan(meals,{mode:'none'}).score,null);
 const partial=dailyPlan([{type:'Petit déjeuner',protein:120}]);
 assert.ok(partial.score>=0&&partial.score<=1.5625);
 assert.equal(partial.dailyExcesses[0].penalty,0,'severe per-meal penalty already below daily cap');
});
