const test=require('node:test');
const assert=require('node:assert/strict');
const {createStore}=require('../performance-ui.js');
const D='2026-12-20';
function fixture(){
  let uid='alice', reject=false;
  const journal=new Map([
    ['users/alice/data/tachesPerso',{items:['à conserver']}],
    ['users/alice/data/performance-day-2026-12-19',{date:'2026-12-19',sleepHours:7}],
    ['users/alice/data/performance-settings',{sleep:'Régularité'}],
    ['users/alice/healthSteps/2026-12-20',{date:D,steps:7350,source:'Health Connect'}],
    ['users/bob/data/performance-day-2026-12-19',{date:'2026-12-19',sleepHours:9}],
  ]);
  let reads=[],writes=[];
  const snap=(path,v)=>({id:path.split('/').pop(),exists:v!==undefined,ref:ref(path),data:()=>v});
  function ref(path){return {path,collection:n=>col(path+'/'+n),get:async opts=>{assert.equal(opts.source,'server');reads.push(path);return snap(path,journal.get(path));},set:async v=>{if(reject)throw Error('refus');journal.set(path,v);writes.push(path);},delete:async()=>{journal.delete(path);writes.push(path);}}}
  function col(path){return {doc:id=>ref(path+'/'+id),orderBy(key){assert.equal(key,'docId');return query(path);},where(k,op,v){return query(path).where(k,op,v);}}}
  function query(path){
    let start='',end='\uffff',pred=[];
    const q={startAt(v){start=v;return q;},endAt(v){end=v;return q;},where(k,op,v){pred.push(row=>op==='>='?row[k]>=v:row[k]<=v);return q;},
      async get(opts){assert.equal(opts.source,'server');reads.push(path);const docs=[...journal].filter(([p,v])=>p.startsWith(path+'/')&&p.split('/').length===path.split('/').length+1&&p.split('/').pop()>=start&&p.split('/').pop()<=end&&pred.every(f=>f(v))).map(([p,v])=>snap(p,v));return {forEach:fn=>docs.forEach(fn)}}};return q;
  }
  const db={collection:n=>col(n),batch(){const list=[];return {delete:r=>list.push(r),commit:async()=>{for(const r of list)await r.delete();}}}};
  return {store:createStore(db,'docId','alice',()=>uid),journal,reads,writes,changeUid:x=>uid=x,reject:()=>reject=true};
}
test('l’accès serveur sélectionne le seul compte actif et la plage de dates du journal',async()=>{
  const f=fixture();const days=await f.store.loadJournal('2026-12-18',D);
  assert.deepEqual(Object.keys(days),['2026-12-19']);assert.equal(days['2026-12-19'].sleepHours,7);
  const steps=await f.store.loadSteps('2026-12-18',D);assert.deepEqual(Object.keys(steps),[D]);assert.equal(steps[D].steps,7350);
  assert.deepEqual(await f.store.getGoals(),{sleep:'Régularité',nutrition:'',activity:''});
  assert.deepEqual(f.reads,['users/alice/data','users/alice/healthSteps','users/alice/data/performance-settings']);
});
test('les saisies sont enregistrées par date, sans toucher les pas ni les tâches',async()=>{
  const f=fixture();await f.store.saveDay({date:D,sleepHours:7.5,nutritionHabit:'done'});await f.store.saveGoals({nutrition:'Prévoir mes repas'});
  assert.equal(f.journal.get('users/alice/data/performance-day-'+D).sleepHours,7.5);
  assert.equal(f.journal.get('users/alice/data/performance-settings').nutrition,'Prévoir mes repas');
  assert.equal(f.journal.get('users/alice/healthSteps/'+D).steps,7350);
  assert.deepEqual(f.journal.get('users/alice/data/tachesPerso').items,['à conserver']);
  assert.deepEqual(f.writes,['users/alice/data/performance-day-'+D,'users/alice/data/performance-settings']);
});
test('la déconnexion interdit toute nouvelle opération de la session précédente',async()=>{
  const f=fixture();f.changeUid('bob');
  await assert.rejects(f.store.loadJournal('2026-12-18',D),/Session terminée/);
  await assert.rejects(f.store.saveDay({date:D,sleepHours:7}),/Session terminée/);
  await assert.rejects(f.store.eraseJournal(),/Session terminée/);
  assert.equal(f.writes.length,0);assert.equal(f.reads.length,0);
});
test('une suppression ne cible jamais les tâches, les pas ou un autre compte',async()=>{
  const f=fixture();await f.store.saveDay({date:D,sleepHours:8});
  await f.store.deleteDay(D);assert.equal(f.journal.has('users/alice/data/performance-day-'+D),false);
  await f.store.eraseJournal();
  assert.deepEqual([...f.journal.keys()].sort(),['users/alice/data/tachesPerso','users/alice/healthSteps/'+D,'users/bob/data/performance-day-2026-12-19'].sort());
});
test('un refus serveur ne devient pas une confirmation de sauvegarde',async()=>{
  const f=fixture();f.reject();
  await assert.rejects(f.store.saveDay({date:D,sleepHours:8}),/refus/);
  assert.equal(f.journal.has('users/alice/data/performance-day-'+D),false);
});
