# Automatic Meal Photo Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL: use superpowers:executing-plans.

**Goal:** Save a photo in an existing meal and estimate visible nutrients without another validation.
**Architecture:** Firestore opt-in plus immutable owner-only jobs drive a Firebase Function. The web listens to meal updates and renders markers.
**Spec:** docs/superpowers/specs/2026-12-21-nutrition-photo-design.md

1. Test cancellation/deduplication/caps, uncertainty and allowed fields; implement worker and strict Responses payload.
2. Test the same document gains estimates, including mixed values, no consent and upload fallback; wire Firestore transactions, rules and UI.
3. Build and verify with synthetic images only; enable production after a secret and Firebase deployment authorization are available.

Vérifié localement : 115 tests Node, parcours mobile simulé et isolation des demandes dans l’émulateur Firestore. Le déclencheur du SDK Firebase est chargé. Pas d’appel OpenAI en production tant que l’identité de déploiement et le secret ne sont pas configurés.
