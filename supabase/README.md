# Le Général — Supabase UAT (LEG-0020)

Ce dossier s'applique exclusivement à un environnement de recette isolé. Ne jamais le lier à une base de production, ADM, Esgrima ou Compostelle. Aucun export Firebase ni donnée personnelle n'est inclus.

## Vérification locale sans Docker (réalisée)

Node >=22. Depuis la racine :

```sh
npm ci --prefix tests/supabase-uat --ignore-scripts
npm test --prefix tests/supabase-uat
npm test
```

Les tests RLS utilisent un véritable moteur PostgreSQL compilé en WebAssembly (PGlite) avec un schéma `auth.users` et `auth.uid()` réduit aux seuls besoins du test. Ils exécutent les politiques SQL comme rôles `authenticated` (deux identifiants fictifs) et `anon`. Les tests du client utilisent la bibliothèque officielle Supabase JS avec transport HTTP simulé : aucun service ni compte réel. La vérification PostgreSQL est réelle pour les requêtes locales ; ce n'est pas une preuve d'authentification Supabase hébergée ni de PostgREST/Realtime réel.

## Suite de recette avec Docker (non exécutée sur l'environnement actuel)

CLI Supabase 3.8.0, Docker disponible. Utiliser uniquement le projet local `le-general-uat` :

```sh
supabase --version
supabase start --help
supabase start
supabase status
```

Vérifier que l'URL de l'API est localhost ; ne mettre aucun secret ni jeton dans le dépôt. Appliquer la migration uniquement au local (CLI v3 par défaut) ; comptes fictifs, validation/recouvrement de compte via le serveur de courrier local, vérification des politiques Data API et séparation A/B. Realtime et stockage photo feront l'objet d'une recette séparée. Ne jamais envoyer de courriels à de vraies adresses via cette UAT.

Un projet Supabase hébergé dédié n'est pas créé dans ce sprint sans approbation de l'organisation et des éventuels coûts. Aucun `supabase link`, push distant, ni import de données réelles n'a été exécuté. Si la recette hébergée est autorisée, vérifier d'abord le projet distinct, sa région, le coût et sa configuration ; appliquer exactement le SQL versionné, tester deux comptes de recette, exécuter les conseillers de sécurité/performance, puis documenter les preuves.

## Lot 2 — couche document (merge, lots atomiques)

- `migrations/20270102120000_leg_document_batch.sql` : tri des clés en collation `C`, `leg_jsonb_merge` (sémantique Firestore `set` + `merge`), `leg_apply_documents(ops)` (lot de 1 à 50 opérations, `SECURITY INVOKER`, propriétaire = `auth.uid()`, retour arrière intégral, exécution réservée à `authenticated`).
- `supabase-uat/supabase-db.js` : couche documentaire de même forme que le magasin local de recette du cockpit ; `createDocumentBackend` (dans `adapter.cjs`) l'alimente avec supabase-js.
- Tests : `rpc.test.cjs`, `document-layer.test.cjs`, `concurrency.test.cjs` (serveur PostgreSQL réel : `PG_BIN=/usr/lib/postgresql/16/bin LEG_REQUIRE_PG=1 npm test --prefix tests/supabase-uat`, utilisateur non root), extension de `real-stack.cjs`.
- Plan de migration et retour arrière : `docs/architecture/leg-supabase-migration-plan.md`.

## Schéma

- `public.leg_profiles`: données minimales, propriétaire unique, aucune attribution de rôle côté client.
- `public.leg_documents`: document JSONB conservant les clés fonctionnelles et contenu existants, par propriétaire et clé uniques ; RLS et autorisations explicites de chaque opération ; dates serveur immuables et aucun déplacement de document.
- `leg_private.legacy_identity_map`: correspondance Firebase UID → UUID Supabase côté serveur, inaccessible aux rôles client. Non alimentée en réel. Les comptes ne sont jamais liés par une adresse e-mail seule.
- `supabase-uat/adapter.cjs`: contrat d'accès non intégré à l'interface actuelle. Contrôle de session avant/après requête, erreurs propagées, absence de document renvoyée comme `null`. Les mécanismes de photos, workers, consentement et migration devront être adaptés et testés avant toute mise en service.

## Lot 3 : validation, contrôle préalable et retour arrière

- `migrations/20270103090000_leg_document_validation.sql` : limites sur tous les chemins d'écriture (taille, profondeur, structure, noms interdits).
- `reconciliation/document-limits-precheck.sql` : à exécuter **avant** la migration ; liste par clé (jamais le contenu) les documents que les limites refuseraient. Résultat attendu : aucune ligne.
- `rollback/20270103090000_leg_document_validation.down.sql` : retour arrière (non appliqué par le runner) ; ne lit, ne réécrit et ne supprime aucune ligne.
