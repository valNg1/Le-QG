# Sleep automatic sync implementation plan

**Goal:** Send the latest completed night without opening the app after opt-in.
**Architecture:** WorkManager periodic network-constrained job and Google-event triggered job reuse native reader and Firestore owner-only date doc; compare existing import with conditional commit, preserve manual import and delete choice. App-specific consent and permission checks before each send.
**Tech:** Kotlin, AndroidX Health Connect, WorkManager, existing Firebase REST.
**Spec:** docs/superpowers/specs/2026-12-24-sleep-auto-design.md.

- [ ] Test policy: consent/owner, read permission, duplicate, remote deletion, Google cannot overwrite HC, HC upgrade, optimistic precondition.
- [ ] Implement pure policy and guarded import; extract existing reader; worker handles cancellation and retry; no automatic step reads.
- [ ] Add consent switch, permission request, date/status, cancel on logout, trigger after accepted Google event. Update privacy rationale and docs/web text; bump versions.
- [ ] Run Kotlin unit tests, npm test, Android GitHub workflow; preserve branch for PO validation (no production merge without approval).
