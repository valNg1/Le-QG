/* Le Général — journal alimentaire descriptif, sans prescription. */
(function(root,factory){
 if(typeof module==='object'&&module.exports)module.exports=factory(require('./performance-logic'));
 else root.NutritionLogic=factory(root.PerformanceLogic);
})(typeof self!=='undefined'?self:this,function(P){
 'use strict';
 const FIELDS={protein:['Protéines','g',10000],carbs:['Glucides','g',10000],fat:['Lipides','g',10000],fiber:['Fibres','g',10000],water:['Eau bue','mL',100000]};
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
 function parseMeal(date,id,input={}){
  mealId(date,id);
  const name=typeof input.name==='string'?input.name.trim():'';
  if(!name||name.length>160)throw Error('Indiquez le nom du repas (160 caractères maximum).');
  const type=input.type||'Autre';if(!TYPES.includes(type))throw Error('Type de repas invalide.');
  const source=input.source||'unknown';if(!['label','estimate','unknown'].includes(source))throw Error('Source invalide.');
  const notes=input.notes??'';if(typeof notes!=='string'||notes.length>500)throw Error('Note trop longue.');
  return {date,id,name,type,source,notes:notes.trim(),...Object.fromEntries(Object.entries(FIELDS).map(([k,[label,_,max]])=>[k,num(input[k],max,label)])),hasPhoto:input.hasPhoto===true};
 }
 function readMeal(date,id,row){if(!row||row.date!==date||row.id!==id)return null;try{return parseMeal(date,id,row);}catch(_){return null;}}
 function totals(rows){
  return Object.fromEntries(Object.keys(FIELDS).map(k=>{
   const known=rows.filter(r=>typeof r[k]==='number'&&Number.isFinite(r[k]));
   return [k,{total:known.length?Math.round(known.reduce((a,r)=>a+r[k],0)*10)/10:null,count:known.length,estimated:known.filter(r=>r.source==='estimate').length}];
  }));
 }
 function parsePhoto(data){if(typeof data!=='string'||data.length>350000||!/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(data))throw Error('Photo JPEG invalide ou trop volumineuse.');return data;}
 return {FIELDS,TYPES,prefix,mealId,photoId,parseId,parseMeal,readMeal,totals,parsePhoto};
});
