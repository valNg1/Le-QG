const fs=require('node:fs');const path=require('node:path');const out=path.join(__dirname,'www'),root=path.join(__dirname,'..');
fs.mkdirSync(out,{recursive:true});
const shared=['health-logic.js','performance-logic.js','nutrition-logic.js','nutrition-ui.js','piliers-logic.js','coros-logic.js','sleep-dashboard.js','sleep-file-import.js','piliers-ui.js','piliers.css','performance.css'];
for(const f of shared)fs.copyFileSync(path.join(root,f),path.join(out,f));
for(const f of ['index.html','mobile.css','mobile.js','uat-db.js','native-sleep.js'])fs.copyFileSync(path.join(__dirname,'src',f),path.join(out,f));
console.log('Le Général mobile: local UAT bundle built (no production connection).');
