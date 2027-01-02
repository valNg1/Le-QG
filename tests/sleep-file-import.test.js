const test=require('node:test');
const assert=require('node:assert/strict');
const S=require('../sleep-file-import');
const D=require('../sleep-dashboard');
const from=Date.parse('2026-11-14T22:00:00Z'), ms=m=>from+m*60000;
const header=['Id','Tz','From','To','Sched','Hours','Rating','Comment','Framerate','Snore','Noise','Cycles','DeepSleep','LenAdjust','Geo'];
const quote=s=>'"'+String(s).replaceAll('"','""')+'"';
function record(events=[],hours=7.5,deep=.25, overrides={}){
 const row=[from,'Europe/Paris','14. 11. 2026 23:00','15. 11. 2026 07:00','15. 11. 2026 07:00',hours,0,'sensitive, "ignored"','10000',-1,-1,4,deep,0,'private-location'];
 for(const [k,v] of Object.entries(overrides))row[header.indexOf(k)]=v;
 return [header.concat(events.map(()=> 'Event')).map(quote).join(','),row.concat(events).map(quote).join(',')].join('\r\n')+'\r\n';
}
const now=Date.parse('2026-11-15T10:00:00Z');
const labels=['LIGHT_START-'+ms(0),'LIGHT_END-'+ms(150),'DEEP_START-'+ms(150),'DEEP_END-'+ms(270),'REM_START-'+ms(270),'REM_END-'+ms(450),'AWAKE_START-'+ms(450),'AWAKE_END-'+ms(480)];
test('Sleep CSV: exact night, final duration, phase pairs, no private fields',()=>{
 const r=S.parseNight(record(labels),'2026-11-15',now);
 assert.equal(r.night,450);assert.equal(r.date,'2026-11-15');assert.equal(r.source,'sleep-file');
 assert.equal(r.start,new Date(from).toISOString());assert.equal(r.end,new Date(ms(480)).toISOString());
 assert.deepEqual(r.timeline,[{stage:'light',startOffsetSeconds:0,endOffsetSeconds:9000},{stage:'deep',startOffsetSeconds:9000,endOffsetSeconds:16200},{stage:'rem',startOffsetSeconds:16200,endOffsetSeconds:27000},{stage:'awake',startOffsetSeconds:27000,endOffsetSeconds:28800}]);
 assert.doesNotMatch(JSON.stringify(r),/sensitive|private-location|Comment|Geo/);
 const n=D.cleanImport(r,'file');assert.equal(D.sourceName(n),'Sleep as Android · Fichier');assert.equal(D.phases(n).find(p=>p.key==='rem').minutes,180);
});
test('not a different date, no nap or future record; missing phases and incomplete events not invented',()=>{
 assert.throws(()=>S.parseNight(record(labels),'2026-11-16',now),/date/);
 assert.throws(()=>S.parseNight(record(labels),'2026-11-15',from),/date/);
 const n=S.parseNight(record(['REM_START-'+ms(270)],7.5,.25),'2026-11-15',now);
 assert.equal(n.rem,undefined);assert.equal(n.timeline,undefined);assert.equal(n.deep,113);assert.equal(n.deepRatio,25);
 const empty=S.parseNight(record([],7.5,-1),'2026-11-15',now);assert.equal(empty.deep,undefined);
});
test('conflicting phase intervals do not invent overlap or conceal gaps',()=>{
 const n=S.parseNight(record(['LIGHT_START-'+ms(0),'LIGHT_END-'+ms(120),'DEEP_START-'+ms(60),'DEEP_END-'+ms(180)]),'2026-11-15',now);
 assert.deepEqual(n.timeline,[{stage:'light',startOffsetSeconds:0,endOffsetSeconds:3600},{stage:'deep',startOffsetSeconds:7200,endOffsetSeconds:10800}]);
 assert.equal(n.light,undefined);assert.equal(D.phases(D.cleanImport(n,'file')).find(p=>p.key==='light').partial,true);
});
test('recognizes UTF-8 BOM, exact CSV header and quoted commas',()=>{
 assert.equal(S.parseNight('\ufeff'+record(labels),'2026-11-15',now).night,450);
 assert.throws(()=>S.parseNight('x,y\n1,2','2026-11-15',now),/format/i);
});
test('ZIP reads canonical sleep-export.csv, rejects malformed or archive without Sleep content',async()=>{
 const {zip}=require('./sleep-file-fixture.cjs');
 const r=await S.readFile(new Blob([zip('sleep-data/sleep-export.csv',record(labels))]),'2026-11-15',now);assert.equal(r.night,450);
 await assert.rejects(S.readFile(new Blob([zip('nonsense.csv','name,value\nalpha,1')]),'2026-11-15',now),/format Sleep/);
 await assert.rejects(S.readFile(new Blob([Uint8Array.from([80,75,3,4,0])]),'2026-11-15',now),/ZIP/);
});
test('Sleep overlays explicit REM labels inside its broader deep/light activity phase',()=>{
 const r=S.parseNight(record(['DEEP_START-'+ms(0),'REM_START-'+ms(60),'REM_END-'+ms(120),'DEEP_END-'+ms(180)]),'2026-11-15',now);
 assert.deepEqual(r.timeline,[{stage:'deep',startOffsetSeconds:0,endOffsetSeconds:3600},{stage:'rem',startOffsetSeconds:3600,endOffsetSeconds:7200},{stage:'deep',startOffsetSeconds:7200,endOffsetSeconds:10800}]);
});

