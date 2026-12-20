const test = require('node:test');
const assert = require('node:assert/strict');
let P;
try { P = require('../performance-logic.js'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; P = {}; }
const d = '2026-12-20';
test('une journée vide contient des champs absents, jamais de valeurs fictives', () => {
  assert.equal(typeof P.parseDay, 'function');
  assert.deepEqual(P.parseDay(d, {}), {date:d,sleepHours:null,sleepQuality:null,sleepHabit:null,nutritionHabit:null,nutritionNote:'',activityMinutes:null,manualSteps:null,activityHabit:null});
  assert.equal(P.hasEntry(P.parseDay(d, {})), false);
});
test('les zéros réellement saisis sont conservés sans devenir des valeurs manquantes', () => {
  const x = P.parseDay(d,{sleepHours:'0',activityMinutes:'0',manualSteps:'0'});
  assert.equal(x.sleepHours,0); assert.equal(x.activityMinutes,0); assert.equal(x.manualSteps,0);
  assert.equal(P.hasEntry(x),true);
});
test('la saisie refuse les valeurs hors bornes, données non numériques, dates et états invalides', () => {
  for(const entry of [{sleepHours:'25'},{sleepHours:'abc'},{sleepQuality:'6'},{activityMinutes:'-1'},{activityMinutes:'2.5'},{manualSteps:'200001'},{sleepHabit:'invalid'},{nutritionNote:'x'.repeat(501)}]) assert.throws(()=>P.parseDay(d,entry));
  assert.throws(()=>P.parseDay('2026-02-30',{}));
});
test('les pas réels synchronisés s’affichent sans dupliquer les saisies manuelles', () => {
  const auto={date:d,steps:7350,source:'Health Connect'};
  assert.deepEqual(P.stepsFor(d,P.parseDay(d,{}),auto),{value:7350,source:'Health Connect',mode:'sync'});
  assert.deepEqual(P.stepsFor(d,P.parseDay(d,{manualSteps:6000}),auto),{value:6000,source:'Saisie manuelle',mode:'manual'});
  assert.deepEqual(P.stepsFor(d,null,{date:d,steps:-1,source:'Health Connect'}),{value:null,source:null,mode:'none'});
  assert.deepEqual(P.stepsFor(d,null,{date:d,steps:0,source:'Health Connect'}),{value:0,source:'Health Connect',mode:'sync'});
});
test('la synthèse décrit seulement les données présentes et distingue partiel/non renseigné', () => {
  const days=['2026-12-18','2026-12-19',d];
  const journal={
    '2026-12-18':P.parseDay('2026-12-18',{sleepHours:7,sleepHabit:'done',activityMinutes:20,nutritionHabit:'partial'}),
    [d]:P.parseDay(d,{sleepHours:8,activityMinutes:0,activityHabit:'no',manualSteps:3500})
  };
  const synced={'2026-12-19':{date:'2026-12-19',steps:2500,source:'Health Connect'}};
  const result=P.summarize(days,journal,synced);
  assert.equal(result.recordedDays,2); assert.equal(result.sleepAverage,7.5); assert.equal(result.sleepDays,2);
  assert.equal(result.activityMinutes,20); assert.equal(result.activityDays,2); assert.equal(result.stepsTotal,6000); assert.equal(result.stepsDays,2);
  assert.deepEqual(result.habits.sleep,{done:1,partial:0,no:0,recorded:1});
  assert.deepEqual(result.habits.nutrition,{done:0,partial:1,no:0,recorded:1});
  assert.deepEqual(result.habits.activity,{done:0,partial:0,no:1,recorded:1});
  const empty=P.summarize(days,{},{});
  assert.equal(empty.sleepAverage,null); assert.equal(empty.activityMinutes,null); assert.equal(empty.stepsTotal,null);
});
test('un document incomplet ou d’un autre jour ne devient pas une entrée valide', () => {
  assert.equal(P.readDay(d,{date:'2026-12-19',sleepHours:7}),null);
  assert.equal(P.readDay(d,{date:d,sleepHours:99}),null);
  assert.equal(P.readDay(d,{date:d,nutritionHabit:'done'}).nutritionHabit,'done');
});
test('les objectifs restent libres et non imposés, avec taille bornée', () => {
  assert.deepEqual(P.parseGoals({}),{sleep:'',nutrition:'',activity:''});
  assert.deepEqual(P.parseGoals({sleep:'  Me coucher à heure régulière  ',activity:'Marche'}),{sleep:'Me coucher à heure régulière',nutrition:'',activity:'Marche'});
  assert.throws(()=>P.parseGoals({nutrition:'x'.repeat(161)}));
});
test('identifiants Firestore séparés, strictement bornés par jour, sans collision avec les tâches', () => {
  assert.equal(P.dayId(d),'performance-day-2026-12-20');
  assert.throws(()=>P.dayId('../tachesPerso'));
  assert.equal(P.dateFromId('tachesPerso'),null);
  assert.equal(P.dateFromId('performance-day-2026-02-30'),null);
  assert.equal(P.dateFromId('performance-day-2026-12-20'),d);
});
