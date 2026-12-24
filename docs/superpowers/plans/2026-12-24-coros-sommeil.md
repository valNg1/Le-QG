# COROS sommeil Implementation Plan
> **For agentic workers:** use superpowers:executing-plans, tests first.
**Goal:** connecter individuellement COROS puis lire le sommeil, y compris les phases.
**Architecture:** endpoint Vercel authentifié Firebase et coffre Redis AES-GCM ; interface web et imports Firestore propriétaires distincts.
**Tech stack:** JS Node, Firebase, Redis REST, OAuth 2 PKCE, MCP JSON-RPC.
**Spec:** docs/superpowers/specs/2026-12-24-coros-sommeil-design.md
- [ ] Tests du parseur Sleep Overview, garde-fous sur valeurs et date, non-erreur si phase absente.
- [ ] Tests API : accès propriétaire, state et jetons, opérations limitées.
- [ ] Intégrer le client et l’onglet sommeil, conserver les imports existants et la saisie manuelle.
- [ ] Tests navigateur et régression ; versionner sur branche et signaler la recette réelle restante.
