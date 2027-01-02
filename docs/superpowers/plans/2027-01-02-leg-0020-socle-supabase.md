# LEG-0020 — socle Supabase de recette Implementation Plan

> Execute inline in the isolated sprint branch, test first. No hosted writes unless the dedicated UAT project is explicitly authorized.

**Goal:** Build and verify the owner-scoped data and authentication interface without moving production data.

**Architecture:** Keep the existing app untouched. Introduce a private JSONB compatibility store keyed by (owner, document_key), restricted profiles and a private legacy account mapping. A small JS adapter speaks Supabase Auth/PostgREST, with session guards. PostgreSQL isolation is tested against a standalone local Postgres WASM engine; hosted auth and Data API validation require a dedicated project.

**Tech Stack:** PostgreSQL RLS, Supabase Auth, JS, Node tests, pinned PGlite and supabase-js dev dependencies.

**Spec:** `docs/architecture/leg-mobile-supabase.md`; approved "Oui, démarre le sprint 1".

## Global constraints
- Synthetic data only. No Firebase export or production migration. Keep web and mobile main unchanged.
- No cross-account access and no admin/household access to personal health. Explicit grants plus RLS; no secret in Git. Do not rely on email alone for identity mapping.
- Retain current date-based document keys and JSON payloads; a missing document is null, not zero. No score modifications.
- Hosted Auth and real PostgREST/Realtime cannot be inferred from local database tests.

## Review focus
- Anonymous and authenticated account B cannot access account A; test select, insert, update, delete and owner reassignment directly via SQL.
- Missing session and session switch while a request is pending must fail closed; test at JS boundary.
- Same key in two accounts, duplicate/upsert and missing keys preserve independence; test both DB and client.
- Revoked credentials, failed request and reset/session errors are surfaced; test at JS boundary, real server auth verification separately.
- Private legacy mapping cannot be read from public roles; timestamps and profile owner not client-mutable; test direct SQL.

## Task 1 — isolation and constraints
- [x] Create failing SQL tests with isolated PGlite instances, minimal fake auth schema/role claims, two UUID test users. Expect the missing relation before the migration is created.
- [x] Generate migration name using `supabase migration new leg_personal_store`; implement `public.leg_profiles`, `public.leg_documents`, private `leg_private.legacy_identity_map` with explicit grants/RLS, immutable ownership, server timestamps, composite key and nonempty key/object constraint. Use `auth.uid()` ownership, never user metadata.
- [x] Run `npm ci --prefix tests/supabase-uat && npm test --prefix tests/supabase-uat`; verify SQL tests reject forbidden access and accept allowed operations. No production service.

## Task 2 — client contract
- [x] Write `tests/supabase-uat/adapter.test.cjs` with a Supabase-js client fetch harness asserting get/list/upsert/delete paths, owner filters, auth errors, session switch. No live tokens.
- [x] Implement `supabase-uat/adapter.cjs`: `createAuthAdapter(client)` with signUp/signIn/resetPassword/updatePassword/signOut/getSession/onAuthStateChange wrappers; `createDocumentStore(client, ownerId)` exposes async `get(key)`, `put(key,payload)`, `remove(key)`, paginated `list(prefix)`; throw on missing/changed session and server errors. Use the actual client API with identical contracts; do not wire production. No automatic credential linking.
- [x] Run new tests and baseline `npm test`. Documentation must distinguish local proof from real UAT.

## Task 3 — hosted validation gate
- [ ] If explicitly authorized and zero incremental cost, create dedicated UAT project only in user-selected org, otherwise remain local. Verify actual Auth signup/session/reset/logout with synthetic accounts, Data API RLS positive/negative, and get/set isolation. Never send unsolicited reset email to a real address; use isolated synthetic test mailbox or local auth emulator only. Record untested points honestly.
- [ ] Push isolated sprint branch, version SQL, lockfiles, tests, and exact PO/ADM footer; no production merge. Verify remote commit and test output.
