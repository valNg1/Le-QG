'use strict';
/* Secret scan for CI and for local use. Pattern based, no network, no dependency.
   It never prints a matched value: a finding is file, line, pattern id and a 12-character SHA-256 prefix.
   Scans the tracked files, and with --since <sha> also every line added by the commits since that SHA
   (so a secret that was added and then removed in the same pull request is still reported). Exit 1 on any finding. */
const crypto=require('node:crypto');
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');

const PATTERNS=[
 {id:'private-key-block',re:/-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY/g},
 {id:'openai-style-key',re:/\bsk-(?:proj-|live-|ant-)?[A-Za-z0-9_-]{20,}/g},
 {id:'supabase-secret-key',re:/\bsb_secret_[A-Za-z0-9_-]{16,}/g},
 {id:'google-api-key',re:/\bAIza[0-9A-Za-z_-]{35}\b/g},
 {id:'github-token',re:/\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/g},
 {id:'aws-access-key-id',re:/\bAKIA[0-9A-Z]{16}\b/g},
 {id:'slack-token',re:/\bxox[baprs]-[A-Za-z0-9-]{10,}/g},
 {id:'url-with-credentials',re:/\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/'"]+:[^\s@/'"]{3,}@[^\s'"]+/gi,skip:m=>/\b(?:user|username|example|synthetic|test)\b:|:\/\/[^:]+:(?:password|pass|\*+|x+)@/i.test(m)},
 {id:'privileged-jwt',re:/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,check:m=>{try{const p=JSON.parse(Buffer.from(m.split('.')[1],'base64url').toString('utf8'));return ['service_role','supabase_admin'].includes(p.role);}catch(_){return false;}}},
];
// Allowed by the SHA-256 of the match, never by its value. Each entry states why.
const ALLOW={
 '00e9709e760f':'Firebase web API key: public by design in a web or mobile client; its HTTP/app restrictions are verified in Google Cloud by the DT, not by this scan.'
};
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');

function scanText(text,file,{allow=ALLOW,extra=0}={}){
 const findings=[];
 text.split(/\r?\n/).forEach((line,i)=>{
  if(line.length>20000)line=line.slice(0,20000);
  for(const p of PATTERNS){
   for(const m of line.matchAll(p.re)){
    const value=m[0];
    if(p.check&&!p.check(value))continue;
    if(p.skip&&p.skip(value))continue;
    const fp=sha(value);
    if(allow[fp]||allow[fp.slice(0,12)])continue;
    findings.push({file,line:i+1+extra,pattern:p.id,fingerprint:fp.slice(0,12)});
   }
  }
 });
 return findings;
}
function isText(buf){return !buf.subarray(0,8000).includes(0);}
function scanTree(cwd='.',allow=ALLOW){
 const files=execFileSync('git',['ls-files','-z'],{cwd,encoding:'utf8',maxBuffer:1<<28}).split('\0').filter(Boolean);
 const out=[];
 for(const f of files){
  let buf;try{buf=fs.readFileSync(cwd+'/'+f);}catch(_){continue;}
  if(buf.length>5e6||!isText(buf))continue;
  out.push(...scanText(buf.toString('utf8'),f,{allow}));
 }
 return {files:files.length,findings:out};
}
function scanAddedLines(since,cwd='.',allow=ALLOW){
 const log=execFileSync('git',['log','-p','--no-color','--unified=0','--format=commit %H',since+'..HEAD'],{cwd,encoding:'utf8',maxBuffer:1<<28});
 const out=[];let commit='',file='';
 for(const line of log.split('\n')){
  if(line.startsWith('commit ')){commit=line.slice(7,19);continue;}
  if(line.startsWith('+++ b/')){file=line.slice(6);continue;}
  if(line.startsWith('+')&&!line.startsWith('+++'))for(const f of scanText(line.slice(1),file,{allow}))out.push({...f,line:0,commit});
 }
 return out;
}
function main(argv){
 const since=argv.includes('--since')?argv[argv.indexOf('--since')+1]:null;
 const report=argv.includes('--report')?argv[argv.indexOf('--report')+1]:null;
 const tree=scanTree();
 const history=since?scanAddedLines(since):[];
 const all=[...tree.findings,...history];
 const summary={filesScanned:tree.files,historyRange:since,patterns:PATTERNS.map(p=>p.id),allowed:Object.keys(ALLOW).length,findings:all};
 if(report)fs.writeFileSync(report,JSON.stringify(summary,null,1));
 console.log('secret scan: '+tree.files+' tracked files'+(since?', commits since '+since.slice(0,8):'')+', '+PATTERNS.length+' patterns, '+all.length+' finding(s)');
 for(const f of all)console.log('  '+f.file+(f.line?':'+f.line:'')+(f.commit?' @'+f.commit:'')+' '+f.pattern+' '+f.fingerprint);
 return all.length?1:0;
}
if(require.main===module)process.exitCode=main(process.argv.slice(2));
module.exports={PATTERNS,ALLOW,scanText,scanTree,scanAddedLines,sha};
