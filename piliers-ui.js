/* Le Général : cockpit des habitudes privées. */
(function(root,P,N,U,H){
 'use strict';
 const titles={sleep:'Sommeil',nutrition:'Diet',mobility:'Mobilité',mental:'Mental'};
 const labels={sleep:'Nuit et sieste',nutrition:'Apports du jour',mobility:'Routine et séances',mental:'Social · émotionnel · cognitif'};
 const states={missing:'Non renseigné',partial:'Saisie partielle',recorded:'Déclaré',unconfigured:'Repère à définir'};
 const prefix='piliers-v1-', sleepPrefix='piliers-hc-';
 const fmt=n=>Number(n).toLocaleString('fr-FR',{maximumFractionDigits:1});
 const esc=v=>String(v??'').replace(/[<>&"']/g,k=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[k]));
 function monday(d){const t=new Date(d+'T12:00:00');t.setDate(t.getDate()-(t.getDay()+6)%7);return H.dateKey(t);}
 function dateText(d,options){return new Date(d+'T12:00:00').toLocaleDateString('fr-FR',options);}
 const answer=(value,label,key)=>`<label>${label}<select name="${key}"><option value="">Non renseigné</option><option value="yes"${value===true?' selected':''}>Fait</option><option value="no"${value===false?' selected':''}>Non fait</option></select></label>`;
 const bool=v=>v==='yes'?true:v==='no'?false:null;
 function withReadTimeout(promise){
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Lecture trop longue')),9000);})]).finally(()=>clearTimeout(timer));
 }
 function mount(el,{db,uid,getUid,documentId,now=()=>new Date()}){
  const valid=()=>!closed&&uid===getUid();
  const clock=now(), date=H.dateKey(clock), days=H.lastDays(clock,56), first=days[0], activationDays=monday(date);
  let tab='home',period='day',selected=date,closed=false,view=null,rows={},settings={},loading=true,failed=false,error='',saving=false,dirty=false,request=0,nutritionCount=0,syncTimer=null,unwatch=null,unwatchSleep=null,imports={},sleepUnavailable=false;
  const nutrition=U.createStore(db,documentId,uid,getUid);
  const own=()=>{if(!valid())throw Error('Session terminée');return db.collection('users').doc(uid).collection('data');};
  const dayRef=()=>own().doc(prefix+date);
  const today=()=>rows[date]||{};
  function scoredRow(day){
   const row=rows[day]||{};
   return {...row,sleep:P.useImportedSleep(row.sleep,imports[day],day===date?settings.target:undefined)};
  }
  function sleepSource(){
   const data=imports[selected],manual=rows[selected]?.sleep;
   if(!data)return sleepUnavailable?'Import Santé Connect indisponible. La saisie manuelle reste possible.':'Sur Android, ouvre Le Général Pas et touche « Synchroniser ma nuit ».';
   const minutes=data.night, duration=Math.floor(minutes/60)+' h '+String(minutes%60).padStart(2,'0');
   const note=typeof manual?.night==='number'?' <p>Saisie manuelle prioritaire.</p>':'';
   return '<p>'+duration+' · Santé Connect</p>'+note+'<button type="button" data-lg-sleep-delete>Supprimer l’import</button>';
  }
  function updateSleepView(){
   if(!valid()||loading||failed)return;
   if(tab==='home'){render();return;}
   if(tab!=='sleep')return;
   const node=el.querySelector('[data-lg-sleep-source]'),score=el.querySelector('#lg-detail-score');
   if(node)node.innerHTML=sleepSource();
   const s=P.dayScore(scoredRow(selected)).pillars.sleep;
   if(score)score.textContent=s.points+' / 25 · '+states[s.status];
  }
  function watchSleep(){
   if(unwatchSleep||!valid())return;
   try{
    unwatchSleep=own().orderBy(documentId).startAt(sleepPrefix+first).endAt(sleepPrefix+date).onSnapshot(docs=>{
     if(!valid())return;
     const next={};
     docs.forEach(doc=>{
      const day=doc.id.slice(sleepPrefix.length), value=doc.data();
      if(doc.id.startsWith(sleepPrefix)&&days.includes(day)&&Number.isInteger(value?.night)&&value.night>=1&&value.night<=1440)next[day]={night:value.night,target:value.target};
     });
     if(!sleepUnavailable&&JSON.stringify(next)===JSON.stringify(imports))return;
     imports=next;sleepUnavailable=false;updateSleepView();
    },()=>{if(valid()){sleepUnavailable=true;updateSleepView();}});
   }catch(_){sleepUnavailable=true;}
  }
  async function deleteSleepImport(){
   if(!valid()||saving||loading||failed||!imports[selected])return;
   if(!confirm('Supprimer cette nuit importée ? Les saisies manuelles restent intactes.'))return;
   const day=selected;saving=true;
   const button=el.querySelector('[data-lg-sleep-delete]');
   if(button)button.disabled=true;
   try{
    await own().doc(sleepPrefix+day).delete();
    if(!valid())return;
    delete imports[day];updateSleepView();message('Import supprimé.');
   }catch(_){if(valid()){updateSleepView();message('Suppression impossible. Réessaie.');}}
   finally{saving=false;}
  }
  function calendar(){
   const thisWeek=days.filter(d=>d>=activationDays);
   const totals=P.weekScore(thisWeek.map(d=>P.dayScore(scoredRow(d))));
   const weekly=new Map();
   for(const day of days){
    const week=monday(day);
    if(week<first)continue;
    if(!weekly.has(week))weekly.set(week,[]);
    weekly.get(week).push(P.dayScore(scoredRow(day)));
   }
   return {totals,buckets:period==='day'?days.slice(-7).map(d=>({label:dateText(d,{weekday:'short',day:'numeric'}),p:P.dayScore(scoredRow(d)).pillars,max:25})):
    [...weekly].slice(-6).map(([m,list])=>({label:dateText(m,{day:'numeric',month:'short'}),p:P.weekScore(list).pillars,max:175}))};
  }
  function chart(buckets){
   return `<div class="lg-scale"><span>${period==='day'?25:175} pts</span><span>0</span></div><div class="lg-plot">${buckets.map(b=>`<div class="lg-chart-col"><div class="lg-bars">${P.KEYS.map(k=>{const s=b.p[k],v=typeof s==='number'?s:s.points;return `<span class="lg-bar ${k}" style="--pct:${v/b.max*100}%" aria-hidden="true"></span>`;}).join('')}</div><small>${b.label}</small></div>`).join('')}</div>
   <div class="lg-legend">${P.KEYS.map(k=>`<span class="${k}"><i></i>${titles[k]}</span>`).join('')}</div>
   <details><summary>Valeurs du graphique</summary><ul>${buckets.map(b=>`<li>${b.label} : ${P.KEYS.map(k=>{const s=b.p[k];return titles[k]+' '+(typeof s==='number'?s:s.points+(s.status==='missing'?' (non renseigné)':''));}).join(' · ')}</li>`).join('')}</ul></details>`;
  }
  function quadrant(pillars){
   return `<div class="lg-grid lg-quadrant" role="group" aria-label="Quadrant des quatre piliers">${P.KEYS.map(k=>{
    const item=pillars[k],hasScore=!loading&&!failed&&item.status!=='missing'&&item.status!=='unconfigured';
    const size=Math.round(44+48*Math.sqrt(hasScore?Math.min(25,Math.max(0,item.points))/25:0));
    const status=loading||failed?'—':states[item.status];
    const hint=k==='nutrition'&&nutritionCount?nutritionCount+' saisie'+(nutritionCount>1?'s':'')+' du jour':labels[k];
    return `<button type="button" class="lg-tile ${k}${hasScore?'':' lg-tile-empty'}" data-lg-tab="${k}" style="--bubble-size:${size}px"><strong class="lg-bubble-name">${titles[k]}</strong><span class="lg-bubble-stage"><span class="lg-bubble">${hasScore?`<strong>${item.points}<small>/25</small></strong>`:'<span aria-hidden="true">—</span>'}</span></span><b class="lg-bubble-status">${status}</b><span class="lg-bubble-hint">${hint}</span></button>`;
   }).join('')}</div><p class="lg-quadrant-key">Taille de la bulle = score · Pointillés = score indisponible</p>`;
  }
  function dashboard(){
   const d=P.dayScore(scoredRow(date)),{totals,buckets}=calendar();
   const min=Math.min(...P.KEYS.map(k=>d.pillars[k].points)), low=P.KEYS.filter(k=>d.pillars[k].points===min).map(k=>titles[k]).join(', ');
   return `<header class="lg-title"><p>PERFORMANCE DURABLE</p><h2>Mes quatre piliers</h2><strong>${loading||failed?'—':d.total}<small> / 100 aujourd’hui</small></strong><p>${loading?'Chargement des scores…':failed?'Données indisponibles.':(min<25?'En retrait : '+low:'Tous les piliers au maximum.')}</p></header>
   ${quadrant(d.pillars)}
   <button type="button" class="lg-action" data-lg-tab="nutrition">📷 Saisir ou photographier un repas</button>
   <section class="lg-history"><div class="lg-row"><h3>Évolution</h3><div class="lg-selected"><button type="button" data-lg-period="day" aria-pressed="${period==='day'}">Jour</button><button type="button" data-lg-period="week" aria-pressed="${period==='week'}">Semaine</button></div></div>
   ${loading||failed?'':`<p>Semaine en cours : <strong>${totals.total} / ${totals.possible} pts</strong> aux jours écoulés.</p>
   <p>Sommeil : ${totals.sleepDebt>0?fmt(totals.sleepDebt)+' pts d’écart à récupérer':'pas d’écart de points enregistré'}.</p>${chart(buckets)}`}</section>`;
  }
  function detail(){
   const a=rows[selected]||{}, past=selected!==date, score=P.dayScore(scoredRow(selected)).pillars[tab], m=a.mobility||{}, nowSleep=a.sleep||{}, detailScore=loading||failed?'—':score.points+' / 25 · '+states[score.status];
   const planOptions=[['','Pas de séance prévue'],['endurance','Endurance'],['vo2','Travail VO₂ max'],['force','Renforcement']];
   const form=tab==='sleep'?`<label>Cible personnelle (minutes)<input name="target" type="number" min="1" max="1440" value="${esc(nowSleep.target??(past?null:settings.target))}" required></label><label>Nuit (minutes)<input name="night" type="number" min="0" max="1440" value="${esc(nowSleep.night)}" placeholder="Saisie manuelle"></label><label>Sieste(s) du jour (minutes)<input name="nap" type="number" min="0" max="1440" value="${esc(nowSleep.nap)}"></label><p>La nuit compte le jour du réveil. </p>`:
    tab==='mobility'?`${answer(m.routine,'Routine de mobilité','routine')}<label>Séance prévue<select name="plan">${planOptions.map(([k,t])=>`<option value="${k}"${k===(m.plan||'')?' selected':''}>${t}</option>`).join('')}</select></label>${answer(m.done,'Séance effectuée','done')}<p>Une séance non prévue ne retire pas de points.</p><p>Cette semaine : ${planOptions.slice(1).map(([k,t])=>t+' '+days.filter(d=>d>=activationDays&&rows[d]?.mobility?.plan===k&&rows[d].mobility.done===true).length).join(' · ')}.</p>`:
    tab==='mental'?`${answer(a.mental?.social,'Social · appel, message ou rencontre','social')}${answer(a.mental?.emotion,'Émotionnel · rire, moment agréable ou émotion notée','emotion')}${answer(a.mental?.cognitive,'Cognitif · lecture ou projet','cognitive')}<p>On coche une action, on ne note pas son humeur.</p>`:'';
   return `<section class="lg-detail ${tab}"><h2>${titles[tab]}</h2><div class="lg-date-row"><label>Journée<input type="date" id="lg-date-select" min="${first}" max="${date}" value="${selected}"></label>${past?'<button type="button" data-lg-today>Aujourd’hui</button>':''}</div>
    <p id="lg-detail-score">${detailScore}</p>${tab==='sleep'?'<div data-lg-sleep-source>'+sleepSource()+'</div>':''}${past?'<p>Historique en lecture seule. La saisie se fait sur aujourd’hui.</p>':''}${tab==='nutrition'?'<div id="home-nutrition-root"></div>':`<form><fieldset${loading||saving||failed||past?' disabled':''}>${form}<button class="lg-action" type="submit">Enregistrer</button></fieldset></form>`}</section>`;
  }
  function render(){
   if(!valid())return;
   view?.close();view=null;
   el.innerHTML=`<nav class="lg-tabs" aria-label="Les quatre piliers">${[['home','Accueil'],...P.KEYS.map(k=>[k,titles[k]])].map(([k,label])=>`<button type="button" data-lg-tab="${k}" ${tab===k?'aria-current="page"':''}>${label}</button>`).join('')}</nav><p class="lg-message" role="status">${esc(error)}</p>${tab==='home'?dashboard():detail()}${failed?'<button type="button" data-lg-retry>Réessayer</button>':''}`;
   if(tab==='nutrition'){
    const past=selected!==date;
    const store=past?{...nutrition,getReference:async()=>N.parseReference(rows[selected]?.nutrition?.reference)}:nutrition;
    view=U.mount(el.querySelector('#home-nutrition-root'),{date:selected,store,valid,onBusy:()=>{},compact:true,showJournal:true,readOnly:past,onChange:async()=>refreshNutrition(true)});
   }
  }
  function message(t){
   error=t;
   const node=el.querySelector('.lg-message');
   if(node)node.textContent=t;
  }
  async function refreshNutrition(persist){
   if(!valid())return;
   const current=++request;
   try{
    const [meals,reference]=await withReadTimeout(Promise.all([nutrition.list(date),nutrition.getReference()]));
    if(!valid()||current!==request)return;
    const value={progress:P.nutritionProgress(N.totals(meals),reference),reference};
    const hasInput=meals.some(row=>N.CHART_KEYS.some(k=>typeof row[k]==='number'));
    const previous=today().nutrition;
    const changedCount=nutritionCount!==meals.length;
    nutritionCount=meals.length;
    const shouldKeep=persist||hasInput||previous;
    const changed=shouldKeep&&(!previous||JSON.stringify(previous.progress)!==JSON.stringify(value.progress)||JSON.stringify(N.parseReference(previous.reference))!==JSON.stringify(N.parseReference(reference)));
    if(changed)rows[date]={...today(),nutrition:value};
    const node=el.querySelector('#lg-detail-score');
    if(node&&tab==='nutrition'&&selected===date){const s=P.dayScore(today()).pillars.nutrition;node.textContent=s.points+' / 25 · '+states[s.status];}
    if(tab==='home'&&!loading&&(changed||changedCount))render();
    // La sauvegarde du score dérivé ne doit jamais bloquer la lecture des repas.
    if(changed)void dayRef().set({nutrition:value},{merge:true}).catch(()=>{if(valid()&&current===request)message('Repas disponibles ; synchronisation du score indisponible.');});
   }catch(_){if(valid()&&current===request)message('Impossible de synchroniser le suivi Diet. Tes repas restent dans le journal.');}
  }
  function queueNutritionRefresh(){
   if(!valid()||loading||failed||tab!=='home'||document.hidden)return;
   clearTimeout(syncTimer);
   syncTimer=setTimeout(()=>{if(valid()&&tab==='home'&&!document.hidden)void refreshNutrition(false);},125);
  }
  async function load(){
   try{
    loading=true;failed=false;error='';render();
    const [docs,conf]=await withReadTimeout(Promise.all([
     own().orderBy(documentId).startAt(prefix+first).endAt(prefix+date).get({source:'server'}),
     own().doc(prefix+'settings').get({source:'server'})
    ]));
    if(!valid())return;
    rows={};docs.forEach(d=>{const k=d.id.slice(prefix.length);if(days.includes(k))rows[k]=d.data();});
    settings=conf.exists?conf.data():{};
    watchSleep();
    await refreshNutrition(false);
    if(valid()&&!unwatch)unwatch=nutrition.watch(date,queueNutritionRefresh);
   }catch(_){if(valid()){failed=true;error='Les scores ne sont pas disponibles. Le journal Diet reste accessible depuis son onglet.';}}
   finally{
    loading=false;
    if(valid()&&tab==='nutrition'&&view){
     const score=P.dayScore(rows[selected]).pillars.nutrition;
     const node=el.querySelector('#lg-detail-score');
     if(node)node.textContent=failed?'Score indisponible':score.points+' / 25 · '+states[score.status];
     if(error)message(error);
    }else render();
   }
  }
  const busy=()=>saving||view?.isBusy()===true;
  const hasDraft=()=>dirty||view?.isDirty()===true;
  const canLeave=()=>!busy()&&(!hasDraft()||confirm('Quitter sans enregistrer la saisie ?'));
  function setSelected(value){
   if(!days.includes(value)||value===selected)return false;
   if(!canLeave())return false;
   selected=value;dirty=false;error='';render();return true;
  }
  const inputDay=e=>{if(e.target.id==='lg-date-select'&&!setSelected(e.target.value))e.target.value=selected;};
  const click=e=>{
   const t=e.target.closest('button');
   if(!t||!valid())return;
   if(t.hasAttribute('data-lg-sleep-delete')){void deleteSleepImport();return;}
   if(t.hasAttribute('data-lg-today')){setSelected(date);return;}
   if(t.hasAttribute('data-lg-retry')){load();return;}
   if(t.dataset.lgTab&&t.dataset.lgTab!==tab){
    if(!canLeave())return;
    tab=t.dataset.lgTab;selected=date;error='';dirty=false;render();
    if(tab==='home')queueNutritionRefresh();
    el.querySelector('[aria-current="page"]')?.focus({preventScroll:true});
    el.scrollIntoView({block:'start'});
   }
   if(t.dataset.lgPeriod){period=t.dataset.lgPeriod;render();el.querySelector('[data-lg-period="'+period+'"]')?.focus();}
  };
  const changed=e=>{if(e.target.closest('.lg-detail form'))dirty=true;};
  const submit=async e=>{
   if(!e.target.matches('.lg-detail form'))return;
   e.preventDefault();if(!valid()||selected!==date||failed||loading||saving)return;
   const data=new FormData(e.target),kind=tab;
   const number=k=>data.get(k)===''?null:Number(data.get(k));
   const entry=kind==='sleep'?{target:number('target'),night:number('night'),nap:number('nap')}:
    kind==='mobility'?{routine:bool(data.get('routine')),plan:data.get('plan'),done:data.get('plan')?bool(data.get('done')):null}:
    {social:bool(data.get('social')),emotion:bool(data.get('emotion')),cognitive:bool(data.get('cognitive'))};
   if(kind==='sleep'&&((entry.night??0)+(entry.nap??0)>1440||!entry.target)){message('Vérifie la cible et la durée totale, maximum 24 heures.');return;}
   saving=true;e.target.querySelector('fieldset').disabled=true;message('Enregistrement…');
   let stored=false;
   try{
    if(kind==='sleep'){
     const batch=db.batch();batch.set(dayRef(),{sleep:entry},{merge:true});batch.set(own().doc(prefix+'settings'),{target:entry.target},{merge:true});
     await batch.commit();
    }else await dayRef().set({[kind]:entry},{merge:true});
    if(!valid())return;
    rows[date]={...today(),[kind]:entry};if(kind==='sleep')settings.target=entry.target;
    dirty=false;stored=true;error='Enregistré.';
   }catch(_){if(valid())message('Enregistrement impossible. La saisie reste ici.');}
   finally{saving=false;if(valid()){if(stored)render();else e.target.querySelector('fieldset').disabled=false;}}
  };
  el.addEventListener('click',click);el.addEventListener('input',changed);el.addEventListener('change',inputDay);el.addEventListener('submit',submit);
  document.addEventListener('visibilitychange',queueNutritionRefresh);
  window.addEventListener('pageshow',queueNutritionRefresh);
  window.addEventListener('focus',queueNutritionRefresh);
  load();
  return {date,canLeave,busy,hasDraft,close(){closed=true;clearTimeout(syncTimer);unwatch?.();unwatchSleep?.();view?.close();document.removeEventListener('visibilitychange',queueNutritionRefresh);window.removeEventListener('pageshow',queueNutritionRefresh);window.removeEventListener('focus',queueNutritionRefresh);el.removeEventListener('click',click);el.removeEventListener('input',changed);el.removeEventListener('change',inputDay);el.removeEventListener('submit',submit);el.replaceChildren();}};
 }
 root.PiliersUI={mount};
})(window,window.PiliersLogic,window.NutritionLogic,window.NutritionUI,window.HealthLogic);
