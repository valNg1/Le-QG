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
 let reservation, quotaResult=0, providerResponse, providerQueue=[], quotaCalls=0, providerCalls=0;
 const fetch=async(url,options)=>{
  const address=new URL(url);
  if(address.hostname==='identitytoolkit.googleapis.com')return Response.json({users:[{localId:'test-user'}]});
  if(address.hostname==='firestore.googleapis.com'){
   const doc=decodeURIComponent(address.pathname.split('/').pop());
   const fields=doc===N.mealId(d,id)?entry:doc===N.photoId(d,id)?photo:consent;
   return Response.json({fields,updateTime:new Date(now).toISOString()});
  }
  if(address.hostname==='api.openai.com'){providerCalls++;return Response.json(providerQueue.length?providerQueue.shift():providerResponse);}
  assert.equal(address.hostname,'test.upstash.io');
  quotaCalls++;reservation=JSON.parse(options.body);
  return Response.json({result:quotaResult});
 };
 const endpoint=production({NUTRITION_LIVE_ENABLED:'1',NUTRITION_FIREBASE_WEB_API_KEY:'synthetic',OPENAI_API_KEY:'synthetic',NUTRITION_OPENAI_MODEL:'synthetic',KV_REST_API_URL:'https://test.upstash.io',KV_REST_API_TOKEN:'synthetic'},fetch,()=>now);
 const res={setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
 const req={method:'POST',headers:{origin:'https://legeneral.org','content-type':'application/json',authorization:'Bearer synthetic'},body:{date:d,id,revision}};
 await endpoint(req,res);
 assert.equal(res.code,429);
 assert.deepEqual(res.body,{error:'quota_reached'});
 assert.match(reservation[3],new RegExp('global:'+d+'$'));
 assert.match(reservation[4],new RegExp('user:'+d+':'));
 assert.deepEqual(reservation.slice(-2),[40,10]);
 quotaResult=1;
 const answer=(value)=>({status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(value)}]}]});
 providerResponse=answer({quality:'standard_portion',portionGrams:5,protein:0.4,carbs:1.7,fat:2.1,fiber:0.5});
 await endpoint(req,res);
 assert.equal(res.code,200);
 assert.deepEqual(res.body,{state:'ready',revision,detail:'standard_portion',portionGrams:5,estimate:{protein:0.4,carbs:1.7,fat:2.1,fiber:0.5}});
 providerResponse=answer({quality:'portion_needed',portionGrams:null,protein:null,carbs:null,fat:null,fiber:null});
 await endpoint(req,res);
 assert.equal(res.code,200);
 assert.deepEqual(res.body,{state:'uncertain',revision,detail:'portion_needed',estimate:null});
 const beforeQuota=quotaCalls,beforeProvider=providerCalls;
 providerQueue=[providerResponse,answer({quality:'standard_portion',portionGrams:220,protein:7,carbs:30,fat:6,fiber:5})];
 await endpoint(req,res);
 assert.equal(res.code,200);
 assert.equal(res.body.state,'ready');
 assert.equal(res.body.portionGrams,220);
 assert.equal(quotaCalls-beforeQuota,1);
 assert.equal(providerCalls-beforeProvider,2);
 providerResponse={status:'incomplete',output:[]};
 await endpoint(req,res);
 assert.equal(res.code,503);
 assert.deepEqual(res.body,{error:'analysis_unavailable'});
});

test('les motifs précis restent compatibles avec l’ancien état uncertain',()=>{
 for(const detail of ['portion_needed','not_recognized']){
  const next=N.applyPhotoAnalysis(meal,revision,{state:'uncertain',detail,revision,estimate:null});
  assert.equal(next.analysis.detail,detail);
  assert.equal(N.readMeal(d,id,next).analysis.detail,detail);
  assert.equal(next.fat,null);assert.equal(next.hasPhoto,true);
 }
 const old=N.applyPhotoAnalysis(meal,revision,{state:'uncertain',revision});
 assert.equal(old.analysis.detail,undefined);
});

