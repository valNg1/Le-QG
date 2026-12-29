'use strict';
// Relais NewsData.io : la clé reste sur le serveur et seuls les fils de la page sont servis.
const ORIGIN='https://legeneral.org';
const FEEDS=Object.assign(Object.create(null),{
 fr:{country:'fr',language:'fr'},
 world:{language:'fr',q:'world'},
 sport:{language:'fr',q:'sport'},
 tech:{language:'fr',q:'technology'},
 science:{language:'fr',q:'science'},
 usatoday:{language:'en',domain:'usatoday.com'},
 cna:{country:'sg',language:'en',domain:'channelnewsasia.com'},
 mass:{country:'us',language:'en',domain:'masslive.com'},
 indiana:{country:'us',language:'en',domain:'indystar.com'},
});
const text=(v,max)=>typeof v==='string'?v.slice(0,max):'';
const web=v=>{try{const u=new URL(v);return ['https:','http:'].includes(u.protocol)&&u.href.length<=2000?u.href:null;}catch(_){return null;}};
function clean(a){
 if(!a||typeof a.title!=='string')return null;
 const url=web(a.link);if(!url)return null;
 return {title:text(a.title,300),desc:text(a.description,120),source:text(a.source_name,80)||text(a.source_id,80)||'—',url,image:web(a.image_url),pubDate:text(a.pubDate,40)};
}
function production(config=process.env,fetcher=globalThis.fetch){
 async function ask(feed,withDomain){
  const u=new URL('https://newsdata.io/api/1/latest');
  u.searchParams.set('apikey',config.NEWSDATA_API_KEY);u.searchParams.set('size','8');u.searchParams.set('category','top');
  for(const k of ['country','language','q'])if(feed[k])u.searchParams.set(k,feed[k]);
  if(withDomain){u.searchParams.set('domainurl',feed.domain);u.searchParams.set('domain',feed.domain.replace(/\.(com|org|net)$/,''));}
  const r=await fetcher(u,{headers:{Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(8000)});
  const d=await r.json();
  return d?.status==='success'&&Array.isArray(d.results)?d.results:null;
 }
 return async function(req,res){
  const reply=(status,body,cache)=>{res.setHeader('Cache-Control',cache);return res.status(status).json(body);};
  res.setHeader('Access-Control-Allow-Origin',ORIGIN);res.setHeader('X-Content-Type-Options','nosniff');
  if(req.method!=='GET'){res.setHeader('Allow','GET');return reply(405,{error:'method_not_allowed'},'no-store');}
  const q=req.query||{},feed=typeof q.fil==='string'&&Object.keys(q).length===1?FEEDS[q.fil]:null;
  if(!feed)return reply(400,{error:'invalid_request'},'no-store');
  if(!config.NEWSDATA_API_KEY)return reply(503,{error:'news_unavailable'},'no-store');
  try{
   let results=await ask(feed,!!feed.domain);
   if(feed.domain&&!results?.length)results=await ask(feed,false);
   if(!results)throw Error();
   return reply(200,{articles:results.map(clean).filter(Boolean)},'public, max-age=0, s-maxage=3600, stale-while-revalidate=21600');
  }catch(_){return reply(502,{error:'news_unavailable'},'public, max-age=0, s-maxage=60');}
 };
}
module.exports=production();
module.exports.production=production;
module.exports.FEEDS=FEEDS;
