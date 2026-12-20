/* Le Général — journal Performance durable. Aucune donnée locale, aucune télémétrie.
   Dépendances existantes : Firebase compat et HealthLogic. */
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./performance-logic.js'),require('./health-logic.js'),require('./nutrition-ui.js'));
  else root.PerformanceUI=factory(root.PerformanceLogic,root.HealthLogic,root.NutritionUI);
})(typeof self!=='undefined'?self:this,function(P,H,N){
  'use strict';
  const labels={sleep:'Sommeil',nutrition:'Nutrition',activity:'Activité physique'};
  const stateLabel={done:'Fait',partial:'En partie',no:'Pas fait'};
  const goalId='performance-settings';
  const fmt=n=>n===null||n===undefined?'—':Number(n).toLocaleString('fr-FR',{maximumFractionDigits:2});
  const dayFmt=d=>new Date(d+'T12:00:00').toLocaleDateString('fr-FR',{weekday:'short',day:'numeric',month:'short'});
  const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  // Toutes les opérations capturent l'UID du titulaire et vérifient la session.
  // Le chemin data est déjà protégé par les règles Firestore existantes.
  function createStore(db,documentId,uid,getUid){
    if(!uid||getUid()!==uid)throw Error('Connexion requise.');
    const check=()=>{if(getUid()!==uid)throw Error('Session terminée.');};
    const owner=()=>{check();return db.collection('users').doc(uid);};
    const data=()=>owner().collection('data');
    const read=async q=>{const snap=await q.get({source:'server'});check();return snap;};
    const range=(from,to)=>data().orderBy(documentId).startAt(P.dayId(from)).endAt(P.dayId(to));
    const nutrition=N.createStore(db,documentId,uid,getUid);
    return {nutrition,
      async loadJournal(from,to){
        const snap=await read(range(from,to));const result={};
        snap.forEach(doc=>{const d=P.dateFromId(doc.id);if(d){const row=P.readDay(d,doc.data());if(!row)throw Error('Une journée du journal est illisible.');result[d]=row;}});
        return result;
      },
      async loadSteps(from,to){
        const snap=await read(owner().collection('healthSteps').where('date','>=',from).where('date','<=',to));const result={};
        snap.forEach(doc=>{if(H.isValidStepsDoc(doc.id,doc.data()))result[doc.id]=doc.data();});
        return result;
      },
      async getGoals(){const doc=await read(data().doc(goalId));return P.parseGoals(doc.exists?doc.data():{});},
      async saveDay(row){const clean=P.parseDay(row.date,row);check();await data().doc(P.dayId(clean.date)).set(clean);check();},
      async deleteDay(date){check();const refs=[data().doc(P.dayId(date)),data().doc('piliers-v1-'+date),...await nutrition.refs(date)];for(let i=0;i<refs.length;i+=400){check();const batch=db.batch();refs.slice(i,i+400).forEach(ref=>batch.delete(ref));await batch.commit();check();}},
      async saveGoals(goals){const clean=P.parseGoals(goals);check();await data().doc(goalId).set(clean);check();},
      async eraseJournal(){
        const snap=await read(data().orderBy(documentId).startAt(P.PREFIX).endAt(P.PREFIX+'\uf8ff'));
        const refs=[];snap.forEach(doc=>{if(P.dateFromId(doc.id))refs.push(doc.ref);});
        const cockpit=await read(data().orderBy(documentId).startAt('piliers-v1-').endAt('piliers-v1-\uf8ff'));
        cockpit.forEach(doc=>refs.push(doc.ref));
        refs.push(data().doc(goalId),...await nutrition.refs());
        for(let i=0;i<refs.length;i+=400){check();const batch=db.batch();refs.slice(i,i+400).forEach(ref=>batch.delete(ref));await batch.commit();check();}
      }
    };
  }
  let active=null;
  function close(){if(active){active.nutrition?.close();active.root.replaceChildren();active=null;}}
  const statusOptions='<option value="">Non renseignée</option><option value="done">Faite</option><option value="partial">En partie</option><option value="no">Pas faite</option>';
  function mount(el,{uid,getUid,store}){
    close();
    if(!uid||getUid()!==uid){el.textContent='Connectez-vous pour accéder à votre journal personnel.';return;}
    const now=new Date(), days=H.lastDays(now,30), today=days[days.length-1];
    const c={root:el,uid,store,days,today,selected:today,journal:{},steps:{},goals:P.parseGoals({}),period:7,loaded:false,stepsState:'loading',busy:false,dirty:false,goalsDirty:false,nutrition:null,nutritionBusy:false};
    active=c;
    const valid=()=>active===c&&getUid()===uid;
    const $=id=>el.querySelector('#'+id);
    el.innerHTML=`
      <div class="pd-intro"><div class="pd-eyebrow">MON CAPITAL SANTÉ</div><h3>Mes habitudes, jour après jour</h3><p>Un journal personnel sur trois axes. Renseignez seulement ce que vous souhaitez suivre.</p><span class="pd-private">🔒 Privé · aucun partage avec le foyer</span></div>
      <div class="pd-toolbar"><label for="pd-date">Journée</label><input id="pd-date" type="date" min="${days[0]}" max="${today}" value="${today}"><button type="button" class="pd-secondary" id="pd-refresh">Actualiser</button></div>
      <p class="pd-message" id="pd-load-status" role="status">Chargement du journal…</p>
      <form id="pd-form" autocomplete="off">
        <fieldset id="pd-fields" disabled>
          <article class="pd-axis pd-sleep"><div class="pd-head"><span class="pd-icon" aria-hidden="true">☾</span><div><h3>Sommeil</h3><small id="pd-sleep-source">Saisie manuelle · sommeil non connecté</small></div></div>
            <div class="pd-columns"><label>Durée (heures)<input id="pd-sleep-hours" name="sleepHours" type="number" min="0" max="24" step="any" inputmode="decimal" placeholder="—"></label><label>Qualité ressentie<select id="pd-sleep-quality" name="sleepQuality"><option value="">—</option><option value="1">1 · Très faible</option><option value="2">2 · Faible</option><option value="3">3 · Moyenne</option><option value="4">4 · Bonne</option><option value="5">5 · Très bonne</option></select></label></div>
            <label class="pd-habit"><span id="pd-label-sleep">Habitude sommeil</span><select id="pd-sleep-habit" name="sleepHabit">${statusOptions}</select></label>
          </article>
          <article class="pd-axis pd-nutrition"><div class="pd-head"><span class="pd-icon" aria-hidden="true">◉</span><div><h3>Nutrition</h3><small>Repas, apports et habitudes · saisie manuelle</small></div></div>
            <label class="pd-habit"><span id="pd-label-nutrition">Habitude nutrition</span><select id="pd-nutrition-habit" name="nutritionHabit">${statusOptions}</select></label>
            <label>Notes ou ressenti (facultatif)<textarea id="pd-nutrition-note" name="nutritionNote" maxlength="500" rows="2" placeholder="Ce qui m’a aidé aujourd’hui…"></textarea></label>
            <div id="pd-meals"></div>
          </article>
          <article class="pd-axis pd-activity"><div class="pd-head"><span class="pd-icon" aria-hidden="true">↗</span><div><h3>Activité physique</h3><small>Mes mouvements et séances</small></div></div>
            <div class="pd-sync" id="pd-steps-source" role="status">Lecture des pas…</div>
            <div class="pd-columns"><label>Activité (minutes)<input id="pd-activity-minutes" name="activityMinutes" type="number" min="0" max="1440" step="1" inputmode="numeric" placeholder="—"></label><label>Pas manuels (option)<input id="pd-manual-steps" name="manualSteps" type="number" min="0" max="200000" step="1" inputmode="numeric" placeholder="—"></label></div>
            <small class="pd-help">Les pas manuels remplacent la valeur connectée pour ce jour, sans l’effacer à la source.</small>
            <label class="pd-habit"><span id="pd-label-activity">Habitude activité</span><select id="pd-activity-habit" name="activityHabit">${statusOptions}</select></label>
          </article>
          <button type="submit" class="pd-primary">Enregistrer la journée</button>
          <button type="button" class="pd-link" id="pd-delete-day">Effacer cette journée</button>
        </fieldset>
        <p id="pd-save-status" role="status" class="pd-message"></p>
      </form>
      <form id="pd-meal-form" autocomplete="off"></form>
      <details class="pd-panel" id="pd-goal-panel"><summary>Mes trois habitudes</summary><p>Choisissez librement une habitude réaliste pour chaque axe. Sans objectif imposé.</p>
        <form id="pd-goals-form"><fieldset id="pd-goals-fields" disabled>
          <label>Sommeil<input id="pd-goal-sleep" name="sleep" maxlength="160" placeholder="Ex. préparer mon coucher"></label>
          <label>Nutrition<input id="pd-goal-nutrition" name="nutrition" maxlength="160" placeholder="Ex. prévoir les repas des jours chargés"></label>
          <label>Activité physique<input id="pd-goal-activity" name="activity" maxlength="160" placeholder="Ex. faire une pause active"></label>
          <button type="submit" class="pd-primary">Enregistrer mes habitudes</button></fieldset><p id="pd-goals-status" role="status" class="pd-message"></p>
        </form></details>
      <section class="pd-panel pd-review" aria-label="Revue des habitudes">
        <div class="pd-review-header"><h3>Ma revue</h3><div class="pd-period" aria-label="Période"><button type="button" id="pd-7" aria-pressed="true">7 j</button><button type="button" id="pd-30" aria-pressed="false">30 j</button></div></div>
        <div id="pd-summary"></div><div id="pd-history"></div>
        <p class="pd-help">— = non renseigné. La revue décrit vos observations, pas votre état de santé. Les habitudes enregistrées correspondent aux journées saisies.</p>
      </section>
      <details class="pd-panel pd-privacy"><summary>Données et confidentialité</summary><p>Les saisies sont enregistrées dans votre espace personnel Firebase, distinct des données familiales. Le journal réutilise les pas disponibles dans « Santé &amp; Équilibre » ; il ne collecte pas de données supplémentaires via le téléphone. Photos facultatives, compressées sur ton appareil et stockées séparément dans ton espace personnel ; téléchargées seulement à la demande. Aucune donnée ni photo n’est envoyée à une IA.</p><button type="button" id="pd-erase" class="pd-secondary" disabled>Effacer mon journal, repas, photos et suivi des piliers</button><p class="pd-help">Ne supprime pas les pas synchronisés ni les autres données du Général.</p></details>`;
    const fields=$('pd-form'),goalsForm=$('pd-goals-form');
    function message(id,text,error=false){if(!valid())return;const el=$(id);el.textContent=text;el.classList.toggle('pd-error',error);}
    function lock(){
      const disabled=!c.loaded||c.busy||c.nutritionBusy;
      $('pd-fields').disabled=disabled;$('pd-goals-fields').disabled=disabled;$('pd-erase').disabled=disabled;$('pd-refresh').disabled=c.busy||c.nutritionBusy;$('pd-date').disabled=c.busy||c.nutritionBusy||!c.loaded;
    }
    function mountNutrition(){
      c.nutrition?.close();c.nutritionBusy=false;
      c.nutrition=N.mount($('pd-meals'),{date:c.selected,store:store.nutrition,valid,onBusy:b=>{c.nutritionBusy=b;lock();}});
    }
    $('pd-meal-form').addEventListener('submit',e=>e.preventDefault());
    function fill(){
      if(!valid())return;
      const row=c.journal[c.selected]||P.parseDay(c.selected,{});
      for(const [k,v] of Object.entries(row)){const input=fields.elements.namedItem(k);if(input)input.value=v??'';}
      $('pd-date').value=c.selected;c.dirty=false;renderSteps();renderReview();
    }
    function fillGoals(){
      for(const k of P.AXES){goalsForm.elements.namedItem(k).value=c.goals[k];$('pd-label-'+k).textContent=c.goals[k]||'Habitude '+labels[k].toLowerCase();}
      c.goalsDirty=false;
    }
    function renderSteps(){
      if(!valid())return;
      const x=P.stepsFor(c.selected,c.journal[c.selected],c.steps[c.selected]);
      const el=$('pd-steps-source');
      if(c.stepsState==='loading')el.textContent=x.mode==='manual'?H.formatSteps(x.value)+' pas · '+x.source:'Lecture des pas…';
      else if(c.stepsState==='error')el.textContent=(x.mode==='manual'?H.formatSteps(x.value)+' pas · '+x.source+' · ':'')+'Lecture des pas indisponible. Saisie manuelle possible.';
      else el.textContent=x.value===null?'Aucun pas synchronisé pour cette journée. Saisie manuelle possible.':H.formatSteps(x.value)+' pas · '+x.source+(x.mode==='sync'?' (synchronisés)':'');
    }
    function renderReview(){
      if(!valid())return;
      $('pd-7').setAttribute('aria-pressed',String(c.period===7));$('pd-30').setAttribute('aria-pressed',String(c.period===30));
      if(!c.loaded){$('pd-summary').textContent='Journal indisponible pour le moment.';$('pd-history').replaceChildren();return;}
      const days=c.days.slice(-c.period),s=P.summarize(days,c.journal,c.steps);
      const metric=(label,value,info)=>`<div class="pd-metric"><small>${label}</small><strong>${value}</strong><span>${info}</span></div>`;
      $('pd-summary').innerHTML=`<p class="pd-coverage">${s.recordedDays} / ${days.length} journées renseignées manuellement</p><div class="pd-metrics">${metric('Sommeil moyen',s.sleepAverage===null?'—':fmt(s.sleepAverage)+' h',s.sleepDays+' j renseignés')}${metric('Activité',s.activityMinutes===null?'—':fmt(s.activityMinutes)+' min',s.activityDays+' j renseignés')}${metric('Pas cumulés',s.stepsTotal===null?'—':fmt(s.stepsTotal),s.stepsDays+' j avec données')}</div><div class="pd-habits-summary">${P.AXES.map(k=>{const a=s.habits[k];return `<div><span>${labels[k]}</span><b>${a.recorded===0?'—':a.done+' / '+a.recorded+' faites'}${a.partial?' · '+a.partial+' partielle(s)':''}</b></div>`;}).join('')}</div>`;
      const badge=v=>v?`<span class="pd-dot pd-${v}" title="${stateLabel[v]}">${stateLabel[v]}</span>`:'—';
      $('pd-history').innerHTML=`<div class="pd-table-wrap"><table class="pd-history"><thead><tr><th>Jour</th><th>Sommeil</th><th>Nutrition</th><th>Activité</th></tr></thead><tbody>${days.slice().reverse().map(d=>{
        const row=c.journal[d],steps=P.stepsFor(d,row,c.steps[d]);
        return `<tr><td><button type="button" data-pd-day="${d}"${d===c.selected?' aria-current="date"':''}>${esc(dayFmt(d))}</button></td><td>${row?.sleepHours!=null?fmt(row.sleepHours)+' h':badge(row?.sleepHabit)}</td><td>${badge(row?.nutritionHabit)}</td><td>${row?.activityMinutes!=null?fmt(row.activityMinutes)+' min':steps.value!=null?fmt(steps.value)+' pas':badge(row?.activityHabit)}</td></tr>`;}).join('')}</tbody></table></div>`;
    }
    function switchDay(day){
      if(!valid()||!c.loaded||c.busy||c.nutritionBusy||!c.days.includes(day)){ $('pd-date').value=c.selected;return;}
      if(day===c.selected)return;
      if((c.dirty||c.nutrition?.isDirty())&&!confirm('Changer de jour sans enregistrer la saisie ?')){$('pd-date').value=c.selected;return;}
      c.selected=day;message('pd-save-status','');fill();mountNutrition();
    }
    async function load(){
      if(!valid()||c.busy||c.nutritionBusy)return;
      c.nutrition?.close();c.nutrition=null;
      c.busy=true;c.loaded=false;c.stepsState='loading';c.steps={};lock();message('pd-load-status','Chargement du journal…');renderSteps();renderReview();
      const loadToken=Symbol();c.loadToken=loadToken;
      const currentLoad=()=>valid()&&c.loadToken===loadToken;
      const stepPromise=store.loadSteps(c.days[0],c.today).then(v=>{if(currentLoad()){c.steps=v;c.stepsState='ok';renderSteps();renderReview();}},()=>{if(currentLoad()){c.steps={};c.stepsState='error';renderSteps();renderReview();}});
      try{
        const [journal,goals]=await Promise.all([store.loadJournal(c.days[0],c.today),store.getGoals()]);
        if(!valid())return;c.journal=journal;c.goals=goals;c.loaded=true;fill();fillGoals();mountNutrition();message('pd-load-status','Toutes les saisies sont facultatives.');
      }catch(_){if(valid()){c.journal={};c.goals=P.parseGoals({});fill();fillGoals();message('pd-load-status','Lecture du journal impossible. Réessayez ; aucune donnée existante ne sera remplacée.',true);}}
      finally{if(valid()){c.busy=false;lock();} }
      await stepPromise;
    }
    fields.addEventListener('input',()=>{c.dirty=true;});
    fields.addEventListener('change',()=>{c.dirty=true;});
    goalsForm.addEventListener('input',()=>{c.goalsDirty=true;});
    $('pd-date').addEventListener('change',e=>switchDay(e.target.value));
    $('pd-refresh').addEventListener('click',()=>{if((c.dirty||c.goalsDirty||c.nutrition?.isDirty())&&!confirm('Actualiser sans enregistrer les modifications ?'))return;load();});
    $('pd-7').addEventListener('click',()=>{c.period=7;renderReview();});
    $('pd-30').addEventListener('click',()=>{c.period=30;renderReview();});
    $('pd-history').addEventListener('click',e=>{const btn=e.target.closest('[data-pd-day]');if(btn){switchDay(btn.dataset.pdDay);if(c.selected===btn.dataset.pdDay)$('pd-date').scrollIntoView({block:'center',behavior:'smooth'});}});
    fields.addEventListener('submit',async e=>{
      e.preventDefault();if(!valid()||!c.loaded||c.busy||c.nutritionBusy)return;
      let row;try{row=P.parseDay(c.selected,Object.fromEntries(new FormData(fields)));}catch(err){message('pd-save-status',err.message,true);return;}
      if(!P.hasEntry(row)){message('pd-save-status','Aucune valeur saisie. Utilisez « Effacer cette journée » pour supprimer une entrée.',true);return;}
      c.busy=true;lock();message('pd-save-status','Enregistrement…');
      try{await store.saveDay(row);if(!valid())return;c.journal[row.date]=row;fill();message('pd-save-status','Journée enregistrée.');}
      catch(_){message('pd-save-status','Enregistrement impossible. Vos modifications restent à l’écran ; réessayez.',true);}
      finally{if(valid()){c.busy=false;lock();}}
    });
    goalsForm.addEventListener('submit',async e=>{
      e.preventDefault();if(!valid()||!c.loaded||c.busy||c.nutritionBusy)return;
      let goals;try{goals=P.parseGoals(Object.fromEntries(new FormData(goalsForm)));}catch(err){message('pd-goals-status',err.message,true);return;}
      c.busy=true;lock();message('pd-goals-status','Enregistrement…');
      try{await store.saveGoals(goals);if(!valid())return;c.goals=goals;fillGoals();message('pd-goals-status','Habitudes enregistrées.');}
      catch(_){message('pd-goals-status','Enregistrement impossible. Réessayez.',true);}
      finally{if(valid()){c.busy=false;lock();}}
    });
    $('pd-delete-day').addEventListener('click',async()=>{
      if(!valid()||!c.loaded||c.busy||c.nutritionBusy||!confirm('Effacer les saisies manuelles, repas, photos et scores des piliers de cette journée ? Les pas synchronisés seront conservés.'))return;
      const day=c.selected;c.busy=true;lock();
      try{await store.deleteDay(day);if(!valid())return;delete c.journal[day];fill();mountNutrition();message('pd-save-status','Journée effacée.');}
      catch(_){message('pd-save-status','Suppression impossible. Réessayez.',true);}
      finally{if(valid()){c.busy=false;lock();}}
    });
    $('pd-erase').addEventListener('click',async()=>{
      if(!valid()||!c.loaded||c.busy||c.nutritionBusy||!confirm('Effacer définitivement toutes vos saisies Performance durable, repas, photos et le suivi des quatre piliers ? Les autres données du Général et les pas synchronisés seront conservés.'))return;
      c.busy=true;lock();
      try{await store.eraseJournal();if(!valid())return;c.journal={};c.goals=P.parseGoals({});fill();fillGoals();mountNutrition();message('pd-load-status','Journal, repas, photos et habitudes effacés.');}
      catch(_){message('pd-load-status','Suppression incomplète ou impossible. Actualisez pour vérifier.',true);}
      finally{if(valid()){c.busy=false;lock();}}
    });
    load();
  }
  return {createStore,mount,close};
});
