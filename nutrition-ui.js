/* Nutrition — données Firestore privées. Photos compressées côté navigateur,
   analyse OpenAI optionnelle via la file Firebase privée. */
(function(root,factory){
 if(typeof module==='object'&&module.exports)module.exports=factory(require('./nutrition-logic'));
 else root.NutritionUI=factory(root.NutritionLogic);
})(typeof self!=='undefined'?self:this,function(N){
 'use strict';
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const fmt=x=>Number(x).toLocaleString('fr-FR',{maximumFractionDigits:1});
 const referenceId='performance-nutrition-reference';
 const consentId='performance-nutrition-analysis-consent';
 const energyGoalId='performance-nutrition-energy-goal';
 const analysisLabels={queued:'Photo enregistrée · analyse en cours',ready:'Apports estimés d’après la photo',uncertain:'Photo conservée · estimation impossible',failed:'Photo conservée · analyse indisponible',limited:'Photo conservée · limite d’analyses atteinte',cancelled:'Photo conservée · analyse annulée'};
 function photoStatus(a){
  if(a.state==='uncertain'&&a.detail==='portion_needed')return 'Aliment reconnu · portion à préciser';
  if(a.state==='uncertain'&&a.detail==='not_recognized')return 'Photo conservée · aliment non reconnu';
  if(a.state==='ready'&&a.detail==='standard_portion')return 'Apports estimés pour une portion standard (env. '+(a.portionMl>0?fmt(a.portionMl)+' mL':fmt(a.portionGrams)+' g')+') · modifiables';
  return analysisLabels[a.state];
 }
 const sourceLabel={label:'Étiquette / table nutritionnelle',estimate:'Estimation',unknown:'Source non précisée'};
 function createStore(db,documentId,uid,getUid,{analysisEnabled=false,serverTimestamp,analyzePhoto,estimateText,previewPhoto}={}){
  const check=()=>{if(!uid||getUid()!==uid)throw Error('Session terminée.');};
  const user=()=>{check();return db.collection('users').doc(uid);};
  const data=()=>user().collection('data');
  const read=async q=>{
   let timer;
   try{
    const snap=await Promise.race([q.get({source:'server'}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Lecture trop longue')),9000);})]);
    check();return snap;
   }finally{clearTimeout(timer);}
  };
  const query=(kind,date)=>{const start=N.prefix(kind)+(date?date+'-':'');return data().orderBy(documentId).startAt(start).endAt(start+'\uf8ff');};
  async function refs(date){
   if(date)N.mealId(date,'00000000-0000-0000-0000-000000000000');
   const result=[];
   for(const kind of ['meal','photo']){
    const snap=await read(query(kind,date));snap.forEach(doc=>{const x=N.parseId(doc.id,kind);if(x&&(!date||x.date===date))result.push(doc.ref);});
   }if(!date)result.push(data().doc(referenceId),data().doc(consentId),data().doc(energyGoalId));return result;
  }
  const sharedNote=(note,share)=>{const description=typeof note==='string'?note.replace(/[\x00-\x1f\x7f]+/g,' ').trim():'';return share===true&&description.length>=2?{description,share:true}:{};};
  const consentEnabled=c=>c?.enabled===true&&c.version===1&&c.provider==='openai';
  const analysisConsent=async()=>consentEnabled((await read(data().doc(consentId))).data());
  async function completeAnalysis(clean,meal,pic,shareNote=false){
   const revision=clean.photoRevision;
   let outcome;
   try{check();outcome=await analyzePhoto({date:clean.date,id:clean.id,revision,...sharedNote(clean.notes,shareNote)});check();}
   catch(_){outcome={state:'failed',revision};}
   try{
    check();
    await db.runTransaction(async tx=>{
     check();
     const [current,activePhoto,consent]=await Promise.all([tx.get(meal),tx.get(pic),tx.get(data().doc(consentId))]);
     check();const c=consent.data();
     if(!current.exists||activePhoto.data()?.revision!==revision)return;
     const valid=consentEnabled(c);
     const after=N.applyPhotoAnalysis(current.data(),revision,valid?outcome:{state:'cancelled',revision});
     if(after)tx.set(meal,after);
    });
   }catch(_){/* Photo et données d’origine conservées en cas d’échec. */}
  }
  return {
   refs,analysisEnabled,canRetry:analysisEnabled&&!!analyzePhoto,
   estimateText:estimateText&& (async description=>{check();const result=await estimateText(description);check();return result;}),
   previewPhoto:previewPhoto&& (async (jpeg,description)=>{check();N.parsePhoto(jpeg);if(!await analysisConsent())throw Error("consent_required");check();const result=await previewPhoto(jpeg,description);check();return result;}),
   async getAnalysisConsent(){
    if(!analysisEnabled)return false;
    return analysisConsent();
   },
   async setAnalysisConsent(enabled){
    if(!analysisEnabled)throw Error('Analyse indisponible.');
    await data().doc(consentId).set({provider:'openai',version:1,enabled:enabled===true});check();
   },
   async getEnergyGoal(){return N.parseEnergyGoal((await read(data().doc(energyGoalId))).data());},
   async saveEnergyGoal(input){const clean=N.parseEnergyGoal(input);check();await data().doc(energyGoalId).set(clean);check();return clean;},
   async getReference(){const doc=await read(data().doc(referenceId));return N.parseReference(doc.exists?doc.data():{});},
   watch(date,onChange){
    const unsubs=[];
    const notify=snap=>{if(getUid()===uid&&!snap.metadata?.fromCache)onChange();};
    try {
     unsubs.push(data().doc(referenceId).onSnapshot(notify,()=>{}));
     unsubs.push(query('meal',date).onSnapshot(notify,()=>{}));
    } catch(_) {
     unsubs.forEach(unsub=>unsub());
     return ()=>{};
    }
    return ()=>{unsubs.forEach(unsub=>unsub());};
   },
   async saveReference(pref){const clean=N.parseReference(pref);check();await data().doc(referenceId).set(clean);check();return clean;},
   async list(date){
    N.mealId(date,'00000000-0000-0000-0000-000000000000');
    const snap=await read(query('meal',date)),rows=[];
    snap.forEach(doc=>{const x=N.parseId(doc.id,'meal');if(!x||x.date!==date)return;const row=N.readMeal(date,x.id,doc.data());if(!row)throw Error('Repas illisible.');rows.push(row);});
    return rows;
   },
   // photo: undefined conserve, null supprime, chaîne JPEG remplace.
   async save(row,photo,{analyze=false,shareNote=false,skipAnalysis=false}={}){
    check();const clean=N.parseMeal(row.date,row.id,row);
    const meal=data().doc(N.mealId(clean.date,clean.id)),pic=data().doc(N.photoId(clean.date,clean.id));
    delete clean.analysis;delete clean.photoRevision;
    if(photo!==undefined&&photo!==null)N.parsePhoto(photo);
    let cancelRevision=null;
    if(photo===undefined){
     const old=(await read(meal)).data();
     clean.hasPhoto=old?.hasPhoto===true;
     if(clean.hasPhoto&&old.photoRevision){
      clean.photoRevision=old.photoRevision;
      if(old.analysis?.state==='ready'){
       const keys=N.ESTIMATE_KEYS.filter(k=>old.analysis?.keys?.includes(k)&&old[k]===clean[k]);
       if(keys.length)clean.analysis={...old.analysis,state:'ready',revision:old.photoRevision,keys};
      }else if(old.analysis?.revision===old.photoRevision)clean.analysis=old.analysis;
     }
    }else{
     clean.hasPhoto=photo!==null;
     if(photo!==null&&analysisEnabled)clean.photoRevision=crypto.randomUUID();
     if(photo===null&&analysisEnabled)cancelRevision=(await read(pic)).data()?.revision||null;
    }
    const eligible=!skipAnalysis&&analysisEnabled&&clean.photoRevision&&typeof photo==='string'&&(N.CHART_KEYS.some(k=>clean[k]===null)||clean.type==='Boisson'&&clean.alcohol==null);
    const queue=eligible&&(analyzePhoto?await analysisConsent().catch(()=>false):analyze);
    if(queue)clean.analysis={state:'queued',revision:clean.photoRevision,keys:[]};
    const commit=async withJob=>{
     check();const batch=db.batch();batch.set(meal,clean);
     if(photo===null)batch.delete(pic);else if(photo!==undefined)batch.set(pic,{date:clean.date,id:clean.id,jpeg:photo,...(clean.photoRevision?{revision:clean.photoRevision}:{})});
     if(withJob)batch.set(user().collection('nutritionAnalysisRequests').doc(clean.photoRevision),{
      date:clean.date,id:clean.id,state:'queued',createdAt:serverTimestamp(),
     });
     if(cancelRevision&&!analyzePhoto)batch.delete(user().collection('nutritionAnalysisRequests').doc(cancelRevision));
     await batch.commit();check();
    };
    try{await commit(queue&&!analyzePhoto);}catch(err){
     if(!queue||err?.code!=='permission-denied')throw err;
     clean.analysis={state:'failed',revision:clean.photoRevision,keys:[]};
     await commit(false);
    }
    if(queue&&analyzePhoto)void completeAnalysis(clean,meal,pic,shareNote);
    return clean;
   },
   async analyzeExisting(date,id,{shareNote=false}={}){
    check();if(!analysisEnabled||!analyzePhoto)throw Error('Analyse indisponible.');
    const meal=data().doc(N.mealId(date,id)),pic=data().doc(N.photoId(date,id)),revision=crypto.randomUUID();
    const clean=await db.runTransaction(async tx=>{
     check();const c=(await tx.get(data().doc(consentId))).data();
     if(!consentEnabled(c))throw Error('Active d’abord l’analyse automatique.');
     const [current,active]=await Promise.all([tx.get(meal),tx.get(pic)]);
     const row=N.readMeal(date,id,current.data()),stored=active.data();
     if(!row?.hasPhoto||stored?.id!==id||stored.date!==date)throw Error('Photo indisponible.');
     if(row.analysis?.state==='queued')throw Error('Une analyse est déjà en cours.');
     if((row.analysis?.state==='ready'&&!(row.type==='Boisson'&&row.alcohol==null))||!(N.CHART_KEYS.some(k=>row[k]===null)||row.type==='Boisson'&&row.alcohol==null))throw Error('Ce repas a déjà été analysé.');
     N.parsePhoto(stored.jpeg);check();
     const next={...row,photoRevision:revision,analysis:{state:'queued',revision,keys:[]}};
     tx.set(pic,{...stored,revision});tx.set(meal,next);
     return next;
    });
    check();void completeAnalysis(clean,meal,pic,shareNote);return clean;
   },
   async photo(date,id){const snap=await read(data().doc(N.photoId(date,id)));if(!snap.exists)return null;const p=snap.data();if(p.date!==date||p.id!==id)throw Error('Photo illisible.');return N.parsePhoto(p.jpeg);},
   async remove(date,id){
    check();const batch=db.batch(),pic=data().doc(N.photoId(date,id));
    if(analysisEnabled&&!analyzePhoto){const version=(await read(pic)).data()?.revision;if(version)batch.delete(user().collection('nutritionAnalysisRequests').doc(version));}
    batch.delete(data().doc(N.mealId(date,id)));batch.delete(pic);await batch.commit();check();
   }
  };
 }
 async function compress(file){
  if(!file||!file.type.startsWith('image/')||file.size>16000000)throw Error('Sélectionnez une image de moins de 16 Mo.');
  const url=URL.createObjectURL(file);
  try{
   const img=new Image();img.src=url;await img.decode();
   if(!img.naturalWidth||!img.naturalHeight)throw Error('Image non lisible.');
   const canvas=document.createElement('canvas'),scale=Math.min(1,768/Math.max(img.naturalWidth,img.naturalHeight));
   canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
   const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
   for(const q of [.78,.62,.44,.28]){const data=canvas.toDataURL('image/jpeg',q);try{return N.parsePhoto(data);}catch(_){}}
   throw Error('Image trop volumineuse après compression.');
  }finally{URL.revokeObjectURL(url);}
 }
 function chartMarkup(model,pref,mealCount,dailyScoring=false){
  const pct=v=>Math.max(0,Math.min(100,v/model.max*100));
  const note=pref.mode==='workshop'?'Exemple atelier sportif 73 kg : protéines 110–146 g, glucides env. 292 g, lipides 58–73 g, fibres env. 30 g. Les pourcentages utilisent la borne basse des fourchettes. Ces repères ne sont pas une cible individuelle.':pref.mode==='custom'?(dailyScoring?'Comparaison avec les repères personnels renseignés. Le seuil de score journalier est de 100 % pour protéines, glucides et lipides ; il ne constitue pas une limite médicale.':'Comparaison avec les repères personnels renseignés. 100 % est un point de référence, pas une limite maximale.'):'Quantités cumulées en grammes. Choisis un repère pour afficher la comparaison en pourcentage.';
  return `<div class="pn-chart-heading"><strong>Apports cumulés</strong><small>${model.unit==='%'?'% du repère':'Grammes'}</small></div>
   <div class="pn-chart-frame">
    <div class="pn-chart-axis" aria-hidden="true">${model.ticks.map(v=>`<span style="bottom:${pct(v)}%">${fmt(v)}${model.unit}</span>`).join('')}</div>
    <div class="pn-chart-plot" aria-hidden="true">
     ${model.ticks.map(v=>`<div class="pn-chart-gridline" style="bottom:${pct(v)}%"></div>`).join('')}
     <div class="pn-chart-bars">${model.bars.map(b=>`<div class="pn-chart-slot">${b.value===null?'':`<div class="pn-chart-bar" style="height:${pct(b.value)}%;background:${b.color}"></div>`}<span class="pn-chart-number" style="bottom:${pct(b.value??0)}%;color:${b.color}">${b.value===null?'—':fmt(b.value)+model.unit}</span></div>`).join('')}</div>
     ${model.target===null?'':`<div class="pn-chart-target" style="bottom:${pct(model.target)}%"></div>`}
    </div>
   </div>
   <div class="pn-chart-labels">${model.bars.map(b=>`<div aria-label="${b.label} : ${b.total===null?'non renseigné':fmt(b.total)+' grammes'}${b.value!==null&&model.unit==='%'?', '+fmt(b.value)+' pour cent du repère':''}"><div class="pn-chart-key"><i style="background:${b.color}"></i><b>${b.label}</b></div><strong>${b.total===null?'—':fmt(b.total)+' g'}</strong>${b.reference===null?'':`<small>/ ${fmt(b.reference)} g</small>`}<small>${b.count}/${mealCount} saisis${b.estimated?' · '+b.estimated+' est.':''}</small></div>`).join('')}</div>
   ${model.target===null?'':`<div class="pn-chart-legend"><i></i><span>Repère de comparaison · 100 %</span></div>`}
   <p class="pd-help">${note} — = non renseigné.</p>`;
 }
 function mount(el,{date,store,valid:parentValid,onBusy,compact=false,showJournal=!compact,readOnly=false,initialEditor=false,initialReference=false,onChange=()=>{}}){
  let simulation=false;
  let closed=false,busy=false,loaded=false,dirty=false,rows=[],editing=null,draftId=null,photo=undefined,photoToken=0,reference=N.parseReference(),referenceAvailable=false,referenceDirty=false,optedIn=false,watchTimer=null,watchStop=null,watchSerial=0;
  let energyGoal=N.parseEnergyGoal(),energyGoalAvailable=false;
  const valid=()=>!closed&&parentValid();
  const $=id=>el.querySelector('#pn-'+id);
  const quickTypes=[['Petit-déjeuner','Petit déjeuner'],['Déjeuner','Déjeuner'],['En-cas','Collation'],['Dîner','Dîner']];
  el.innerHTML=`
   <section class="pn-panel" aria-label="Repas et apports du jour">
    <h4>Mes apports du jour</h4>
    ${!readOnly&&store.estimateText?`<button type="button" class="pd-secondary" id="pn-simulate">Simuler un repas</button>`:''}
    ${compact&&!readOnly?`<button id="pn-quick" type="button" class="pd-primary" aria-expanded="false" aria-controls="pn-quick-types">📷 Prendre une photo</button>
    <div id="pn-quick-types" class="pn-quick-types" hidden role="group" aria-label="Quel repas ?">
      <p>Quel repas ?</p>${quickTypes.map(([label,type])=>`<button type="button" class="pd-secondary" data-meal-type="${esc(type)}">${esc(label)}</button>`).join('')}
    </div>`:''}
    ${store.analysisEnabled&&!readOnly?`<details class="pn-references" id="pn-analysis-settings"><summary>Analyse automatique des photos</summary>
     <p class="pd-help">Si tu l’actives, la photo du repas est transmise à OpenAI après l’enregistrement, sans ton nom ni le reste du journal. Les apports visibles sont estimés et modifiables. Tu peux couper l’analyse à tout moment.</p>
     <button type="button" class="pd-secondary" id="pn-analysis-toggle">Activer l’analyse automatique</button><p class="pd-message" id="pn-analysis-status" role="status"></p></details>`:''}
    <section class="pn-chart" aria-label="Énergie du jour">
      <div id="pn-energy" aria-live="polite"></div>
      ${readOnly?'':`<details class="pn-references" id="pn-energy-settings"><summary>Ma zone calorique (facultative)</summary>
        <p class="pd-help">Le bas et le haut de la zone sont les deux bornes de ta fourchette quotidienne en kcal. Si tu n’as pas encore de repère, laisse les deux champs vides : tes kcal restent visibles. Ton profil peut servir à proposer des repères nutritionnels, mais il ne change pas ton score sans ta validation.</p>
        <div class="pd-columns">
          <label>Objectif<select id="pn-energy-objective" aria-label="Objectif"><option value="">Non renseigné</option>${Object.entries(N.ENERGY_OBJECTIVES).map(([v,label])=>`<option value="${v}">${esc(label)}</option>`).join('')}</select></label>
          <label>Poids de forme (kg)<input id="pn-energy-weight" type="number" step="0.1" min="0.1" max="500" inputmode="decimal" placeholder="Facultatif"></label>
          <label>Âge (années)<input id="pn-energy-age" type="number" step="1" min="1" max="120" inputmode="numeric" placeholder="Facultatif"></label>
          <label>Bas de la zone (kcal/j)<input id="pn-energy-min" type="number" step="1" min="1" max="50000" inputmode="numeric" placeholder="Facultatif"></label>
          <label>Haut de la zone (kcal/j)<input id="pn-energy-max" type="number" step="1" min="1" max="50000" inputmode="numeric" placeholder="Facultatif"></label>
        </div>
        <button type="button" class="pd-secondary" id="pn-energy-save">Enregistrer mon repère calorique</button>
        <p class="pd-message" id="pn-energy-message" role="status"></p>
      </details>`}
    </section>
    <section id="pn-reference-proposal" class="pn-chart" aria-label="Mes repères nutritionnels" hidden></section>
    <div id="pn-chart" class="pn-chart" aria-live="polite"></div>
    <div id="pn-totals" class="pn-metrics" aria-live="polite"${compact?' hidden':''}></div>
    <details class="pn-references" id="pn-reference-settings"${readOnly?' hidden':''}><summary>Repère du graphique</summary>
      <label>Comparer à<select form="pd-meal-form" id="pn-reference-mode"><option value="none">Sans repère · grammes</option><option value="workshop">Exemple atelier sportif · 73 kg</option><option value="custom">Mes repères personnels</option></select></label>
      <p class="pd-help">L’exemple retrace les chiffres de l’atelier, sans calcul individuel. Pour tes repères personnels, utilise les valeurs définies avec un professionnel si besoin ; aucune cible ne t’est imposée.</p>
      <div id="pn-reference-custom" class="pd-columns" hidden>${N.CHART_KEYS.map(k=>`<label>${N.FIELDS[k][0]} (g)<input form="pd-meal-form" type="number" min="0.1" max="10000" step="any" inputmode="decimal" id="pn-ref-${k}" placeholder="—"></label>`).join('')}</div>
      <button type="button" class="pd-primary" id="pn-reference-save">Appliquer le repère</button>
      <p class="pd-message" id="pn-reference-message" role="status"></p>
    </details>
    <p class="pd-help">Totaux des repas et boissons déclarés, pas de l’alimentation complète si des valeurs manquent.</p>
    <details class="pn-references"${compact?' hidden':''}><summary>Repères de l’atelier de Sébastien Calloud</summary>
     <p class="pd-help">Préparateur physique ACBB · atelier longévité, contextualisé pour des sportifs. Synthèse ADM à faire relire par l’intervenant.</p>
     <dl><div><dt>Protéines</dt><dd>1,5–2 g/kg/j selon l’entraînement</dd></div><div><dt>Glucides</dt><dd>Environ 4 g/kg/j selon l’activité</dd></div><div><dt>Lipides</dt><dd>0,8–1 g/kg/j</dd></div><div><dt>Fibres</dt><dd>Environ 30 g/j (adulte)</dd></div></dl>
     <p>Répartir les protéines entre les repas, varier les sources (dont végétales et poissons gras), boire régulièrement et prendre le temps de manger.</p>
     <p class="pd-help">Ces chiffres retracent l’atelier sportif ; ils ne constituent pas une cible individuelle ou universelle. Les besoins varient selon l’activité et la santé. À titre de comparaison, l’<a href="https://www.anses.fr/fr/content/les-proteines" target="_blank" rel="noopener noreferrer">Anses</a> indique une référence de 0,83 g/kg/j chez l’adulte en bonne santé, avec des repères spécifiques pour les personnes très actives. Aucun objectif chiffré n’est appliqué automatiquement ici.</p>
    </details>
    <div class="pn-header"${showJournal?'':' hidden'}><h4>Journal des repas</h4><button type="button" class="pd-secondary" id="pn-add"${readOnly?' hidden':''}>+ Repas / boisson</button></div>
    <div id="pn-list"${showJournal?'':' hidden'}></div>
    <div id="pn-editor" class="pn-editor" hidden>
      <h4 id="pn-editor-title">Déclarer un repas</h4>
      <section id="pn-sim-panel" class="pn-chart" hidden aria-label="Simulation nutritionnelle">
       <strong>Simulation · non enregistrée</strong>
       <p class="pd-help">Décris le repas ou sélectionne une photo ci-dessous. Rien ne sera ajouté au journal ni au score avant validation. La description et/ou la photo sont envoyées à OpenAI uniquement quand tu demandes une estimation.</p>
       <label>Description du repas<input id="pn-sim-description" type="text" maxlength="160" placeholder="Ex. assiette de riz et poisson" autocomplete="off"></label>
       <button type="button" class="pd-secondary" id="pn-sim-estimate">Estimer la simulation</button>
       <p class="pd-message" id="pn-sim-result" role="status" aria-live="polite"></p>
       <p id="pn-sim-energy" aria-live="polite"></p>
      </section>
      <label>Moment<select form="pd-meal-form" id="pn-type">${N.TYPES.map(t=>'<option>'+esc(t)+'</option>').join('')}</select></label>
      <div class="pn-camera"><label for="pn-camera-file">📷 Prendre une photo</label><input id="pn-camera-file" form="pd-meal-form" type="file" accept="image/*" capture="environment"><label for="pn-gallery-file">Choisir une image</label><input id="pn-gallery-file" form="pd-meal-form" type="file" accept="image/*"></div>
      <div id="pn-preview" hidden></div><p id="pn-photo-state" class="pd-help"></p>
      <button type="button" class="pd-secondary" id="pn-remove-photo" hidden>Retirer la photo</button>
      ${compact?`<p class="pd-help">${store.analysisEnabled?(readOnly?'':'Si l’analyse est désactivée ou incertaine, tu peux saisir les apports à la main.'):'La photo seule ne modifie pas les apports. Renseigne les grammes connus pour alimenter le graphique.'}</p>`:''}
      ${store.estimateText&&!readOnly?`<details class="pn-references" id="pn-text-estimate">
       <summary>Estimer sans photo</summary>
       <label>Aliment et portion<input id="pn-text-description" type="text" maxlength="160" placeholder="Ex. cappuccino, 150 ml, lait entier, sans sucre" autocomplete="off"></label>
       <p class="pd-help">Seul ce texte est envoyé à OpenAI, sans la photo ni le journal. Les valeurs proposées ne sont ajoutées aux totaux qu’à l’enregistrement.</p>
       <button type="button" class="pd-secondary" id="pn-text-submit">Envoyer la description et estimer</button>
       <p class="pd-message" id="pn-text-result" role="status"></p>
      </details>`:''}
      <p class="pd-help">Photo facultative, conservée dans ton espace privé. Les chiffres ci-dessous correspondent à la portion consommée ; laisse vide si tu ne sais pas. Les glucides excluent les fibres ; pour les boissons, indique le volume et l’alcool (0 g si sans alcool).</p>
      <div class="pd-columns">${Object.entries(N.FIELDS).map(([k,[label,unit,max]])=>`<label>${label} (${unit})<input form="pd-meal-form" id="pn-${k}" type="number" step="any" min="0" max="${max}" inputmode="decimal" placeholder="—"></label>`).join('')}</div>
      <label>Origine des chiffres<select form="pd-meal-form" id="pn-source"><option value="unknown">Non précisée</option><option value="label">Étiquette / table nutritionnelle</option><option value="estimate">Estimation</option></select></label>
      <details class="pn-references" id="pn-name-settings"><summary>Ajouter un nom (facultatif)</summary><label>Nom du repas<input form="pd-meal-form" id="pn-name" maxlength="160" placeholder="Ex. clémentine ou salade"></label></details>
      ${store.estimateText&&!readOnly?`<button type="button" class="pd-secondary" id="pn-name-estimate" hidden></button><p class="pd-help" id="pn-name-estimate-help" hidden>Seul ce texte est envoyé à OpenAI, sans la photo ni le journal. Les valeurs proposées ne sont ajoutées aux totaux qu’à l’enregistrement.</p><p class="pd-message" id="pn-name-estimate-result" role="status" aria-live="polite"></p>`:''}
      <label>Note facultative<textarea form="pd-meal-form" id="pn-notes" maxlength="500" rows="2" placeholder="Ex. cappuccino, 150 mL"></textarea></label>
      ${store.canRetry&&!readOnly?`<label class="pd-help" id="pn-share-note-label" hidden><input type="checkbox" id="pn-share-note"> Joindre cette note à l’analyse OpenAI de la photo (facultatif)</label>`:''}
      <button type="button" id="pn-save" class="pd-primary">Enregistrer le repas</button><button type="button" id="pn-cancel" class="pd-secondary">Annuler</button>
    </div>
    <p id="pn-message" class="pd-message" role="status">Chargement des repas…</p>
   </section>`;
  const clean160=t=>String(t||'').replace(/[\x00-\x1f\x7f]+/g,' ').trim().slice(0,160);
  // Texte décrivant l'aliment : le nom s'il est personnalisé, sinon la note.
  function rowText(r){const title=r?.name&&![r.type,N.defaultMealName(r.type)].includes(r.name)?r.name:'';return clean160(title||r?.notes);}
  function editorText(){return clean160($('name').value)||clean160($('notes').value);}
  function refreshSuggest(){
   const b=$('name-estimate');if(!b)return;
   const text=editorText(),empty=N.ENERGY_KEYS.every(k=>$(k).value==='');
   const show=!simulation&&text.length>=2&&(empty||$('type').value==='Boisson'&&$('alcohol').value==='')&&!busy&&loaded;
   b.hidden=!show;$('name-estimate-help').hidden=!show;
   if(show)b.textContent='✨ Estimer les apports de « '+(text.length>40?text.slice(0,40)+'…':text)+' »';
  }
  const estimateError=e=>e?.message==='authentication_required'?'Session expirée : reconnecte-toi puis réessaie. Ton repas reste conservé.':e?.message==='analysis_timeout'||e?.name==='AbortError'?'Le service n’a pas répondu à temps. Réessaie ou saisis les apports à la main.':'Estimation indisponible. Tu peux toujours saisir les apports à la main.';
  function message(t,err=false){if(!valid())return;$('message').textContent=t;$('message').classList.toggle('pd-error',err);}
  function lock(b){busy=b;if(!valid())return;el.querySelectorAll('button,input,textarea,select').forEach(x=>x.disabled=b||!loaded);if(!energyGoalAvailable)el.querySelectorAll('#pn-energy-settings input,#pn-energy-settings select,#pn-energy-settings button').forEach(x=>x.disabled=true);if(!referenceAvailable)el.querySelectorAll('#pn-reference-settings input,#pn-reference-settings select,#pn-reference-settings button').forEach(x=>x.disabled=true);onBusy(b);}
  function render(){
   if(!valid())return;
   const totals=N.totals(rows);
   renderChart(totals);
   renderEnergy();
   const water=totals.water,alcohol=totals.alcohol;
   $('totals').innerHTML=`<div class="pn-metric pn-water"><small>Eau bue</small><strong>${water.total===null?'—':fmt(water.total)+' mL'}</strong><span>${water.count}/${rows.length} renseignés${water.estimated?' · '+water.estimated+' est.':''}</span></div><div class="pn-metric"><small>Alcool (hors score des apports)</small><strong>${alcohol.total===null?'—':fmt(alcohol.total)+' g'}</strong><span>${alcohol.count}/${rows.length} renseignés</span></div>`;
   $('list').innerHTML=rows.length?rows.map(r=>`<article class="pn-meal"><div><strong>${esc(r.name)}</strong><small>${esc(r.type)} · ${esc(sourceLabel[r.source])}</small></div><p>${Object.entries(N.FIELDS).filter(([k])=>r[k]!=null).map(([k,[label,unit]])=>esc(label)+' '+fmt(r[k])+' '+unit).join(' · ')||'Apports non renseignés'}</p>${r.notes?'<p>'+esc(r.notes)+'</p>':''}${r.analysis?`<p class="pd-help">${photoStatus(r.analysis)}</p>`:''}<div class="pn-actions">${!readOnly&&store.estimateText&&!r.hasPhoto&&(N.CHART_KEYS.every(k=>r[k]===null)||r.type==='Boisson'&&r.alcohol==null)&&rowText(r).length>=2?`<button type="button" class="pd-secondary" data-action="estimate-text" data-id="${r.id}">Estimer les apports</button>`:''}${r.hasPhoto?`<button type="button" class="pd-secondary" data-action="photo" data-id="${r.id}">Voir la photo</button>`:''}${!readOnly&&store.canRetry&&optedIn&&r.hasPhoto&&r.analysis?.state!=='queued'&&(r.analysis?.state!=='ready'||r.type==='Boisson'&&r.alcohol==null)&&(N.CHART_KEYS.some(k=>r[k]===null)||r.type==='Boisson'&&r.alcohol==null)?`<button type="button" class="pd-secondary" data-action="analyze" data-id="${r.id}">Analyser la photo</button>${r.notes?.trim().length>=2?`<button type="button" class="pd-secondary" data-action="analyze-note" data-id="${r.id}">Analyser photo + note (OpenAI)</button>`:''}`:''}${readOnly?'':`<button type="button" class="pd-secondary" data-action="edit" data-id="${r.id}">Modifier</button><button type="button" class="pd-secondary" data-action="delete" data-id="${r.id}">Supprimer</button>`}</div><p class="pd-message" data-estimate-feedback="${r.id}" role="status" aria-live="polite"></p><div class="pn-view" data-img="${r.id}" hidden></div></article>`).join(''):'<p class="pd-help">Aucun repas déclaré pour cette journée.</p>';
  }
  function renderEnergy(){
   const summary=N.energySummary(rows),zone=readOnly?null:N.energyZone(summary,energyGoal);
   const statuses={below:'Sous ta zone',within:'Dans ta zone',above:'Au-dessus de ta zone'};
   const total=summary.total===null?'Aucune estimation':fmt(summary.total)+' kcal';
   const limits=readOnly||energyGoal.min===null?'':fmt(energyGoal.min)+' à '+fmt(energyGoal.max)+' kcal/j';
   const annotation=summary.total===null?'Renseigne les apports d’un repas pour obtenir une estimation.':summary.partial?'Estimation partielle : certains apports sont manquants.':'D’après les repas renseignés, alcool inclus lorsqu’il est connu. Pas nécessairement toute la journée.';
   const detail=N.ENERGY_KEYS.filter(k=>summary.byNutrient[k]!=null).map(k=>N.FIELDS[k][0]+' '+fmt(summary.byNutrient[k])+' kcal').join(' · ');
   $('energy').innerHTML=`<div class="pn-chart-heading"><strong>Énergie du jour</strong><small>Estimation</small></div>
    <p><strong>${esc(total)}</strong>${zone?' · '+esc(statuses[zone]):''}</p>
    ${limits?`<p class="pd-help">Ta zone : ${esc(limits)}.</p>`:''}
    ${detail?`<p class="pd-help">${esc(detail)}</p>`:''}<p class="pd-help">${esc(annotation)}</p>`;
  }
  function showEnergyGoal(){
   for(const k of ['objective','weight','age','min','max'])if($('energy-'+k))$('energy-'+k).value=energyGoal[k]??'';
  }
  $('energy-save')?.addEventListener('click',async()=>{
   if(!valid()||busy||!loaded||!energyGoalAvailable)return;
   const status=$('energy-message');status.classList.remove('pd-error');
   try{
    const goal=N.parseEnergyGoal(Object.fromEntries(['objective','weight','age','min','max'].map(k=>[k,$('energy-'+k).value])));
    lock(true);status.textContent='Enregistrement…';
    const saved=await store.saveEnergyGoal(goal);
    if(valid()){energyGoal=saved;showEnergyGoal();renderEnergy();renderReferenceProposal();status.textContent='Repère calorique enregistré.';void onChange();}
   }catch(err){
    if(valid()){status.textContent=err?.message||'Repère indisponible.';status.classList.add('pd-error');}
   }finally{if(valid())lock(false);}
  });
  function renderReferenceProposal(){
   const box=$('reference-proposal');
   if(!box)return;
   box.hidden=readOnly||!referenceAvailable||reference.mode!=='none';
   if(box.hidden)return;
   const proposal=energyGoalAvailable?N.suggestReference(energyGoal,reference):null;
   const missing=energyGoalAvailable&&(!energyGoal.objective||!energyGoal.weight||!energyGoal.age);
   const intro='Tes repas sont conservés. Le score Nutrition se calcule dès que tu as validé des repères.';
   box.innerHTML=proposal?
    `<strong>Proposition issue de ton profil sportif</strong><p class="pd-help">${intro} Exemple de l’atelier sportif adapté au poids de forme (adulte 18–64 ans). Ce n’est pas une prescription.</p><p>${N.CHART_KEYS.map(k=>esc(N.FIELDS[k][0])+' '+fmt(proposal[k])+' g/j').join(' · ')}</p><button type="button" class="pd-secondary" data-reference-action="proposal">Examiner la proposition</button>`:
    `<strong>Repères nutritionnels à définir</strong><p class="pd-help">${intro} ${!energyGoalAvailable?'Profil indisponible. Actualise pour le relire.':missing?'Complète uniquement les informations manquantes : objectif, poids de forme, âge.':'Aucune proposition chiffrée documentée pour ce profil. Indique les repères personnels qui te conviennent.'}</p>${missing?'<button type="button" class="pd-secondary" data-reference-action="profile">Compléter mon profil</button>':''}<button type="button" class="pd-secondary" data-reference-action="manual">Choisir mes repères</button>`;
   box.querySelectorAll('button').forEach(button=>button.disabled=busy||!loaded);
  }
  $('reference-proposal')?.addEventListener('click',e=>{
   const action=e.target.closest('button')?.dataset.referenceAction;
   if(!valid()||busy||!loaded||!referenceAvailable||reference.mode!=='none'||!action)return;
   if(action==='profile'){
    const panel=$('energy-settings');panel.open=true;panel.scrollIntoView({block:'center'});
    $('energy-'+(!energyGoal.objective?'objective':!energyGoal.weight?'weight':'age'))?.focus();return;
   }
   const panel=$('reference-settings');
   if(action==='proposal'){
    const proposal=N.suggestReference(energyGoal,reference);if(!proposal)return;
    $('reference-mode').value='custom';$('reference-custom').hidden=false;
    for(const k of N.CHART_KEYS)$('ref-'+k).value=proposal[k];
    referenceDirty=true;$('reference-message').textContent='Vérifie ou ajuste les valeurs, puis applique le repère pour calculer ton score.';
   }
   panel.open=true;panel.scrollIntoView({block:'center'});
  });
  function renderChart(totals=N.totals(rows)){
   $('chart').innerHTML=chartMarkup(N.chartModel(totals,reference),reference,rows.length,!readOnly);
   renderReferenceProposal();
  }
  function showReference(){
   $('reference-mode').value=reference.mode;
   $('reference-custom').hidden=reference.mode!=='custom';
   for(const k of N.CHART_KEYS)$('ref-'+k).value=reference.mode==='custom'?reference[k]:'';
   referenceDirty=false;
  }
  $('reference-mode').addEventListener('change',()=>{$('reference-custom').hidden=$('reference-mode').value!=='custom';referenceDirty=true;});
  $('reference-custom').addEventListener('input',()=>{referenceDirty=true;});
  $('reference-save').addEventListener('click',async()=>{
   if(!valid()||busy||!loaded||!referenceAvailable)return;
   const msg=$('reference-message');let clean;
   try{clean=N.parseReference({mode:$('reference-mode').value,...Object.fromEntries(N.CHART_KEYS.map(k=>[k,$('ref-'+k).value]))});}
   catch(err){msg.textContent=err.message;msg.classList.add('pd-error');return;}
   lock(true);msg.textContent='Enregistrement…';msg.classList.remove('pd-error');
   try{const saved=await store.saveReference(clean);if(!valid())return;reference=saved;showReference();renderChart();msg.textContent='Repère enregistré.';void onChange();}
   catch(_){if(valid()){msg.textContent='Enregistrement impossible. Réessaie.';msg.classList.add('pd-error');}}
   finally{if(valid())lock(false);}
  });
  function showPhoto(data){const box=$('preview');box.replaceChildren();box.hidden=!data;if(data){const image=document.createElement('img');image.alt='Photo du repas sélectionnée';image.src=data;box.append(image);}}
  function showShareNote(){if($('share-note')){$('share-note-label').hidden=simulation||!optedIn||typeof photo!=='string';if($('share-note-label').hidden)$('share-note').checked=false;}}
  function open(row,quickType,simulate=false){
   if(!valid()||busy||!loaded)return;
   if(dirty&&!confirm('Abandonner la saisie de repas en cours ?'))return;
   editing=row||null;draftId=row?.id||crypto.randomUUID();photo=undefined;photoToken++;dirty=false;simulation=simulate;
   $('editor').hidden=false;$('editor-title').textContent=simulation?'Simuler un repas':row?'Modifier le repas':'Déclarer un repas';
   $('sim-panel').hidden=!simulation;$('sim-description').value='';$('sim-result').textContent='';$('sim-energy').textContent='';
   $('save').textContent=simulation?'Valider et enregistrer le repas':'Enregistrer le repas';
   if($('text-estimate'))$('text-estimate').hidden=simulation;
   $('type').value=row?.type||quickType||'Déjeuner';
   const title=row?.name&&![row.type,N.defaultMealName(row.type)].includes(row.name)?row.name:'';
   $('name').value=title;$('name-settings').open=!!title;$('source').value=row?.source||'unknown';$('notes').value=row?.notes||'';
   for(const k of Object.keys(N.FIELDS))$(k).value=row?.[k]??'';
   if($('text-estimate')){$('text-estimate').open=false;$('text-description').value=(title||row?.notes||'').replace(/[\x00-\x1f\x7f]+/g,' ').slice(0,160);$('text-result').textContent='';}
   if($('name-estimate-result'))$('name-estimate-result').textContent='';
   $('camera-file').value='';$('gallery-file').value='';showPhoto(null);$('photo-state').textContent=row?.hasPhoto?'Photo existante conservée.':'';$('remove-photo').hidden=!row?.hasPhoto;
   showShareNote();refreshSuggest();
   if(!quickType)$('type').focus();
   return true;
  }
  function reset(){editing=null;draftId=null;photo=undefined;photoToken++;dirty=false;simulation=false;$('editor').hidden=true;$('sim-description').value='';$('sim-result').textContent='';$('sim-energy').textContent='';showPhoto(null);}
  const events=el.querySelector('.pn-panel');
  events.addEventListener('input',e=>{e.stopPropagation();if(e.target.closest('#pn-editor'))dirty=true;});
  events.addEventListener('change',e=>{e.stopPropagation();if(e.target.closest('#pn-editor'))dirty=true;});
  events.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT'){e.preventDefault();}});
  $('add').addEventListener('click',()=>open(null));
  $('simulate')?.addEventListener('click',()=>{if(open(null,null,true)){$('editor').scrollIntoView({block:'nearest'});$('sim-description').focus();}});
  if(compact&&!readOnly){
   function showTypes(show,focus=false){
    $('quick-types').hidden=!show;
    $('quick').setAttribute('aria-expanded',String(show));
    if(focus)$('quick-types').querySelector('button').focus();
   }
   $('quick').addEventListener('click',()=>{if(valid()&&!busy&&loaded){const show=$('quick-types').hidden;showTypes(show,show);}});
   $('quick-types').addEventListener('click',e=>{
    const button=e.target.closest('button[data-meal-type]');
    if(!button||!open(null,button.dataset.mealType))return;
    showTypes(false);
    // Garder le clic natif dans le geste utilisateur, notamment sur Safari iOS.
    $('camera-file').click();
    $('editor').scrollIntoView({block:'nearest'});
   });
  }
  $('cancel').addEventListener('click',()=>{if(!dirty||confirm('Abandonner cette saisie ?'))reset();});
  for(const key of ['camera-file','gallery-file'])$(key).addEventListener('change',async e=>{
   const file=e.target.files[0];if(!file||busy||!valid())return;const token=++photoToken;lock(true);message('Compression locale de la photo…');
   try{const data=await compress(file);if(valid()&&token===photoToken){photo=data;dirty=true;if(simulation)clearSimulationValues();showPhoto(data);showShareNote();$('photo-state').textContent=simulation?'Photo prête pour la simulation. Elle ne sera enregistrée qu’après validation.':'Photo prête. Appuie sur « Enregistrer le repas » pour la garder dans ton journal.';$('remove-photo').hidden=false;message('');}}
   catch(_){message('Image illisible ou trop volumineuse. Essaie une photo JPEG.',true);}
   finally{if(valid())lock(false);}
  });
  $('remove-photo').addEventListener('click',()=>{photo=null;dirty=true;if(simulation)clearSimulationValues();showPhoto(null);showShareNote();$('photo-state').textContent='Photo retirée à l’enregistrement.';$('remove-photo').hidden=true;$('camera-file').value='';$('gallery-file').value='';});
  function simRow(){
   return N.parseMeal(date,draftId,{name:$('name').value,type:$('type').value,notes:$('notes').value||$('sim-description').value,source:$('source').value,...Object.fromEntries(Object.keys(N.FIELDS).filter(k=>!['alcohol','volumeMl'].includes(k)||$(k).value!==''||$('type').value==='Boisson'||$('volumeMl').value!=='').map(k=>[k,$(k).value]))});
  }
  function simulationEnergy(){
   if(!simulation)return;
   try{const e=N.energySummary([simRow()]);$('sim-energy').textContent=e.total===null?'Énergie : non renseignée':'Énergie estimée : '+fmt(e.total)+' kcal'+(e.partial?' (apports partiels)':'');}
   catch(_){$('sim-energy').textContent='Vérifie les quantités saisies.';}
  }
  function clearSimulationValues(){
   if(!simulation)return;
   for(const k of N.ESTIMATE_KEYS)$(k).value='';
   $('source').value='unknown';$('sim-result').textContent='';simulationEnergy();
  }
  $('sim-description').addEventListener('input',clearSimulationValues);
  for(const k of N.ESTIMATE_KEYS)$(k).addEventListener('input',simulationEnergy);
  $('sim-estimate').addEventListener('click',async()=>{
   if(!valid()||busy||!loaded||!simulation)return;
   const description=clean160($('sim-description').value),withPhoto=typeof photo==='string',out=$('sim-result');
   if(withPhoto&&(!store.previewPhoto||!optedIn)){out.textContent='Active l’analyse automatique des photos pour simuler cette photo, ou retire-la et utilise la description.';return;}
   if(!withPhoto&&description.length<2){out.textContent='Décris ton repas ou choisis une photo.';return;}
   lock(true);out.textContent='Estimation en cours…';
   try{
    const result=withPhoto?await store.previewPhoto(photo,description.length>=2?description:undefined):await store.estimateText(description);
    if(!valid()||!simulation)return;
    if(result?.state==='limited'){out.textContent='Limite quotidienne d’analyses atteinte.';return;}
    if(result?.state==='uncertain'){out.textContent=result.detail==='portion_needed'?'Précise la portion ou la composition.':'Aliment non reconnu. Précise la description.';return;}
    if(result?.state!=='ready')throw Error('analyse');
    const proposed=N.textSuggestion(Object.fromEntries(N.ESTIMATE_KEYS.map(k=>[k,''])),result.estimate);
    if(!Object.keys(proposed).length)throw Error('analyse');
    for(const k of N.ESTIMATE_KEYS)$(k).value=proposed[k]??'';
    $('source').value='estimate';dirty=true;simulationEnergy();
    const portion=result.detail==='standard_portion'?(result.estimate?.volumeMl>0?fmt(result.estimate.volumeMl)+' mL':Number.isFinite(result.portionGrams)?fmt(result.portionGrams)+' g':''):'',standard=!!portion;
    out.textContent=(standard?'Portion supposée : '+portion+'. ':'')+'Estimation modifiable, non enregistrée.';
   }catch(e){if(valid())out.textContent=estimateError(e);}
   finally{if(valid()){lock(false);refreshSuggest();}}
  });
  async function runTextEstimate(description,out,focusEl){
   if(!valid()||busy||!loaded||simulation)return;
   const msg={set textContent(t){out(t);}};
   if(description.length<2||description.length>160){msg.textContent='Décris l’aliment et, si possible, la portion.';focusEl?.focus();return;}
   const draft=Object.fromEntries(N.ESTIMATE_KEYS.map(k=>[k,$(k).value]));
   if(N.ENERGY_KEYS.every(k=>draft[k]!=='')){msg.textContent='Tous les apports sont déjà renseignés.';return;}
   lock(true);msg.textContent='Estimation en cours…';
   try{
    const result=await store.estimateText(description);if(!valid())return;
    if(result?.state==='limited'){msg.textContent='Limite quotidienne d’analyses atteinte.';return;}
    if(result?.state==='uncertain'){msg.textContent=result.detail==='portion_needed'?'Précise la portion ou la composition.':'Aliment non reconnu. Précise la description.';return;}
    if(result?.state!=='ready')throw Error('analyse');
    const proposed=Object.entries(N.textSuggestion(draft,result.estimate));
    if(!proposed.length){msg.textContent='Aucun apport supplémentaire à proposer.';return;}
    for(const [key,value] of proposed)$(key).value=value;
    if(N.CHART_KEYS.every(k=>draft[k]==='')&&$('source').value==='unknown')$('source').value='estimate';
    dirty=true;
    const portion=result.detail==='standard_portion'?(result.estimate?.volumeMl>0?fmt(result.estimate.volumeMl)+' mL':Number.isFinite(result.portionGrams)?fmt(result.portionGrams)+' g':''):'',standard=!!portion;
    msg.textContent=standard?'Portion supposée : '+portion+'. Vérifie les valeurs, puis enregistre le repas.':'Estimation proposée. Vérifie les valeurs, puis enregistre le repas.';
   }catch(e){if(valid())msg.textContent=estimateError(e);}
   finally{if(valid()){lock(false);refreshSuggest();}}
  }
  $('text-submit')?.addEventListener('click',()=>runTextEstimate($('text-description').value.trim(),t=>{$('text-result').textContent=t;},$('text-description')));
  $('name-estimate')?.addEventListener('click',()=>runTextEstimate(editorText(),t=>{const node=$('name-estimate-result');if(node)node.textContent=t;message(t);},null));
  for(const key of ['name','notes','type',...N.ESTIMATE_KEYS])$(key).addEventListener('input',refreshSuggest);
  $('save').addEventListener('click',async()=>{
   if(!valid()||busy||!loaded)return;
   let row;try{row=simulation?simRow():N.parseMeal(date,draftId,{name:$('name').value,type:$('type').value,notes:$('notes').value,source:$('source').value,...Object.fromEntries(Object.keys(N.FIELDS).filter(k=>!['alcohol','volumeMl'].includes(k)||$(k).value!==''||$('type').value==='Boisson'||$('volumeMl').value!=='').map(k=>[k,$(k).value]))});}catch(err){message(err.message,true);return;}
   if(simulation&&N.ENERGY_KEYS.every(k=>row[k]==null)&&row.water===null&&row.volumeMl==null){message('Estime ou renseigne les apports avant de valider la simulation.',true);return;}
   lock(true);message('Enregistrement…');
   try{const saved=await store.save(row,photo,{analyze:optedIn,shareNote:$('share-note')?.checked===true,skipAnalysis:simulation});if(!valid())return;rows=rows.filter(r=>r.id!==saved.id).concat(saved);reset();render();message(saved.analysis?.state==='queued'?'Photo enregistrée · analyse en cours.':saved.hasPhoto&&N.CHART_KEYS.every(k=>saved[k]===null)?'Photo enregistrée. Saisis les apports pour mettre le graphique à jour.':'Repas enregistré · compteurs actualisés.');void onChange();}
   catch(_){message('Enregistrement impossible. La saisie reste disponible.',true);}
   finally{if(valid())lock(false);}
  });
  $('list').addEventListener('click',async e=>{
   const btn=e.target.closest('button[data-action]');if(!btn||!valid()||busy)return;const row=rows.find(r=>r.id===btn.dataset.id);if(!row)return;
   if(['analyze','analyze-note'].includes(btn.dataset.action)){
    const shareNote=btn.dataset.action==='analyze-note';
    if(shareNote&&!confirm('Envoyer cette note alimentaire avec la photo à OpenAI ?'))return;
    lock(true);
    try{const saved=await store.analyzeExisting(date,row.id,{shareNote});if(!valid())return;rows=rows.map(r=>r.id===row.id?saved:r);render();message('Photo enregistrée · analyse en cours.');void onChange();}
    catch(err){message(err?.message||'Analyse indisponible.',true);}finally{if(valid())lock(false);}
    return;
   }
   if(btn.dataset.action==='estimate-text'){
    const description=rowText(row);
    const report=(t,err=false)=>{if(!valid())return;const feedback=el.querySelector('[data-estimate-feedback="'+row.id+'"]');if(feedback){feedback.textContent=t;feedback.classList.toggle('pd-error',err);}message(t,err);};
    lock(true);report('Estimation en cours…');
    try{
     const result=await store.estimateText(description);if(!valid())return;
     if(result?.state==='limited'){report('Limite quotidienne d’analyses atteinte.',true);return;}
     if(result?.state==='uncertain'){report(result.detail==='portion_needed'?'Portion non déterminable : indique un nombre, une taille ou une portion habituelle, puis réessaie.':'Aliment non reconnu. Précise le nom.',true);return;}
     if(result?.state!=='ready')throw Error('analyse');
     const draft=Object.fromEntries(N.ESTIMATE_KEYS.map(k=>[k,row[k]==null?'':row[k]]));
     const proposed=N.textSuggestion(draft,result.estimate);
     if(!Object.keys(proposed).length){report('Aucun apport à proposer.',true);return;}
     const saved=await store.save({...row,...proposed,source:'estimate'},undefined);if(!valid())return;
     rows=rows.map(r=>r.id===row.id?saved:r);render();
     const portion=result.detail==='standard_portion'?(result.estimate?.volumeMl>0?fmt(result.estimate.volumeMl)+' mL':Number.isFinite(result.portionGrams)?fmt(result.portionGrams)+' g':''):'',standard=!!portion;
     report((standard?'Portion supposée : '+portion+'. ':'')+'Estimation enregistrée pour « '+description+' ». Modifiable à tout moment.');void onChange();
    }catch(e){if(valid())report(estimateError(e),true);}
    finally{if(valid())lock(false);}
    return;
   }
   if(btn.dataset.action==='edit'){open(row);return;}
   if(btn.dataset.action==='delete'){
    if(!confirm('Supprimer ce repas et sa photo ?'))return;lock(true);
    try{await store.remove(date,row.id);if(!valid())return;if(editing?.id===row.id)reset();rows=rows.filter(r=>r.id!==row.id);render();message('Repas supprimé.');void onChange();}
    catch(_){message('Suppression impossible.',true);}finally{if(valid())lock(false);}return;
   }
   const box=el.querySelector('[data-img="'+row.id+'"]');if(!box.hidden){box.hidden=true;box.replaceChildren();btn.textContent='Voir la photo';return;}
   lock(true);
   try{const data=await store.photo(date,row.id);if(!valid())return;if(!data)throw Error();const image=document.createElement('img');image.alt='Photo du repas';image.src=data;box.replaceChildren(image);box.hidden=false;btn.textContent='Masquer la photo';}
   catch(_){message('Photo indisponible.',true);}finally{if(valid())lock(false);}
  });
  function refreshAnalysis(){
   clearTimeout(watchTimer);
   watchTimer=setTimeout(async()=>{
    const k=++watchSerial;
    try{
     const fresh=await store.list(date);
     if(!valid()||k!==watchSerial||JSON.stringify(rows)===JSON.stringify(fresh))return;
     const settled=fresh.filter(r=>r.analysis&&r.analysis.state!=='queued'&&!rows.some(x=>x.id===r.id&&x.analysis?.state===r.analysis.state&&x.analysis.revision===r.analysis.revision));
     rows=fresh;render();
     if(settled.length&&!fresh.some(r=>r.analysis?.state==='queued')){
      const latest=settled.at(-1).analysis;
      message(latest.state==='ready'?'Analyse terminée · graphique actualisé.':photoStatus(latest));
     }
     void onChange();
    }catch(_){}
   },180);
  }
  function showOptIn(){if($('analysis-toggle'))$('analysis-toggle').textContent=optedIn?'Désactiver l’analyse automatique':'Activer l’analyse automatique';}
  $('analysis-toggle')?.addEventListener('click',async()=>{
   if(!valid()||busy||!loaded)return;
   if(!optedIn&&!confirm('Autoriser l’envoi à OpenAI des prochaines photos de repas que tu enregistres ?'))return;
   lock(true);
   try{await store.setAnalysisConsent(!optedIn);if(valid()){optedIn=!optedIn;showOptIn();showShareNote();render();$('analysis-status').textContent=optedIn?'Analyse activée pour les prochaines photos.':'Analyse désactivée.';}}
   catch(_){if(valid())$('analysis-status').textContent='Réglage non enregistré. Réessaie.';}
   finally{if(valid())lock(false);}
  });
  lock(true);(async()=>{try{const [meals,pref,enabled,energy]=await Promise.all([store.list(date),store.getReference().then(p=>({p,ok:true}),()=>({p:N.parseReference(),ok:false})),store.analysisEnabled&&!readOnly?store.getAnalysisConsent().catch(()=>false):false,!readOnly?store.getEnergyGoal().then(goal=>({goal,ok:true}),()=>({goal:N.parseEnergyGoal(),ok:false})):{goal:N.parseEnergyGoal(),ok:false}]);if(!valid())return;rows=meals;energyGoal=energy.goal;energyGoalAvailable=energy.ok;showEnergyGoal();if(!readOnly&&!energy.ok)$('energy-message').textContent='Repère calorique indisponible. Actualise pour réessayer.';reference=pref.p;referenceAvailable=pref.ok;showReference();if(!pref.ok)$('reference-message').textContent='Repère indisponible : affichage en grammes. Actualise pour réessayer.';loaded=true;optedIn=enabled;showOptIn();render();message('');if(store.analysisEnabled&&!readOnly)watchStop=store.watch(date,refreshAnalysis);if(!readOnly&&initialReference){if(!$('reference-proposal').hidden){$('reference-proposal').scrollIntoView({block:'center'});}else{$('reference-settings').open=true;$('reference-settings').scrollIntoView({block:'center'});}} }catch(_){message('Lecture des repas impossible. Actualise pour réessayer.',true);}finally{if(valid()){lock(false);if(!readOnly&&initialEditor&&open(null))$('editor').scrollIntoView({block:'nearest'});}}})();
  return {isDirty:()=>dirty||referenceDirty,isBusy:()=>busy,close(){closed=true;clearTimeout(watchTimer);watchStop?.();photo=undefined;rows=[];el.replaceChildren();}};
 }
 return {createStore,mount,compress,chartMarkup};
});
