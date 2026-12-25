const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('../sleep-dashboard');
const P=require('../piliers-logic');
const base={night:420,start:'2026-12-24T23:00:00Z',end:'2026-12-25T06:30:00Z'};
test('Google duration never becomes fabricated phases or timeline',()=>{
 const r=S.cleanImport({...base,source:'google-sleep',rem:90,timeline:[{stage:'rem',startOffsetSeconds:0,endOffsetSeconds:5400}]},'android');
 assert.equal(r.source,'google-sleep');assert.equal(r.rem,undefined);assert.equal(r.timeline,undefined);
 assert.ok(S.phases(r).every(p=>p.minutes===null&&p.ratio===null));
 assert.equal(S.efficiency(r),null);
});
test('partial actual stage intervals retain gaps, reject overlapping / out-of-bounds intervals',()=>{
 const timeline=[{stage:'deep',startOffsetSeconds:1200,endOffsetSeconds:4800},{stage:'rem',startOffsetSeconds:18000,endOffsetSeconds:19800}];
 const r=S.cleanImport({...base,source:'health-connect',origin:'sleep-as-android',timeline,deep:60,rem:30},'android');
 assert.deepEqual(r.timeline,timeline);assert.equal(S.sourceName(r),'Sleep as Android · Santé Connect');
 assert.equal(S.phases(r).find(p=>p.key==='light').minutes,null);
 assert.equal(S.phases(r).find(p=>p.key==='deep').minutes,60);
 assert.equal(S.cleanImport({...base,timeline:[...timeline,{stage:'light',startOffsetSeconds:2000,endOffsetSeconds:3000}]},'android').timeline,undefined);
 assert.equal(S.cleanImport({...base,timeline:[{stage:'light',startOffsetSeconds:0,endOffsetSeconds:99999}]},'android').timeline,undefined);
});
test('COROS ratio visible, not manufactured duration; valid timeline gives real interval duration',()=>{
 const r={source:'coros',night:420,deepRatio:27,remRatio:31,lightRatio:41,startLocal:'2026-12-24 23:00',endLocal:'2026-12-25 06:30'};
 assert.equal(S.phases(r).find(x=>x.key==='rem').ratio,31);
 assert.equal(S.phases(r).find(x=>x.key==='rem').minutes,null);
 assert.equal(S.phases({...r,timeline:[{stage:'rem',startOffsetSeconds:60,endOffsetSeconds:1860}]}).find(x=>x.key==='rem').minutes,30);
});
test('Apple only accepts own explicit source and tombstones; no scoring precedence change',()=>{
 const a=S.cleanImport({...base,source:'apple-health',light:180,deep:100,rem:90,awake:30,inBed:450},'apple');
 assert.equal(a.source,'apple-health');assert.equal(S.efficiency(a),100*420/450);
 assert.equal(S.cleanImport({...base,source:'apple-health',deleted:true},'apple'),null);
 assert.equal(S.cleanImport({...base,source:'google-sleep'},'apple'),null);
 const c={source:'coros',night:400},h={source:'health-connect',night:410};
 assert.equal(S.scoringImport(c,h,a),c);assert.equal(S.scoringImport(null,h,a),h);assert.equal(S.scoringImport(null,null,a),a);
 assert.equal(P.useImportedSleep({night:390,target:420},a).night,390);
});
test('no measured bedtime efficiency is not claimed; source labels never use untrusted text',()=>{
 assert.equal(S.efficiency({...base,source:'health-connect'}),null);
 assert.equal(S.efficiency({...base,source:'health-connect',awake:30}),100*420/450);
 assert.equal(S.cleanImport({...base,origin:'<img>'},'android').origin,undefined);
});
test('render no data honest, timeline exact gaps and source selection',()=>{
 const html=S.render({record:null,manual:{},regularity:{measured:0},history:[{day:'2026-12-25',record:null,night:null}],period:7,selected:'2026-12-25',sources:[]});
 assert.match(html,/Phases non disponibles/);assert.match(html,/Aucune nuit/);assert.doesNotMatch(html,/data-stage=/);
 const r=S.cleanImport({...base,source:'health-connect',timeline:[{stage:'rem',startOffsetSeconds:1800,endOffsetSeconds:3600}]},'android');
 const visible=S.render({record:r,manual:{},regularity:{measured:1,met:1},history:[],period:7,selected:'2026-12-25',sources:[r,{source:'coros',night:420}]});
 assert.match(visible,/data-stage="rem"/);assert.match(visible,/data-lg-quality-source/);assert.match(visible,/Hypnogramme/);
});
