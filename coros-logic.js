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
 // Treat local civil labels as a coordinate system, never as UTC instants.
 const stampPattern='\\d{4}-\\d{2}-\\d{2}[ T](?:[01]\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d)?';
 const stampRe=new RegExp('^'+stampPattern+'$');
 const timelineStages=new Set(['light','deep','rem','awake','sleeping','unknown']);
 function civilSeconds(s){
  if(typeof s!=='string'||!stampRe.test(s)||!validDate(s.slice(0,10)))return null;
  return Date.parse(s.replace(' ','T')+'Z')/1000;
 }
 function cleanTimeline(timeline,start,end){
  const first=civilSeconds(start),last=civilSeconds(end);
  if(first===null||last===null||last<=first||last-first>86400||!Array.isArray(timeline)||!timeline.length||timeline.length>1440)return null;
  let previous=0;
  const out=[];
  for(const row of timeline){
   if(!row||!timelineStages.has(row.stage)||!int(row.startOffsetSeconds,previous,last-first)||!int(row.endOffsetSeconds,row.startOffsetSeconds+1,last-first))return null;
   out.push({stage:row.stage,startOffsetSeconds:row.startOffsetSeconds,endOffsetSeconds:row.endOffsetSeconds});previous=row.endOffsetSeconds;
  }
  return out;
 }
 function stageName(value){
  if(typeof value!=='string')return null;
  const s=value.trim().toLowerCase();
  if(timelineStages.has(s))return s;
  if(['off','active','unclear'].includes(s))return 'unknown';
  const names={'light sleep':'light','deep sleep':'deep','rem sleep':'rem','awake time':'awake'};
  return Object.hasOwn(names,s)?names[s]:null;
 }
 function textStageRows(text){
  if(typeof text!=='string'||text.length>100000)return null;
  const rows=[];
  const pair=new RegExp('('+stampPattern+')\\s*(?:\\||[-–—]|→)\\s*('+stampPattern+')','i');
  const anyStamp=new RegExp(stampPattern);
  const duration=/^(?:(?:\d{1,2}\s*h\s*)?(?:\d{1,4}\s*(?:min|m|s|sec))|\d{1,2}\s*h|\d{1,2}:\d{2}(?::\d{2})?)$/i;
  let napSection=false;
  for(const line of text.split(/\r?\n/)){
   const title=line.trim().replace(/^#{1,6}\s+/,'').replace(/:$/,'').replace(/\*\*/g,'');
   if(/^naps?$/i.test(title)){napSection=true;continue;}
   if(/^main sleep$/i.test(title)||datePattern.test(title)){napSection=false;continue;}
   if(napSection)continue;
   // Only an explicitly timestamped interval can yield a stage. No guessing
   // which civil date a time-only row belongs to, nor interpreting a chart.
   if(!anyStamp.test(line))continue;
   if(/\bmanual\b/i.test(line))continue;
   const m=pair.exec(line);if(!m)return null;
   const rest=(line.slice(0,m.index)+'|'+line.slice(m.index+m[0].length)).split('|').map(v=>v.trim()).filter(Boolean);
   const names=rest.map(stageName).filter(Boolean);
   if(names.length!==1||rest.some(v=>!stageName(v)&&!duration.test(v)))return null;
   rows.push({startTime:m[1],endTime:m[2],stage:names[0]});
  }
  return rows;
 }
 function parseStages(value,record){
  const first=civilSeconds(record?.startLocal),last=civilSeconds(record?.endLocal);
  if(first===null||last===null||last<=first||last-first>86400)return null;
  const rows=typeof value==='string'?textStageRows(value):value?.stages;
  if(!Array.isArray(rows)||!rows.length||rows.length>1440)return null;
  const out=[];
  for(const row of rows){
   if(!row||typeof row!=='object')return null;
   if(row.manual===true||row.isManual===true||row.sessionType==='nap'||row.type==='nap')continue;
   const start=civilSeconds(row.startTime),end=civilSeconds(row.endTime);
   if(start===null||end===null||end<=start)return null;
   // This query also includes naps; ignore intervals entirely outside the
   // main sleep window and reject, rather than clip, contradictory spans.
   if(end<=first||start>=last)continue;
   const stage=stageName(row.stage);
   if(!stage||start<first||end>last)return null;
   out.push({stage,startOffsetSeconds:start-first,endOffsetSeconds:end-first});
  }
  return cleanTimeline(out.sort((a,b)=>a.startOffsetSeconds-b.startOffsetSeconds),record.startLocal,record.endLocal);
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
   if(elapsed>0&&elapsed<=1440){next.startLocal=value.startLocal;next.endLocal=value.endLocal;const timeline=cleanTimeline(value.timeline,next.startLocal,next.endLocal);if(timeline)next.timeline=timeline;}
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
 const failures=new Map(Object.entries({
  reconnect_required:'Connexion COROS expirée. Déconnecte puis reconnecte ton compte.',
  invalid_state:'Autorisation expirée. Recommence la connexion.',
  rate_limited:'Patiente quelques instants avant de réessayer.',
  busy:'Une synchronisation COROS est déjà en cours.',
  already_connected:'COROS est déjà connecté. Synchronise ta nuit.',
  authentication_required:'Session du Général expirée. Reconnecte-toi au Général, puis recommence COROS.',
  network:'Service COROS du Général injoignable. Vérifie ton réseau, puis réessaie.',
  timeout:'Délai dépassé : COROS n’a pas répondu à temps. Réessaie dans quelques minutes.'
 }));
 const steps=new Map(Object.entries({
  status:'Échec COROS à la vérification de la connexion.',
  begin:'Échec COROS à l’ouverture de la page de connexion.',
  finish:'Échec COROS après ton autorisation : la connexion n’a pas pu être finalisée.',
  sync:'Compte COROS connecté, mais échec à la lecture de la nuit.',
  disconnect:'Échec COROS à la déconnexion.'
 }));
 function errorMessage(e){
  if(failures.has(e?.message))return failures.get(e.message);
  if(e?.code==='permission-denied')return 'Enregistrement COROS refusé par la base du Général.';
  return (steps.get(e?.step)||'COROS indisponible.')+' Tes autres sources restent intactes.';
 }
 const emptyReason=(text,date)=>typeof text==='string'&&text.includes(date)?'unknown_format':'no_night';
 const emptyMessage=reason=>(({unknown_format:'COROS a répondu pour aujourd’hui, mais dans un format que Le Général ne sait pas lire.',
  no_night:'COROS ne renvoie aucune nuit pour aujourd’hui. Synchronise ta montre dans l’appli COROS, puis réessaie.'})[reason]||'Aucune nuit COROS exploitable pour aujourd’hui.')+' Les données existantes sont conservées.';
 const AUTO_SYNC_DELAY=15*60000;
 const shouldAutoSync=({now,lastAttempt,hidden,enabled,busy,hasNight}={})=>enabled===true&&!hidden&&!busy&&!hasNight&&now-lastAttempt>=AUTO_SYNC_DELAY;
 return {AUTO_SYNC_DELAY,shouldAutoSync,parseOverview,parseStages,validDate,clean,preferred,errorMessage,emptyReason,emptyMessage};
});
