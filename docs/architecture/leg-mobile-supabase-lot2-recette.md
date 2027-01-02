# LEG-0019 / LEG-0020 — Sprint 2, lot 2 : couche document Supabase

Reprise de l'issue #12. Décision PO citée dans l'issue : « Oui : Claude dev, Codex audit, toi DT ». Exigence bloquante : « aucune régression sécurité ». PR de travail vers `feature/leg-0019-mobile-sprint2` (base `afd1e7a`). Pas de fusion main, pas de GO PROD avant audit Codex, contre-recette DT et décision PO. Aucune mise en production, aucun compte ni donnée réels, aucun coût.

## Livré
- **Migration `20270102120000_leg_document_batch.sql`** : clés triées en collation `C` (les plages de préfixe ne dépendent plus de la locale du serveur) ; `leg_jsonb_merge` (fusion récursive des objets, tableaux et scalaires remplacés, comme Firestore `set` + `merge`, noms de champs dangereux refusés, profondeur bornée) ; `leg_apply_documents(ops)` : 1 à 50 opérations `set` / `merge` / `delete`, 256 Kio par document, 1 Mio par lot, `SECURITY INVOKER`, propriétaire = `auth.uid()` (jamais un paramètre), retour arrière intégral, verrou consultatif par compte (pas d'interblocage), exécution réservée à `authenticated`.
- **`supabase-uat/supabase-db.js`** : couche documentaire de même surface que le magasin local du cockpit (`collection('users').doc(uid).collection('data')`, plages `startAt/endAt`, `batch`, `onSnapshot`, aperçu natif non persistant). Un lot n'est jamais fractionné : envoyé entier ou refusé.
- **`createDocumentBackend`** (`adapter.cjs`) : lectures bornées par propriétaire, pagination par clé, écritures uniquement par l'appel atomique, contrôle de session avant et après chaque requête.
- **`uat-db.js`** : refuse désormais les valeurs non JSON (dates natives, `undefined`, `NaN`) comme le serveur. Parité trouvée et corrigée par le test.
- **Plan de migration et retour arrière** : `leg-supabase-migration-plan.md`.
- **Android** : aucun changement de permissions ni de consentement ; le contrôle du manifeste en CI (READ_SLEEP présent, ni INTERNET, ni READ_STEPS, ni lecture en arrière-plan) reste vert. Le cockpit mobile reste sur le magasin local fictif : le brancher à Supabase demande INTERNET et une CSP `connect-src` explicite, donc une décision de sécurité distincte, prise avec un projet de recette autorisé.

## Preuves (par SHA)
| SHA | Exécution | Résultat |
|---|---|---|
| `beeaccd` | CI « LEG-0019 — Android UAT » (run 53274657166) : `android-build` et `mobile-web` | succès ; Gradle `BUILD SUCCESSFUL` |
| `81bdbcb` | CI « LEG-0020 — Supabase UAT isolée » (run 53274924847), PostgreSQL 16.16 réel | 219 tests racine + 40 tests Supabase, 0 échec, 0 ignoré ; recette réelle GoTrue/PostgREST/Mailpit : 6 étapes PASS, dont « real document layer » (fusion, lot atomique annulé, plages ordonnées, 20 fusions concurrentes, usurpation de propriétaire et RPC anonyme refusés) |
| local | Node 22 | racine 219 ; mobile 4 ; Supabase 40 (35 + 5 de concurrence sur vrai serveur, hors root) ; test navigateur mobile (Chrome) réussi, avant et après ; `npm audit` : 0 vulnérabilité (racine, mobile-app, tests/supabase-uat) |

Contrôle de sensibilité : en retirant le verrou par compte, le test de concurrence échoue (`deadlock detected`) ; remis en place, il passe.
Analyse de secrets (motifs de clés privées, `sk-`, `sb_secret_`, JWT, clés Google) : 0 occurrence dans les fichiers ajoutés ou modifiés par ce lot. Les 3 occurrences du dépôt sont la clé web Firebase publique déjà présente dans `index.html`, `Config.kt` et `FirebaseClient.swift`, qui n'est pas un secret mais un identifiant client (restreindre par application reste une bonne pratique à vérifier côté console). Aucune valeur affichée.

## Contrôle des politiques (test automatique `rpc.test.cjs`)
RLS active sur toutes les tables de `public` et `leg_private` ; aucune fonction `SECURITY DEFINER` ; aucun droit pour `anon` ni `PUBLIC` sur tables et fonctions ; seules `leg_apply_documents` et `leg_jsonb_merge` sont exécutables par `authenticated`. Storage, Realtime et API hébergée : non couverts (voir reste à tester).

## Écarts et points ouverts
1. **Check rouge « Performance durable — tests mobiles » sur la PR.** Le test `tests/beta.browser.cjs` (« invitation commune sur mobile… ») attend l'ancien parcours par invitation, supprimé par la décision PO « Inscription libre » (v3.4.16). Il échoue à l'identique sur la base `afd1e7a` sans mes changements : écart préexistant, non causé par ce lot, non corrigé ici (code web hors périmètre). À réécrire pour l'inscription libre dans un correctif web séparé.
2. Le cockpit mobile n'est pas relié à Supabase (voir Android ci-dessus). La couche est prouvée sur PostgreSQL réel et sur la pile locale GoTrue/PostgREST, pas dans l'application.
3. Les champs « valeur serveur » (`serverTimestamp`, demandes nutrition) n'ont pas d'équivalent dans la couche : à traiter avec la migration des services nutrition/COROS.
4. Les écoutes se rafraîchissent après les écritures locales et sur `refresh()` ; le temps réel entre appareils (Realtime) n'est pas fait.
5. `piliers-ui.js` n'a pas été modifié : aucune modification d'interface ni de score des quatre piliers.

## Reste à tester
Pixel réel avec consentement (Santé Connect écrit-il des phases ?), iPhone réel, Realtime, Storage et photos, services nutrition et COROS (jeton, quotas, origines), projet Supabase hébergé de recette (région, coût, conseillers sécurité/performance), import réel et rapprochement (non autorisés), audit indépendant Codex, contre-recette DT, décision PO.
