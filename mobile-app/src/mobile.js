(function(){
 'use strict';
 let account='A',view=null,db=null,controller=null,state={status:'disabled',enabled:false},resumeListener=null;
 const getAccount=()=>account,el=document.getElementById('lg-cockpit');
 const nativePlugin=()=>window.Capacitor?.Plugins?.HealthSleep||{status:async()=>({status:'unavailable'})};
 function launch(next){
  if(view&&!view.canLeave())return;
  controller?.close();db?.close();view?.close();resumeListener?.remove?.();resumeListener=null;account=next;state={status:'disabled',enabled:false};
  for(const button of document.querySelectorAll('[data-account]'))button.setAttribute('aria-pressed',String(button.dataset.account===account));
  db=MobileUatDb.createUatDb({storage:localStorage,account,getAccount});
  const plugin=nativePlugin();const current=account;
  controller=MobileNativeSleep.createNativeSleepController({plugin,db,getAccount,normalize:r=>SleepDashboard.cleanImport(r,'android'),onState:s=>{if(account!==current)return;state=s;view?.refreshNative();}});
  view=PiliersUI.mount(el,{db,uid:account,getUid:getAccount,documentId:'id',mobileNative:{state:()=>state,enable:()=>controller.enable(),sync:()=>controller.sync(),disable:()=>controller.disable()}});
  const instance=controller;if(typeof plugin.addListener==='function')Promise.resolve(plugin.addListener('foreground',()=>{if(controller===instance)void instance.sync();})).then(x=>{if(controller===instance)resumeListener=x;else x?.remove?.();}).catch(()=>{});
 }
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void controller?.sync();});window.addEventListener('focus',()=>void controller?.sync());
 for(const button of document.querySelectorAll('[data-account]'))button.addEventListener('click',()=>{if(button.dataset.account!==account)launch(button.dataset.account);});
 launch('A');
})();
