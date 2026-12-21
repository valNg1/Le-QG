/* Barème descriptif de Le Général : pur, sans données personnelles ni objectif imposé. */
(function(root,factory){
 if(typeof module==='object'&&module.exports)module.exports=factory(require('./nutrition-logic'));
 else root.PiliersLogic=factory(root.NutritionLogic);
})(typeof self!=='undefined'?self:this,function(N){
 'use strict';
 const KEYS=['sleep','nutrition','mobility','mental'];
 const SESSION_TYPES=['endurance','vo2','force'];
 const known=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
 const boolean=v=>typeof v==='boolean';
 const cap=v=>Math.max(0,Math.min(v,1));
 const points=v=>Math.round(25*cap(v));
 function result(value,count,expected){
  return {points:count===expected?points(value):null,status:count===0?'missing':count<expected?'partial':'recorded'};
 }
 function useImportedSleep(manual={},imported={},fallbackTarget){
  const validTarget=n=>Number.isInteger(n)&&n>=1&&n<=1440;
  if(known(manual?.night)||!Number.isInteger(imported?.night)||imported.night<1||imported.night>1440)return {...manual,imported:false};
  const target=[manual?.target,imported.target,fallbackTarget].find(validTarget);
  return {...manual,night:imported.night,target,imported:true};
 }
 function sleepScore({night,nap,target}={}){
  const n=known(night),p=known(nap),goal=known(target)&&target>0;
  const sum=Math.min(1440,(n?night:0)+(p?nap:0));
  return {points:goal&&n?points(sum/target):null,gapMinutes:goal&&n?Math.max(0,target-sum):null,hasNight:n,status:!n&&!p?'missing':!goal?'unconfigured':n?'recorded':'partial'};
 }
 function nutritionProgress(totals,reference){
  const model=N.chartModel(totals,reference);
  if(model.unit!=='%')return null;
  return model.bars.map(b=>known(b.total)?100*b.total/b.reference:null);
 }
 function nutritionScore({progress}={}){
  if(progress===null)return {points:null,status:'unconfigured'};
  const values=Array.from({length:4},(_,i)=>progress?.[i]).filter(known);
  return result(values.reduce((a,x)=>a+cap(x/100),0)/4,values.length,4);
 }
 function mobilityScore({routine,plan,done}={}){
  const planned=SESSION_TYPES.includes(plan),count=Number(boolean(routine))+Number(planned&&boolean(done));
  return result((Number(routine===true)+Number(planned&&done===true))/(planned?2:1),count,planned?2:1);
 }
 // Les points intermédiaires sont visibles dans Mobilité, mais ne complètent pas le score global.
 function mobilityKpi(input={}){
  const final=mobilityScore(input);
  const completedRoutine=input.routine===true&&SESSION_TYPES.includes(input.plan);
  if(final.status==='partial'&&completedRoutine)return {points:points(1/2),provisional:true};
  return {points:final.points,provisional:false};
 }
 const mentalAnswers=({social,emotion,cognitive}={})=>[social,emotion,cognitive].filter(boolean);
 function mentalScore(input){
  const values=mentalAnswers(input);
  return result(values.filter(Boolean).length/3,values.length,3);
 }
 function mentalKpi(input){
  const final=mentalScore(input),earned=mentalAnswers(input).filter(Boolean).length;
  if(final.status==='partial'&&earned>0)return {points:points(earned/3),provisional:true};
  return {points:final.points,provisional:false};
 }
 function dayScore(inputs={}){
  const pillars={sleep:sleepScore(inputs.sleep),nutrition:nutritionScore(inputs.nutrition),mobility:mobilityScore(inputs.mobility),mental:mentalScore(inputs.mental)};
  const values=Object.values(pillars).map(x=>x.points).filter(known);
  return {...scoreOf(values),pillars,completed:values.length};
 }
 function scoreOf(values){
  const possible=values.length*25,total=possible?values.reduce((a,x)=>a+x,0):null;
  return {total,possible,normalized:possible?Math.round(total/possible*100):null};
 }
 function weekScore(days){
  const values=KEYS.map(k=>[k,days.map(d=>d.pillars[k].points).filter(known)]);
  const pillars=Object.fromEntries(values.map(([k,v])=>[k,scoreOf(v).total]));
  const pillarCounts=Object.fromEntries(values.map(([k,v])=>[k,v.length]));
  return {...scoreOf(values.flatMap(([,v])=>v)),pillars,pillarCounts};
 }
 function sleepRegularity(days){
  const nights=days.map(d=>d.pillars.sleep);
  return {met:nights.filter(n=>n.gapMinutes===0).length,
   measured:nights.filter(n=>n.gapMinutes!==null).length,tracked:nights.filter(n=>n.hasNight).length,days:days.length};
 }
 function nextAction(day,inputs={}){
  const p=day.pillars;
  if(!p.sleep.hasNight)return {id:'sleep-import',tab:'sleep',label:'Importer ma nuit',hint:'Santé Connect sur Android, ou saisie manuelle.',focus:'sleep-source'};
  if(p.sleep.status==='unconfigured')return {id:'sleep-target',tab:'sleep',label:'Définir ma cible de repos',hint:'Ta nuit est enregistrée. Ajoute ta cible pour la comparer.',focus:'target'};
  if(p.nutrition.points===null)return {id:'nutrition',tab:'nutrition',label:p.nutrition.status==='unconfigured'?'Choisir mon repère nutrition':'Compléter mes apports',hint:p.nutrition.status==='unconfigured'?'Compare tes apports au repère de ton choix.':'Renseigne ton dernier repas ou ses apports connus.',focus:p.nutrition.status==='unconfigured'?'reference':null};
  if(p.mobility.points===null)return {id:'mobility',tab:'mobility',label:'Noter ma mobilité',hint:'Indique si tu as fait ta routine ou une séance prévue.',focus:'routine'};
  if(p.mental.points===null){
   const mental=inputs.mental||{};
   const prompts=[['social','Note un appel, un message ou une rencontre.'],['emotion','As-tu pris un moment pour rire ou noter une émotion ?'],['cognitive','Lecture ou projet : note l’action que tu as faite.']];
   const [focus,hint]=prompts.find(([key])=>!boolean(mental[key]))||prompts[0];
   return {id:'mental',tab:'mental',label:'Compléter mon suivi mental',hint,focus};
  }
  // Nutrition is cumulative over the day, not a quality rating or a deficit to make up.
  const low=['sleep','mobility','mental'].reduce((a,k)=>p[k].points<p[a].points?k:a,'sleep');
  if(p[low].points===25)return {id:'history',label:'Voir ma régularité',hint:'Tes quatre piliers sont renseignés aujourd’hui.'};
  if(low==='sleep')return {id:'sleep-review',tab:'sleep',label:'Voir mon écart de repos',hint:'Retrouve ta nuit et ta sieste dans le même suivi.',focus:'sleep-source'};
  if(low==='mobility')return {id:'mobility-practice',tab:'mobility',label:'Retrouver ma routine',hint:'Vois ce que tu avais prévu et note ce qui a été fait.',focus:'routine'};
  const prompt=inputs.mental?.social===false?'Un message ou un appel à un proche compte.':inputs.mental?.emotion===false?'Prends un moment pour noter une émotion de la journée.':'Quelques pages de lecture ou un pas sur un projet comptent.';
  return {id:'mental-practice',tab:'mental',label:'Choisir une action pour moi',hint:prompt,focus:'social'};
 }
 const openP1=tasks=>tasks.filter(t=>t?.star===true&&!t.done).length;
 return {KEYS,SESSION_TYPES,dayScore,weekScore,mobilityKpi,mentalKpi,sleepRegularity,nextAction,nutritionProgress,useImportedSleep,openP1};
});
