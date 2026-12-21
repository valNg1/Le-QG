'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const N=require('../nutrition-logic');
const d='2026-12-21', id='abcdeeee-1111-2222-3333-444444444444', revision='abcdeeee-1111-2222-3333-555555555555';
const meal=N.parseMeal(d,id,{name:'Déjeuner',protein:0,carbs:12,hasPhoto:true,photoRevision:revision,analysis:{state:'queued',revision}});
const result={state:'ready',revision,estimate:{protein:18,carbs:30,fat:5,fiber:1}};
test('une estimation complète uniquement les apports manquants et conserve les valeurs saisies',()=>{
 const next=N.applyPhotoAnalysis(meal,revision,result);
 assert.equal(next.protein,0);assert.equal(next.carbs,12);assert.equal(next.fat,5);
 assert.deepEqual(next.analysis,{state:'ready',revision,keys:['fat','fiber']});
});
test('ignore une ancienne photo et un statut déjà résolu',()=>{
 assert.equal(N.applyPhotoAnalysis(meal,id,result),null);
 assert.equal(N.applyPhotoAnalysis(meal,revision,{...result,revision:id}),null);
 assert.equal(N.applyPhotoAnalysis({...meal,analysis:{...meal.analysis,state:'ready'}},revision,result),null);
});
test('en cas d’incertitude ou d’erreur la photo reste accessible et les apports non renseignés',()=>{
 const next=N.applyPhotoAnalysis(meal,revision,{...result,estimate:{fat:-1,fiber:1000}});
 assert.equal(next.analysis.state,'uncertain');assert.equal(next.fat,null);assert.equal(next.hasPhoto,true);
 const failed=N.applyPhotoAnalysis(meal,revision,{state:'failed',revision});
 assert.equal(failed.analysis.state,'failed');assert.equal(failed.hasPhoto,true);
});

test('l’API réserve 10 analyses par compte et 40 au total sur la journée UTC',async()=>{
 const {production}=require('../api/nutrition-analyze');
 const now=Date.parse(d+'T13:00:00Z');
 const consent={enabled:{booleanValue:true},provider:{stringValue:'openai'},version:{integerValue:'1'}};
 const entry={date:{stringValue:d},id:{stringValue:id},hasPhoto:{booleanValue:true},photoRevision:{stringValue:revision},analysis:{mapValue:{fields:{state:{stringValue:'queued'},revision:{stringValue:revision}}}}};
 const photo={date:{stringValue:d},id:{stringValue:id},revision:{stringValue:revision},jpeg:{stringValue:'data:image/jpeg;base64,/9j/2Q=='}};
 let reservation;
 const fetch=async(url,options)=>{
  const address=new URL(url);
  if(address.hostname==='identitytoolkit.googleapis.com')return Response.json({users:[{localId:'test-user'}]});
  if(address.hostname==='firestore.googleapis.com'){
   const doc=decodeURIComponent(address.pathname.split('/').pop());
   const fields=doc===N.mealId(d,id)?entry:doc===N.photoId(d,id)?photo:consent;
   return Response.json({fields,updateTime:new Date(now).toISOString()});
  }
  assert.equal(address.hostname,'test.upstash.io');
  reservation=JSON.parse(options.body);
  return Response.json({result:0});
 };
 const endpoint=production({NUTRITION_LIVE_ENABLED:'1',NUTRITION_FIREBASE_WEB_API_KEY:'synthetic',OPENAI_API_KEY:'synthetic',NUTRITION_OPENAI_MODEL:'synthetic',KV_REST_API_URL:'https://test.upstash.io',KV_REST_API_TOKEN:'synthetic'},fetch,()=>now);
 const res={setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
 await endpoint({method:'POST',headers:{origin:'https://legeneral.org','content-type':'application/json',authorization:'Bearer synthetic'},body:{date:d,id,revision}},res);
 assert.equal(res.code,429);
 assert.deepEqual(res.body,{error:'quota_reached'});
 assert.match(reservation[3],new RegExp('global:'+d+'$'));
 assert.match(reservation[4],new RegExp('user:'+d+':'));
 assert.deepEqual(reservation.slice(-2),[40,10]);
});
