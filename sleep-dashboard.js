/* Source-neutral sleep quality: measurements only, independent of the /25 scoring. */
(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.SleepDashboard=factory();})(typeof self!=='undefined'?self:this,function(){
 'use strict';
 const stages=[['awake','Éveils'],['rem','Sommeil paradoxal (REM)'],['light','Sommeil léger (N1/N2)'],['deep','Sommeil profond (N3)']];
 const stageNames={...Object.fromEntries(stages),sleeping:'Sommeil non détaillé',unknown:'Phase inconnue'};
 const allowed=new Set(Object.keys(stageNames));
 const int=(v,min=0,max=1440)=>Number.isInteger(v)&&v>=min&&v<=max;
 const text=v=>String(v??'').replace(/[<>&"']/g,k=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[k]));
 const fmt=new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1});
 const dur=m=>Number.isFinite(m)?Math.floor(m/60)+' h '+String(Math.floor(m%60)).padStart(2,'0'):'—';
 const pct=n=>Number.isFinite(n)?fmt.format(n)+' %':'—';
 function anchors(r){
  if(r?.source==='coros'){
   if(!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(r.startLocal||'')||!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(r.endLocal||''))return null;
   const a=Date.parse(r.startLocal.replace(' ','T')+'Z'),b=Date.parse(r.endLocal.replace(' ','T')+'Z');
   if(b>a&&b-a<=86400000)return {seconds:(b-a)/1000,start:r.startLocal.slice(-5),end:r.endLocal.slice(-5)};
  }else if(typeof r?.start==='string'&&typeof r?.end==='string'){
   const a=Date.parse(r.start),b=Date.parse(r.end);
   const time=v=>new Date(v).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'});
   if(b>a&&b-a<=86400000)return {seconds:(b-a)/1000,start:time(a),end:time(b)};
  }
  return null;
 }
 function cleanTimeline(value,seconds){
  if(!Array.isArray(value)||!value.length||value.length>4096||!Number.isFinite(seconds)||seconds<=0)return null;
  let previous=0;const out=[];
  for(const entry of value){
   const {stage,startOffsetSeconds:a,endOffsetSeconds:b}=entry||{};
   if(!allowed.has(stage)||!int(a,0,Math.floor(seconds))||!int(b,0,Math.floor(seconds))||b<=a||a<previous)return null;
   out.push({stage,startOffsetSeconds:a,endOffsetSeconds:b});previous=b;
  }
  return out;
 }
 function cleanImport(value,kind){
  if(!value||value.deleted===true||!int(value.night,1,1440))return null;
  if(kind==='apple'&&value.source!=='apple-health'||kind==='file'&&value.source!=='sleep-file')return null;
  const source=kind==='file'?'sleep-file':kind==='apple'?'apple-health':value.source==='google-sleep'?'google-sleep':'health-connect',out={night:value.night,source};
  if(int(value.target,1,1440))out.target=value.target;
  const a=anchors(value);if(a){out.start=value.start;out.end=value.end;}
  if(source==='google-sleep')return out;
  if(source==='health-connect'&&value.origin==='sleep-as-android')out.origin=value.origin;
  const timed=cleanTimeline(value.timeline,a?.seconds);if(timed)out.timeline=timed;
  for(const key of ['awake','light','deep','rem'])if(int(value[key])&&(key==='awake'||value[key]<=value.night))out[key]=value[key];
  if(source==='sleep-file'&&int(value.deepRatio,0,100))out.deepRatio=value.deepRatio;
  if(int(value.inBed,1,1440)&&value.inBed>=value.night)out.inBed=value.inBed;
  return out;
 }
 function phases(r){
  const valid=r?.source!=='google-sleep'&&r;
  const timeline=valid&&cleanTimeline(r.timeline,anchors(r)?.seconds);
  return stages.map(([key,label])=>{
   const recorded=timeline&&timeline.filter(t=>t.stage===key),sum=recorded?.length?Math.floor(recorded.reduce((n,t)=>n+t.endOffsetSeconds-t.startOffsetSeconds,0)/60):null;
   const minutes=!valid?null:int(r[key])?r[key]:sum;
   const denominator=key==='awake'?anchors(r)?.seconds/60:r?.night;
   const rawRatio=valid&&(r.source==='coros'||r.source==='sleep-file')&&key!=='awake'&&int(r[key+'Ratio'],0,100)?r[key+'Ratio']:null;
   const ratio=rawRatio!==null?rawRatio:minutes!==null&&denominator>0&&minutes<=denominator?100*minutes/denominator:null;
   const complete=timeline&&timeline[0].startOffsetSeconds===0&&timeline.at(-1).endOffsetSeconds===anchors(r)?.seconds&&timeline.every((v,i)=>v.stage!=='unknown'&&v.stage!=='sleeping'&&(!i||v.startOffsetSeconds===timeline[i-1].endOffsetSeconds));
   return {key,label,minutes,ratio,partial:minutes!==null&&!int(r?.[key])&&!complete};
  });
 }
 function efficiency(r){
  if(!r||r.source==='google-sleep'||!int(r.night,1,1440))return null;
  if(int(r.inBed,1,1440)&&r.inBed>=r.night)return 100*r.night/r.inBed;
  const elapsed=anchors(r)?.seconds/60;
  return int(r.awake)&&elapsed&&r.night<=elapsed&&Math.abs(elapsed-r.night-r.awake)<=2?100*r.night/elapsed:null;
 }
 const sourceName=r=>r?.source==='sleep-file'?'Sleep as Android · Fichier':r?.source==='coros'?'COROS':r?.source==='apple-health'?'Apple Santé':r?.source==='google-sleep'?'Google Sleep (estimation)':r?.origin==='sleep-as-android'?'Sleep as Android · Santé Connect':'Santé Connect';
 const scoringImport=(coros,android,apple)=>coros||android||apple||null;
 function hypnogram(r){
  const a=anchors(r),timeline=cleanTimeline(r?.timeline,a?.seconds);
  if(!timeline||r.source==='google-sleep')return '<p class="sleep-empty">Chronologie non disponible pour cette source. Aucun cycle reconstitué.</p>';
  const labels=[['awake','Éveillé'],['rem','REM'],['light','Léger'],['deep','Profond'],['sleeping','Non détaillé']];
  const segments=timeline.map(t=>{
   const lane=t.stage==='unknown'?'sleeping':t.stage;
   const start=dur(t.startOffsetSeconds/60),end=dur(t.endOffsetSeconds/60);
   return '<span class="sleep-segment '+lane+'" data-stage="'+t.stage+'" style="--left:'+100*t.startOffsetSeconds/a.seconds+'%;--width:'+100*(t.endOffsetSeconds-t.startOffsetSeconds)/a.seconds+'%" title="'+text(stageNames[t.stage]+' · +'+start+' à +'+end)+'"></span>';
  });
  return '<div class="sleep-hypno"><div class="sleep-hypno-labels">'+labels.map(x=>'<span>'+x[1]+'</span>').join('')+'</div><div class="sleep-hypno-plot" role="img" aria-label="Hypnogramme : segments de sommeil mesurés, espaces vides non renseignés">'+segments.join('')+'</div></div><div class="sleep-axis"><span>'+text(a.start)+'</span><span>'+text(a.end)+'</span></div><p class="sleep-note">Espaces vides : aucune phase disponible.</p><details class="sleep-segment-list"><summary>Détail des intervalles</summary><ul>'+timeline.map(t=>'<li>'+text(stageNames[t.stage])+' · +'+dur(t.startOffsetSeconds/60)+' → +'+dur(t.endOffsetSeconds/60)+'</li>').join('')+'</ul></details>';
 }
 function phaseTrend(history,key,label){
  const values=history.map(x=>{const p=phases(x.record).find(p=>p.key===key);return p?.partial?null:p?.ratio;});
  if(!values.some(v=>Number.isFinite(v)))return '';
  return '<div class="sleep-phase-trend-label">'+label+' <small>0–100 %</small></div><div class="sleep-history-duration sleep-mini-trend '+key+'" role="group" aria-label="'+label+' par nuit">'+values.map((v,i)=>'<div class="sleep-history-col" title="'+text(history[i].day+' : '+pct(v))+'"><span class="sleep-history-bar '+(Number.isFinite(v)?'':'missing')+'" style="--height:'+(Number.isFinite(v)?v:0)+'%"></span></div>').join('')+'</div>';
 }
 const stackNames={awake:'Réveil',rem:'REM',light:'N1-N2',deep:'N3',sleeping:'Non détaillé'};
 // Minutes par phase d'une nuit. Le reste non fourni par la source reste « Non détaillé ».
 function nightSegments(r,night){
  if(!int(night,1,1440))return [];
  const f=r?phases(r):[],get=k=>{const p=f.find(x=>x.key===k);return !p?0:p.minutes!==null?p.minutes:k!=='awake'&&p.ratio!==null?Math.round(p.ratio*night/100):0;};
  const parts=['deep','light','rem'].map(key=>({key,minutes:get(key)})).filter(x=>x.minutes>0),sum=parts.reduce((n,x)=>n+x.minutes,0),rest=night-sum;
  const slept=rest<-5?[{key:'sleeping',minutes:night}]:rest>5||!parts.length?[...parts,{key:'sleeping',minutes:rest}]:parts;
  const awake=get('awake');return awake>0?[...slept,{key:'awake',minutes:awake}]:slept;
 }
 function renderHistory(history,period,historySource){
  const stacks=history.map(x=>nightSegments(x.record,x.night)),max=Math.max(480,...stacks.map(l=>l.reduce((n,x)=>n+x.minutes,0)));
  return '<section class="sleep-quality-history"><div class="sleep-quality-header"><h3>Évolution</h3><div class="sleep-period">'+[7,30].map(n=>'<button type="button" data-lg-sleep-period="'+n+'" aria-pressed="'+(period===n)+'">'+n+' j</button>').join('')+'</div></div><p class="sleep-note">'+(historySource?text(sourceName(historySource)):'Source principale de chaque nuit')+'</p><div class="sleep-history-duration" role="group" aria-label="Durée des nuits">'+history.map((x,i)=>'<div class="sleep-history-col" title="'+text([x.day+' : '+dur(x.night),...stacks[i].map(g=>stackNames[g.key]+' '+dur(g.minutes))].join(' · '))+'">'+(stacks[i].length?'<span class="sleep-stack">'+stacks[i].slice().reverse().map(g=>'<i class="sleep-stack-segment '+g.key+'" style="--height:'+100*g.minutes/max+'%"></i>').join('')+'</span>':'<span class="sleep-history-bar missing" style="--height:0%"></span>')+'</div>').join('')+'</div><div class="sleep-axis"><span>'+text(history[0]?history[0].day.slice(8)+'/'+history[0].day.slice(5,7):'')+'</span><span>'+text(history.at(-1)?history.at(-1).day.slice(8)+'/'+history.at(-1).day.slice(5,7):'')+'</span></div><ul class="sleep-legend" aria-label="Couleurs des phases">'+['awake','rem','light','deep','sleeping'].map(k=>'<li><i class="'+k+'" aria-hidden="true"></i>'+stackNames[k]+'</li>').join('')+'</ul>'+phaseTrend(history,'rem','REM')+phaseTrend(history,'deep','Sommeil profond')+'<details class="sleep-history-data"><summary>Détail par nuit · durée et phases</summary><div class="sleep-history-scroll"><table><thead><tr><th>Date</th><th>Durée</th><th>Léger</th><th>Profond</th><th>REM</th></tr></thead><tbody>'+history.slice().reverse().map(x=>{const f=phases(x.record);return '<tr><th>'+text(x.day.slice(8)+'/'+x.day.slice(5,7))+'</th><td>'+dur(x.night)+'</td>'+['light','deep','rem'].map(key=>'<td>'+((f.find(p=>p.key===key).partial&&f.find(p=>p.key===key).ratio!==null?'≥ ':'')+pct(f.find(p=>p.key===key).ratio))+'</td>').join('')+'</tr>';}).join('')+'</tbody></table></div><p class="sleep-note">— = donnée non disponible. Les estimations dépendent de la source.</p></details></section>';
 }
 function render({record:r,manual={},regularity={},history=[],period=7,selected,sources=[],scoreSource,historySource,unavailable=false}){
  const a=anchors(r),f=phases(r);
  const duration=r?r.night:int(manual.night)?manual.night:null;
  const source=r?sourceName(r):duration!==null?'Saisie manuelle':'Aucune source';
  const reg=regularity.measured>0?regularity.met+' / '+regularity.measured+' nuits à la cible':'—';
  const sourceSelector=sources.length>1?'<label class="sleep-source-select">Source de cette nuit<select data-lg-quality-source>'+sources.map(s=>'<option value="'+s.source+'"'+(s.source===r?.source?' selected':'')+'>'+sourceName(s)+'</option>').join('')+'</select></label>':'';
  const extraScore=r?.source==='coros'&&int(r.corosScore,0,100)?'<p class="sleep-note">Score COROS : '+r.corosScore+' / 100 · indépendant du Général.</p>':'';
  const naps=r?.source==='coros'&&int(r.nap)?'<p class="sleep-note">Siestes COROS : '+dur(r.nap)+(int(manual.nap)?' · saisie manuelle prioritaire':'')+'</p>':'';
  const note=int(manual.night)?'<p class="sleep-note">Saisie manuelle prioritaire pour le score du Général.</p>':scoreSource&&r&&scoreSource.source!==r.source?'<p class="sleep-note">Score du Général fondé sur '+sourceName(scoreSource)+'. La source sélectionnée est affichée à titre informatif.</p>':'';
  return '<div class="sleep-quality"><section class="sleep-night"><div class="sleep-quality-header"><h3>Ma nuit</h3><span class="sleep-source-badge">'+text(source)+'</span></div>'+sourceSelector+
   (duration===null?'<p class="sleep-empty">'+(unavailable?'Import actuellement indisponible.':'Aucune nuit renseignée pour cette date.')+'</p>':'<div class="sleep-duration">'+dur(duration)+'</div><p class="sleep-note">'+(a?(r.source==='google-sleep'?'Horaires estimés':'Horaires enregistrés')+' : '+text(a.start)+' → '+text(a.end):'Horaires non disponibles.')+'</p>')+
   '<div class="sleep-quality-kpis"><div><small>Régularité · 7 j</small><strong>'+text(reg)+'</strong></div><div><small>Efficacité estimée</small><strong>'+pct(efficiency(r))+'</strong></div></div>'+extraScore+naps+note+
   '</section><section class="sleep-phases"><h3>Phases de sommeil</h3>'+(f.every(p=>p.minutes===null&&p.ratio===null)?'<p class="sleep-empty">Phases non disponibles.</p>':'')+
   '<div class="sleep-phase-grid">'+f.map(p=>'<div class="sleep-phase-card '+p.key+'"><small>'+p.label+'</small><strong>'+(p.partial&&p.ratio!==null?'≥ ':'')+pct(p.ratio)+'</strong><span>'+(p.partial?'≥ ':'')+dur(p.minutes)+'</span></div>').join('')+'</div><p class="sleep-note">Pourcentages de sommeil hors éveils ; éveils sur la plage mesurée. ≥ = durée minimale observée. N1/N2 regroupés si la source ne les distingue pas.</p><h3>Hypnogramme</h3>'+hypnogram(r)+'</section>'+renderHistory(history,period,historySource)+'<p class="sleep-note">Les phases sont des estimations de la source, pas un diagnostic médical.</p></div>';
 }
 return {anchors,cleanTimeline,cleanImport,sourceName,scoringImport,phases,efficiency,nightSegments,render};
});
