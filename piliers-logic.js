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
  return {points:points(value),status:count===0?'missing':count<expected?'partial':'recorded'};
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
  const balance=goal&&n?25*(sum/target-1):0;
  return {points:points(goal?sum/target:0),gapMinutes:goal&&n?Math.max(0,target-sum):null,balance,status:!n&&!p?'missing':!goal?'unconfigured':n?'recorded':'partial'};
 }
 function nutritionProgress(totals,reference){
  const model=N.chartModel(totals,reference);
  if(model.unit!=='%')return null;
  return model.bars.map(b=>known(b.total)?100*b.total/b.reference:null);
 }
 function nutritionScore({progress}={}){
  if(progress===null)return {points:0,status:'unconfigured'};
  const values=Array.from({length:4},(_,i)=>progress?.[i]).filter(known);
  return result(values.reduce((a,x)=>a+cap(x/100),0)/4,values.length,4);
 }
 function mobilityScore({routine,plan,done}={}){
  const planned=SESSION_TYPES.includes(plan),count=Number(boolean(routine))+Number(planned&&boolean(done));
  return result((Number(routine===true)+Number(planned&&done===true))/(planned?2:1),count,planned?2:1);
 }
 function mentalScore({social,emotion,cognitive}={}){
  const values=[social,emotion,cognitive].filter(boolean);
  return result(values.filter(Boolean).length/3,values.length,3);
 }
 function dayScore(inputs={}){
  const pillars={sleep:sleepScore(inputs.sleep),nutrition:nutritionScore(inputs.nutrition),mobility:mobilityScore(inputs.mobility),mental:mentalScore(inputs.mental)};
  return {pillars,total:Object.values(pillars).reduce((a,p)=>a+p.points,0)};
 }
 // Les jours sont fournis dans l'ordre chronologique d'une seule semaine,
 // y compris les jours passés sans saisie ; aucune date future n'est fournie.
 function weekScore(days){
  const pillars=Object.fromEntries(KEYS.map(k=>[k,0]));
  let debt=0;
  for(const d of days){
   for(const k of KEYS)pillars[k]+=d.pillars[k].points;
   debt=Math.max(0,debt-d.pillars.sleep.balance);
  }
  return {pillars,total:Object.values(pillars).reduce((a,p)=>a+p,0),possible:days.length*100,sleepDebt:Math.round(debt*10)/10};
 }
 const openP1=tasks=>tasks.filter(t=>t?.star===true&&!t.done).length;
 return {KEYS,SESSION_TYPES,dayScore,weekScore,nutritionProgress,useImportedSleep,openP1};
});
