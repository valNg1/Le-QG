/* Génère une recette isolée : Firebase fictif, aucune requête santé ou IA externe. */
const fs=require('node:fs'),path=require('node:path');
const out=process.argv[2];if(!out)throw Error('Indiquer un dossier de sortie neuf.');
if(fs.existsSync(out))throw Error('Utiliser un dossier de sortie neuf.');
fs.mkdirSync(out,{recursive:true});
const write=(k,s)=>fs.writeFileSync(path.join(out,k),s);
const read=k=>fs.readFileSync(k,'utf8');
let html=read('index.html');
const runner=read('tests/nutrition-home.browser.cjs');
const a=runner.indexOf(' await page.addInitScript(()=>{');
const b=runner.indexOf('\n });\n await page.goto(origin)',a);
if(a<0||b<0)throw Error('Fixture de recette introuvable.');
let fixture=runner.slice(a+' await page.addInitScript(()=>{'.length,b)
 .replace("name:'Test'","name:'Recette'").replace("let referenceMode='none'","let referenceMode='workshop'")
 .replace(/(const meals=new Map[^\n]*?journal=new Map[^\n]*?);/,'$1, photos=new Map();')
 .replace('const scoreWrite=new Promise(resolve=>{window.finishScoreWrite=resolve;});','const scoreWrite=Promise.resolve();')
 .replace("protein:16,carbs:133,fat:21,fiber:5","protein:18,carbs:47,fat:9,fiber:5")
 .replace("const rows=[[NutritionLogic.mealId(day(),id),sample]", "const rows=[[NutritionLogic.mealId(day(),id),sample],['piliers-v1-'+day(),{mobility:{routine:true,plan:'endurance',done:null}}]")
 .replace('const sleepDocs=()=>list([...imported].map', "const importedNow=()=>{if(!window._demoSeeded){window._demoSeeded=true;imported.set(day(),{night:432,target:450});}};\n  const sleepDocs=()=>{importedNow();return list([...imported].map")
 .replace("snap('piliers-hc-'+key,value)));","snap('piliers-hc-'+key,value)));};")
 .replace("if(path===base+'performance-nutrition-analysis-consent')return","if(path.startsWith(base+'performance-photo-'))return snap('',photos.get(path));\n     if(path.startsWith(base+'performance-meal-'))return snap('',meals.get(path.slice(base.length)));\n     if(path===base+'performance-nutrition-analysis-consent')return")
 .replace("const ops=[];return {set(r,value){","const ops=[];return {delete(r){ops.push([r.path,null]);},set(r,value){")
 .replace("for(const [path,value] of ops){if(path.startsWith(base+'performance-meal-'))meals.set(path.slice(base.length),value);","for(const [path,value] of ops){if(!value){photos.delete(path);meals.delete(path.slice(base.length));continue;}if(path.startsWith(base+'performance-photo-'))photos.set(path,value);if(path.startsWith(base+'performance-meal-'))meals.set(path.slice(base.length),value);")
 .replace("else saved.push({path,value});}","else saved.push({path,value}); if(path.includes('/nutritionAnalysisRequests/'))setTimeout(()=>{try{window.completePhotoAnalysis();}catch(_){}},650);}");
fixture='(()=>{'+fixture+'\n})();\n';
html=html.replace(/<script src="https?:[^"]*"><\/script>/g,'')
 .replace(/<link[^>]+(?:https?:\/\/|rel="manifest")[^>]*>/g,'')
 .replace(/\/\/ ── SERVICE WORKER ──[\s\S]*?(?=\/\/ ════════════════════════════════════════════)/,'')
 .replace(/const NEWS_RELAY\s*=.*?;/,'const NEWS_RELAY = "";')
 .replace(/const FB_CONFIG = \{[\s\S]*?\};/,'const FB_CONFIG = { projectId:"recette-locale-simulee" };')
 .replace('<title>Le Général</title>','<title>Le Général · Recette V2.1</title>')
 .replace('<meta charset="UTF-8">',`<meta charset="UTF-8"><meta name="robots" content="noindex,nofollow"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; worker-src 'none'"><script src="recette-fixtures.js"></script>`)
 .replace('data-nutrition-analysis="off"','data-nutrition-analysis="on"')
 .replace('<div class="header">','<div class="header" aria-label="Le Général, recette sur données fictives">')
 .replace('<div id="lg-kpis"', '<p style="font:700 10px sans-serif;letter-spacing:.08em;color:#9ce3bf;margin:0 0 4px">RECETTE V2.1 · DONNÉES FICTIVES</p><div id="lg-kpis"');
if(/le-qg-1a6e7|firebasejs\/10/.test(html))throw Error('Une référence de production subsiste.');
write('recette-fixtures.js',fixture);
write('index.html',html);
const assets=[...html.matchAll(/(?:src|href)="([^":#]+\.(?:js|css|png|svg))(?:\?[^"]*)?"/g)].map(m=>m[1]).filter(x=>x!=='recette-fixtures.js'&&fs.existsSync(x));
for(const file of [...new Set(assets)]){
 let s=fs.readFileSync(file);
 if(file==='piliers-ui.js'){
  s=s.toString().replace(/\$\{android\?[^\n]*?Télécharger pour Android'\}<\/a>/,'<button type="button" onclick="window.syncNight()">Simuler un import Santé Connect</button>')
   .replace('Dans l’appli Le Général, touche « Synchroniser ma nuit ». Les pas ne sont pas nécessaires.','Dans cette recette, l’import est simulé. Aucune donnée Android n’est lue.');
 }
 if(file==='piliers-ui.js'&&!s.includes('Simuler un import Santé Connect'))throw Error('Le raccourci de recette ne remplace pas le lien Android réel.');
 if(file==='nutrition-ui.js'){
  s=s.toString().replace('Si tu l’actives, la photo du repas est transmise à OpenAI après l’enregistrement, sans ton nom ni le reste du journal. Les apports visibles sont estimés et modifiables. Tu peux couper l’analyse à tout moment.','Simulation locale : aucune photo n’est envoyée. Le résultat de test est modifiable.')
   .replace('Autoriser l’envoi à OpenAI des prochaines photos de repas que tu enregistres ?','Activer la simulation dans cette recette ? Aucune photo ne sera envoyée.');
 }
 write(file,s);
}
fs.copyFileSync('version.json',path.join(out,'version.json'));