test('ZIP Sleep : accepte les variantes de chemin et de casse du nom canonique',async()=>{
 const {zip}=require('./sleep-file-fixture.cjs');
 for(const name of ['sleep-data\\sleep-export.csv','Documents/SLEEP-EXPORT.CSV','Documents/sleep-export.csv ']){
  const r=await S.readFile(new Blob([zip(name,record(labels))]),'2026-11-15',now);
  assert.equal(r.night,450);
 }
 assert.equal((await S.readFile(new Blob([zip('sleep-backup.csv',record(labels))]),'2026-11-15',now)).night,450);
});

test('ZIP à plusieurs fichiers : seul le CSV Sleep unique est lu, même si son nom a été modifié',async()=>{
 const {zipEntries}=require('./sleep-file-fixture.cjs');
 const entries=[['notes.txt','private ignored'],['audio.mp3','not sleep'],['backup/Sleep-export (1).csv',record(labels)],['metadata.json','{}']];
 const r=await S.readFile(new Blob([zipEntries(entries)]),'2026-11-15',now);
 assert.equal(r.night,450);
 await assert.rejects(S.readFile(new Blob([zipEntries([...entries,['other.csv',record(labels)]])]),'2026-11-15',now),/plusieurs exports Sleep/);
 const preferred=await S.readFile(new Blob([zipEntries([...entries,['sleep-export.csv',record(labels)]])]),'2026-11-15',now);
 assert.equal(preferred.night,450);
 await assert.rejects(S.readFile(new Blob([zipEntries([['sleep-export.csv',record(labels)],['folder/SLEEP-EXPORT.CSV',record(labels)]])]),'2026-11-15',now),/ZIP/);
 await assert.rejects(S.readFile(new Blob([zipEntries([['sleep-export (1).csv','foo,bar\n1,2']])]),'2026-11-15',now),/format/i);
});

test('ZIP identifies one Sleep record by documented header even beside unrelated CSVs',async()=>{
 const {zipEntries}=require('./sleep-file-fixture.cjs');
 const entries=[['preferences.csv','key,value\nfoo,bar'],['Documents/archive-2027.csv',record(labels)],['notes.csv','a,b\n1,2'],['audio.mp3','not a csv']];
 const result=await S.readFile(new Blob([zipEntries(entries)]),'2026-11-15',now);
 assert.equal(result.night,450);assert.equal(result.rem,180);assert.doesNotMatch(JSON.stringify(result),/key,value|foo,bar|private-location/);
 await assert.rejects(S.readFile(new Blob([zipEntries(entries)]),'2026-11-16',now),/nuit terminée/);
});
test('ZIP distinguishes missing CSV, unrelated CSV and multiple Sleep exports',async()=>{
 const {zipEntries}=require('./sleep-file-fixture.cjs');
 const read=entries=>S.readFile(new Blob([zipEntries(entries)]),'2026-11-15',now);
 await assert.rejects(read([['settings.xml','<settings/>']]),/aucun fichier CSV/i);
 await assert.rejects(read([['table.csv','x,y\n1,2']]),/format Sleep/);
 await assert.rejects(read([['a.csv',record(labels)],['b.csv',record(labels)]]),/plusieurs exports Sleep/);
});
