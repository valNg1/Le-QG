const test=require('node:test');
const assert=require('node:assert/strict');
const {makeEndpoint,sealer,parseMcp}=require('../api/coros-sleep');
const secret=Buffer.alloc(32,7).toString('base64');
test('tokens encrypted and bound to the Firebase UID',()=>{
 const s=sealer(secret), data={access_token:'secret',refresh_token:'refresh'};
 const sealed=s.pack('user-a',data);
 assert.ok(!sealed.includes('secret'));
 assert.deepEqual(s.unpack('user-a',sealed),data);
 assert.throws(()=>s.unpack('user-b',sealed));
 assert.throws(()=>s.unpack('user-a',sealed.slice(0,-8)+'aaaaaaaa'));
});
test('MCP response accepts JSON and SSE result, rejects wrong id',()=>{
 const message={jsonrpc:'2.0',id:2,result:{content:[{type:'text',text:'overview'}]}};
 assert.deepEqual(parseMcp(JSON.stringify(message),2),message.result);
 assert.deepEqual(parseMcp('event: message\ndata: '+JSON.stringify(message)+'\n\n',2),message.result);
 assert.throws(()=>parseMcp(JSON.stringify(message),3));
});
function response(){return {headers:{},setHeader(k,v){this.headers[k]=v},status(n){this.code=n;return this},json(b){this.body=b;return this},end(){return this}}}
test('endpoint rejects strangers, arbitrary tools, and invalid day before calling provider',async()=>{
 const calls=[];const handler=makeEndpoint({ready:()=>true,authenticate:async t=>t==='valid'?'owner':null,execute:async(...a)=>{calls.push(a);return{connected:true}}});
 const req={method:'POST',headers:{origin:'https://legeneral.org','content-type':'application/json',authorization:'Bearer valid'},body:{action:'sync',date:'2026-10-15'}};
 let r=response();await handler({...req,headers:{...req.headers,authorization:'Bearer bad'}},r);assert.equal(r.code,401);
 r=response();await handler({...req,headers:{...req.headers,origin:'https://evil.example'}},r);assert.equal(r.code,403);
 r=response();await handler({...req,body:{action:'sync',date:'2026-02-31'}},r);assert.equal(r.code,400);
 r=response();await handler({...req,body:{action:'writeWorkout'}},r);assert.equal(r.code,400);
 assert.equal(calls.length,0);
 r=response();await handler(req,r);assert.equal(r.code,200);assert.deepEqual(calls,[['owner',req.body]]);
});
test('full mocked OAuth/PKCE lifecycle: owner only, approved sleep tool, revocation',async()=>{
 const {production}=require('../api/coros-sleep');
 const fake=new Map(),calls=[];let overviewText='Sleep Overview\n2026-10-15\nMain Sleep (asleep): 7h 30min\nREM Ratio: 26%\nMain Sleep Window: 2026-10-14 23:30 - 2026-10-15 07:30',failStages=false,stageCalls=0;
 const json=(x,extra={})=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json',...extra}});
 const config={COROS_LIVE_ENABLED:'1',COROS_SESSION_KEY:secret,NUTRITION_FIREBASE_WEB_API_KEY:'fake',UPSTASH_REDIS_REST_TOKEN:'fake',UPSTASH_REDIS_REST_URL:'https://test.upstash.io/'};
 const fetcher=async(url,opt)=>{
  const u=new URL(String(url));const body=opt.body;
  if(u.hostname==='identitytoolkit.googleapis.com')return json({users:[{localId:JSON.parse(body).idToken}]});
  if(u.hostname==='test.upstash.io'){
   const [action,k,...args]=JSON.parse(body);
   if(action==='GET')return json({result:fake.get(k)||null});
   if(action==='GETDEL'){const result=fake.get(k)||null;fake.delete(k);return json({result});}
   if(action==='SET'){if(args.includes('NX')&&fake.has(k))return json({result:null});fake.set(k,args[0]);return json({result:'OK'});}
   if(action==='DEL'){fake.delete(k);return json({result:1});}
   if(action==='EVAL'){const lock=args[1],nonce=args[2];if(fake.get(lock)===nonce)fake.delete(lock);return json({result:1});}
  }
  assert.equal(u.hostname,'mcpeu.coros.com');calls.push(u.pathname);
  if(u.pathname==='/connect/register'){assert.deepEqual(JSON.parse(body).redirect_uris,['https://legeneral.org/']);return json({client_id:'test-client',token_endpoint_auth_method:'none'});}
  if(u.pathname==='/oauth2/token'){assert.equal(body.get('client_id'),'test-client');assert.equal(body.get('grant_type'),'authorization_code');assert.equal(body.get('code'),'test-code');assert.ok(body.get('code_verifier'));return json({access_token:'access-test',refresh_token:'refresh-test',token_type:'Bearer',expires_in:3600});}
  if(u.pathname==='/oauth2/revoke'){assert.ok(['refresh-test','access-test'].includes(body.get('token')));return json({});}
  if(u.pathname==='/mcp'){
   assert.equal(opt.headers.Authorization,'Bearer access-test');const v=JSON.parse(body);
   if(v.method==='initialize')return json({jsonrpc:'2.0',id:v.id,result:{protocolVersion:'2025-03-26'}},{'Mcp-Session-Id':'test-session'});
   assert.equal(opt.headers['Mcp-Session-Id'],'test-session');
   if(v.method==='notifications/initialized')return new Response(null,{status:202});
   assert.deepEqual(v.params.arguments,{startDate:'20261015',endDate:'20261015'});
   if(v.params.name==='querySleepOverview')return json({jsonrpc:'2.0',id:v.id,result:{content:[{type:'text',text:overviewText}]}});
   assert.equal(v.params.name,'querySleepStages');stageCalls++;
   if(failStages)return new Response('unavailable',{status:503});
   return json({jsonrpc:'2.0',id:v.id,result:{structuredContent:{stages:[{startTime:'2026-10-14 23:30',endTime:'2026-10-15 00:30',stage:'light'}]}}});
  }
  throw Error('unexpected request');
 };
 const h=production(config,fetcher,()=>1000000000);
 const req=async(user,body)=>{const r=response();await h({method:'POST',headers:{origin:'https://legeneral.org','content-type':'application/json',authorization:'Bearer '+user},body},r);return r;};
 let r=await req('a',{action:'begin'});assert.equal(r.code,200);
 const state=new URL(r.body.authorizationUrl).searchParams.get('state');
 assert.equal(new URL(r.body.authorizationUrl).searchParams.get('code_challenge_method'),'S256');
 r=await req('b',{action:'finish',state,code:'test-code'});assert.equal(r.code,409);
 r=await req('a',{action:'finish',state,code:'test-code'});assert.equal(r.code,200);assert.deepEqual(r.body,{connected:true});assert.ok(![...fake.values()].join(' ').includes('access-test'));
 r=await req('b',{action:'sync',date:'2026-10-15'});assert.equal(r.code,409);
 r=await req('a',{action:'sync',date:'2026-10-15'});assert.equal(r.code,200);assert.equal(r.body.sleep.night,450);assert.equal(r.body.sleep.remRatio,26);
 assert.deepEqual(r.body.sleep.timeline,[{stage:'light',startOffsetSeconds:0,endOffsetSeconds:3600}]);assert.equal(stageCalls,1);
 // The fake store has no TTL; expire only the sync rate key as the server would.
 for(const k of fake.keys())if(k.endsWith(':sync-rate'))fake.delete(k);
 failStages=true;
 r=await req('a',{action:'sync',date:'2026-10-15'});assert.equal(r.code,200);
 assert.equal(r.body.sleep.night,450);assert.equal(r.body.sleep.remRatio,26);assert.equal(r.body.sleep.timeline,undefined);assert.equal(stageCalls,2);
 for(const k of fake.keys())if(k.endsWith(':sync-rate'))fake.delete(k);
 overviewText='Sleep Overview\n2026-10-15\nNight: 7h';
 r=await req('a',{action:'sync',date:'2026-10-15'});assert.equal(r.code,200);assert.equal(r.body.sleep,null);assert.equal(r.body.reason,'unknown_format');
 r=await req('a',{action:'disconnect'});assert.equal(r.code,200);assert.deepEqual(r.body,{connected:false,revoked:true});
 assert.equal((await req('a',{action:'status'})).body.connected,false);
 assert.equal(calls.filter(p=>p==='/oauth2/token').length,1);
});
