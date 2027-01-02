const fs=require('node:fs');const path=require('node:path');const cp=require('node:child_process');const root=path.join(__dirname,'..');
const run=(bin,args)=>cp.execFileSync(bin,args,{cwd:__dirname,stdio:'inherit'});
run(process.execPath,['build.cjs']);
if(!fs.existsSync(path.join(__dirname,'android','gradlew')))run('npm',['exec','--','cap','add','android']);
fs.cpSync(path.join(__dirname,'android-overlay'),path.join(__dirname,'android'),{recursive:true});
// Reuse only the read-only Sleep normalization/consent modules, not the companion's
// Firebase clients, activity, worker, Google receiver, or application manifest.
const nativeRoot=path.join(__dirname,'android/app/src/main/java/org/legeneral/pas');
const nativeTest=path.join(__dirname,'android/app/src/test/java/org/legeneral/pas');
fs.mkdirSync(nativeRoot,{recursive:true});fs.mkdirSync(nativeTest,{recursive:true});
for(const f of ['HealthSleepReader.kt','SleepSync.kt','AutoSleepPolicy.kt'])fs.copyFileSync(path.join(root,'android-companion/app/src/main/java/org/legeneral/pas',f),path.join(nativeRoot,f));
for(const f of ['SleepSyncTest.kt','AutoSleepPolicyTest.kt'])fs.copyFileSync(path.join(root,'android-companion/app/src/test/java/org/legeneral/pas',f),path.join(nativeTest,f));

run('npm',['exec','--','cap','sync','android']);
