// LEG-0020 lot 3 (audit #13, P2): rehearsal of migration, reconciliation and rollback on SYNTHETIC data only.
// In-process PostgreSQL (PGlite). No export, no account, no secret, no network. Output carries keys, never values.
const {test,before,after} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {PGlite} = require('@electric-sql/pglite');
const R = require('../../supabase-uat/reconcile.cjs');
const root = path.join(__dirname, '../..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const migrations = fs.readdirSync(path.join(root, 'supabase/migrations')).sort();
const LOT3 = migrations.find(f => f.startsWith('20270103090000_'));
const BEFORE_LOT3 = migrations.filter(f => f < '20270103');
const DOWN = 'supabase/rollback/20270103090000_leg_document_validation.down.sql';
const PRECHECK = 'supabase/reconciliation/document-limits-precheck.sql';
const UID = {a: '11111111-1111-4111-8111-111111111111', b: '22222222-2222-4222-8222-222222222222'};
const MARK = 'SYNTHETIC-MARKER-7c1e';
let db;

// Deterministic synthetic export in the Firestore shape (Timestamps as {_seconds,_nanoseconds}).
function synthetic() {
  let seed = 424242; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const out = {};
  for (const label of ['account-a', 'account-b']) {
    const docs = {};
    for (let i = 0; i < 60; i++) {
      const date = new Date(Date.UTC(2026, 11, 1) + i * 86400000).toISOString().slice(0, 10);
      const sleep = rnd() < 0.3 ? null : {night: 360 + Math.floor(rnd() * 120), source: 'health-connect'};   // unknown night stays null, never 0
      docs['piliers-v1-' + date] = {date, sleep, mental: {social: rnd() < 0.5}, scores: {p1: Math.floor(rnd() * 100), p2: Math.floor(rnd() * 100)}, note: MARK + '-' + i};
    }
    docs['piliers-v1-settings'] = {target: 420, goals: ['a', 'b'], nested: {k: {deep: true}}};
    for (let day = 1; day <= 25; day++) docs['coros-2027-01-' + String(day).padStart(2, '0')] = {createdAt: {_seconds: 1798761600 + day * 86400, _nanoseconds: 120000000}, steps: 1000 * day, phases: null};
    out[label] = docs;
  }
  return out;
}

async function actor(uid, sql, params = []) {
  await db.exec(`begin; set local role authenticated; select set_config('request.jwt.claim.sub','${uid}',true);`);
  try { const r = await db.query(sql, params); await db.exec('commit'); return r; } catch (e) { await db.exec('rollback'); throw e; }
}
const apply = (label, ops) => actor(UID[label.slice(-1)], 'select public.leg_apply_documents($1::jsonb) as n', [JSON.stringify(ops)]).then(r => r.rows[0].n);
async function readTarget() {
  const out = {};
  for (const label of ['account-a', 'account-b']) {
    const r = await actor(UID[label.slice(-1)], 'select document_key, payload from public.leg_documents order by document_key');
    out[label] = Object.fromEntries(r.rows.map(x => [x.document_key, x.payload]));
  }
  return out;
}
// What a migration must not disturb: rows AND their timestamps, plus the functions and who may run them.
async function fingerprint() {
  const rows = (await db.query('select owner_id, document_key, payload, created_at, updated_at from public.leg_documents order by owner_id, document_key')).rows;
  const defs = (await db.query(`select p.proname, pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public','leg_private') and p.proname in ('leg_jsonb_merge','leg_apply_documents') order by 1`)).rows;
  const exec = (await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute') order by 1`)).rows.map(r => r.proname);
  const anon = (await db.query(`select count(*)::int n from information_schema.routine_privileges where grantee in ('anon','PUBLIC') and routine_schema in ('public','leg_private')`)).rows[0].n;
  return {rows: R.sha256(JSON.stringify(rows)), count: rows.length, defs, exec, anon};
}
const objects = async () => (await db.query(`select (to_regprocedure('public.leg_document_payload_error(jsonb)') is not null) as fn, (select count(*)::int from pg_trigger where tgname = 'leg_documents_payload_guard') as trg, (select count(*)::int from pg_constraint where conname = 'leg_documents_payload_valid') as chk`)).rows[0];
const state = {};

before(async () => {
  db = new PGlite(); await db.waitReady;
  await db.exec(`create role anon nologin; create role authenticated nologin; create schema auth;
  create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  grant usage on schema auth to anon,authenticated; grant execute on function auth.uid() to anon,authenticated;
  insert into auth.users(id) values ('${UID.a}'),('${UID.b}');`);
  for (const f of BEFORE_LOT3) await db.exec(read('supabase/migrations/' + f));
});
after(async () => { if (db) await db.close(); });

test('rehearsal 1: Firestore Timestamps are converted explicitly, listed by path, never by value', () => {
  const raw = synthetic(); state.frozen = JSON.stringify(raw);
  const {value, converted} = R.convertFirestoreValues(raw['account-a']['coros-2027-01-01']);
  assert.deepEqual(converted, ['createdAt']);
  assert.match(value.createdAt, /^2027-01-0\dT\d\d:\d\d:\d\d\.120Z$/);
  state.source = {};
  for (const [label, docs] of Object.entries(raw)) state.source[label] = Object.fromEntries(Object.entries(docs).map(([k, v]) => [k, R.convertFirestoreValues(v).value]));
  for (const bad of [{a: undefined}, {a: NaN}, {a: new Date()}, {a: [Infinity]}]) assert.throws(() => R.convertFirestoreValues(bad), /Unsupported/);
  assert.ok(R.prefixOf('piliers-v1-2027-01-02') === 'piliers-v1-' && R.prefixOf('piliers-v1-settings') === 'piliers-v1-' && R.prefixOf('coros-2027-01-02') === 'coros-');
});

test('rehearsal 2: interrupted import, resume and full replay are idempotent; journal holds counts only', async () => {
  const apl = (o, ops) => apply(o, ops);
  const first = await R.importAccount({apply: apl, owner: 'account-a', docs: state.source['account-a'], stopAfter: 1});
  assert.equal(first.finished, false);
  let rec = R.reconcile(state.source, await readTarget());
  assert.equal(rec.ok, false);
  const a = rec.accounts.find(x => x.owner === 'account-a');
  assert.ok(a.diffs.length > 0 && a.diffs.every(d => d.kind === 'missing'), 'an interrupted import only lacks documents; nothing is wrong or extra');
  const resumed = await R.importAccount({apply: apl, owner: 'account-a', docs: state.source['account-a'], from: first.nextBatch});
  assert.equal(resumed.finished, true);
  const replay = await R.importAccount({apply: apl, owner: 'account-a', docs: state.source['account-a']});   // whole replay: upsert, no duplicate, no error
  const b = await R.importAccount({apply: apl, owner: 'account-b', docs: state.source['account-b']});
  state.journal = [...first.journal, ...resumed.journal, ...replay.journal, ...b.journal];
  assert.ok(!JSON.stringify(state.journal).includes(MARK), 'the journal never carries document content');
  assert.ok(state.journal.every(j => j.documents >= 1 && j.documents <= 50));
  rec = R.reconcile(state.source, await readTarget());
  assert.equal(rec.ok, true);
  for (const acc of rec.accounts) { assert.equal(acc.source.count, acc.target.count); assert.equal(acc.source.sha256, acc.target.sha256); assert.ok(acc.prefixes.every(p => p.equal)); }
  assert.equal((await db.query('select count(*)::int n from public.leg_documents')).rows[0].n, Object.keys(state.source['account-a']).length + Object.keys(state.source['account-b']).length);
});

test('rehearsal 3: reconciliation refuses any gap and reports keys and kinds only', async () => {
  const target = await readTarget();
  const tampered = structuredClone(target);
  const k1 = 'piliers-v1-settings', k2 = 'coros-2027-01-05', k3 = 'piliers-v1-2026-12-03';
  tampered['account-a'][k1].target = 'TAMPERED-VALUE-31d';      // changed value
  delete tampered['account-a'][k2];                             // missing
  tampered['account-b']['piliers-v1-extra'] = {note: MARK};     // extra
  const rec = R.reconcile(state.source, tampered);
  assert.equal(rec.ok, false);
  assert.deepEqual(rec.accounts.find(x => x.owner === 'account-a').diffs, [{key: k2, kind: 'missing'}, {key: k1, kind: 'changed'}].sort((x, y) => x.key < y.key ? -1 : 1));
  assert.deepEqual(rec.accounts.find(x => x.owner === 'account-b').diffs, [{key: 'piliers-v1-extra', kind: 'extra'}]);
  assert.ok(!JSON.stringify(rec).includes(MARK) && !JSON.stringify(rec).includes('TAMPERED-VALUE-31d'), 'no document value in the report');
  // key order and number formatting are not differences; a real change in any prefix is
  const reordered = structuredClone(target); reordered['account-a'][k3] = Object.fromEntries(Object.entries(reordered['account-a'][k3]).reverse());
  assert.equal(R.reconcile(state.source, reordered).ok, true);
});

test('rehearsal 4: pre-check is empty on clean data; an offending row is listed by key and blocks the migration whole', async () => {
  assert.deepEqual((await db.query(read(PRECHECK))).rows, []);
  state.before = await fingerprint(); state.beforeObjects = await objects();
  assert.deepEqual(state.beforeObjects, {fn: false, trg: 0, chk: 0});
  // Under the lot 2 rules nothing stops these rows; the pre-check must find them without returning contents.
  await db.query(`insert into public.leg_documents(owner_id, document_key, payload) values ($1,'legacy-big',jsonb_build_object('p',repeat('x',300000),'note',$2::text)), ($1,'legacy-proto',$3::jsonb), ($1,'legacy-deep',$4::jsonb)`,
    [UID.a, MARK, '{"__proto__":{"n":"' + MARK + '"}}', '{"a":'.repeat(18) + '1' + '}'.repeat(18)]);
  const found = (await db.query(read(PRECHECK))).rows;
  assert.deepEqual(found.map(r => [r.document_key, r.reason]), [['legacy-big', 'too_large'], ['legacy-deep', 'too_deep'], ['legacy-proto', 'forbidden_name']]);
  assert.ok(!JSON.stringify(found).includes(MARK));
  await assert.rejects(() => db.exec(read('supabase/migrations/' + LOT3)), /violated by some row|check constraint/i);
  assert.deepEqual(await objects(), state.beforeObjects, 'atomic: nothing of the migration remains after the refusal');
  const mid = await fingerprint();
  assert.deepEqual(mid.defs, state.before.defs, 'the functions are untouched');
  await db.query(`delete from public.leg_documents where document_key in ('legacy-big','legacy-proto','legacy-deep')`);   // operator remediation
  assert.equal((await fingerprint()).rows, state.before.rows, 'the original rows and their timestamps are back exactly');
  assert.deepEqual((await db.query(read(PRECHECK))).rows, []);
});

test('rehearsal 5: forward migration leaves every row and timestamp untouched and reconciliation stays green', async () => {
  await db.exec(read('supabase/migrations/' + LOT3));
  state.after = await fingerprint();
  assert.equal(state.after.rows, state.before.rows, 'no row, payload, created_at or updated_at changed');
  assert.equal(state.after.count, state.before.count);
  assert.deepEqual(await objects(), {fn: true, trg: 1, chk: 1});
  assert.equal(R.reconcile(state.source, await readTarget()).ok, true);
  assert.equal(state.after.anon, 0);
  assert.deepEqual(state.after.exec, ['leg_apply_documents', 'leg_document_payload_error', 'leg_jsonb_merge']);
  await assert.rejects(() => apply('account-a', [{op: 'set', key: 'after-big', payload: {p: 'x'.repeat(262144)}}]), /too large/);
  await apply('account-a', [{op: 'set', key: 'piliers-v1-settings', payload: state.source['account-a']['piliers-v1-settings']}]);   // an ordinary write still works
});

test('rehearsal 6: rollback restores the lot 2 functions verbatim, removes the lot 3 objects and keeps every row', async () => {
  const beforeRollback = await fingerprint();   // after the ordinary write of the previous step
  await db.exec(read(DOWN));
  const rolled = await fingerprint();
  assert.deepEqual(await objects(), {fn: false, trg: 0, chk: 0});
  assert.deepEqual(rolled.defs, state.before.defs, 'function definitions are byte-identical to the pre-migration ones');
  assert.deepEqual(rolled.exec, ['leg_apply_documents', 'leg_jsonb_merge']);
  assert.equal(rolled.anon, 0);
  assert.equal(rolled.rows, beforeRollback.rows, 'rollback did not read, rewrite or delete a row (payloads and timestamps)');
  assert.equal(rolled.count, beforeRollback.count);
  assert.equal(R.reconcile(state.source, await readTarget()).ok, true);
  await apply('account-a', [{op: 'merge', key: 'piliers-v1-settings', payload: {target: 420}}]);   // lot 2 behaviour is back and working
  await db.exec(read(DOWN));                                                                       // and the rollback is itself re-runnable
});

test('rehearsal 7: forward again after a rollback gives the same result (round trip), then the import itself is undone cleanly', async () => {
  await db.exec(read('supabase/migrations/' + LOT3));
  const again = await fingerprint();
  assert.deepEqual(again.defs, state.after.defs);
  assert.deepEqual(await objects(), {fn: true, trg: 1, chk: 1});
  assert.equal(R.reconcile(state.source, await readTarget()).ok, true);
  // Undo of the rehearsal import: owner-scoped deletes through the same client path, source never modified.
  for (const label of ['account-a', 'account-b']) {
    const keys = Object.keys(state.source[label]);
    for (let i = 0; i < keys.length; i += 50) await apply(label, keys.slice(i, i + 50).map(key => ({op: 'delete', key})));
  }
  assert.equal((await db.query('select count(*)::int n from public.leg_documents')).rows[0].n, 0);
  assert.equal(JSON.stringify(synthetic()), state.frozen, 'the synthetic source is identical to what it was before the import');
});
