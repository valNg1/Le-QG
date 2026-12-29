'use strict';

const keys=['protein','carbs','fat','fiber','alcohol','volumeMl'];
const max={protein:250,carbs:400,fat:250,fiber:100,alcohol:250,volumeMl:10000};
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const day=/^\d{4}-\d{2}-\d{2}$/;
const enabled=c=>c?.enabled===true&&c.version===1&&c.provider==='openai';
const jpeg=x=>typeof x==='string'&&x.length<=350000&&/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(x);
function matches(meal,revision){
 return meal?.hasPhoto===true&&meal.photoRevision===revision&&meal.analysis?.revision===revision;
}
function canClaim({job,meal,photo,consent,ownerCount,totalCount,revision}){
 if(job?.state!=='queued')return 'ignore';
 if(!enabled(consent)||!uuid.test(revision)||!day.test(job.date)||!uuid.test(job.id)||meal?.date!==job.date||meal.id!==job.id||
    !matches(meal,revision)||meal.analysis.state!=='queued'||photo?.revision!==revision||photo.date!==job.date||photo.id!==job.id||!jpeg(photo.jpeg)||
    keys.filter(k=>k!=='volumeMl').every(k=>Number.isFinite(meal[k])))return 'cancelled';
 return ownerCount>=6||totalCount>=30?'limited':'ok';
}
function patchEstimate(meal,revision,estimate){
 if(!matches(meal,revision))return null;
 const values=Object.fromEntries(keys.filter(k=>meal[k]==null&&Number.isFinite(estimate?.[k])&&estimate[k]>=0&&estimate[k]<=max[k]).map(k=>[k,estimate[k]]));
 const measured=Object.keys(values);
 return {...values,analysis:{state:measured.length?'ready':'uncertain',revision,keys:measured}};
}

async function runPhotoJob({db,uid,revision,estimatePhoto,now=new Date()}){
 if(typeof uid!=='string'||!uid||!uuid.test(revision))return;
 const user=db.collection('users').doc(uid), data=user.collection('data');
 const ref=user.collection('nutritionAnalysisRequests').doc(revision);
 const prefs=data.doc('performance-nutrition-analysis-consent');
 const quotaDay=now.toISOString().slice(0,10);
 const personal=user.collection('nutritionAnalysisQuota').doc(quotaDay);
 const global=db.collection('nutritionAnalysisQuota').doc(quotaDay);
 const claim=await db.runTransaction(async tx=>{
  const j=(await tx.get(ref)).data();
  if(j?.state!=='queued')return null;
  if(!day.test(j.date)||!uuid.test(j.id)){tx.update(ref,{state:'cancelled'});return null;}
  const suffix=j.date+'-'+j.id, mealRef=data.doc('performance-meal-'+suffix), photoRef=data.doc('performance-photo-'+suffix);
  const [m,p,c,u,g]=await tx.getAll(mealRef,photoRef,prefs,personal,global);
  const ownerCount=u.data()?.count||0,totalCount=g.data()?.count||0;
  const decision=canClaim({job:j,meal:m.data(),photo:p.data(),consent:c.data(),ownerCount,totalCount,revision});
  if(decision==='ignore')return null;
  if(decision!=='ok'){
   tx.update(ref,{state:decision});
   if(matches(m.data(),revision))tx.update(mealRef,{analysis:{state:decision,revision,keys:[]}});
   return null;
  }
  tx.update(ref,{state:'processing'});
  tx.set(personal,{count:ownerCount+1});
  tx.set(global,{count:totalCount+1});
  return {mealRef,photoRef,updateTime:m.updateTime,photoTime:p.updateTime};
 });
 if(!claim)return;
 let result=null,failed=false,revoked=false;
 try{
  const freshConsent=(await prefs.get()).data();
  if(!enabled(freshConsent))revoked=true;
  else{
   const freshPhoto=await claim.photoRef.get();
   if(freshPhoto.updateTime?.isEqual(claim.photoTime)&&jpeg(freshPhoto.data()?.jpeg))result=await estimatePhoto(freshPhoto.data().jpeg);
   else revoked=true;
  }
 }catch(_){failed=true;}
 await db.runTransaction(async tx=>{
  const [job,m,p,c]=await tx.getAll(ref,claim.mealRef,claim.photoRef,prefs);
  if(job.data()?.state!=='processing')return;
  const current=m.data();
  if(revoked||!enabled(c.data())||!m.updateTime?.isEqual(claim.updateTime)||!p.updateTime?.isEqual(claim.photoTime)){
   tx.update(ref,{state:'cancelled'});
   if(matches(current,revision)&&current.analysis.state==='queued')tx.update(claim.mealRef,{analysis:{state:'cancelled',revision,keys:[]}});
   return;
  }
  const patch=failed?{analysis:{state:'failed',revision,keys:[]}}:patchEstimate(current,revision,result);
  if(patch)tx.update(claim.mealRef,patch);
  tx.update(ref,{state:patch?.analysis.state||'cancelled'});
 });
}

module.exports={canClaim,patchEstimate,runPhotoJob};
