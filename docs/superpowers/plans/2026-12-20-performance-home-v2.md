# Performance durable V2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans.

**Goal:** Read daily status and identify one next action in five seconds.
**Architecture:** Pure derived metrics on existing persisted inputs, web-only display changes plus Android reorganisation.
**Tech stack:** Static JS/CSS, Firestore, Kotlin, Playwright.
**Spec:** docs/superpowers/specs/2026-12-20-performance-home-v2-design.md

## Global Constraints
Do not change Firestore schema, rules, accounts, manual inputs or photo handling. No automatic import or invented zeros.

## Review focus
Complete zero vs absent values; missing vs partial; 51/75; same score in history; no gaps filled by chart; no keyboard clipping; mobile first; quick log with existing meal editor; Android retains independent permission toggles.

### Daily and historical scores
- [x] RED: unit tests for null scores, recorded zero, fixed target 51/75 ⇒ 68, 0/0 ⇒ null, week measured denominators and sleep regularity.
- [x] GREEN: update piliers-logic dayScore/weekScore and add sleepRegularity and nextAction.

### Dashboard and navigation
- [x] RED: Android/iPhone sized browser tests for first fold, recommendation, available scores, shortcuts and 7/30/weekly history.
- [x] GREEN: circular gauge, accessible quadrant and compact history in piliers-ui/CSS; direct controls open existing editors, no migrations.

### Android companion
- [x] RED: APK metadata assertions for name, manifest entry and optional independent READ_STEPS/READ_SLEEP.
- [x] GREEN: put sync sleep first, move steps under an expandable section, keep account, package and session, add safe open-app route.
- [x] Verify 108 Node tests, 3 mobile browser/static-flow tests, 11 Android unit tests and the local APK manifest and signature.
- [ ] Verify exact files and APK deployed. Test with actual Health Connect data on a user device.
