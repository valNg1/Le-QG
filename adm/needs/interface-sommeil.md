---
titre: Modifier l'interface sommeil
type: need
---
# Need
Fiche reconstituée depuis les commits du 20 au 24 décembre 2026 (66ac50b, 31b82c8, 30f0ba2, 2c80167) et leurs documents de conception.

Le titulaire veut retrouver sa nuit dans l'onglet Sommeil sans la saisir à la main : durée, horaires, phases et provenance, avec un import depuis Android ou COROS.

À confirmer par le PO : la formulation d'origine du besoin, et la demande d'interface faite à ChatGPT le 25 décembre 2026, dont le contenu n'apparaît dans aucun commit.

# Spec fonctionnelle
## Lecture de la nuit
L'onglet Sommeil affiche la durée, la provenance, les horaires, les phases disponibles (léger, profond, REM, éveils), l'efficacité estimée et la régularité sur 7 jours. Une phase absente n'est jamais reconstituée.
## Import Android
Santé Connect est prioritaire, l'estimation Google sert de secours. La synchronisation automatique est activée par un consentement explicite et révocable ; le bouton manuel reste disponible.
## Import COROS
Connexion volontaire du titulaire, puis import de la dernière nuit, des phases et des siestes disponibles. Aucune écriture vers COROS.
## Priorité de la saisie manuelle
Une saisie manuelle prévaut sur tout import. Un import supprimé n'est pas recréé automatiquement. Le barème existant ne change pas.

# Spec technique
- Web : piliers-ui.js, piliers-logic.js, coros-logic.js, index.html.
- Android : android-companion (HealthSleepReader, GoogleSleepReceiver, SleepAutoWorker, SleepSync).
- Serveur : api/coros-sleep.js, OAuth PKCE, jetons chiffrés côté serveur et liés au compte Firebase.
- Tests : tests/coros-api.test.js, tests/coros-sleep.test.js, tests/piliers-logic.test.js, tests/nutrition-home.browser.cjs, tests Android du compagnon.
- À confirmer : déploiement de l'API COROS et recette réelle avec un compte COROS.

# US
## LEG-0003 — Lire ma nuit et ses phases dans l'onglet Sommeil
Priorité: haute
En tant que titulaire, je veux lire ma nuit importée avec ses phases et sa provenance. Commit 31b82c8.
Critères d'acceptation:
- durée, horaires et provenance affichés
- phases affichées seulement si la source les fournit
- saisie manuelle signalée comme prioritaire

## LEG-0004 — Synchroniser automatiquement mon sommeil depuis Android
Priorité: haute
En tant que titulaire, je veux activer une fois la synchronisation et la révoquer quand je le souhaite. Commit 30f0ba2.
Critères d'acceptation:
- consentement distinct, lié au compte et révocable
- date du dernier succès confirmé affichée
- import supprimé non recréé automatiquement

## LEG-0005 — Importer mon sommeil depuis COROS
Priorité: moyenne
En tant que titulaire d'une montre COROS, je veux connecter mon compte et importer ma dernière nuit. Commit 2c80167.
Critères d'acceptation:
- connexion et déconnexion par le titulaire
- aucun jeton COROS dans le navigateur
- recette avec un compte COROS réel : à confirmer
