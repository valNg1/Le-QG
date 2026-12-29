/* Le Général — journal alimentaire descriptif, sans prescription. */
(function(root,factory){
 if(typeof module==='object'&&module.exports)module.exports=factory(require('./performance-logic'));
 else root.NutritionLogic=factory(root.PerformanceLogic);
})(typeof self!=='undefined'?self:this,function(P){
 'use strict';
 const FIELDS={protein:['Protéines','g',10000],carbs:['Glucides','g',10000],fat:['Lipides','g',10000],fiber:['Fibres','g',10000],water:['Eau bue','mL',100000],alcohol:['Alcool','g',1000],volumeMl:['Volume des boissons','mL',100000]};
 const TYPES=['Petit déjeuner','Déjeuner','Dîner','Collation','Boisson','Autre'];
 const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
 const prefix=kind=>'performance-'+kind+'-';
 function idFor(kind,date,id){P.dayId(date);if(!idPattern.test(id))throw Error('Identifiant invalide.');return prefix(kind)+date+'-'+id;}
 const mealId=(d,i)=>idFor('meal',d,i), photoId=(d,i)=>idFor('photo',d,i);
 function parseId(value,kind){
  if(typeof value!=='string'||!value.startsWith(prefix(kind)))return null;
  const s=value.slice(prefix(kind).length),date=s.slice(0,10),id=s.slice(11);
  try{return idFor(kind,date,id)===value?{date,id}:null;}catch(_){return null;}
 }
 function num(v,max,label){if(v==null||v==='')return null;if(!(['number','string'].includes(typeof v))||!String(v).trim())throw Error(label+' : nombre invalide.');
  const n=Number(v);if(!Number.isFinite(n)||n<0||n>max)throw Error(label+' : quantité invalide.');return Math.round(n*10)/10;}
 function defaultMealName(type){return type==='Collation'?'En-cas':type==='Autre'?'Repas':type;}
 function photoDetail(state,a,keys){
  if(state==='uncertain'&&['portion_needed','not_recognized'].includes(a.detail))return {detail:a.detail};
  if(state==='ready'&&keys.length&&a.detail==='standard_portion'){
   const volume=a.portionMl??a.estimate?.volumeMl;
   if(Number.isFinite(a.portionGrams)&&a.portionGrams>=1&&a.portionGrams<=2000)return {detail:a.detail,portionGrams:Math.round(a.portionGrams*10)/10};
   if(Number.isFinite(volume)&&volume>0&&volume<=10000)return {detail:a.detail,portionMl:Math.round(volume*10)/10};
  }
  return {};
 }
 function parseMeal(date,id,input={}){
  mealId(date,id);
  const type=input.type||'Autre';if(!TYPES.includes(type))throw Error('Type de repas invalide.');
  const title=typeof input.name==='string'?input.name.trim():'';
  if(title.length>160)throw Error('Le nom du repas est limité à 160 caractères.');
  const name=title||defaultMealName(type);
  const source=input.source||'unknown';if(!['label','estimate','unknown'].includes(source))throw Error('Source invalide.');
  const notes=input.notes??'';if(typeof notes!=='string'||notes.length>500)throw Error('Note trop longue.');
  const clean={date,id,name,type,source,notes:notes.trim(),...Object.fromEntries(Object.entries(FIELDS).filter(([k])=>!['alcohol','volumeMl'].includes(k)||Object.hasOwn(input,k)).map(([k,[label,_,max]])=>[k,num(input[k],max,label)])),hasPhoto:input.hasPhoto===true};
  if(clean.hasPhoto&&typeof input.photoRevision==='string'&&idPattern.test(input.photoRevision)){
   clean.photoRevision=input.photoRevision;
   const a=input.analysis;
   if(a?.revision===clean.photoRevision&&['queued','ready','failed','uncertain','limited','cancelled'].includes(a.state)){
    const keys=ESTIMATE_KEYS.filter(k=>Array.isArray(a.keys)&&a.keys.includes(k)&&typeof clean[k]==='number');
    clean.analysis={revision:a.revision,state:a.state,keys,...photoDetail(a.state,a,keys)};
   }
  }
  return clean;
 }
 function readMeal(date,id,row){if(!row||row.date!==date||row.id!==id)return null;try{return parseMeal(date,id,row);}catch(_){return null;}}
 function totals(rows){
  return Object.fromEntries(Object.keys(FIELDS).map(k=>{
   const known=rows.filter(r=>typeof r[k]==='number'&&Number.isFinite(r[k]));
   return [k,{total:known.length?Math.round(known.reduce((a,r)=>a+r[k],0)*10)/10:null,count:known.length,estimated:known.filter(r=>r.source==='estimate'||r.analysis?.keys.includes(k)).length}];
  }));
 }

 const CHART_KEYS=['protein','carbs','fat','fiber'];
 const ENERGY_KEYS=[...CHART_KEYS,'alcohol'];
 const ESTIMATE_KEYS=[...ENERGY_KEYS,'volumeMl'];
 const kcalPerGram={protein:4,carbs:4,fat:9,fiber:2,alcohol:7};
 const ENERGY_OBJECTIVES={stability:'Maintenir mon poids',loss:'Perdre du poids',gain:'Prendre du poids',performance:'Soutenir mon entraînement'};
 function energySummary(rows){
  const values=totals(rows);
  const energyKeys=rows.some(r=>Object.hasOwn(r,'alcohol')||r.type==='Boisson')?ENERGY_KEYS:CHART_KEYS;
  const known=energyKeys.filter(k=>values[k].total!==null);
  const raw=Object.fromEntries(energyKeys.map(k=>[k,values[k].total===null?null:values[k].total*kcalPerGram[k]]));
  return {total:known.length?Math.round(known.reduce((sum,k)=>sum+raw[k],0)):null,
   byNutrient:Object.fromEntries(energyKeys.map(k=>[k,raw[k]===null?null:Math.round(raw[k])])),
   partial:rows.length>0&&(CHART_KEYS.some(k=>values[k].count!==rows.length)||rows.some(r=>(Object.hasOwn(r,'alcohol')||r.type==='Boisson'||r.volumeMl>0)&&!Number.isFinite(r.alcohol))),meals:rows.length};
 }
 function parseEnergyGoal(input={}){
  const objective=input.objective??'';
  if(objective!==''&&!Object.hasOwn(ENERGY_OBJECTIVES,objective))throw Error('Objectif non reconnu.');
  const weight=num(input.weight,500,'Poids de forme');
  const kcal=(value,label)=>{
   if(value==null||value==='')return null;
   const n=num(value,50000,label);
   if(!Number.isInteger(n)||n<=0)throw Error(label+' : indique un nombre entier positif.');
   return n;
  };
  const min=kcal(input.min,'Bas de la zone'),max=kcal(input.max,'Haut de la zone');
  if(weight!==null&&weight<=0)throw Error('Le poids de forme doit être supérieur à zéro.');
  if((min===null)!==(max===null)||min!==null&&min>max)throw Error('Renseigne les deux bornes, du minimum au maximum.');
  const goal={objective,weight,min,max};
  if(input.age!==undefined&&input.age!==null&&input.age!==''){
   if(!['number','string'].includes(typeof input.age)||!String(input.age).trim())throw Error('Âge invalide.');
   const age=Number(input.age);
   if(!Number.isInteger(age)||age<1||age>120)throw Error('Âge : indique un nombre entier d’années (1 à 120).');
   goal.age=age;
  }
  return goal;
 }
 function energyZone(summary,goal){
  if(summary.total===null||summary.partial||goal.min===null||goal.max===null)return null;
  return summary.total<goal.min?'below':summary.total>goal.max?'above':'within';
 }
 const COLORS={protein:'#6199df',carbs:'#e6ae4b',fat:'#ab85df',fiber:'#59b88b'};
 const WORKSHOP={protein:110,carbs:292,fat:58,fiber:30};
 function parseReference(input={}){
  const mode=input.mode??'none';
  if(!['none','workshop','custom'].includes(mode))throw Error('Mode de comparaison invalide.');
  if(mode!=='custom')return {mode};
  const result={mode};
  for(const k of CHART_KEYS){const value=num(input[k],FIELDS[k][2],FIELDS[k][0]);if(value==null||value<=0)throw Error('Renseigne un repère positif pour chaque apport.');result[k]=value;}
  return result;
 }
 // Proposition, jamais enregistrée automatiquement. L'atelier documente les
 // bornes de comparaison pour les sportifs adultes, pas une prescription ni
 // des coefficients pour les objectifs de poids, mineurs ou seniors.
 function suggestReference(profile={},reference={}){
  try{
   if(parseReference(reference).mode!=='none')return null;
   const {objective,weight,age}=parseEnergyGoal(profile);
   if(objective!=='performance'||!Number.isInteger(age)||age<18||age>=65||weight===null||weight<30||weight>200)return null;
   return parseReference({mode:'custom',protein:Math.round(weight*1.5),carbs:Math.round(weight*4),fat:Math.round(weight*.8),fiber:30});
  }catch(_){return null;}
 }
 function chartModel(t,reference={mode:'none'}){
  const pref=parseReference(reference),ref=pref.mode==='workshop'?WORKSHOP:pref.mode==='custom'?pref:null;
  const bars=CHART_KEYS.map(k=>{
   const stat=t[k],value=stat.total===null?null:ref?Math.round(stat.total/ref[k]*100):stat.total;
   return {key:k,label:FIELDS[k][0],color:COLORS[k],total:stat.total,count:stat.count,estimated:stat.estimated,reference:ref?ref[k]:null,value};
  });
  const peak=Math.max(0,...bars.map(b=>b.value??0));
  const baseline=ref?100:10;
  // 4–6 graduations lisibles, valeurs réelles toujours visibles et non plafonnées.
  const extent=Math.max(baseline,peak*1.12);
  const raw=extent/5,mag=10**Math.floor(Math.log10(raw));
  const step=[1,2,2.5,5,10].map(n=>n*mag).find(v=>v>=raw)||10*mag;
  const max=Math.ceil(extent/step)*step;
  const ticks=Array.from({length:Math.round(max/step)+1},(_,i)=>Math.round(i*step*100)/100);
  return {bars,unit:ref?'%':'g',target:ref?100:null,max,ticks};
 }
 const estimateMax={protein:250,carbs:400,fat:250,fiber:100,alcohol:250,volumeMl:10000};
 function textSuggestion(draft,estimate){
  return Object.fromEntries(ESTIMATE_KEYS.filter(k=>{
   const v=estimate?.[k];
   return (draft[k]==null||draft[k]==='')&&typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=estimateMax[k];
  }).map(k=>[k,Math.round(estimate[k]*10)/10]));
 }
 function applyPhotoAnalysis(row,revision,result){
  if(!row?.hasPhoto||row.photoRevision!==revision||row.analysis?.state!=='queued'||row.analysis.revision!==revision||result?.revision!==revision)return null;
  if(!['ready','uncertain','failed','limited','cancelled'].includes(result.state))return null;
  const next={...row},keys=[];
  if(result.state==='ready')for(const k of ESTIMATE_KEYS){
   const v=result.estimate?.[k];
   if(next[k]==null&&typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=estimateMax[k]){next[k]=Math.round(v*10)/10;keys.push(k);}
  }
  const state=result.state==='ready'&&!keys.length?'uncertain':result.state;
  next.analysis={revision,state,keys,...photoDetail(result.state,result,keys)};
  return next;
 }
 function parsePhoto(data){if(typeof data!=='string'||data.length>350000||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(data))throw Error('Photo JPEG invalide ou trop volumineuse.');return data;}
 return {FIELDS,TYPES,CHART_KEYS,ENERGY_KEYS,ESTIMATE_KEYS,parseReference,suggestReference,chartModel,textSuggestion,prefix,mealId,photoId,parseId,parseMeal,readMeal,totals,parsePhoto,applyPhotoAnalysis,defaultMealName,energySummary,parseEnergyGoal,energyZone,ENERGY_OBJECTIVES};
});
