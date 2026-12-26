const test=require('node:test');
const assert=require('node:assert/strict');
const C=require('../coros-logic');
const sample='Sleep Overview\n\n2026-10-15\nSleep Score: 91\nDaily Sleep: 7h 57min (incl. naps)\nMain Sleep (asleep): 7h 57min\nDeep Sleep Ratio: 27%\nLight Sleep Ratio: 41%\nREM Ratio: 31%\nAwake Time: 5 min\nMain Sleep Window: 2026-10-15 00:28 - 2026-10-15 08:30\nNaps Total: 0 min';
test('COROS documented overview: exact sleep and ratios, no invented minutes or time zone',()=>{
 const r=C.parseOverview(sample,'2026-10-15');
 assert.deepEqual(r,{date:'2026-10-15',source:'coros',night:477,corosScore:91,deepRatio:27,lightRatio:41,remRatio:31,awake:5,startLocal:'2026-10-15 00:28',endLocal:'2026-10-15 08:30',nap:0});
 assert.equal(C.parseOverview(sample,'2026-10-14'),null);
});
test('unknown or untrustworthy values stay absent, including missing stages and fake duration',()=>{
 assert.deepEqual(C.parseOverview('Sleep Overview\n2026-10-15\nMain Sleep (asleep): 6h 30min\nREM Ratio: 190%','2026-10-15'),{date:'2026-10-15',source:'coros',night:390});
 assert.equal(C.parseOverview('Sleep Overview\n2026-10-15\nDaily Sleep: 7h 57min (incl. naps)','2026-10-15'),null);
 assert.equal(C.parseOverview('Sleep Overview\n2026-10-15\nMain Sleep (asleep): 0 min','2026-10-15'),null);
});
test('only independently stored COROS record takes precedence, with manual sleep priority',()=>{
 const P=require('../piliers-logic'); const coros=C.parseOverview(sample,'2026-10-15'), hc={night:420,source:'health-connect'};
 assert.equal(C.preferred(coros,hc),coros);
 assert.equal(C.preferred(null,hc),hc);
 assert.equal(P.useImportedSleep({night:400,nap:12,target:420},coros).night,400);
});
test('COROS timestamped stages use civil offsets across midnight, keeping gaps and excluding naps',()=>{
 const record=C.parseOverview('Sleep Overview\n2026-10-15\nMain Sleep (asleep): 7h 30min\nMain Sleep Window: 2026-10-14 23:30 - 2026-10-15 07:30','2026-10-15');
 const stages='Sleep Stages\n2026-10-15\nMain Sleep\n| Start Time | End Time | Duration | Stage |\n| --- | --- | --- | --- |\n| 2026-10-14 23:30:00 | 2026-10-15 00:00:00 | 30 min | light |\n| 2026-10-15 00:05:00 | 2026-10-15 01:00:00 | 55 min | deep |\n| 2026-10-15 01:00:00 | 2026-10-15 01:05:00 | 5 min | awake |\n2026-10-15 01:05:00 - 2026-10-15 02:00:00 | 55 min | rem\nNaps\n| 2026-10-15 14:00:00 | 2026-10-15 14:10:00 | 10 min | light |';
 assert.deepEqual(C.parseStages(stages,record),[
  {stage:'light',startOffsetSeconds:0,endOffsetSeconds:1800},
  {stage:'deep',startOffsetSeconds:2100,endOffsetSeconds:5400},
  {stage:'awake',startOffsetSeconds:5400,endOffsetSeconds:5700},
  {stage:'rem',startOffsetSeconds:5700,endOffsetSeconds:9000}
 ]);
});
test('COROS stages can be structured with explicit local timestamps, mapping unclear to unknown',()=>{
 const record=C.parseOverview(sample,'2026-10-15');
 const timeline=C.parseStages({stages:[
  {startTime:'2026-10-15 00:28:00',endTime:'2026-10-15 00:30:00',stage:'unclear'},
  {startTime:'2026-10-15 00:30:00',endTime:'2026-10-15 01:30:00',stage:'deep'},
 ]},record);
 assert.deepEqual(timeline,[{stage:'unknown',startOffsetSeconds:0,endOffsetSeconds:120},{stage:'deep',startOffsetSeconds:120,endOffsetSeconds:3720}]);
 assert.deepEqual(C.clean({...record,timeline},record.date).timeline,timeline);
});
test('unsupported, manual, overlapping or clipped stage intervals never become fictitious data',()=>{
 const record=C.parseOverview(sample,'2026-10-15');
 const stage={startTime:'2026-10-15 00:28:00',endTime:'2026-10-15 01:30:00',stage:'deep'};
 assert.equal(C.parseStages({stages:[stage,{...stage,stage:'light'}]},record),null);
 assert.equal(C.parseStages({stages:[{...stage,startTime:'2026-10-15 00:27:00'}]},record),null);
 assert.equal(C.parseStages({stages:[{...stage,stage:'unrecognised'}]},record),null);
 assert.equal(C.parseStages({stages:[{...stage,manual:true}]},record),null);
 assert.equal(C.parseStages({stages:[{...stage,startTime:'2026-10-15T00:28:00Z'}]},record),null);
 assert.equal(C.parseStages('Sleep Stages\n2026-10-15\nMain Sleep\n00:28-01:30 (deep)',record),null);
 assert.equal(C.parseStages({stages:[stage]}, {...record,startLocal:undefined}),null);
 assert.equal(C.clean({...record,timeline:[{stage:'rem',startOffsetSeconds:0,endOffsetSeconds:999999}]},record.date).timeline,undefined);
 assert.equal(C.clean({...record,timeline:[{stage:'rem',startOffsetSeconds:0,endOffsetSeconds:60},{stage:'light',startOffsetSeconds:59,endOffsetSeconds:120}]},record.date).timeline,undefined);
});
test('explicit nap sections are not mixed with overnight stage intervals',()=>{
 const record=C.parseOverview(sample,'2026-10-15');
 const text='Sleep Stages\n2026-10-15\nMain Sleep\n2026-10-15 00:28 - 2026-10-15 01:00 | 32 min | deep\nNaps\n2026-10-15 03:00 - 2026-10-15 03:20 | 20 min | rem';
 assert.deepEqual(C.parseStages(text,record),[{stage:'deep',startOffsetSeconds:0,endOffsetSeconds:1920}]);
});
test('COROS failures name the failing step instead of one generic message',()=>{
 const m=(message,step)=>C.errorMessage(Object.assign(Error(message),{step}));
 const messages=['status','begin','finish','sync','disconnect'].map(s=>m('coros_unavailable',s));
 assert.equal(new Set(messages).size,5);
 assert.match(m('coros_unavailable','finish'),/autorisation/i);
 assert.match(m('coros_unavailable','sync'),/lecture/i);
 assert.match(m('network','sync'),/réseau/i);
 assert.match(m('timeout','sync'),/délai/i);
 assert.match(m('authentication_required','status'),/session/i);
 assert.match(m('reconnect_required','sync'),/reconnecte/i);
 assert.match(C.errorMessage(Object.assign(Error('x'),{code:'permission-denied'})),/enregistrement/i);
 for(const e of [undefined,null,Error('secret detail'),Error('constructor')]){const s=C.errorMessage(e);assert.match(s,/COROS/);assert.doesNotMatch(s,/secret|native/);}
});
test('an empty night is told apart from an unreadable COROS answer',()=>{
 assert.equal(C.emptyReason('Sleep Overview\n\n2026-10-15\nNight: 7h','2026-10-15'),'unknown_format');
 assert.equal(C.emptyReason('No sleep data','2026-10-15'),'no_night');
 assert.equal(C.emptyReason('','2026-10-15'),'no_night');
 assert.match(C.emptyMessage('unknown_format'),/format/i);
 assert.match(C.emptyMessage('no_night'),/synchronise ta montre/i);
 assert.match(C.emptyMessage(undefined),/conservées/);
});

test('relance automatique : seulement au premier plan, connecté, sans nuit et après 15 minutes',()=>{
 const t=1000000000, base={now:t,lastAttempt:t-C.AUTO_SYNC_DELAY,hidden:false,enabled:true,busy:false,hasNight:false};
 assert.equal(C.shouldAutoSync(base),true);
 assert.equal(C.shouldAutoSync({...base,lastAttempt:t-C.AUTO_SYNC_DELAY+1}),false);
 for(const change of [{hidden:true},{enabled:false},{busy:true},{hasNight:true}])assert.equal(C.shouldAutoSync({...base,...change}),false);
 assert.equal(C.shouldAutoSync(),false);
});
