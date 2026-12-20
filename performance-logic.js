/* Performance durable : données facultatives, aucune cible de santé imposée. */
(function(root,factory){
  if(typeof module==='object'&&module.exports) module.exports=factory(require('./health-logic.js'));
  else root.PerformanceLogic=factory(root.HealthLogic);
})(typeof self!=='undefined'?self:this,function(H){
  'use strict';
  const PREFIX='performance-day-';
  const AXES=['sleep','nutrition','activity'];
  const STATES=['done','partial','no'];
  function realDate(d){
    if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d))return false;
    const [y,m,n]=d.split('-').map(Number), dt=new Date(Date.UTC(y,m-1,n));
    return dt.getUTCFullYear()===y&&dt.getUTCMonth()===m-1&&dt.getUTCDate()===n;
  }
  function num(v,max,integer,label,min=0){
    if(v===null||v===undefined||v==='')return null;
    if(typeof v!=='number'&&typeof v!=='string'||String(v).trim()==='')throw Error(label+' : nombre attendu.');
    const n=Number(v);
    if(!Number.isFinite(n)||n<min||n>max||integer&&!Number.isInteger(n))throw Error(label+' : valeur invalide.');
    return n;
  }
  function status(v){
    if(v===null||v===undefined||v==='')return null;
    if(!STATES.includes(v))throw Error('État de l’habitude invalide.');
    return v;
  }
  function str(v,max,label){
    if(v===null||v===undefined||v==='')return '';
    if(typeof v!=='string'||v.trim().length>max)throw Error(label+' : texte trop long ou invalide.');
    return v.trim();
  }
  function parseDay(date,input={}){
    if(!realDate(date))throw Error('Date invalide.');
    return {date,sleepHours:num(input.sleepHours,24,false,'Durée du sommeil'),sleepQuality:num(input.sleepQuality,5,true,'Ressenti du sommeil',1),sleepHabit:status(input.sleepHabit),nutritionHabit:status(input.nutritionHabit),nutritionNote:str(input.nutritionNote,500,'Note nutrition'),activityMinutes:num(input.activityMinutes,1440,true,'Durée d’activité'),manualSteps:num(input.manualSteps,200000,true,'Pas'),activityHabit:status(input.activityHabit)};
  }
  function hasEntry(row){
    return !!row&&Object.keys(row).some(k=>k!=='date'&&row[k]!==null&&row[k]!==undefined&&row[k]!=='');
  }
  function readDay(date,row){
    if(!row||row.date!==date)return null;
    try{return parseDay(date,row)}catch(_){return null}
  }
  function parseGoals(x={}){
    return Object.fromEntries(AXES.map(k=>[k,str(x[k],160,'Habitude')]));
  }
  function dayId(date){
    if(!realDate(date))throw Error('Date invalide.');
    return PREFIX+date;
  }
  function dateFromId(id){
    if(typeof id!=='string'||!id.startsWith(PREFIX))return null;
    const date=id.slice(PREFIX.length);
    return realDate(date)?date:null;
  }
  function stepsFor(day,row,doc){
    if(row&&Number.isInteger(row.manualSteps)&&row.manualSteps>=0&&row.manualSteps<=200000)return {value:row.manualSteps,source:'Saisie manuelle',mode:'manual'};
    if(H.isValidStepsDoc(day,doc))return {value:doc.steps,source:doc.source,mode:'sync'};
    return {value:null,source:null,mode:'none'};
  }
  function summarize(days,journal={},synced={}){
    const rows=days.map(d=>({d,row:readDay(d,journal[d]),steps:stepsFor(d,readDay(d,journal[d]),synced[d]).value}));
    const sleep=rows.map(x=>x.row?.sleepHours).filter(x=>typeof x==='number');
    const activity=rows.map(x=>x.row?.activityMinutes).filter(x=>typeof x==='number');
    const steps=rows.map(x=>x.steps).filter(x=>typeof x==='number');
    const sum=a=>a.reduce((s,n)=>s+n,0);
    const habits={};
    for(const k of AXES){
      const stats={done:0,partial:0,no:0,recorded:0};
      for(const {row} of rows){const v=row?.[k+'Habit'];if(STATES.includes(v)){stats[v]++;stats.recorded++;}}
      habits[k]=stats;
    }
    return {recordedDays:rows.filter(x=>hasEntry(x.row)).length,sleepAverage:sleep.length?Math.round(sum(sleep)/sleep.length*10)/10:null,sleepDays:sleep.length,activityMinutes:activity.length?sum(activity):null,activityDays:activity.length,stepsTotal:steps.length?sum(steps):null,stepsDays:steps.length,habits};
  }
  return {AXES,PREFIX,parseDay,readDay,hasEntry,parseGoals,dayId,dateFromId,stepsFor,summarize};
});
