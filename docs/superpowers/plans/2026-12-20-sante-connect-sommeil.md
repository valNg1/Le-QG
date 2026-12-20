# Santé Connect sommeil Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans.

**Goal:** Import the latest Android night without modifying manually entered wellness data.
**Architecture:** Health Connect foreground permission and Kotlin REST upload to owner-only data; web overlays separate imported nights without writing them back.
**Tech stack:** AndroidX Health Connect, Kotlin/JUnit, Firebase REST, browser JavaScript and Node tests.
**Spec:** docs/superpowers/specs/2026-12-20-sante-connect-sommeil-design.md

## Global Constraints
Only explicit sync; preserve manual night and naps; one owner-private document per wake date; no raw Health Connect records outside the device.

## Review Focus
Daytime nap after night, future/incomplete records, manual zero, historically stable target, invalid payload, no account leakage after sign-out, deletion.

### Task 1: Android capture
- [x] In SleepSyncTest.kt pin wake-local date, elapsed minutes despite DST, latest completed overnight session instead of afternoon nap, empty data, and payload fields.
- [x] Run gradle testDebugUnitTest and observe RED.
- [x] Add SleepSync.latest and SleepSync.commitBody; wire separate READ_SLEEP permission and manual sync in MainActivity; snapshot the existing settings target; keep Steps unchanged.
- [x] Run Gradle tests and assembleDebug.

### Task 2: Browser display and score
- [x] Add overlay tests to tests/piliers-logic.test.js and the phone-browser flow.
- [x] Observe RED.
- [x] Implement useImportedSleep, owner-only date range listener and source/erase controls. Manual night (including zero) and naps win appropriately; never save an imported number as manual just by saving another field.
- [x] Run Node and browser tests.
- [ ] Integrate with versioned assets; verify deployment if authorized and verify Android artifact delivery. A real Health Connect permission and data sync remains a Pixel acceptance check.

Verification: 106 Node tests, 2 mobile browser tests, 11 Android unit tests and APK build pass. The new isolation test passes; an unrelated household-list rule test fails identically on the base commit.
