/* Read Sleep as Android's local export without sending archives or unrelated data anywhere. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.SleepFileImport=factory();})(typeof self!=='undefined'?self:this,function(){
 'use strict';
 const MAX_CSV=12*1024*1024,MAX_ZIP=24*1024*1024,MAX_COLS=20000,MAX_ROWS=30000;
 const invalid=()=>new Error('Format Sleep non reconnu. Choisis sleep-export.zip ou sleep-export.csv.');
 function csvRows(s){
  if(typeof s!=='string'||s.length>MAX_CSV)throw invalid();
  s=s.replace(/^\uFEFF/,'');let rows=[],row=[],field='',quoted=false,finished=false;
  const cell=()=>{row.push(field);field='';finished=false;if(row.length>MAX_COLS)throw invalid();};
  const line=()=>{cell();if(row.some(v=>v!==''))rows.push(row);row=[];if(rows.length>MAX_ROWS)throw invalid();};
  for(let i=0;i<s.length;i++){
   const c=s[i];
   if(quoted){if(c==='"'){if(s[i+1]==='"'){field+='"';i++;}else{quoted=false;finished=true;}}else field+=c;continue;}
   if(c===','){cell();continue;}if(c==='\r'||c==='\n'){if(c==='\r'&&s[i+1]==='\n')i++;line();continue;}
   if(c==='"'&&!field&&!finished){quoted=true;continue;}if(finished||c==='"')throw invalid();field+=c;
  }
  if(quoted)throw invalid();if(field||row.length||finished)line();return rows;
 }
 const localRe=/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?$/;
 function localParts(text){const m=String(text||'').trim().match(localRe);if(!m)return null;const [,d,mo,y,h,mi,se]=m.map(Number);if(y<2000||y>2100||mo<1||mo>12||d<1||d>31||h>23||mi>59||(se||0)>59)return null;const parts=[y,mo,d,h,mi,se||0],dt=new Date(Date.UTC(y,mo-1,d,h,mi,se||0));if(dt.getUTCDate()!==d||dt.getUTCMonth()!==mo-1)return null;return parts;}
 const toUTC=p=>Date.UTC(p[0],p[1]-1,p[2],p[3],p[4],p[5]);
 const dateKey=p=>p.slice(0,3).map((v,i)=>String(v).padStart(i?2:4,'0')).join('-');
 function clock(zone){
  const fixed=String(zone||'').match(/^(?:GMT|UTC)?([+-])(\d{2}):?(\d{2})$/);
  if(fixed){const sign=fixed[1]==='-'?-1:1,hh=Number(fixed[2]),mm=Number(fixed[3]);if(hh>14||mm>59)return null;const offset=sign*(hh*60+mm)*60000;return t=>{const d=new Date(t+offset);return [d.getUTCFullYear(),d.getUTCMonth()+1,d.getUTCDate(),d.getUTCHours(),d.getUTCMinutes(),d.getUTCSeconds()];};}
  if(!zone)return null;
  try{const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});return t=>{const v=Object.fromEntries(fmt.formatToParts(new Date(t)).map(x=>[x.type,Number(x.value)]));return [v.year,v.month,v.day,v.hour,v.minute,v.second];};}catch(_){return null;}
 }
 function resolve(parts,fmt){
  const local=toUTC(parts),out=new Set();
  for(const delta of [-86400000,-21600000,0,21600000,86400000]){
   const anchor=local+delta,offset=toUTC(fmt(anchor))-anchor,t=local-offset;
   if(toUTC(fmt(t))===local)out.add(t);
  }return [...out].sort((a,b)=>a-b);
 }
 const msValue=s=>/^\d{12,13}$/.test(String(s))?Number(s):null;
 function timelineFor(events,start,end){
  const active=new Map(),parts=[],typed=[];
  for(const event of events){const m=String(event).match(/^(DEEP|LIGHT|REM|AWAKE)_(START|END)-(\d{12,13})$/i);if(!m)continue;let t=Number(m[3]);if(t<start-60000||t>end+60000)continue;t=Math.max(start,Math.min(end,t));typed.push({stage:m[1].toLowerCase(),begin:m[2].toUpperCase()==='START',t});}
  typed.sort((a,b)=>a.t-b.t||Number(a.begin)-Number(b.begin));
  for(const e of typed){if(e.begin){if(active.has(e.stage))active.set(e.stage,null);else active.set(e.stage,e.t);}else{const a=active.get(e.stage);active.delete(e.stage);if(Number.isFinite(a)&&e.t>a)parts.push({stage:e.stage,a,b:e.t});}}
  if(parts.length>4096)return [];
  // Sleep exports REM inside broader actigraphy phases (vendor CSV example); explicit REM/awake
  // replace the coarse activity class. Conflicting light/deep alone remain unclassified.
  const times=[...new Set(parts.flatMap(p=>[p.a,p.b]))].sort((a,b)=>a-b),out=[];
  for(let i=1;i<times.length;i++){const a=times[i-1],b=times[i],same=[...new Set(parts.filter(p=>p.a<=a&&p.b>=b).map(p=>p.stage))];const stage=same.includes('awake')?'awake':same.includes('rem')?'rem':same.length===1?same[0]:null;if(!stage)continue;const first=Math.floor((a-start)/1000),last=Math.floor((b-start)/1000);if(last<=first)continue;const prev=out.at(-1);if(prev?.stage===stage&&prev.endOffsetSeconds===first)prev.endOffsetSeconds=last;else out.push({stage,startOffsetSeconds:first,endOffsetSeconds:last});}
  return out.length<=4096?out:[];
 }
 function parseNight(raw,day,now=Date.now()){
  const rows=csvRows(raw);let recognized=false,candidates=[];
  for(let i=0;i<rows.length;i++){
   const header=rows[i];if(header[0]!=='Id'||!['Tz','From','To','Hours'].every(k=>header.includes(k)))continue;recognized=true;
   const val=rows[i+1];if(!val||val[0]==='Id')continue;
   const get=k=>val[header.indexOf(k)],a=localParts(get('From')),b=localParts(get('To')),fmt=clock(get('Tz')),id=msValue(get('Id'));
   if(!a||!b||!fmt||dateKey(b)!==day)continue;
   // Overnight sessions only, according to the source's local calendar.
   if(dateKey(a)===dateKey(b)&&a[3]>=6)continue;
   const startSet=resolve(a,fmt),endSet=resolve(b,fmt);
   const started=id!==null&&startSet.some(t=>Math.abs(id-t)<60000)?id:startSet[0];
   if(!Number.isFinite(started))continue;
   const hoursText=String(get('Hours')||'').trim();if(!/^\d+(?:[.,]\d+)?$/.test(hoursText))continue;
   const night=Math.round(Number(hoursText.replace(',','.'))*60);
   if(!Number.isInteger(night)||night<1||night>1440)continue;
   const ended=endSet.filter(t=>t>started&&t<=now&&t-started<=86400000&&night<=Math.ceil((t-started)/60000)+1).sort((x,y)=>Math.abs((x-started)/60000-night)-Math.abs((y-started)/60000-night))[0];
   if(!Number.isFinite(ended))continue;
   const events=header.flatMap((k,j)=>k==='Event'?[val[j]]:[]);
   const timeline=timelineFor(events,started,ended),out={date:day,source:'sleep-file',night,start:new Date(started).toISOString(),end:new Date(ended).toISOString()};
   if(timeline.length){
    out.timeline=timeline;
    const counts={};for(const seg of timeline)counts[seg.stage]=(counts[seg.stage]||0)+seg.endOffsetSeconds-seg.startOffsetSeconds;
    // We only promote complete phase totals if their sleep coverage agrees with the exported duration.
    const slept=['light','deep','rem'].reduce((sum,k)=>sum+(counts[k]||0),0);
    if(Math.abs(slept-night*60)<=120)for(const k of ['light','deep','rem'])if(counts[k])out[k]=Math.min(night,Math.round(counts[k]/60));
    if(counts.awake&&Math.abs((ended-started)/1000-slept-counts.awake)<=120)out.awake=Math.round(counts.awake/60);
   }
   // The exported DeepSleep aggregate is independent of timeline availability.
   const deepText=String(get('DeepSleep')??'').trim();if(!timeline.some(p=>p.stage==='deep')&&/^\d+(?:[.,]\d+)?$/.test(deepText)){const deep=Number(deepText.replace(',','.'));if(deep>=0&&deep<=1){out.deep=Math.round(deep*night);out.deepRatio=Math.round(deep*100);}}
   candidates.push(out);
  }
  if(!recognized)throw invalid();if(!candidates.length)throw Error('Le fichier ne contient pas de nuit terminée pour cette date. Vérifie que la sauvegarde est à jour.');
  return candidates.sort((x,y)=>y.night-x.night||y.end.localeCompare(x.end))[0];
 }
 function crc32(bytes){let crc=0xffffffff;for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
 async function unpackZip(bytes){
  const fail=()=>Error('Fichier ZIP invalide ou non pris en charge.');
  const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),u16=p=>d.getUint16(p,true),u32=p=>d.getUint32(p,true);let e=-1;
  for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--)if(u32(p)===0x06054b50&&p+22+u16(p+20)===bytes.length){e=p;break;}
  if(e<0||u16(e+4)||u16(e+6)||u16(e+8)!==u16(e+10))throw fail();const count=u16(e+10),central=u32(e+16),size=u32(e+12);if(count>1000||central+size>e)throw fail();
  let hit=null,candidates=[],p=central;
  for(let i=0;i<count;i++){if(p+46>central+size||u32(p)!==0x02014b50)throw fail();const nameLen=u16(p+28),extra=u16(p+30),comment=u16(p+32),next=p+46+nameLen+extra+comment;if(next>central+size)throw fail();
   const name=new TextDecoder().decode(bytes.subarray(p+46,p+46+nameLen));
   // Android and ZIP creators can normalize case, path separators and copy suffixes.
   const basename=name.split(/[\\/]/).at(-1).normalize('NFKC').trim().toLowerCase();
   if(basename.endsWith('.csv')){
    const entry={method:u16(p+10),crc:u32(p+16),compressed:u32(p+20),uncompressed:u32(p+24),offset:u32(p+42),encrypted:Boolean(u16(p+8)&1)};
    if(basename==='sleep-export.csv'){if(hit)throw fail();hit=entry;}
    else candidates.push(entry);
   }p=next;
  }
  // Prefer the canonical entry. Otherwise identify a uniquely recognizable Sleep CSV
  // from its documented header, not its filename. Peek only at a bounded prefix of
  // other CSVs; never upload or persist their contents, and never guess between exports.
  const packedFor=entry=>{
   if(entry.encrypted||entry.uncompressed>MAX_CSV||entry.compressed>MAX_ZIP||entry.offset+30>central||u32(entry.offset)!==0x04034b50)throw fail();
   const start=entry.offset+30+u16(entry.offset+26)+u16(entry.offset+28);if(start+entry.compressed>central)throw fail();
   return bytes.subarray(start,start+entry.compressed);
  };
  async function prefixFor(entry){
   const packed=packedFor(entry);if(entry.method===0)return packed.subarray(0,512);
   if(entry.method!==8||typeof DecompressionStream==='undefined')throw fail();
   const reader=new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
   const prefix=new Uint8Array(512);let total=0;
   try{while(total<prefix.length){const {done,value}=await reader.read();if(done)break;const n=Math.min(value.length,prefix.length-total);prefix.set(value.subarray(0,n),total);total+=n;}}
   catch(_){throw fail();}finally{await reader.cancel().catch(()=>{});}
   return prefix.subarray(0,total);
  }
  if(!hit){
   if(!candidates.length)throw Error('Le ZIP ne contient aucun fichier CSV. Choisis la sauvegarde Sleep complète.');
   if(candidates.length>32)throw Error('Le ZIP contient trop de CSV pour identifier un export Sleep sans ambiguïté.');
   const fields=['Id','Tz','From','To','Sched','Hours','Rating','Comment','Framerate','Snore','Noise','Cycles','DeepSleep','LenAdjust','Geo'];
   const signature=new RegExp('^'+fields.map(k=>'(?:'+k+'|"'+k+'")').join(',')+'(?:,|\\r?\\n|$)');
   for(const entry of candidates){
    const prefix=await prefixFor(entry);
    if(!signature.test(new TextDecoder().decode(prefix).replace(/^\uFEFF/,'')))continue;
    if(hit)throw Error('Le ZIP contient plusieurs exports Sleep ; impossible de choisir une sauvegarde sans ambiguïté.');
    hit=entry;
   }
   if(!hit)throw Error('Aucun CSV au format Sleep reconnu dans le ZIP ('+candidates.length+' fichier(s) CSV).');
  }
  const packed=packedFor(hit);let out;
  if(hit.method===0)out=packed;else if(hit.method===8&&typeof DecompressionStream!=='undefined'){
   const reader=new Blob([packed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();let parts=[],total=0;
   try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>MAX_CSV||total>hit.uncompressed)throw fail();parts.push(value);}}catch(e){await reader.cancel().catch(()=>{});throw fail();}
   out=new Uint8Array(total);let at=0;for(const part of parts){out.set(part,at);at+=part.length;}
  }else throw fail();
  if(out.length!==hit.uncompressed||crc32(out)!==hit.crc)throw fail();return out;
 }
 async function readFile(file,day,now=Date.now()){
  if(!file||file.size<1||file.size>MAX_ZIP)throw Error('Fichier absent ou trop volumineux (24 Mo max).');
  let bytes=new Uint8Array(await file.arrayBuffer());if(bytes[0]===80&&bytes[1]===75)bytes=await unpackZip(bytes);
  if(bytes.length>MAX_CSV)throw Error('Fichier CSV trop volumineux (12 Mo max).');
  return parseNight(new TextDecoder('utf-8',{fatal:true}).decode(bytes),day,now);
 }
 return {parseNight,readFile};
});
