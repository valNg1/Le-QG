(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory();else root.MobileNativeSleep=factory();})(typeof self!=='undefined'?self:this,function(){
 'use strict';
 const dayKey=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
 function createNativeSleepController({plugin,db,getAccount,now=()=>new Date(),normalize,onState}){
  const owner=getAccount();let enabled=false,reading=false,closed=false,generation=0;
  const valid=()=>!closed&&getAccount()===owner;
  const state=(status)=>{if(valid())onState({status,enabled});};
  const known=s=>['ready','permission_required','unavailable','error','no_night'].includes(s)?s:'error';
  const clear=()=>{if(valid())db.clearNativePreview();};
  async function sync(){if(!enabled||reading||!valid())return;reading=true;const sequence=generation;try{
    const p=await plugin.status();if(!valid()||sequence!==generation)return;
    if(p?.status!=='ready'){enabled=false;clear();state(known(p?.status));return;}
    state('reading');const r=await plugin.readLatestNight();if(!valid()||sequence!==generation)return;
    if(r?.status!=='ok'){if(r?.status==='permission_required'||r?.status==='unavailable'){enabled=false;clear();}state(known(r?.status));return;}
    if(r.night?.date!==dayKey(now())){state('no_today');return;}
    const value=normalize(r.night);if(!value){state('error');return;}
    db.setNativePreview(r.night.date,value);state('imported');
   }catch(_){if(valid()&&sequence===generation)state('error');}finally{reading=false;}}
  async function enable(){if(!valid()||reading||enabled)return;reading=true;const sequence=++generation;try{
    let p=await plugin.status();if(!valid()||sequence!==generation)return;
    if(p?.status==='permission_required')p=await plugin.requestPermission();if(!valid()||sequence!==generation)return;
    if(p?.status!=='ready'){clear();state(known(p?.status));return;}
    enabled=true;state('ready');
   }catch(_){if(valid()&&sequence===generation)state('error');}finally{reading=false;}
   if(enabled&&valid()&&sequence===generation)await sync();}
  return Object.freeze({enable,sync,disable(){if(!valid())return;generation++;enabled=false;clear();state('disabled');},close(){generation++;enabled=false;if(valid())clear();closed=true;}});
 }
 return {createNativeSleepController};
});
