const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const S=require('../scripts/secret-scan.cjs');
// Fixtures are assembled at run time so that this repository never contains a string that looks like a real secret.
const rep=(c,n)=>c.repeat(n);
const jwt=role=>['eyJhbGciOiJIUzI1NiJ9',Buffer.from(JSON.stringify({role})).toString('base64url'),rep('s',20)].join('.');
const cases={
 'private-key-block':'-----BEGIN '+'RSA PRIVATE KEY-----',
 'openai-style-key':'sk-'+'proj-'+rep('a',30),
 'supabase-secret-key':'sb_'+'secret_'+rep('b',24),
 'google-api-key':'AI'+'za'+rep('C',35),
 'github-token':'gh'+'p_'+rep('d',36),
 'aws-access-key-id':'AK'+'IA'+rep('E',16),
 'slack-token':'xo'+'xb-'+rep('1',12)+'-'+rep('f',10),
 'url-with-credentials':'redis'+'s://default:'+rep('g',20)+'@example-host.upstash.io',
 'privileged-jwt':jwt('service_role'),
};
test('every pattern detects its secret, reports file, line and a short hash, and never the value',()=>{
 for(const [id,value] of Object.entries(cases)){
  const found=S.scanText('const a=1;\nconst k="'+value+'";\n','x.js',{allow:{}});
  assert.deepEqual(found.map(f=>f.pattern),[id],id);
  assert.equal(found[0].line,2);assert.match(found[0].fingerprint,/^[0-9a-f]{12}$/);
  assert.ok(!JSON.stringify(found).includes(value.slice(8)),id+': the value must not appear in the finding');
 }
 assert.deepEqual(Object.keys(cases).sort(),S.PATTERNS.map(p=>p.id).sort(),'every pattern has a test');
});
test('ordinary text, public-role tokens and placeholders are not findings',()=>{
 for(const text of ['sk-learn is a library','const url="https://example.com/a?b=c"','Authorization: Bearer '+'<token>','postgres://user:password@localhost:5432/db','key="'+jwt('anon')+'"','sb_publishable_'+rep('x',20)])assert.deepEqual(S.scanText(text,'y.md',{allow:{}}),[],text);
});
test('an allowed value is skipped by its hash only, and only that value',()=>{
 const ok='AI'+'za'+rep('Z',35),other='AI'+'za'+rep('Y',35);
 const allow={[S.sha(ok).slice(0,12)]:'public web key'};
 assert.deepEqual(S.scanText(ok,'a',{allow}),[]);assert.equal(S.scanText(other,'a',{allow}).length,1);
});
test('the tracked files of this repository are clean (CI fails otherwise)',()=>{
 const r=S.scanTree(path.join(__dirname,'..'));
 assert.ok(r.files>100);assert.deepEqual(r.findings,[]);
});
test('a secret added and then removed inside the range is still found in the history',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'scan-'));
 const git=(...a)=>execFileSync('git',a,{cwd:dir,encoding:'utf8'});
 git('init','-q');git('config','user.email','t@example.test');git('config','user.name','t');git('config','commit.gpgsign','false');
 fs.writeFileSync(dir+'/a.txt','hello\n');git('add','.');git('commit','-qm','base');const base=git('rev-parse','HEAD').trim();
 fs.writeFileSync(dir+'/a.txt','k='+cases['github-token']+'\n');git('commit','-qam','adds');
 fs.writeFileSync(dir+'/a.txt','hello\n');git('commit','-qam','removes');
 assert.deepEqual(S.scanTree(dir).findings,[],'the working tree is clean');
 const h=S.scanAddedLines(base,dir,{});
 assert.equal(h.length,1);assert.equal(h[0].pattern,'github-token');assert.ok(!JSON.stringify(h).includes(cases['github-token'].slice(8)));
 fs.rmSync(dir,{recursive:true,force:true});
});
