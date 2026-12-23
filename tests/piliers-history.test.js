'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const P=require('../piliers-logic');
test('les quatre contributions ont un maximum de 25 points sur la barre du jour',()=>{
 const score=P.cockpitScore({sleep:{night:420,target:420},nutrition:{progress:[100,100,100,100]},mobility:{routine:true,plan:'yoga',done:true},mental:{social:true,emotion:true,cognitive:true}});
 const parts=P.historySegments(score);
 assert.deepEqual(parts.map(({key,value})=>[key,value]),[['sleep',25],['nutrition',25],['mobility',25],['mental',25]]);
 assert.equal(parts.reduce((sum,p)=>sum+p.value,0),score.total);
});
test('un pilier absent reste vide et un zéro renseigné reste un zéro',()=>{
 const parts=P.historySegments(P.cockpitScore({mobility:{routine:false},mental:{social:true}}));
 assert.equal(parts.find(p=>p.key==='sleep').value,null);
 assert.equal(parts.find(p=>p.key==='mobility').value,0);
 assert.equal(parts.find(p=>p.key==='mental').partial,true);
});
test('l’agrégat semaine garde le même dénominateur pour les quatre couleurs',()=>{
 const a=P.cockpitScore({sleep:{night:420,target:420}});
 const b=P.cockpitScore({mobility:{routine:true}});
 const week=P.weekCockpit([a,b,P.cockpitScore({})]);
 const parts=P.historySegments(week,true,3);
 assert.deepEqual(parts.map(p=>p.value),[12.5,null,6.25,null]);
 assert.equal(parts.reduce((sum,p)=>sum+(p.value??0),0),week.average);
 assert.equal(parts[0].partial,true);
});
