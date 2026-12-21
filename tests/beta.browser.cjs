const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const http=require('node:http');
const {chromium,devices}=require('playwright');

test('invitation commune sur mobile : inscription, confirmation, espace vide et retour sans lien',async t=>{
 const server=http.createServer((req,res)=>{
  const path=new URL(req.url,'http://localhost').pathname;
  const file=path==='/'?'index.html':path.slice(1);
  if(!/^[a-z0-9._-]+$/i.test(file)||!fs.existsSync(file)){res.writeHead(404);return res.end();}
  const mime=file.endsWith('.html')?'text/html':file.endsWith('.css')?'text/css':file.endsWith('.js')?'text/javascript':'application/octet-stream';
  res.setHeader('content-type',mime+'; charset=utf-8');
  return res.end(fs.readFileSync(file));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>server.close());
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']});
 t.after(()=>browser.close());
 const page=await browser.newPage({...devices['Pixel 7'],browserName:undefined,serviceWorkers:'block'});
 page.setDefaultTimeout(5000);
 page.on('pageerror',e=>console.error('pageerror:',e.message));
 page.on('console',m=>{if(m.text().startsWith('startApp/'))console.error(m.text());});
 const origin='http://127.0.0.1:'+server.address().port;
 const code='e'.repeat(48);
 await page.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
 await page.addInitScript(code=>{
  window.eruda={init(){}};
  localStorage.setItem('legeneral_state_v2',JSON.stringify({name:'Espace Famille',onboarded:true,groupCode:'SECRET',tachesPerso:[{id:'secret',title:'Tâche du foyer',star:true,done:false}]}));
  const read=k=>JSON.parse(sessionStorage.getItem('mock-'+k)||'null');
  const write=(k,v)=>sessionStorage.setItem('mock-'+k,JSON.stringify(v));
  const user={uid:'beta-amis',get emailVerified(){return Boolean(read('verified'));},
   async sendEmailVerification(){write('email-sent',true);},async reload(){},async getIdToken(){return 'test';}};
  const auth={currentUser:read('signed-in')?user:null,onAuthStateChanged(fn){this.fn=fn;fn(this.currentUser);},
   async createUserWithEmailAndPassword(){this.currentUser=user;write('signed-in',true);this.fn(user);return {user};},
   async signOut(){this.currentUser=null;write('signed-in',false);this.fn(null);}};
  const empty={docs:[],empty:true,forEach(){}};
  function ref(path){
   const r={collection:n=>ref(path+'/'+n),doc:n=>ref(path+'/'+n),orderBy:()=>r,where:()=>r,limit:()=>r,startAt:()=>r,endAt:()=>r,
    async set(value){
     if(path==='users/beta-amis'){write(path,value);return;}
     if(path==='users/beta-amis/betaAccess/default'){
      if(!user.emailVerified||value.invite!==code)throw Object.assign(Error('rejected'),{code:'permission-denied'});
      write(path,value);return;
     }
     if(path.startsWith('groupes/'))throw Error('unexpected group access');
     write(path,value);
    },onSnapshot(cb){cb(empty);return ()=>{};},
    async get(){
     if(path.startsWith('groupes/'))throw Error('unexpected group access');
     const value=read(path);
     return {...empty,exists:value!==null,data:()=>value};
    }};
   return r;
  }
  const database={collection:ref};
  const firestore=Object.assign(()=>database,{FieldPath:{documentId:()=> '__name__'},FieldValue:{serverTimestamp:()=>null,arrayUnion:()=>null}});
  window.firebase={initializeApp(){},auth:()=>auth,firestore};
 },code);
 await page.goto(origin+'/#invitation='+code);
 await page.getByText('Crée ton espace personnel dans Le Général').waitFor();
 assert.equal(new URL(page.url()).hash,'');
 assert.doesNotMatch(await page.locator('#login-screen').innerText(),/foyer|groupe|bêta/i);
 await page.getByPlaceholder('Email',{exact:true}).fill('ami@example.com');
 await page.getByPlaceholder('Mot de passe',{exact:true}).fill('test-pass-123');
 await page.getByRole('button',{name:'Créer mon compte',exact:true}).click();
 await page.getByText('Confirme ton adresse e-mail pour ouvrir ton espace personnel.').waitFor();
 await page.getByRole('heading',{name:'Bienvenue dans Le Général',exact:true}).waitFor();
 assert.equal(await page.locator('#join-household-form, #groupe-panel, #ob-step2').count(),0);
 await page.getByRole('button',{name:'Envoyer le lien de confirmation'}).click();
 await page.getByText(/E-mail envoyé/).waitFor();
 await page.getByRole('button',{name:'J’ai confirmé mon adresse'}).click();
 await page.getByText(/Ton adresse n’est pas encore confirmée/).waitFor();
 assert.equal(await page.evaluate(()=>sessionStorage.getItem('mock-users/beta-amis/betaAccess/default')),null);
 await page.evaluate(()=>sessionStorage.setItem('mock-verified','true'));
 await page.getByRole('button',{name:'J’ai confirmé mon adresse'}).click();
 await page.locator('#ob-name').fill('Camille');
 await page.locator('#ob-next-btn').click();
 await page.getByRole('heading',{name:'Performance durable'}).waitFor();
 assert.equal(await page.locator('#lg-p1').textContent(),'0');
 assert.equal(await page.getByText('Tâche du foyer',{exact:true}).count(),0);
 assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('legeneral_state_v2')).name),'Espace Famille');
 assert.equal(await page.evaluate(()=>sessionStorage.getItem('legeneral_beta_invite')),null);
 const nav=page.getByRole('navigation',{name:'Les quatre piliers'});
 await nav.getByRole('button',{name:'Nutrition',exact:true}).click();
 await page.getByText('Ma zone calorique (facultative)',{exact:true}).click();
 await page.getByRole('spinbutton',{name:'Poids de forme (kg)'}).waitFor();
 await page.reload();
 await page.getByRole('heading',{name:'Performance durable'}).waitFor();
 assert.equal(await page.getByRole('heading',{name:'Rejoins un foyer'}).isVisible(),false);
});
