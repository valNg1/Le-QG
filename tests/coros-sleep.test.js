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
