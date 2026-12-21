/* Écran de tâches personnelles ; les titres sont rendus comme du texte. */
(function(root){
 'use strict';
 const statuses=[['todo','À faire'],['doing','En cours'],['done','Fait']];
 const filters=[['p1','P1 ouvertes'],['all','Toutes'],['done','Terminées']];
 const statusOf=t=>t.done===true?'done':t.status==='doing'?'doing':'todo';
 function change(items,op,clock=Date.now()){
  if(!Array.isArray(items))throw Error('Liste de tâches invalide.');
  if(op.kind==='add'){
   const title=String(op.title??'').trim();
   if(!title||title.length>160)throw Error('Renseigne un titre de 1 à 160 caractères.');
   let id=clock;
   while(items.some(t=>t.id===id))id++;
   return [...items,{id,title,date:null,star:op.star===true,status:'todo',done:false,createdAt:clock}];
  }
  if(op.kind!=='status'||!statuses.some(([v])=>v===op.status))throw Error('Statut invalide.');
  const at=items.findIndex(t=>t.id===op.id);
  if(at<0)throw Error('Cette tâche n’est plus disponible. Recharge la liste.');
  const updated={...items[at],status:op.status,done:op.status==='done'};
  if(updated.done)updated.doneAt=Number.isFinite(updated.doneAt)?updated.doneAt:clock;
  else delete updated.doneAt;
  return items.map((t,i)=>i===at?updated:t);
 }
 function mount({dialog,trigger,read,mutate,onChange,canOpen}){
  const q=s=>dialog.querySelector(s), form=q('form'), list=q('[data-todo-list]');
  let filter='p1',items=[],busy=false,ready=false,cycle=0;
  const notice=(message,error=false)=>{const n=q('[data-todo-message]');n.textContent=message;n.classList.toggle('todo-error',error);};
  function render(focusId){
   for(const node of dialog.querySelectorAll('[data-todo-filter]'))node.setAttribute('aria-pressed',String(filter===node.dataset.todoFilter));
   form.querySelector('fieldset').disabled=busy||!ready;
   q('[data-todo-retry]').hidden=ready||busy;
   list.replaceChildren();if(!ready)return;
   const byStatus=t=>statusOf(t)==='done'?2:statusOf(t)==='doing'?0:1;
   const selected=items.filter(t=>filter==='all'||(filter==='done'?statusOf(t)==='done':t.star===true&&statusOf(t)!=='done'))
    .sort((a,b)=>byStatus(a)-byStatus(b)||Number(b.star===true)-Number(a.star===true)||(b.createdAt??0)-(a.createdAt??0));
   if(!selected.length){const p=document.createElement('p');p.textContent='Aucune tâche dans cette vue.';list.append(p);}
   for(const t of selected){
    const row=document.createElement('article');row.className='todo-row';
    const title=document.createElement('strong');title.textContent=t.title||'Sans titre';row.append(title);
    const meta=document.createElement('small');meta.textContent=[t.star===true?'P1':'',/^\d{4}-\d{2}-\d{2}$/.test(t.date||'')?t.date.split('-').reverse().join('/'):''].filter(Boolean).join(' · ');
    if(meta.textContent)row.append(meta);
    const select=document.createElement('select');select.disabled=busy;
    select.setAttribute('aria-label','Statut : '+title.textContent);
    for(const [code,label] of statuses)select.add(new Option(label,code,false,statusOf(t)===code));
    select.addEventListener('change',()=>void save({kind:'status',id:t.id,status:select.value}));
    row.append(select);list.append(row);
    if(focusId===t.id&&!busy)select.focus({preventScroll:true});
   }
   if(focusId!==undefined&&!selected.some(t=>t.id===focusId))q('[aria-pressed="true"]')?.focus({preventScroll:true});
  }
  async function load(){
   const token=++cycle;busy=true;ready=false;items=[];notice('Chargement…');render();
   try{
    const next=await read();
    if(token!==cycle||!dialog.open)return;
    items=next;ready=true;onChange(items);notice('');
   }catch(_){if(token===cycle&&dialog.open)notice('Impossible de charger tes tâches. Réessaie.',true);}
   finally{if(token===cycle&&dialog.open){busy=false;render();}}
  }
  async function save(op){
   if(busy||!ready)return;
   const token=cycle;busy=true;notice('Enregistrement…');render();
   try{
    const next=await mutate(op);
    if(token!==cycle||!dialog.open)return;
    items=next;onChange(items);
    if(op.kind==='add'){form.reset();filter=op.star?'p1':'all';}
    notice('Tâche enregistrée.');
   }catch(_){if(token===cycle&&dialog.open)notice('Enregistrement impossible. Réessaie ; la liste n’a pas été modifiée.',true);}
   finally{if(token===cycle&&dialog.open){busy=false;render(op.id);}}
  }
  trigger.addEventListener('click',()=>{
   if(!canOpen()||dialog.open)return;
   filter='p1';form.reset();dialog.showModal();q('h2').focus();void load();
  });
  q('[data-todo-close]').addEventListener('click',()=>{if(!busy||!ready)dialog.close();});
  q('[data-todo-retry]').addEventListener('click',()=>void load());
  dialog.addEventListener('cancel',e=>{if(busy&&ready)e.preventDefault();});
  dialog.addEventListener('close',()=>{if(dialog.open)return;++cycle;busy=false;ready=false;items=[];list.replaceChildren();trigger.focus({preventScroll:true});});
  for(const node of dialog.querySelectorAll('[data-todo-filter]')){
   if(!filters.some(([id])=>id===node.dataset.todoFilter))continue;
   node.addEventListener('click',()=>{if(busy||!ready)return;filter=node.dataset.todoFilter;render();});
  }
  form.addEventListener('submit',e=>{e.preventDefault();const title=form.elements.title.value.trim();if(!title){notice('Indique le titre de la tâche.',true);return;}void save({kind:'add',title,star:form.elements.priority.checked});});
  return {close(){++cycle;if(dialog.open)dialog.close();}};
 }
 if(typeof module==='object'&&module.exports)module.exports={change,statusOf};
 else root.TodoUI={mount,change,statusOf};
})(typeof window==='undefined'?globalThis:window);
