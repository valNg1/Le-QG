/* Le Général : cockpit des habitudes privées. */
(function(root,P,N,U,H,C,S,F){
 'use strict';
 const titles={sleep:'Sommeil',nutrition:'Nutrition',mobility:'Activité',mental:'Mental'};
 const states={missing:'Non renseigné',partial:'À compléter',recorded:'Déclaré',unconfigured:'Repère à définir'};
 const prefix='piliers-v1-', sleepPrefix='piliers-hc-',corosPrefix='piliers-coros-',corosPrefs='piliers-coros-settings',applePrefix='piliers-apple-',filePrefix='piliers-sleep-file-';
 const numbers=new Intl.NumberFormat('fr-FR',{maximumFractionDigits:1});
 const gramNumbers=new Intl.NumberFormat('fr-FR',{maximumFractionDigits:2});
 const fmt=v=>Number.isFinite(v)?numbers.format(v):'—';
 const grams=v=>Number.isFinite(v)?gramNumbers.format(v):'—';
 const scoreLine=s=>s.points===null?states[s.status]:fmt(s.points)+' / 25 · '+(s.provisional||s.status==='partial'?'Provisoire':states[s.status]);
 const apk='https://github.com/valNg1/Le-QG/releases/download/pas-debug/le-general-android.apk';
 const validMinutes=v=>Number.isInteger(v)&&v>=0&&v<=1440;
 const intent='intent://sleep#Intent;scheme=legeneral;package=org.legeneral.pas;S.browser_fallback_url='+encodeURIComponent(apk)+';end';
 const esc=v=>String(v??'').replace(/[<>&"']/g,k=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[k]));
 function monday(d){const t=new Date(d+'T12:00:00');t.setDate(t.getDate()-(t.getDay()+6)%7);return H.dateKey(t);}
 function dateText(d,options){return new Date(d+'T12:00:00').toLocaleDateString('fr-FR',options);}
 const answer=(value,label,key)=>`<label>${label}<select name="${key}"><option value="">Non renseigné</option><option value="yes"${value===true?' selected':''}>Fait</option><option value="no"${value===false?' selected':''}>Non fait</option></select></label>`;
 const bool=v=>v==='yes'?true:v==='no'?false:null;
 const awakeningTypes=[['morning','Routine matinale simple'],['yoga','Yoga']];
 const knownAwakeningType=v=>awakeningTypes.some(([key])=>key===v);
 function awakeningAnswer(m){
  const legacy=m.routine===true&&!knownAwakeningType(m.routineType);
  const selected=m.routine===true?(legacy?'yes':m.routineType):m.routine===false?'no':'';
  const options=[['','Non renseigné'],...awakeningTypes,...(legacy?[['yes','Fait (type non renseigné)']]:[]),['no','Non fait']];
  return `<label>Éveil du corps<select name="routine">${options.map(([key,label])=>`<option value="${key}"${key===selected?' selected':''}>${label}</option>`).join('')}</select></label>`;
 }
 function awakeningEntry(value){
  const typed=knownAwakeningType(value);
  return {routine:typed?true:bool(value),routineType:typed?value:null};
 }

 const plannedSession={endurance:'d’endurance',vo2:'de VO₂ max',force:'de renforcement',yoga:'d’assouplissement / yoga'};
 const isAnswered=v=>typeof v==='boolean';
 const MENTAL_V2_FROM='2026-12-26';
 const answeredMental=(m={})=>P.mentalKeys(m).filter(key=>isAnswered(m[key])).length;
 const mentalCount=m=>{const n=answeredMental(m);return n+' '+(n===1?'réponse':'réponses')+' sur '+P.mentalKeys(m).length;};
 function progressLabel(kind,score,row){
  if(kind==='mobility'&&score.status==='partial'){
   const m=row.mobility||{};
   if(isAnswered(m.routine))return 'Éveil du corps enregistré : '+(m.routine?'fait':'non fait')+'. Entraînement '+(plannedSession[m.plan]||'prévu')+' à renseigner pour finaliser le score.';
   if(isAnswered(m.done))return 'Entraînement enregistré. Renseigne aussi l’éveil du corps pour calculer le score.';
  }
  if(kind==='mental'&&score.status==='partial'){
   const n=answeredMental(row.mental);
   return mentalCount(row.mental)+(n===1?' enregistrée.':' enregistrées.')+' Les réponses manquantes ne valent pas zéro.';
  }
  if(kind==='sleep'&&score.status==='partial')return 'Sieste enregistrée. Renseigne ou importe ta nuit pour calculer le score.';
  if(kind==='sleep'&&score.status==='unconfigured'&&score.hasNight)return 'Nuit enregistrée. Définis ta cible de repos pour calculer le score.';
  if(kind==='nutrition'&&score.status==='partial')return 'Les apports déjà enregistrés restent visibles. Complète seulement ceux que tu connais.';
  return '';
 }

 function withReadTimeout(promise){
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Lecture trop longue')),9000);})]).finally(()=>clearTimeout(timer));
 }
 function mount(el,{db,uid,getUid,documentId,now=()=>new Date(),mobileNative=null}){
  const valid=()=>!closed&&uid===getUid();
  const clock=now(), date=H.dateKey(clock), days=H.lastDays(clock,56), first=days[0], activationDays=monday(date);
  let fileImports={},unwatchFile=null,fileCandidate=null,fileBusy=false,fileMessage='',fileUnavailable=false;
  let previousScores=null,appleImports={},appleUnavailable=false,unwatchApple=null,qualityPeriod=7,qualitySelection=null,sourcesOpen=false;
  let corosImports={},unwatchCoros=null,corosConnected=false,corosBusy=false,corosMessage='',corosPrepared=false,corosAuto=false,corosAttempt=0,corosTimer=null;
  let nutritionEnergy=N.energySummary([]);
  let tab='home',period='7',metric='global',selected=date,closed=false,view=null,rows={},settings={},loading=true,failed=false,error='',saving=false,dirty=false,request=0,nutritionCount=0,syncTimer=null,unwatch=null,unwatchSleep=null,imports={},sleepUnavailable=false;
  const nutritionApi=el.dataset.nutritionApi;
  const requestNutrition=nutritionApi==='https://le-general-nutrition-api.vercel.app/api/nutrition-analyze'?async input=>{
   const user=window.firebase.auth().currentUser;
   if(!valid()||user?.uid!==uid)throw Error('Session terminée.');
   const controller=new AbortController();
   let timeout;
   const deadline=new Promise((_,reject)=>{timeout=setTimeout(()=>{controller.abort();reject(Error('analysis_timeout'));},45000);});
   const request=async()=>{
    let token;
    try{token=await user.getIdToken();}catch(_){throw Error('authentication_required');}
    if(!valid()||!token)throw Error('authentication_required');
    if(controller.signal.aborted)throw Error('analysis_timeout');
    const r=await fetch(nutritionApi,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(input),redirect:'error',signal:controller.signal});
    if(r.status===429)return {state:'limited',revision:input.revision};
    if(r.status===401||r.status===403)throw Error('authentication_required');
    if(!r.ok)throw Error('analysis_unavailable');
    return r.json();
   };
   try{return await Promise.race([request(),deadline]);}finally{clearTimeout(timeout);}
  }:undefined;
  const nutritionEnabled=!mobileNative&&el.dataset.nutritionAnalysis==='on'&&!!requestNutrition;
  const nutrition=U.createStore(db,documentId,uid,getUid,{analysisEnabled:nutritionEnabled,analyzePhoto:requestNutrition,
   previewPhoto:nutritionEnabled?((jpeg,description)=>requestNutrition({mode:'photo_preview',jpeg,share:true,requestId:crypto.randomUUID(),...(description?{description}:{})})):undefined,
   estimateText:nutritionEnabled?(description=>requestNutrition({mode:'text',description,share:true,requestId:crypto.randomUUID()})):undefined,
   serverTimestamp:()=>window.firebase.firestore.FieldValue.serverTimestamp()});
  const own=()=>{if(!valid())throw Error('Session terminée');return db.collection('users').doc(uid).collection('data');};
  const dayRef=()=>own().doc(prefix+date);
  const today=()=>rows[date]||{};
  const effectiveImport=day=>fileImports[day]||S.scoringImport(corosImports[day],imports[day],appleImports[day]);
  const availableSources=day=>[fileImports[day],corosImports[day],imports[day],appleImports[day]].filter(Boolean);
  const displayImport=day=>availableSources(day).find(x=>x.source===qualitySelection)||effectiveImport(day);
  function scoredRow(day){
   const row=rows[day]||{}, imp=effectiveImport(day), manual=row.sleep||{};
   const sleep=P.useImportedSleep(manual,imp,day===date?settings.target:undefined);
   if(imp?.source==='coros'&&validMinutes(imp.nap)&&!validMinutes(manual.nap))sleep.nap=imp.nap;
   const mental=day>=MENTAL_V2_FROM?{...row.mental,version:2}:row.mental;
   return {...row,sleep,mental};
  }
  async function corosRequest(body){
   const user=window.firebase.auth().currentUser;
   if(!valid()||user?.uid!==uid)throw Error('Session terminée.');
   const token=await user.getIdToken();
   if(!valid())throw Error('Session terminée.');
   const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),55000);
   try{
    const r=await fetch('https://le-general-nutrition-api.vercel.app/api/coros-sleep',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:ctrl.signal});
    if(!r.ok){const e=await r.json().catch(()=>({}));throw Error(e.error||'coros_unavailable');}
    return await r.json();
   }catch(e){
    const error=ctrl.signal.aborted?Error('timeout'):e instanceof TypeError?Error('network'):e;
    throw Object.assign(error,{step:body.action});
   }finally{clearTimeout(timer);}
  }
  const corosError=C.errorMessage;
  function corosControls(){
   if(selected!==date)return '';
   return '<section aria-label="Connexion COROS"><h3>COROS</h3><p>Importe les nuits de ta montre COROS (Android ou iPhone). Seuls le sommeil et les phases sont lus ; tes autres données restent intactes.</p><div class="lg-sleep-actions">'+
    (corosConnected?'<button type="button" data-lg-coros-sync'+(corosBusy?' disabled':'')+'>Synchroniser ma nuit COROS</button> <button type="button" data-lg-coros-disconnect'+(corosBusy?' disabled':'')+'>Déconnecter COROS</button>':
    '<button type="button" data-lg-coros-connect'+(corosBusy?' disabled':'')+'>Connecter mon compte COROS</button>')+
    '</div><p role="status">'+esc(corosMessage||(corosConnected?'Connexion active : Le Général cherche ta nuit à l’ouverture, puis toutes les 15 minutes tant qu’il est affiché.':'Aucune donnée COROS sans ton autorisation.'))+'</p></section>';
  }
  function updateCorosControls(){const node=el.querySelector('[data-lg-coros-controls]');if(valid()&&node)node.innerHTML=corosControls();}
  function watchCoros(){
   if(unwatchCoros||!valid())return;
   try{unwatchCoros=own().orderBy(documentId).startAt(corosPrefix+first).endAt(corosPrefix+date).onSnapshot(docs=>{
    if(!valid())return;const next={};
    docs.forEach(doc=>{const day=doc.id.slice(corosPrefix.length);if(!doc.id.startsWith(corosPrefix)||!days.includes(day))return;const value=C.clean(doc.data(),day);if(value)next[day]=value;});
    if(JSON.stringify(next)===JSON.stringify(corosImports))return;
    corosImports=next;updateSleepView();
   },()=>{});}catch(_){}
  }
  async function syncCoros(manual=false){
   if(!valid()||corosBusy||!corosConnected)return;
   corosAuto=true;corosAttempt=now().getTime();
   corosBusy=true;corosMessage='Synchronisation COROS…';updateCorosControls();
   try{
    const day=date;if(!valid())return;
    const ref=own().doc(corosPrefix+day),pref=own().doc(corosPrefs);
    const prior=await ref.get();if(!valid())return;
    const deleted=prior.exists&&prior.data()?.deleted===true;
    if(deleted&&(!manual||!confirm('Réimporter cette nuit COROS supprimée ?'))){corosMessage='Import supprimé volontairement.';return;}
    const r=await corosRequest({action:'sync',date:day});if(!valid())return;
    const clean=C.clean(r.sleep,day);
    if(!clean){corosMessage=C.emptyMessage(r.reason);return;}
    if(Number.isInteger(settings.target)&&settings.target>0&&settings.target<=1440)clean.target=settings.target;
    const written=await db.runTransaction(async tx=>{
     const [settingsDoc,current]=await Promise.all([tx.get(pref),tx.get(ref)]);
     if(!valid()||settingsDoc.data()?.enabled!==true||current.exists&&current.data()?.deleted===true&&!deleted)return false;
     const old=C.clean(current.data(),day);
     if(old&&old.night===clean.night&&old.startLocal===clean.startLocal&&old.endLocal===clean.endLocal){
      for(const k of ['deepRatio','lightRatio','remRatio','awake','nap','corosScore','target','timeline'])if(clean[k]===undefined&&old[k]!==undefined)clean[k]=old[k];
     }
     tx.set(ref,C.clean(clean,day));return true;
    });
    if(!valid())return;
    if(written){corosImports={...corosImports,[day]:clean};corosMessage='Nuit COROS synchronisée.';updateSleepView();}
   }catch(e){if(e?.message==='reconnect_required')corosAuto=false;if(valid())corosMessage=corosError(e);}
   finally{corosBusy=false;updateCorosControls();}
  }
  async function connectCoros(){
   if(!valid()||corosBusy||corosConnected)return;
   corosBusy=true;corosMessage='Ouverture de COROS…';updateCorosControls();
   try{
    const existing=await corosRequest({action:'status'});if(!valid())return;
    await own().doc(corosPrefs).set({enabled:true});if(!valid())return;
    if(existing.connected){corosConnected=true;corosBusy=false;await syncCoros(true);return;}
    const r=await corosRequest({action:'begin'});if(!valid())return;
    const url=new URL(r.authorizationUrl);
    if(url.origin!=='https://mcpeu.coros.com'||url.pathname!=='/oauth2/authorize')throw Error();
    location.assign(url.href);
   }catch(e){if(valid())corosMessage=corosError(e);}
   finally{corosBusy=false;updateCorosControls();}
  }
  async function disconnectCoros(){
   if(!valid()||corosBusy||!corosConnected||!confirm('Déconnecter COROS ? Les nuits déjà importées restent enregistrées.'))return;
   corosBusy=true;updateCorosControls();
   try{
    corosAuto=false;
    await own().doc(corosPrefs).set({enabled:false});
    if(!valid())return;
    const r=await corosRequest({action:'disconnect'});if(!valid())return;
    corosConnected=false;corosMessage=r.revoked?'COROS déconnecté.':'Connexion locale supprimée ; révocation COROS à vérifier dans ton compte.';
   }catch(e){if(valid())corosMessage=corosError(e);}
   finally{corosBusy=false;updateCorosControls();}
  }
  // The watch often reaches COROS after the page was opened: keep looking for tonight's sleep.
  async function resumeCoros(){
   if(!valid()||loading||failed||date!==H.dateKey(now()))return;
   if(!C.shouldAutoSync({now:now().getTime(),lastAttempt:corosAttempt,hidden:document.hidden,enabled:corosAuto,busy:corosBusy,hasNight:!!corosImports[date]}))return;
   corosAttempt=now().getTime();
   if(!corosConnected){
    corosBusy=true;
    try{
     const status=await corosRequest({action:'status'});if(!valid())return;
     corosConnected=status.connected===true;corosAuto=corosConnected;corosMessage='';
    }catch(e){if(valid())corosMessage=corosError(e);}
    finally{corosBusy=false;updateCorosControls();}
   }
   if(corosConnected)await syncCoros(false);
  }
  const wakeCoros=()=>{if(!mobileNative)void resumeCoros();};
  async function prepareCoros(){
   if(mobileNative||corosPrepared||!valid())return;corosPrepared=true;watchCoros();
   const url=new URL(location.href),state=url.searchParams.get('state'),oauth=/^lgc_[A-Za-z0-9_-]{43}$/.test(state||'');
   try{
    if(oauth){
     const code=url.searchParams.get('code'),denied=url.searchParams.has('error');
     for(const k of ['code','state','error','error_description','iss'])url.searchParams.delete(k);
     history.replaceState(null,'',url.pathname+url.search+url.hash);
     tab='sleep';render();corosBusy=true;updateCorosControls();
     if(denied||!code){corosMessage='Connexion COROS annulée.';return;}
     const result=await corosRequest({action:'finish',state,code});
     if(!valid())return;if(!result.connected)throw Error();
     await own().doc(corosPrefs).set({enabled:true});if(!valid())return;corosConnected=true;
    }else{
     const pref=await own().doc(corosPrefs).get();
     if(!valid()||pref.data()?.enabled!==true)return;
     corosAuto=true;corosAttempt=now().getTime();
     const status=await corosRequest({action:'status'});if(!valid())return;corosConnected=status.connected===true;corosAuto=corosConnected;
    }
   }catch(e){if(valid())corosMessage=corosError(e);}
   finally{corosBusy=false;updateCorosControls();}
   if(corosConnected&&valid())void syncCoros(false);
  }
  function sleepSource(){
   if(qualitySelection&&!availableSources(selected).some(x=>x.source===qualitySelection))qualitySelection=null;
   const data=displayImport(selected),manual=rows[selected]?.sleep||{};
   const regularity=P.sleepRegularity(days.filter(day=>day<=selected).slice(-7).map(day=>P.dayScore(scoredRow(day))));
   const history=days.filter(day=>day<=selected).slice(-qualityPeriod).map(day=>{
    const record=qualitySelection?availableSources(day).find(x=>x.source===qualitySelection):effectiveImport(day);
    const manualNight=rows[day]?.sleep?.night;
    return {day,record,night:record?.night??(!qualitySelection&&validMinutes(manualNight)?manualNight:null)};
   });
   return S.render({record:data,manual,regularity,history,period:qualityPeriod,selected,sources:availableSources(selected),scoreSource:effectiveImport(selected),historySource:qualitySelection?data:null,unavailable:sleepUnavailable||appleUnavailable||fileUnavailable});
  }
  function importActions(){
   const data=displayImport(selected);
   return data?'<button type="button" data-lg-sleep-delete>Supprimer l’import'+(data.source==='sleep-file'?' Sleep':data.source==='coros'?' COROS':data.source==='apple-health'?' Apple Santé':'')+'</button>':'';
  }
  function fileControls(){
   const preview=fileCandidate&&fileCandidate.date===selected?fileCandidate:null;
   const duration=n=>Math.floor(n/60)+' h '+String(n%60).padStart(2,'0');
   const phases=preview?S.phases(preview):[];
   return '<div class="lg-sleep-actions"><button type="button" class="lg-action" data-lg-sleep-file-choose'+(fileBusy||saving||loading||failed?' disabled':'')+'>Importer ma nuit Sleep</button><input type="file" data-lg-sleep-file accept=".zip,.csv,application/zip,text/csv,application/octet-stream" hidden></div>'+
    '<p class="sleep-note">Choisis le fichier sleep-export.zip ou .csv déjà sauvegardé par Sleep sur ton téléphone. Lecture locale du fichier ; seules les données de sommeil confirmées sont enregistrées dans ton compte.</p>'+
    '<p role="status">'+esc(fileMessage)+'</p>'+
    (preview?'<div class="sleep-phases" data-lg-sleep-file-preview><h3>Aperçu de la nuit à importer</h3><p>'+esc(dateText(preview.date,{day:'numeric',month:'long',year:'numeric'}))+' · '+esc(duration(preview.night))+'</p>'+
      '<div class="sleep-phase-grid">'+phases.map(p=>'<div class="sleep-phase-card '+p.key+'"><small>'+p.label+'</small><strong>'+(p.ratio===null?'—':(p.partial?'≥ ':'')+fmt(p.ratio)+' %')+'</strong><span>'+(p.minutes===null?'—':(p.partial?'≥ ':'')+duration(p.minutes))+'</span></div>').join('')+'</div>'+
      (phases.filter(p=>p.minutes!==null).length<4?'<p class="sleep-note">Certaines phases ne sont pas présentes dans le fichier. Elles resteront inconnues.</p>':'')+
      (fileImports[selected]?'<p>La sauvegarde Sleep importée précédemment pour cette date sera remplacée.</p>':'')+
      '<div class="lg-sleep-actions"><button type="button" data-lg-sleep-file-save'+(saving?' disabled':'')+'>Confirmer l’import</button><button type="button" data-lg-sleep-file-cancel'+(saving?' disabled':'')+'>Annuler</button></div></div>':'');
  }
  function updateFileControls(){const node=el.querySelector('[data-lg-file-controls]');if(valid()&&node)node.innerHTML=fileControls();}
  async function receiveSleepFile(file){
   if(!file||!valid()||loading||failed||saving||fileBusy)return;
   const day=selected;fileCandidate=null;fileBusy=true;fileMessage='Lecture du fichier…';updateFileControls();
   try{const item=await F.readFile(file,day,now().getTime());if(!valid()||day!==selected||tab!=='sleep')return;
    const clean=S.cleanImport(item,'file');if(!clean)throw Error('Nuit invalide.');fileCandidate={...clean,date:day};fileMessage='';
   }catch(e){if(valid()&&day===selected)fileMessage=e?.message||'Lecture impossible.';}
   finally{fileBusy=false;if(valid())updateFileControls();}
  }
  async function saveSleepFile(){
   if(!valid()||saving||fileBusy||!fileCandidate||fileCandidate.date!==selected||loading||failed)return;
   const day=selected,item=fileCandidate;saving=true;fileMessage='Enregistrement…';updateFileControls();
   try{await own().doc(filePrefix+day).set(item);if(!valid())return;fileImports[day]=item;fileCandidate=null;qualitySelection='sleep-file';fileMessage='Nuit importée.';updateSleepView();}
   catch(_){if(valid())fileMessage='Enregistrement impossible. Réessaie.';}
   finally{saving=false;if(valid())updateFileControls();}
  }
  function watchFile(){
   if(unwatchFile||!valid())return;
   try{unwatchFile=own().orderBy(documentId).startAt(filePrefix+first).endAt(filePrefix+date).onSnapshot(docs=>{
    if(!valid())return;const next={};docs.forEach(doc=>{const day=doc.id.slice(filePrefix.length),value=doc.data();if(doc.id.startsWith(filePrefix)&&days.includes(day)&&value?.date===day){const item=S.cleanImport(value,'file');if(item)next[day]=item;}});
    if(!fileUnavailable&&JSON.stringify(next)===JSON.stringify(fileImports))return;
    fileImports=next;fileUnavailable=false;updateSleepView();
   },()=>{if(valid()){fileUnavailable=true;updateSleepView();}});}catch(_){fileUnavailable=true;}
  }
  function nativeSleepControls(){
   const state=mobileNative?.state?.()||{status:'disabled',enabled:false};
   const labels={disabled:'Lecture désactivée.',permission_required:'Autorisation de lecture non accordée.',unavailable:'Santé Connect indisponible sur cet appareil.',ready:'Lecture autorisée.',reading:'Lecture de la nuit…',imported:'Nuit de ce matin affichée.',no_night:'Aucune nuit terminée trouvée dans Santé Connect.',no_today:'Aucune nuit pour aujourd’hui dans Santé Connect.',error:'Lecture impossible. Réessaie depuis Le Général.'};
   return '<section><h3>Santé Connect intégrée</h3><p>Le Général lit le sommeil directement, après ton accord, au premier plan. En recette, les mesures réelles sont affichées temporairement, sans envoi ni sauvegarde.</p><div class="lg-sleep-actions">'+
    (state.enabled?'<button type="button" data-lg-native-sync'+(state.status==='reading'?' disabled':'')+'>Actualiser ma nuit</button><button type="button" data-lg-native-disable>Arrêter la lecture</button>':'<button type="button" data-lg-native-enable>Autoriser la lecture du sommeil</button>')+'</div><p role="status">'+esc(labels[state.status]||labels.error)+'</p></section>';
  }
  function updateNativeControls(){const node=el.querySelector('[data-lg-native-controls]');if(valid()&&node)node.innerHTML=nativeSleepControls();}
  function sourceControls(){
   if(mobileNative)return '<details class="sleep-sources" data-lg-sources'+(sourcesOpen?' open':'')+'><summary>Sources connectées</summary><p>Recette Android : Santé Connect intégrée. Les autres sources seront reconnectées à la recette distante.</p><div data-lg-sleep-import-actions>'+importActions()+'</div></details>';
   const android=/Android/i.test(navigator.userAgent);
   return '<details class="sleep-sources" data-lg-sources'+(sourcesOpen?' open':'')+'><summary>Sources connectées</summary>'+
   (selected===date?'<section><h3>Santé Connect sur Android</h3><p>Sleep as Android et autres applications compatibles. Active la synchronisation automatique dans le compagnon Android ; autorise la lecture du sommeil en arrière-plan. Google Sleep estime les horaires sans montre, sans phases.</p><div class="lg-sleep-actions">'+
   (android?'<a href="'+intent+'">Ouvrir l’appli Android</a>':'')+'<a href="'+apk+'">'+(android?'Installer ou mettre à jour':'Télécharger pour Android')+'</a><button type="button" data-lg-manual-night>Saisir à la main</button></div><p>Si Santé Connect ne reçoit pas les phases, utilise l’import de fichier Sleep ci-dessus.</p></section><div data-lg-coros-controls>'+corosControls()+'</div><section><h3>Apple Santé</h3><p>Import via le compagnon iPhone HealthKit. Installation signée et validation sur iPhone nécessaires avant connexion. <a href="https://github.com/valNg1/Le-QG/tree/feature/sleep-quality-dashboard/ios-companion">Compagnon iPhone et notice</a>.</p></section>':'<p>Sources disponibles pour cette date ; aucun import automatique historique déclenché ici.</p>')+
   '<div data-lg-sleep-import-actions>'+importActions()+'</div></details>';
  }
  function updateSleepView(){
   if(!valid()||loading||failed)return;
   if(tab==='home'){render();return;}
   if(tab!=='sleep')return;
   const node=el.querySelector('[data-lg-sleep-source]'),score=el.querySelector('#lg-detail-score');
   if(node)node.innerHTML=sleepSource();
   const actions=el.querySelector('[data-lg-sleep-import-actions]');if(actions)actions.innerHTML=importActions();
   const s=P.dayScore(scoredRow(selected)).pillars.sleep;
   if(score)score.textContent=scoreLine(s);
   const progress=el.querySelector('[data-lg-entry-progress]');
   if(progress)progress.textContent=progressLabel('sleep',s,scoredRow(selected));
  }
  function watchSleep(){
   if(unwatchSleep||!valid())return;
   try{
    unwatchSleep=own().orderBy(documentId).startAt(sleepPrefix+first).endAt(sleepPrefix+date).onSnapshot(docs=>{
     if(!valid())return;
     const next={};
     docs.forEach(doc=>{
      const day=doc.id.slice(sleepPrefix.length), value=doc.data();
      if(doc.id.startsWith(sleepPrefix)&&days.includes(day)&&Number.isInteger(value?.night)&&value.night>=1&&value.night<=1440){
       const item=S.cleanImport(value,'android');if(item)next[day]=item;
      }
     });
     if(!sleepUnavailable&&JSON.stringify(next)===JSON.stringify(imports))return;
     imports=next;sleepUnavailable=false;updateSleepView();
    },()=>{if(valid()){sleepUnavailable=true;updateSleepView();}});
   }catch(_){sleepUnavailable=true;}
  }
  function watchApple(){
   if(unwatchApple||!valid())return;
   try{unwatchApple=own().orderBy(documentId).startAt(applePrefix+first).endAt(applePrefix+date).onSnapshot(docs=>{
    if(!valid())return;const next={};
    docs.forEach(doc=>{const day=doc.id.slice(applePrefix.length);if(!doc.id.startsWith(applePrefix)||!days.includes(day))return;const item=S.cleanImport(doc.data(),'apple');if(item)next[day]=item;});
    if(!appleUnavailable&&JSON.stringify(next)===JSON.stringify(appleImports))return;
    appleImports=next;appleUnavailable=false;updateSleepView();
   },()=>{if(valid()){appleUnavailable=true;updateSleepView();}});}catch(_){appleUnavailable=true;}
  }
  async function deleteSleepImport(){
   if(!valid()||saving||loading||failed||!displayImport(selected))return;
   if(!confirm('Supprimer cette nuit importée ? Les saisies manuelles restent intactes.'))return;
   const day=selected,source=displayImport(selected)?.source,coros=source==='coros',apple=source==='apple-health',file=source==='sleep-file';saving=true;
   const button=el.querySelector('[data-lg-sleep-delete]');
   if(button)button.disabled=true;
   try{
    if(coros||apple)await own().doc((coros?corosPrefix:applePrefix)+day).set({date:day,deleted:true});else await own().doc((file?filePrefix:sleepPrefix)+day).delete();
    if(!valid())return;
    if(coros)delete corosImports[day];else if(apple)delete appleImports[day];else if(file)delete fileImports[day];else delete imports[day];qualitySelection=null;updateSleepView();message('Import supprimé.');
   }catch(_){if(valid()){updateSleepView();message('Suppression impossible. Réessaie.');}}
   finally{saving=false;}
  }
  function calendar(){
   const currentDay=H.dateKey(now()),currentWeek=monday(currentDay);
   const thisWeek=days.filter(d=>d>=activationDays);
   const score=day=>P.cockpitScore(scoredRow(day));
   const totals=P.weekCockpit(thisWeek.map(score));
   const weekly=new Map();
   if(period==='week')for(const day of days){
    const week=monday(day);
    if(week<first)continue;
    if(!weekly.has(week))weekly.set(week,[]);
    weekly.get(week).push(score(day));
   }
   const buckets=period==='week'?[...weekly].slice(-6).map(([m,list])=>({label:dateText(m,{day:'numeric',month:'short'}),short:dateText(m,{day:'numeric',month:'numeric'}),score:P.weekCockpit(list),slots:list.length*4,active:m===currentWeek})):
    days.slice(period==='30'?-30:-7).map(day=>({label:dateText(day,{weekday:'short',day:'numeric',month:'short'}),short:dateText(day,{day:'numeric'}),score:score(day),slots:4,active:day===currentDay}));
   return {totals,buckets};
  }
  function chart(buckets){
   const weekly=period==='week',stacked=metric==='global',dense=buckets.length>7;
   function point(b){
    if(stacked)return {value:weekly?b.score.average:b.score.total,partial:b.score.coverage<100};
    const item=b.score.pillars[metric], units=weekly?b.score.pillarCounts[metric]:1;
    const points=weekly?item:item.points;
    return {value:points===null||!units?null:Math.round(points/(25*units)*100),partial:weekly?units<b.slots/4:item.provisional||item.status==='partial'};
   }
   const scoreText=b=>{
    const p=point(b);
    return p.value===null?'Aucun score':fmt(p.value)+' %'+(p.partial?(b.active?' · provisoire':' · données partielles'):'');
   };
   const pillarText=(b,k)=>{
    const v=b.score.pillars[k];
    if(weekly)return v===null?'Non renseigné':fmt(v)+' / '+(25*b.score.pillarCounts[k]);
    return v.points===null?'Non renseigné':fmt(v.points)+' / 25';
   };
   const legend=stacked?`<ul class="lg-history-legend" aria-label="Couleurs des piliers">${P.KEYS.map(k=>`<li class="${k}"><i aria-hidden="true"></i>${titles[k]}</li>`).join('')}</ul>`:'';
   return `${legend}<div class="lg-chart-grid" style="--history-days:${buckets.length}" aria-hidden="true"><div class="lg-chart-scale"><span>100 %</span><span>50 %</span><span>0 %</span></div>
   <div class="lg-trend ${metric}${stacked?' lg-trend-stacked':''}">${buckets.map(b=>{
    const p=point(b),v=p.value,missing=v===null,partial=b.active&&!missing&&p.partial;
    const segments=stacked&&!missing?P.historySegments(b.score,weekly,b.slots/4):[];
    const bars=stacked?segments.filter(x=>x.value!==null&&x.value>0).map(x=>`<i class="lg-history-segment ${x.key}${b.active&&x.partial?' is-partial':''}" data-lg-segment="${x.key}" style="--pct:${x.value}%"></i>`).join(''):`<i style="--pct:${v??0}%"></i>`;
    const zero=stacked&&v===0?`<i class="lg-history-zero"></i>`:'';
    const value=!missing&&!dense?`<span class="lg-history-pct" style="--history-value:${v}%">${fmt(v)} %</span>`:'';
    return `<div class="lg-trend-point${!stacked&&partial?' lg-trend-partial':''}" data-lg-history-point${missing?' data-missing':v===0?' data-zero':''} title="${esc(b.label+' : '+scoreText(b))}">${bars}${zero}${value}</div>`;
   }).join('')}</div>
   <div class="lg-chart-dates">${buckets.map((b,i)=>'<span>'+(!dense||i===0||i===buckets.length-1||i%7===0?esc(b.short):'')+'</span>').join('')}</div></div>
   <p class="lg-chart-key">${stacked?(weekly?'Moyenne quotidienne de la semaine':'Total du jour · chaque pilier peut apporter jusqu’à 25 points sur 100'):titles[metric]+' · % de sa cible'}. Jour vide : aucune donnée. Hachures : période en cours, données provisoires. Périodes closes : couleur pleine, données partielles signalées dans le détail.</p>
   <details><summary>Valeurs du graphique</summary><ul>${buckets.map(b=>`<li><strong>${esc(b.label)} : ${scoreText(b)}</strong><br>${P.KEYS.map(k=>titles[k]+' '+pillarText(b,k)).join(' · ')}</li>`).join('')}</ul></details>`;
  }
  function ring(value,previous){
   const changed=previous!==undefined&&previous!==value;
   return `<svg class="lg-ring" viewBox="0 0 100 100" aria-hidden="true" focusable="false"><circle class="lg-ring-track" cx="50" cy="50" r="44"></circle>${value>0?`<circle class="lg-ring-fill${changed?' lg-ring-animated':''}" cx="50" cy="50" r="44" pathLength="100" stroke-dasharray="${value} 100" style="--ring-from:${previous??0};--ring-to:${value}" transform="rotate(-90 50 50)"></circle>`:''}</svg>`;
  }
  const bubbleSize=points=>Math.round(44+32*Math.sqrt((points??0)/25));
  function quadrant(pillars,gauge,prior,row){
   return `<div class="lg-grid lg-quadrant" role="group" aria-label="Quadrant des quatre piliers">${gauge}${P.KEYS.map(k=>{
    const item=pillars[k], display=item;
    const hasScore=!loading&&!failed&&display.points!==null,score=hasScore?display.points:null;
    const interim=hasScore&&(display.provisional===true||k==='nutrition'&&display.status==='partial');
    const size=bubbleSize(score),before=prior?.pillars[k],changed=before!==undefined&&before!==score;
    const status=loading||failed?'—':interim?(k==='mobility'?(row.mobility?.routine===true?'Éveil du corps enregistré':'Entraînement enregistré'):'Provisoire'):hasScore?(k==='nutrition'?'Repas notés':'Déclaré'):k==='mobility'&&item.status==='partial'&&isAnswered(row.mobility?.routine)?'Éveil du corps enregistré':states[item.status];
    const energy=k==='nutrition'&&!loading&&!failed?`<span class="lg-tile-energy" data-lg-energy title="${nutritionEnergy.partial?'Estimation partielle des apports du jour':'Énergie estimée des repas renseignés'}"><span>${nutritionEnergy.total===null?'— kcal':'≈ '+fmt(nutritionEnergy.total)+' kcal'}</span>${nutritionEnergy.total!==null&&nutritionEnergy.partial?'<small>Partiel</small>':''}</span>`:'';
    return `<button type="button" class="lg-tile ${k}${hasScore?'':' lg-tile-empty'}" data-lg-tab="${k}" style="--bubble-size:${size}px;--bubble-from:${bubbleSize(before)}px"><span class="lg-bubble-stage"><span class="lg-bubble${changed?' lg-bubble-animated':''}">${hasScore?ring(score*4,before===undefined?undefined:before===null?null:before*4)+`<strong>${fmt(score)}<small>/25</small></strong>`:'<span aria-hidden="true">+</span>'}</span></span><strong class="lg-bubble-name">${titles[k]}</strong><span class="lg-bubble-status"><span>${status}</span>${interim&&k==='mobility'?'<small class="lg-pillar-provisional">Provisoire</small>':''}${energy}</span></button>`;
   }).join('')}</div>`;
  }
  const icons={
   sleep:'<path d="M20 15.5A8.5 8.5 0 0 1 8.5 4 8.5 8.5 0 1 0 20 15.5Z"/>',
   nutrition:'<path d="M4 7h4l2-3h4l2 3h4a2 2 0 0 1 2 2v10H2V9a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="3.5"/>',
   mobility:'<path d="M2 12h5l3-7 4 14 3-7h5"/>',
   mental:'<path d="M12 5a4 4 0 0 0-7 3 4 4 0 0 0-1 7 4 4 0 0 0 8 3m0-13a4 4 0 0 1 7 3 4 4 0 0 1 1 7 4 4 0 0 1-8 3V5m-6 7 3 2m9-2-3 2"/>'
  };
  function shortcuts(){
   const quick=[['sleep','Nuit','night'],['nutrition','Repas','meal'],['mobility','Activité','routine'],['mental','Mental','social']];
   return `<div class="lg-shortcuts" role="group" aria-label="Saisie rapide">${quick.map(([k,label,focus])=>`<button type="button" class="${k}" data-lg-tab="${k}" data-lg-focus="${focus}"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icons[k]}</svg>${label}</button>`).join('')}</div>`;
  }
 function nutritionTrend(input){
  const n=input.nutrition,plan=n?.mealPlan, relevant=(plan?.trends||[]).filter(v=>v.status!=='unknown');
  if(n?.progress===null)return {action:{id:'nutrition-reference',tab:'nutrition',focus:'reference',label:'Choisir mes repères nutrition',hint:'Ils permettent de comparer tes repas.'}};
  if(!relevant.length)return {action:{id:'nutrition-log',tab:'nutrition',focus:'meal',label:'Renseigner mon repas',hint:'Ajoute les apports connus pour voir la tendance.'}};
  const deviations=relevant.filter(v=>v.status!=='aligned');
  const suggestions={protein:'Une portion de légumineuses ou d’œufs peut compléter le prochain repas.',carbs:'Si tu veux te rapprocher du repère, pense aux féculents complets au prochain repas.',fat:'Un filet d’huile ou quelques noix peuvent compléter un repas.',fiber:'Pense à des légumes, des fruits ou des légumineuses.'};
  const below=deviations.find(v=>v.status==='below');
  return deviations.length?{rows:deviations.map(v=>v.label+' : '+(v.status==='below'?'en dessous':'au-dessus')+' ('+grams(v.total)+' / '+grams(v.target)+' g)'),hint:below?suggestions[below.key]:'Ajuste les portions des prochains repas si tu veux te rapprocher de tes repères.'}:{rows:[],hint:'Continue comme ça : les apports mesurés sont dans les repères des repas saisis.'};
 }
 function actionsOf(row){
  const source=P.remainingActions(row), n=nutritionTrend(row), items=n.action?[...source,n.action]:source;
  return `<section class="lg-today-action" aria-labelledby="lg-actions-title"><h3 id="lg-actions-title" class="lg-overline">Actions du jour</h3>
   ${items.map(a=>`<div class="lg-action-row ${a.tab}"><button type="button" class="lg-action" data-lg-task="${a.id}" data-lg-tab="${a.tab}" data-lg-focus="${a.focus}">${esc(a.label)} <span aria-hidden="true">→</span></button><p>${esc(a.hint)}</p></div>`).join('')}
   ${n.rows?`<div class="lg-nutrition-trend" data-lg-nutrition-trend><strong>Nutrition · tendance des repas saisis</strong>${n.rows.length?`<ul>${n.rows.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}<p>${esc(n.hint)}</p></div>`:''}</section>`;
 }
 function mealBreakdown(plan){
  if(!plan?.slots)return '';
  return `<details class="lg-meal-breakdown"><summary>Points par repas · ${fmt(plan.score)} / 25</summary>
   <p>Jusqu’à 6,25 points par repas. Pleins points près du repère (±20 % ; fibres : minimum 80 %). Un apport inconnu reste non noté.</p>
   ${plan.version===2?'<p>Seuil de score journalier : 100 % du repère personnalisé pour protéines, glucides et lipides. Au-delà, les points associés diminuent progressivement, sans double pénalité. Les fibres n’ont pas de plafond de score.</p>':''}
   ${plan.energyExcess?'<div data-lg-energy-excess><strong>Dépassement calorique</strong><p>'+grams(plan.energyExcess.total)+' / '+grams(plan.energyExcess.target)+' kcal · '+(plan.energyExcess.penalty>0?'−'+grams(plan.energyExcess.penalty)+' pt':'aucune pénalité supplémentaire')+'</p></div>':''}
   ${plan.dailyExcesses?.length?'<div data-lg-daily-excess><strong>Dépassements journaliers</strong><ul>'+plan.dailyExcesses.map(v=>'<li>'+esc(v.label)+' : '+grams(v.total)+' / '+grams(v.target)+' g · '+(v.penalty>0?'−'+grams(v.penalty)+' pt':'déjà pris en compte dans les points des repas')+'</li>').join('')+'</ul></div>':''}
   <ul>${plan.slots.map(slot=>`<li><strong>${esc(slot.type)} · ${fmt(slot.points)} / 6,25</strong> <small>(${Math.round(slot.part*100)} % des repères du jour)</small>
   ${slot.values.map(v=>`<span>${esc(v.label)} : ${grams(v.total)} / ${grams(v.target)} g</span>`).join('')}</li>`).join('')}</ul></details>`;
 }
 function updateMealPoints(){
   const node=el.querySelector('[data-lg-meal-points]');
   if(!node||tab!=='nutrition'||selected!==date||failed)return;
   const wasOpen=node.querySelector('details')?.open;
   node.innerHTML=mealBreakdown(today().nutrition?.mealPlan);
   if(wasOpen&&node.querySelector('details'))node.querySelector('details').open=true;
 }
  function dashboard(){
   const row=scoredRow(date),d=P.cockpitScore(row),{totals,buckets}=calendar();
   const hasScore=!loading&&!failed&&d.total!==null;
   const mode=loading?'Calcul en cours':failed?'Données indisponibles':!hasScore?'Pas encore de score':'Points acquis';
   const prior=previousScores;
   if(!loading&&!failed)previousScores={global:d.total,pillars:Object.fromEntries(P.KEYS.map(k=>[k,d.pillars[k].points]))};
   const gauge=`<div class="lg-hero-row"><div class="lg-gauge">${ring(hasScore?d.total:null,prior?.global)}<strong>${hasScore?fmt(d.total):'—'}</strong>${hasScore?'<small>/ 100</small>':''}</div>
   <div class="lg-hero-text"><p class="lg-status">${mode}</p></div></div>`;
   return `<header class="lg-title"><h2>Performance durable</h2>
   ${quadrant(d.pillars,gauge,prior,row)}
   <div class="lg-completeness">${!loading&&!failed?`<span>Progression des saisies</span><strong>${d.coverage} % renseigné</strong>`:''}</div>
   ${!loading&&!failed?`<div class="lg-completeness-track" role="group" aria-label="Progression des saisies par pilier">${P.KEYS.map(k=>`<i class="${k}"><b style="--coverage:${Math.round(d.tracking[k]*100)}%"></b></i>`).join('')}</div>`:''}
   <p class="lg-score-note">Nutrition : jusqu’à 6,25 points par repas.</p></header>
   ${shortcuts()}
   ${loading||failed?'':actionsOf(row)}
   <section class="lg-history" id="lg-history"><div class="lg-row"><h3>Évolution</h3><div class="lg-selected">${[['7','7 jours'],['30','30 jours'],['week','Semaine']].map(([key,title])=>`<button type="button" data-lg-period="${key}" aria-pressed="${period===key}">${title}</button>`).join('')}</div></div>
   ${loading||failed?'':`
   ${period==='week'?`<p class="lg-week-note">Semaine en cours : <strong>${totals.total===null?'aucun score':fmt(totals.total)+' points acquis · '+fmt(totals.average)+' / 100 en moyenne'}</strong></p>`:''}<label class="lg-metric-select">Série du graphique<select data-lg-metric>${[['global','Les quatre piliers'],...P.KEYS.map(k=>[k,titles[k]])].map(([key,title])=>`<option value="${key}"${metric===key?' selected':''}>${title}</option>`).join('')}</select></label>${chart(buckets)}`}</section>`;
  }
  function detail(){
   const a=rows[selected]||{}, past=selected!==date, score=P.cockpitScore(scoredRow(selected)).pillars[tab], m=a.mobility||{}, nowSleep=a.sleep||{};
   const detailScore=loading||failed?'—':scoreLine(score);
   const progress=loading||failed?'':progressLabel(tab,score,scoredRow(selected));
   const planOptions=[['','Choisir un entraînement'],['endurance','Endurance'],['vo2','Travail VO₂ max'],['force','Renforcement'],['yoga','Assouplissement / Yoga']];
   const form=tab==='sleep'?`<label>Cible personnelle (minutes)<input name="target" type="number" min="1" max="1440" value="${esc(nowSleep.target??(past?null:settings.target))}" required></label><label>Nuit (minutes)<input name="night" type="number" min="0" max="1440" value="${esc(nowSleep.night)}" placeholder="Saisie manuelle"></label><label>Sieste(s) du jour (minutes)<input name="nap" type="number" min="0" max="1440" value="${esc(nowSleep.nap)}"></label><p>La nuit compte le jour du réveil. </p>`:
    tab==='mobility'?`${awakeningAnswer(m)}<label>Entraînement<select name="plan">${planOptions.map(([k,t])=>`<option value="${k}"${k===(m.done===true?m.plan:'')?' selected':''}>${t}</option>`).join('')}</select></label><p>Sélectionne ton entraînement réalisé, puis enregistre.</p>${P.SESSION_TYPES.includes(m.plan)&&m.done!==true?`<p>Ancien entraînement prévu : ${esc(planOptions.find(([k])=>k===m.plan)?.[1])} · ${m.done===false?'non réalisé':'non confirmé'}.</p>`:''}<p>Éveil du corps réalisé : 12,5 points. Entraînement réalisé : 12,5 points supplémentaires. Un jour de récupération, tu peux choisir Assouplissement / Yoga.</p><p>Cette semaine : ${planOptions.slice(1).map(([k,t])=>t+' '+days.filter(d=>d>=activationDays&&rows[d]?.mobility?.plan===k&&rows[d].mobility.done===true).length).join(' · ')}.</p>`:
    tab==='mental'?`${answer(a.mental?.social,'Social · appel, message ou rencontre','social')}${answer(a.mental?.emotion,'Émotionnel · rire, moment agréable ou émotion notée','emotion')}${answer(a.mental?.cognitive,'Cognitif · lecture ou projet','cognitive')}${scoredRow(selected).mental?.version===2?answer(a.mental?.meditation,'Méditation','meditation')+'<p>6,25 points par activité réalisée, jusqu’à 25 points.</p>':''}<p>On coche une action, on ne note pas son humeur.</p>`:'';
   return `<section class="lg-detail ${tab}"><h2>${titles[tab]}</h2><div class="lg-date-row"><label>Journée<input type="date" id="lg-date-select" min="${first}" max="${date}" value="${selected}"></label>${past?'<button type="button" data-lg-today>Aujourd’hui</button>':''}</div>
    <p id="lg-detail-score">${detailScore}</p><p class="lg-entry-progress" data-lg-entry-progress>${esc(progress)}</p>${tab==='sleep'?(mobileNative?(selected===date?'<div data-lg-native-controls>'+nativeSleepControls()+'</div>':''):'<div data-lg-file-controls>'+fileControls()+'</div>')+'<div data-lg-sleep-source tabindex="-1">'+sleepSource()+'</div>':''}${past?(tab==='sleep'?(mobileNative?'<p>Historique en lecture seule.</p>':'<p>La saisie manuelle se fait aujourd’hui. L’import de sauvegarde est possible pour la date affichée.</p>'):'<p>Historique en lecture seule. La saisie se fait sur aujourd’hui.</p>'):''}${tab==='nutrition'?`<div data-lg-meal-points>${!loading&&!failed?mealBreakdown(a.nutrition?.mealPlan):''}</div><div id="home-nutrition-root"></div>`:`<form><fieldset${loading||saving||failed||past?' disabled':''}>${form}<button class="lg-action" type="submit">Enregistrer</button></fieldset></form>`}${tab==='sleep'?sourceControls():''}</section>`;
  }
  function render(focus){
   if(!valid())return;
   const oldSources=el.querySelector('[data-lg-sources]');if(oldSources)sourcesOpen=oldSources.open;
   view?.close();view=null;
   el.innerHTML=`<nav class="lg-tabs" aria-label="Les quatre piliers">${[['home','Accueil'],...P.KEYS.map(k=>[k,titles[k]])].map(([k,label])=>`<button type="button" data-lg-tab="${k}" ${tab===k?'aria-current="page"':''}>${label}</button>`).join('')}</nav><p class="lg-message" role="status">${esc(error)}</p>${tab==='home'?dashboard():detail()}${failed?'<button type="button" data-lg-retry>Réessayer</button>':''}`;
   if(tab==='nutrition'){
    const past=selected!==date;
    const store=past?{...nutrition,getReference:async()=>N.parseReference(rows[selected]?.nutrition?.reference)}:nutrition;
    view=U.mount(el.querySelector('#home-nutrition-root'),{date:selected,store,valid,onBusy:()=>{},compact:true,showJournal:true,initialEditor:focus==='meal',initialReference:focus==='reference',readOnly:past,onChange:async()=>refreshNutrition(true)});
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
    const [meals,reference,energyGoal]=await withReadTimeout(Promise.all([nutrition.list(date),nutrition.getReference(),nutrition.getEnergyGoal()]));
    if(!valid()||current!==request)return;
    const value={progress:P.nutritionProgress(N.totals(meals),reference),reference,mealPlan:P.nutritionMealPlan(meals,reference,{dailyExcess:true,energyGoal})};
    const hasInput=meals.some(row=>N.ENERGY_KEYS.some(k=>typeof row[k]==='number'));
    const previous=today().nutrition;
    const energy=N.energySummary(meals);
    const changedEnergy=energy.total!==nutritionEnergy.total||energy.partial!==nutritionEnergy.partial;
    nutritionEnergy=energy;
    const changedCount=nutritionCount!==meals.length;
    nutritionCount=meals.length;
    const shouldKeep=persist||hasInput||previous;
    const changed=shouldKeep&&(!previous||JSON.stringify(previous.progress)!==JSON.stringify(value.progress)||JSON.stringify(previous.mealPlan)!==JSON.stringify(value.mealPlan)||JSON.stringify(N.parseReference(previous.reference))!==JSON.stringify(N.parseReference(reference)));
    if(changed)rows[date]={...today(),nutrition:value};
    if(changed&&!loading)updateMealPoints();
    const node=el.querySelector('#lg-detail-score');
    if(node&&tab==='nutrition'&&selected===date){const s=P.cockpitScore(today()).pillars.nutrition;node.textContent=scoreLine(s);const p=el.querySelector('[data-lg-entry-progress]');if(p)p.textContent=progressLabel(tab,s,today());}
    if(tab==='home'&&!loading&&(changed||changedCount||changedEnergy))render();
    // La sauvegarde du score dérivé ne doit jamais bloquer la lecture des repas.
    if(changed)void dayRef().set({nutrition:value},{merge:true}).catch(()=>{if(valid()&&current===request)message('Repas disponibles ; synchronisation du score indisponible.');});
   }catch(_){if(valid()&&current===request)message('Impossible de synchroniser le suivi nutrition. Tes repas restent dans le journal.');}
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
    watchSleep();watchApple();watchFile();
    await refreshNutrition(false);
    if(valid()&&!unwatch)unwatch=nutrition.watch(date,queueNutritionRefresh);
   }catch(_){if(valid()){failed=true;error='Les scores ne sont pas disponibles. Le journal des repas reste accessible depuis son onglet.';}}
   finally{
    loading=false;
    if(valid()&&tab==='nutrition'&&view){
     const score=P.cockpitScore(rows[selected]).pillars.nutrition;
     const node=el.querySelector('#lg-detail-score');
     if(node)node.textContent=failed?'Score indisponible':scoreLine(score);
     updateMealPoints();if(error)message(error);
    }else render();
    if(valid()&&!failed)void prepareCoros();
   }
  }
  const busy=()=>saving||fileBusy||view?.isBusy()===true;
  const hasDraft=()=>dirty||!!fileCandidate||view?.isDirty()===true;
  const canLeave=()=>!busy()&&(!hasDraft()||confirm('Quitter sans enregistrer la saisie ?'));
  function setSelected(value){
   if(!days.includes(value)||value===selected)return false;
   if(!canLeave())return false;
   selected=value;qualitySelection=null;fileCandidate=null;fileMessage='';dirty=false;error='';render();return true;
  }
  const inputDay=e=>{
   if(e.target.hasAttribute('data-lg-sleep-file')){void receiveSleepFile(e.target.files?.[0]);return;}
   if(e.target.hasAttribute('data-lg-quality-source')){qualitySelection=e.target.value;updateSleepView();el.querySelector('[data-lg-quality-source]')?.focus();return;}
   if(e.target.id==='lg-date-select'&&!setSelected(e.target.value))e.target.value=selected;
   if(e.target.hasAttribute('data-lg-metric')&&['global',...P.KEYS].includes(e.target.value)){
    metric=e.target.value;render();el.querySelector('[data-lg-metric]').focus({preventScroll:true});
   }
  };
  const click=e=>{
   const t=e.target.closest('button');
   if(!t||!valid())return;
   if(mobileNative&&t.hasAttribute('data-lg-native-enable')){void mobileNative.enable();return;}
    if(mobileNative&&t.hasAttribute('data-lg-native-sync')){void mobileNative.sync();return;}
    if(mobileNative&&t.hasAttribute('data-lg-native-disable')){mobileNative.disable();return;}
    if(t.hasAttribute('data-lg-sleep-file-choose')){el.querySelector('[data-lg-sleep-file]')?.click();return;}
   if(t.hasAttribute('data-lg-sleep-file-save')){void saveSleepFile();return;}
   if(t.hasAttribute('data-lg-sleep-file-cancel')){fileCandidate=null;fileMessage='';updateFileControls();return;}
   if(t.hasAttribute('data-lg-sleep-period')){qualityPeriod=Number(t.dataset.lgSleepPeriod)===30?30:7;updateSleepView();el.querySelector('[data-lg-sleep-period="'+qualityPeriod+'"]')?.focus();return;}
   if(t.hasAttribute('data-lg-coros-connect')){if(!hasDraft())void connectCoros();else message('Enregistre ta saisie avant de connecter COROS.');return;}
   if(t.hasAttribute('data-lg-coros-sync')){void syncCoros(true);return;}
   if(t.hasAttribute('data-lg-coros-disconnect')){void disconnectCoros();return;}
   if(t.hasAttribute('data-lg-sleep-delete')){void deleteSleepImport();return;}
   if(t.hasAttribute('data-lg-manual-night')){const input=el.querySelector('[name="night"]');input?.scrollIntoView({block:'center'});input?.focus({preventScroll:true});return;}
   if(t.hasAttribute('data-lg-history-link')){const target=el.querySelector('[data-lg-period]');target?.scrollIntoView({block:'center'});target?.focus({preventScroll:true});return;}
   if(t.hasAttribute('data-lg-today')){setSelected(date);return;}
   if(t.hasAttribute('data-lg-retry')){load();return;}
   if(t.dataset.lgTab&&t.dataset.lgTab!==tab){
    if(!canLeave())return;
    const focus=t.dataset.lgFocus;
    tab=t.dataset.lgTab;selected=date;qualitySelection=null;fileCandidate=null;fileMessage='';error='';dirty=false;render(focus);
    if(tab==='home')queueNutritionRefresh();
    const jump={night:'[name="night"]',emotion:'[name="emotion"]',cognitive:'[name="cognitive"]',meditation:'[name="meditation"]',target:'[name="target"]',routine:'[name="routine"]',plan:'[name="plan"]',social:'[name="social"]','sleep-source':'[data-lg-sleep-source]'}[focus];
    const node=jump&&el.querySelector(jump);
    if(node){node.scrollIntoView({block:'center'});node.focus({preventScroll:true});}
    else {el.querySelector('[aria-current="page"]')?.focus({preventScroll:true});el.scrollIntoView({block:'start'});}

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
    kind==='mobility'?{...awakeningEntry(data.get('routine')),...(P.SESSION_TYPES.includes(data.get('plan'))?{plan:data.get('plan'),done:true}:P.SESSION_TYPES.includes(today().mobility?.plan)&&today().mobility.done!==true?{plan:today().mobility.plan,done:today().mobility.done??null}:{plan:'',done:null})}:
    {social:bool(data.get('social')),emotion:bool(data.get('emotion')),cognitive:bool(data.get('cognitive')),...(date>=MENTAL_V2_FROM?{version:2,meditation:bool(data.get('meditation'))}:{})};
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
  document.addEventListener('visibilitychange',wakeCoros);window.addEventListener('pageshow',wakeCoros);corosTimer=setInterval(wakeCoros,60000);
  load();
  return {date,canLeave,busy,hasDraft,refreshNative:updateNativeControls,close(){closed=true;clearTimeout(syncTimer);clearInterval(corosTimer);document.removeEventListener('visibilitychange',wakeCoros);window.removeEventListener('pageshow',wakeCoros);unwatch?.();unwatchSleep?.();unwatchCoros?.();unwatchApple?.();unwatchFile?.();fileCandidate=null;view?.close();document.removeEventListener('visibilitychange',queueNutritionRefresh);window.removeEventListener('pageshow',queueNutritionRefresh);window.removeEventListener('focus',queueNutritionRefresh);el.removeEventListener('click',click);el.removeEventListener('input',changed);el.removeEventListener('change',inputDay);el.removeEventListener('submit',submit);el.replaceChildren();}};
 }
 root.PiliersUI={mount};
})(window,window.PiliersLogic,window.NutritionLogic,window.NutritionUI,window.HealthLogic,window.CorosLogic,window.SleepDashboard,window.SleepFileImport);