test('les apports d’une portion standard préservent les valeurs saisies et le poids supposé',()=>{
 const next=N.applyPhotoAnalysis(meal,revision,{...result,detail:'standard_portion',portionGrams:5,estimate:{protein:0.4,carbs:1.7,fat:2.1,fiber:0.5}});
 assert.equal(next.protein,0);assert.equal(next.carbs,12);assert.equal(next.fat,2.1);
 assert.deepEqual(next.analysis,{state:'ready',revision,keys:['fat','fiber'],detail:'standard_portion',portionGrams:5});
 assert.deepEqual(N.readMeal(d,id,next).analysis,next.analysis);
 assert.equal(N.totals([next]).fat.estimated,1);
});

test('une estimation texte authentifiée utilise le plafond commun sans lire le journal',async()=>{
 const {makeEndpoint}=require('../api/nutrition-analyze');
 const calls=[];
 let quota=1;
 const userText='Cappuccino, 150 ml, lait entier, sans sucre';
 const estimator=makeEndpoint({ready:()=>true,now:Date.now,authenticate:async token=>token==='valid-session'?'tester':null,
  read:()=>assert.fail('pas de lecture Firestore pour le texte'),
  reserve:async(...args)=>{calls.push(args);return quota;},
  estimateText:async text=>{calls.push(text);return {estimate:{protein:4.5,carbs:5.8,fat:4.2,fiber:0}};}
 });
 const req={method:'POST',headers:{origin:'https://legeneral.org','content-type':'application/json',authorization:'Bearer valid-session'},body:{mode:'text',requestId:revision,description:userText,share:true}};
 const res={setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
 await estimator(req,res);assert.equal(res.code,200);
 assert.deepEqual(res.body,{state:'ready',estimate:{protein:4.5,carbs:5.8,fat:4.2,fiber:0}});
 assert.deepEqual(calls,[['tester','text:'+revision],userText]);
 for(const body of [{...req.body,share:false},{...req.body,notes:'private'},{...req.body,description:'x'.repeat(161)}]){
  await estimator({...req,body},res);assert.equal(res.code,400);
 }
 await estimator({...req,headers:{...req.headers,authorization:'Bearer wrong'}},res);assert.equal(res.code,401);
 quota=0;
 await estimator(req,res);assert.equal(res.code,429);
 assert.equal(calls.filter(x=>x===userText).length,1);
});

test('la suggestion texte remplit uniquement les champs vides et ne modifie pas le brouillon',()=>{
 const draft={protein:'0',carbs:'',fat:'1.2',fiber:''};
 const proposal=N.textSuggestion(draft,{protein:4.5,carbs:5.8,fat:4.2,fiber:0,water:150,other:99});
 assert.deepEqual(proposal,{carbs:5.8,fiber:0});
 assert.deepEqual(draft,{protein:'0',carbs:'',fat:'1.2',fiber:''});
 assert.deepEqual(N.textSuggestion({fat:''},{fat:-1,protein:1000}),{});
});

test('une photo et une description explicitement partagée utilisent une seule analyse et préservent les appels photo seuls',async()=>{
 const {makeEndpoint}=require('../api/nutrition-analyze');
 const now=Date.parse(d+'T13:00:00Z'), jpeg='data:image/jpeg;base64,/9j/2Q==', calls=[];
 const endpoint=makeEndpoint({ready:()=>true,now:()=>now,authenticate:async()=> 'tester',
  read:async(token,uid,key)=>key===N.mealId(d,id)?meal:key===N.photoId(d,id)?{date:d,id,revision,jpeg,updated:now}:{enabled:true,provider:'openai',version:1},
  reserve:async(...a)=>{calls.push(['quota',...a]);return 1;},
  estimate:async(...a)=>{calls.push(['estimate',...a]);return {detail:'standard_portion',portionGrams:150,estimate:{protein:4.5,carbs:5.8,fat:4.2,fiber:0}};}
 });
 const req={method:'POST',headers:{origin:'https://legeneral.org','content-type':'application/json',authorization:'Bearer synthetic'},body:{date:d,id,revision,description:'Cappuccino',share:true}};
 const res={setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
 await endpoint(req,res);assert.equal(res.code,200);assert.equal(res.body.state,'ready');
 assert.deepEqual(calls,[['quota','tester',revision],['estimate',jpeg,'Cappuccino']]);
 for(const bad of [{...req.body,share:false},{date:d,id,revision,description:'Cappuccino'},{...req.body,description:'x'.repeat(501)}]){
  await endpoint({...req,body:bad},res);assert.equal(res.code,400);
 }
 assert.equal(calls.length,2);
 await endpoint({...req,body:{date:d,id,revision}},res);assert.equal(res.code,200);
 assert.equal(calls[3][1],jpeg);assert.equal(calls[3][2],undefined);
});

test('photo preview is authenticated, consent-gated, quota-limited and independent of journal',async()=>{
 const {makeEndpoint}=require('../api/nutrition-analyze');
 const jpeg='data:image/jpeg;base64,/9j/2Q==', calls=[];
 let enabled=true, quota=1;
 const endpoint=makeEndpoint({ready:()=>true,now:Date.now,authenticate:async token=>token==='synthetic'?'tester':null,
  read:async(token,uid,key)=>{assert.equal(key,'performance-nutrition-analysis-consent');return {enabled,provider:'openai',version:1};},
  reserve:async(...a)=>{calls.push(['quota',...a]);return quota;},
  estimate:async(...a)=>{calls.push(['estimate',...a]);return {detail:'standard_portion',portionGrams:150,estimate:{protein:4.5,carbs:5.8,fat:4.2,fiber:0}};}
 });
 const req={method:'POST',headers:{origin:'https://legeneral.org','content-type':'application/json',authorization:'Bearer synthetic'},body:{mode:'photo_preview',requestId:revision,jpeg,share:true,description:'Repas exemple'}};
 const res={setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
 await endpoint(req,res);assert.equal(res.code,200);assert.equal(res.body.state,'ready');
 assert.deepEqual(calls,[['quota','tester','photo-preview:'+revision],['estimate',jpeg,'Repas exemple']]);
 await endpoint({...req,headers:{...req.headers,authorization:'Bearer wrong'}},res);assert.equal(res.code,401);
 for(const body of [{...req.body,share:false},{...req.body,id},{...req.body,jpeg:'invalid'},{...req.body,description:'x'.repeat(501)}]){
  await endpoint({...req,body},res);assert.equal(res.code,400);
 }
 enabled=false;await endpoint(req,res);assert.equal(res.code,409);assert.equal(calls.length,2);
 enabled=true;quota=0;await endpoint(req,res);assert.equal(res.code,429);assert.equal(calls.length,3);
 quota=-1;await endpoint(req,res);assert.equal(res.code,409);assert.equal(calls.length,4);
});

test('panne amont : journal technique sans jeton, texte, photo ni corps de réponse',async()=>{
 const {production}=require('../api/nutrition-analyze');
 const diagnostics=[];
 let failure='openai';
 const fetch=async(url)=>{
  const host=new URL(url).hostname;
  if(host==='identitytoolkit.googleapis.com')return Response.json({users:[{localId:'private-id'}]});
  if(host==='test.upstash.io')return failure==='quota'?new Response('private-token',{status:401}):Response.json({result:1});
  if(host==='api.openai.com')return new Response('private-provider-body',{status:401});
  assert.fail('Unexpected service');
 };
 const endpoint=production({NUTRITION_LIVE_ENABLED:'1',NUTRITION_FIREBASE_WEB_API_KEY:'synthetic',OPENAI_API_KEY:'synthetic',NUTRITION_OPENAI_MODEL:'synthetic',KV_REST_API_URL:'https://test.upstash.io',KV_REST_API_TOKEN:'synthetic'},fetch,Date.now,entry=>diagnostics.push(entry));
 const req={method:'POST',headers:{origin:'https://legeneral.org','content-type':'application/json',authorization:'Bearer private-token'},body:{mode:'text',requestId:revision,description:'private-meal',share:true}};
 const res={setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
 await endpoint(req,res);
 assert.equal(res.code,503);
 assert.deepEqual(res.body,{error:'analysis_unavailable'});
 assert.deepEqual(diagnostics,[{stage:'openai',status:401}]);
 diagnostics.length=0;failure='quota';
 await endpoint(req,res);
 assert.equal(res.code,503);
 assert.deepEqual(diagnostics,[{stage:'quota',status:401}]);
});
