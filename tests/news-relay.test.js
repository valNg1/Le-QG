const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {production,FEEDS}=require('../news-relay/api/news');
const N=require('../news-logic');

const KEY='cle-de-test';
const article={title:'Titre',description:'Résumé',source_name:'Source',link:'https://exemple.fr/a',image_url:'https://exemple.fr/i.jpg',pubDate:'2026-12-29 10:00:00'};
const response=()=>({headers:{},setHeader(k,v){this.headers[k]=v;},status(n){this.code=n;return this;},json(b){this.body=b;return this;},end(){return this;}});
function setup(replies,config={NEWSDATA_API_KEY:KEY}){
 const calls=[];
 const handler=production(config,async(url,opt)=>{calls.push({url:new URL(String(url)),opt});const r=replies[Math.min(calls.length-1,replies.length-1)];if(r instanceof Error)throw r;return new Response(typeof r==='string'?r:JSON.stringify(r),{status:200});});
 return {calls,get:async(query,method='GET')=>{const res=response();await handler({method,query,headers:{}},res);return res;}};
}

test('les fils du relais sont ceux de la page',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 const block=html.slice(html.indexOf('const NEWS_FILS'),html.indexOf('let actuCache'));
 assert.deepEqual(Object.keys(FEEDS).sort(),[...block.matchAll(/\{ id:"(\w+)"/g)].map(m=>m[1]).sort());
});
test('succès : article normalisé, clé jamais renvoyée, réponse mise en cache par le CDN',async()=>{
 const s=setup([{status:'success',results:[article]}]),r=await s.get({fil:'fr'});
 assert.equal(r.code,200);
 assert.deepEqual(r.body,{articles:[{title:'Titre',desc:'Résumé',source:'Source',url:'https://exemple.fr/a',image:'https://exemple.fr/i.jpg',pubDate:'2026-12-29 10:00:00'}]});
 assert.equal(s.calls.length,1);
 assert.equal(s.calls[0].url.hostname,'newsdata.io');
 assert.equal(s.calls[0].url.searchParams.get('country'),'fr');
 assert.equal(s.calls[0].opt.redirect,'error');
 assert.match(r.headers['Cache-Control'],/s-maxage=3600/);
 assert.equal(r.headers['Access-Control-Allow-Origin'],'https://legeneral.org');
 assert.ok(!JSON.stringify([r.body,r.headers]).includes(KEY));
});
test('requêtes hors liste refusées sans appel ni consommation de quota',async()=>{
 const s=setup([{status:'success',results:[]}]);
 for(const q of [{},{fil:'inconnu'},{fil:'__proto__'},{fil:'constructor'},{fil:['fr','world']},{fil:'fr',cache:'1'},{fil:'fr',q:'libre'}])assert.equal((await s.get(q)).code,400,JSON.stringify(q));
 assert.equal((await s.get({fil:'fr'},'POST')).code,405);
 assert.equal(s.calls.length,0);
});
test('clé absente : 503 sans appel',async()=>{
 const s=setup([{}],{});assert.equal((await s.get({fil:'fr'})).code,503);assert.equal(s.calls.length,0);
});
test('fil avec site : repli sans site si vide ou en erreur, une seule fois',async()=>{
 for(const first of [{status:'success',results:[]},{status:'error',results:{message:'domaine'}}]){
  const s=setup([first,{status:'success',results:[article]}]),r=await s.get({fil:'usatoday'});
  assert.equal(r.code,200);assert.equal(r.body.articles.length,1);assert.equal(s.calls.length,2);
  assert.ok(s.calls[0].url.searchParams.has('domainurl'));assert.ok(!s.calls[1].url.searchParams.has('domainurl'));
 }
});
test('panne, erreur ou réponse illisible : 502 neutre, brièvement en cache, sans fuite de clé',async()=>{
 for(const bad of [new Error('https://newsdata.io?apikey='+KEY),{status:'error',results:{message:'clé '+KEY}},'<html>']){
  const r=await setup([bad]).get({fil:'fr'});
  assert.equal(r.code,502);assert.deepEqual(r.body,{error:'news_unavailable'});assert.match(r.headers['Cache-Control'],/s-maxage=60/);
 }
});
test('adresses dangereuses et champs invalides écartés',async()=>{
 const r=await setup([{status:'success',results:[{...article,link:'javascript:alert(1)'},{...article,image_url:'data:text/html,x',title:'x'.repeat(900)},null,{...article,title:42}]}]).get({fil:'fr'});
 assert.equal(r.body.articles.length,1);assert.equal(r.body.articles[0].image,null);assert.ok(r.body.articles[0].title.length<=300);
});
test('affichage : le texte d’un éditeur ne devient jamais du code',()=>{
 const html=N.card({title:'<img src=x onerror=alert(1)>',desc:'"><script>x</script>',source:"l'info",url:"https://a.fr/?x=');alert(1);//",image:'https://a.fr/i.jpg"onload="x',date:'<b>'});
 assert.ok(!/<script|<b>|<img src=x|onclick/.test(html));
 assert.ok(!html.includes('"onload="'));
 assert.match(html,/target="_blank" rel="noopener noreferrer"/);
 assert.ok(!N.card({title:'t',url:'javascript:alert(1)'}).includes('javascript:'));
});
test('la page ne contient plus de clé et passe par le relais',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 assert.ok(!/pub_[0-9a-zA-Z]{20,}/.test(html));
 assert.ok(!html.includes('newsdata.io/api'));
 assert.match(html,/const NEWS_RELAY = "https:\/\/[a-z0-9-]+\.vercel\.app\/api\/news"/);
 assert.match(html,/<script src="news-logic\.js\?v=/);
});
