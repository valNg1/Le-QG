(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.CorosLogic=factory();})(typeof self!=='undefined'?self:this,function(){
 'use strict';
 const datePattern=/^\d{4}-\d{2}-\d{2}$/;
 const validDate=d=>typeof d==='string'&&datePattern.test(d)&&!isNaN(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
 const int=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
 function minutes(s){
  const m=/^(?:(\d{1,2})\s*h(?:\s*(\d{1,2})\s*min)?|(\d{1,4})\s*min)$/.exec(s.trim());
  if(!m)return null;
  const n=m[3]!==undefined?Number(m[3]):Number(m[1])*60+Number(m[2]||0);
  return int(n,0,1440)&&(m[2]===undefined||Number(m[2])<60)?n:null;
 }
 function clean(value,date){
  if(!validDate(date)||value?.date!==date||value.source!=='coros'||!int(value.night,1,1440))return null;
  const next={date,source:'coros',night:value.night};
  if(int(value.target,1,1440))next.target=value.target;
  for(const key of ['corosScore','deepRatio','lightRatio','remRatio'])if(int(value[key],0,100))next[key]=value[key];
  const ratios=['deepRatio','lightRatio','remRatio'];
  if(ratios.every(k=>k in next)&&ratios.reduce((sum,k)=>sum+next[k],0)>102)for(const k of ratios)delete next[k];
  for(const key of ['awake','nap'])if(int(value[key],0,1440)&&value.night+value[key]<=1440)next[key]=value[key];
  const time=/^\d{4}-\d{2}-\d{2} (?:[01]\d|2[0-3]):[0-5]\d$/;
  if(time.test(value.startLocal||'')&&time.test(value.endLocal||'')&&validDate(value.startLocal.slice(0,10))&&validDate(value.endLocal.slice(0,10))&&value.endLocal.slice(0,10)===date&&value.endLocal>value.startLocal){
   const elapsed=(Date.parse(value.endLocal.replace(' ','T')+'Z')-Date.parse(value.startLocal.replace(' ','T')+'Z'))/60000;
   if(elapsed>0&&elapsed<=1440){next.startLocal=value.startLocal;next.endLocal=value.endLocal;}
  }
  return next;
 }
 function parseOverview(text,date){
  if(typeof text!=='string'||text.length>100000||!validDate(date))return null;
  const lines=text.split(/\r?\n/).map(x=>x.trim());
  const i=lines.indexOf(date);if(i<0||lines.lastIndexOf(date)!==i)return null;
  const fields={};for(const line of lines.slice(i+1)){if(datePattern.test(line))break;const m=/^([^:]+):\s*(.*)$/.exec(line);if(m){if(Object.hasOwn(fields,m[1]))return null;fields[m[1]]=m[2];}}
  const val=k=>fields[k]||'';
  const n=minutes(val('Main Sleep (asleep)'));
  if(!n)return null;
  const out={date,source:'coros',night:n};
  const score=/^\d{1,3}$/.test(val('Sleep Score'))?Number(val('Sleep Score')):null;
  if(int(score,0,100))out.corosScore=score;
  for(const [key,label] of [['deepRatio','Deep Sleep Ratio'],['lightRatio','Light Sleep Ratio'],['remRatio','REM Ratio']]){
   const m=/^(\d{1,3})%$/.exec(val(label));if(m&&int(Number(m[1]),0,100))out[key]=Number(m[1]);
  }
  for(const [key,label] of [['awake','Awake Time'],['nap','Naps Total']]){const n=minutes(val(label));if(n!==null)out[key]=n;}
  const win=/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\s*[-–—]\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})$/.exec(val('Main Sleep Window'));
  if(win){out.startLocal=win[1];out.endLocal=win[2];}
  return clean(out,date);
 }
 const preferred=(coros,other)=>coros||other||null;
 return {parseOverview,validDate,clean,preferred};
});
