/* Barème descriptif de Le Général : pur, sans données personnelles ni objectif imposé. */
(function(root,factory){
 if(typeof module==='object'&&module.exports)module.exports=factory(require('./nutrition-logic'));
 else root.PiliersLogic=factory(root.NutritionLogic);
})(typeof self!=='undefined'?self:this,function(N){
 'use strict';
 const KEYS=['sleep','nutrition','mobility','mental'];
 const SESSION_TYPES=['endurance','vo2','force','yoga'];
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
  const earned=12.5*(Number(routine===true)+Number(planned&&done===true));
  const status=count===0?'missing':count<(planned?2:1)?'partial':'recorded';
  return {points:status==='recorded'?earned:null,status};
 }
 // Les points intermédiaires sont visibles dans Activité, mais ne complètent pas le score global.
 function mobilityKpi(input={}){
  const final=mobilityScore(input);
  const completedRoutine=input.routine===true&&SESSION_TYPES.includes(input.plan);
  if(final.status==='partial'&&completedRoutine)return {points:12.5,provisional:true};
  return {points:final.points,provisional:false};
 }
 const mentalKeys=(input={})=>input.version===2?['social','emotion','cognitive','meditation']:['social','emotion','cognitive'];
 const mentalAnswers=(input={})=>mentalKeys(input).map(key=>input[key]).filter(boolean);
 const mentalPoints=(input,earned)=>input?.version===2?earned*6.25:points(earned/3);
 function mentalScore(input){
  const values=mentalAnswers(input),expected=mentalKeys(input).length;
  return {points:values.length===expected?mentalPoints(input,values.filter(Boolean).length):null,status:values.length===0?'missing':values.length<expected?'partial':'recorded'};
 }
 function mentalKpi(input){
  const final=mentalScore(input),earned=mentalAnswers(input).filter(Boolean).length;
  if(final.status==='partial'&&earned>0)return {points:mentalPoints(input,earned),provisional:true};
  return {points:final.points,provisional:false};
 }
 const mealParts=[['Petit déjeuner',.25],['Déjeuner',.35],['Dîner',.30],['Collation',.10]];
 const round=v=>Math.round((v+Number.EPSILON)*100)/100;
 const sum=v=>v.reduce((a,b)=>a+b,0);
 const valueOrNull=v=>known(v)?v:null;
 const relative=(total,target)=>target>0&&known(total)?total/target:null;
 const bandStatus=(r,key)=>r===null?'unknown':r<.8?'below':r>1.2&&key!=='fiber'?'above':'aligned';
 function nutritionMealPlan(meals=[],reference,{dailyExcess=false,energyGoal=null}={}){
  const blocks=new Map(mealParts.map(([type])=>[type,[]]));
  for(const meal of meals)blocks.get(meal.type)?.push(meal);
  const slots=mealParts.map(([type,part])=>{
   const bars=N.chartModel(N.totals(blocks.get(type)),reference).bars;
   const values=bars.map(({key,label,total,reference:daily})=>{
    const target=daily===null?null:daily*part;
    return {key,label,total:valueOrNull(total),target:target===null?null:round(target),status:bandStatus(relative(total,target),key)};
   });
   const measures=values.filter(x=>x.target>0&&x.total!==null);
   const credit=measures.map(x=>{
    const ratio=relative(x.total,x.target);
    return x.status==='below'?ratio/.8:x.status==='above'?1.2/ratio:1;
   });
   return {type,part,values,points:credit.length?round(sum(credit)*6.25/4):null};
  });
  const trends=N.CHART_KEYS.map((key,i)=>{
   const values=slots.map(x=>x.values[i]).filter(x=>x.target>0&&x.total!==null);
   const total=values.length?round(sum(values.map(x=>x.total))):null;
   const target=values.length?round(sum(values.map(x=>x.target))):null;
   return {key,label:N.FIELDS[key][0],total,target,status:bandStatus(relative(total,target),key)};
  });
  const personal=dailyExcess&&N.parseReference(reference).mode==='custom';
  const dailyExcesses=[];
  if(personal){
   const ref=N.parseReference(reference),totals=N.totals(meals);
   const credit=v=>v.target>0&&v.total!==null?(v.status==='below'?relative(v.total,v.target)/.8:v.status==='above'?1.2/relative(v.total,v.target):1)*6.25/4:0;
   const factors=Object.fromEntries(N.CHART_KEYS.map((key,i)=>{
    const total=totals[key].total,target=ref[key];
    if(key==='fiber'||total===null||total<=target)return [key,1];
    const earned=sum(slots.map(slot=>credit(slot.values[i])));
    const limit=6.25*target/total,adjusted=Math.min(earned,limit);
    dailyExcesses.push({key,label:N.FIELDS[key][0],total,target,penalty:round(earned-adjusted)});
    trends[i]={key,label:N.FIELDS[key][0],total,target,status:'above'};
    return [key,earned>0?adjusted/earned:1];
   }));
   if(Object.values(factors).some(f=>f<1)){
    // Arrondi cumulatif : la somme affichée des repas reste égale au score.
    let cumulative=0,displayed=0;
    for(const slot of slots){
     if(slot.points===null)continue;
     cumulative+=sum(slot.values.map(v=>credit(v)*factors[v.key]));
     const next=round(cumulative);slot.points=round(next-displayed);displayed=next;
    }
   }
  }
  // Same progressive ceiling as the macro excess rule, applied once to the
  // pillar, not a separate deduction for alcohol. Only a configured upper bound
  // and a known excess qualify. The historical snapshot is never recalculated.
  let energyExcess;
  const energy=N.energySummary(meals);
  if(dailyExcess&&energyGoal?.max>0&&energy.total>energyGoal.max){
   const earned=sum(slots.map(x=>x.points??0)),limit=25*energyGoal.max/energy.total;
   const adjusted=Math.min(earned,limit);
   energyExcess={total:energy.total,target:energyGoal.max,penalty:round(earned-adjusted)};
   if(earned>0&&adjusted<earned){
    let cumulative=0,displayed=0;
    for(const slot of slots){
     if(slot.points===null)continue;
     cumulative+=slot.points*adjusted/earned;
     const next=round(cumulative);slot.points=round(next-displayed);displayed=next;
    }
   }
  }
  const scores=slots.map(x=>x.points).filter(known);
  return {version:personal?2:1,logged:slots.filter(x=>x.values.some(v=>v.total!==null)).length,score:scores.length?round(sum(scores)):null,slots,trends,...(personal?{dailyExcesses}:{}),...(energyExcess?{energyExcess}:{})};
 }
 function cockpitScore(input={}){
  const final=dayScore(input).pillars, plan=input.nutrition?.mealPlan, m=input.mobility||{};
  const planned=SESSION_TYPES.includes(m.plan);
  const tracking={
   sleep:Number(final.sleep.hasNight),
   nutrition:cap((plan?.logged??0)/4),
   mobility:(Number(boolean(m.routine))+Number(planned&&boolean(m.done)))/(planned?2:1),
   mental:mentalAnswers(input.mental).length/mentalKeys(input.mental).length,
  };
  const earnedMobility=mobilityKpi(m);
  const sessionOnly=planned&&m.done===true&&!boolean(m.routine);
  const pillars={...final,
   nutrition:plan?{...final.nutrition,points:valueOrNull(plan.score),status:plan.score===null?(final.nutrition.status==='unconfigured'?'unconfigured':plan.logged?'partial':'missing'):plan.slots?.some(slot=>slot.points===null||slot.values.some(v=>v.total===null))?'partial':'recorded'}:final.nutrition,
   mobility:{...final.mobility,...earnedMobility,...(sessionOnly?{points:12.5,provisional:true}:{})},
   mental:{...final.mental,...mentalKpi(input.mental)},
  };
  const scores=KEYS.map(k=>pillars[k].points).filter(known);
  const total=scores.length?round(sum(scores)):null;
  return {total,coverage:Math.round(sum(Object.values(tracking))*25),tracking,pillars};
 }
 function weekCockpit(days){
  const measured=days.filter(d=>d.total!==null);
  const total=measured.length?round(sum(measured.map(d=>d.total))):null;
  const values=KEYS.map(k=>[k,days.map(d=>d.pillars[k].points).filter(known)]);
  return {total,possible:measured.length*100,average:measured.length?round(total/measured.length):null,
   coverage:days.length?Math.round(sum(days.map(d=>d.coverage))/days.length):0,
   pillars:Object.fromEntries(values.map(([k,v])=>[k,v.length?round(sum(v)):null])),
   pillarCounts:Object.fromEntries(values.map(([k,v])=>[k,v.length]))};
 }
 function historySegments(score,weekly=false,days=1){
  const measured=weekly?score.possible/100:1;
  return KEYS.map(key=>{
   const pillar=score.pillars[key];
   const value=weekly?measured>0&&known(pillar)?pillar/measured:null:pillar.points;
   const partial=value!==null&&(weekly?score.pillarCounts[key]<days:pillar.provisional===true||pillar.status==='partial');
   return {key,value,partial};
  });
 }
 function remainingActions(input={}){
  const sleep=sleepScore(input.sleep),m=input.mobility||{},mental=input.mental||{}, out=[];
  const add=(id,tab,focus,label,hint)=>out.push({id,tab,focus,label,hint});
  if(!sleep.hasNight)add('sleep','sleep','sleep-source','Renseigner ma nuit','Importe ta nuit via l’appli Android ou saisis-la à la main.');
  else if(sleep.status==='unconfigured')add('sleep-target','sleep','target','Définir ma cible de repos','Ta nuit est enregistrée. Ajoute ta cible pour la comparer.');
  if(m.routine!==true)add('routine','mobility','routine',boolean(m.routine)?'Faire mon éveil du corps':'Prévoir mon éveil du corps','Quelques minutes d’éveil du corps suffisent pour commencer.');
  const sessions={endurance:'Endurance',vo2:'VO₂ max',force:'Renforcement',yoga:'Assouplissement / Yoga'};
  if(!SESSION_TYPES.includes(m.plan))add('session-plan','mobility','plan','Noter un entraînement','Sélectionne et enregistre l’entraînement que tu as réalisé.');
  else if(m.done!==true)add('session','mobility','plan','Entraînement à confirmer : '+sessions[m.plan],'Sélectionne et enregistre ton entraînement une fois terminé.');
  const mentalActions=[
   ['social','Mental · activité sociale','Un petit geste simple peut faire la différence : envoie un message à un proche.'],
   ['emotion','Mental · activité émotionnelle','Note une émotion ou un moment qui t’a fait rire.'],
   ['cognitive','Mental · activité cognitive','Lis quelques pages ou avance sur un projet.'],
  ];
  if(mental.version===2)mentalActions.push(['meditation','Mental · méditation','Prends quelques minutes pour méditer, puis note ta pratique.']);
  for(const [key,label,hint] of mentalActions)if(mental[key]!==true)add('mental-'+key,'mental',key,label,hint);
  return out;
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
  if(!p.sleep.hasNight)return {id:'sleep-import',tab:'sleep',label:'Importer ma nuit',hint:'Application Android, ou saisie manuelle.',focus:'sleep-source'};
  if(p.sleep.status==='unconfigured')return {id:'sleep-target',tab:'sleep',label:'Définir ma cible de repos',hint:'Ta nuit est enregistrée. Ajoute ta cible pour la comparer.',focus:'target'};
  if(p.nutrition.points===null)return {id:'nutrition',tab:'nutrition',label:p.nutrition.status==='unconfigured'?'Choisir mon repère nutrition':'Compléter mes apports',hint:p.nutrition.status==='unconfigured'?'Compare tes apports au repère de ton choix.':'Renseigne ton dernier repas ou ses apports connus.',focus:p.nutrition.status==='unconfigured'?'reference':null};
  if(p.mobility.points===null)return {id:'mobility',tab:'mobility',label:'Noter mon activité',hint:'Indique si tu as fait ton éveil du corps ou ton entraînement.',focus:'routine'};
  if(p.mental.points===null){
   const mental=inputs.mental||{};
   const prompts=[['social','Note un appel, un message ou une rencontre.'],['emotion','As-tu pris un moment pour rire ou noter une émotion ?'],['cognitive','Lecture ou projet : note l’action que tu as faite.']];
   if(mental.version===2)prompts.push(['meditation','Note ton moment de méditation.']);
   const [focus,hint]=prompts.find(([key])=>!boolean(mental[key]))||prompts[0];
   return {id:'mental',tab:'mental',label:'Compléter mon suivi mental',hint,focus};
  }
  // Nutrition is cumulative over the day, not a quality rating or a deficit to make up.
  const low=['sleep','mobility','mental'].reduce((a,k)=>p[k].points<p[a].points?k:a,'sleep');
  if(p[low].points===25)return {id:'history',label:'Voir ma régularité',hint:'Tes quatre piliers sont renseignés aujourd’hui.'};
  if(low==='sleep')return {id:'sleep-review',tab:'sleep',label:'Voir mon écart de repos',hint:'Retrouve ta nuit et ta sieste dans le même suivi.',focus:'sleep-source'};
  if(low==='mobility')return {id:'mobility-practice',tab:'mobility',label:'Retrouver mon éveil du corps',hint:'Note les activités que tu as réalisées.',focus:'routine'};
  if(inputs.mental?.version===2&&inputs.mental.meditation===false)return {id:'mental-practice',tab:'mental',label:'Choisir une action pour moi',hint:'Prends un moment pour méditer.',focus:'meditation'};
  const prompt=inputs.mental?.social===false?'Un message ou un appel à un proche compte.':inputs.mental?.emotion===false?'Prends un moment pour noter une émotion de la journée.':'Quelques pages de lecture ou un pas sur un projet comptent.';
  return {id:'mental-practice',tab:'mental',label:'Choisir une action pour moi',hint:prompt,focus:'social'};
 }
 const openP1=tasks=>tasks.filter(t=>t?.star===true&&!t.done).length;
 return {KEYS,SESSION_TYPES,mentalKeys,dayScore,weekScore,cockpitScore,weekCockpit,historySegments,nutritionMealPlan,remainingActions,mobilityKpi,mentalKpi,sleepRegularity,nextAction,nutritionProgress,useImportedSleep,openP1};
});
