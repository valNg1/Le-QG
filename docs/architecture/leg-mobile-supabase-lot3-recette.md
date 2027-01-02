# LEG-0019 / LEG-0020 — Lot 3 : corrections après l'audit #13

Statut : candidat à contre-audit. Aucune fusion, aucune mise en production, aucune donnée réelle, aucun coût. Les constats détaillés de l'audit restent chez le DT ; ce document ne contient que des preuves et des conclusions.

## Ce que le lot change

| Sujet | Changement | Preuve |
|---|---|---|
| Validation sur tous les chemins d'écriture | Une seule fonction de validation (`public.leg_document_payload_error`), appelée par un déclencheur de ligne et doublée d'une contrainte CHECK : taille (256 Kio), profondeur (16 niveaux), structure (objet), noms de champs interdits à tout niveau, tableaux compris | `tests/supabase-uat/validation.test.cjs` : mêmes entrées, mêmes codes d'erreur, par insertion, upsert, mise à jour (Data API), `set` et `merge` (RPC) ; recette HTTP réelle en CI |
| Documents finaux persistés | Les limites s'appliquent au document obtenu après fusion, pas seulement au patch ; fusions répétées bornées ; fonction de fusion exposée bornée elle aussi et calculée en une passe | tests de croissance par fusions, de rollback du lot, comparaison à la fusion de référence sur 300 formes aléatoires |
| Contenu des erreurs | Les messages du déclencheur ne contiennent aucun contenu de document | vérifié avec un marqueur dans chaque cas |
| Parité client | Le magasin local et la couche Supabase refusent les mêmes documents avant envoi ; le serveur reste l'autorité | `document-layer.test.cjs` |
| Sessions | Avant chaque écriture, la couche demande au serveur d'authentification si la session existe encore et appartient au titulaire | `adapter.test.cjs`, recette réelle : changement pendant l'opération, révocation, expiration |
| Concurrence HTTP | Six sessions indépendantes sur deux comptes, ordres inversés, lots en échec mêlés aux lots valides | recette réelle (CI) ; `concurrency.test.cjs` sur serveur PostgreSQL |
| Test navigateur d'inscription libre | Réécrit pour le parcours actuel ; le simulateur applique les règles Firestore `users` et `betaAccess` (clés exactes, `open == true`, horodatage serveur, création unique, aucun accès foyer) ; aucune invitation ni courriel vérifié requis | `tests/beta.browser.cjs` ; une mutation de l'application (champ non autorisé ajouté) fait échouer le test |
| Analyses en CI | Secrets (motifs, lignes ajoutées par la PR, jamais de valeur) et dépendances (bloquant dès « élevée » en production, rapport complet publié) | `.github/workflows/leg-security-scans.yml`, `scripts/secret-scan.cjs`, `tests/secret-scan.test.js` |
| Migration, rapprochement, retour arrière | Migration avant, contrôle préalable en lecture seule, import idempotent et repris, rapprochement par empreinte (écarts par clé, jamais par valeur), retour arrière, ré-application | `tests/supabase-uat/migration.test.cjs`, `supabase/rollback/`, `supabase/reconciliation/` |
| Prévisualisations Vercel | Contrôles du dépôt automatisés ; vérification Vercel décrite et **à faire** | `docs/architecture/leg-preview-isolation.md` |

## Limites et reste à tester

- Isolation Vercel : réglages du tableau de bord non vérifiés (procédure fournie, non exécutée).
- La révocation d'une session n'invalide pas un jeton d'accès déjà émis pour un appel direct à l'API : il reste valable jusqu'à `jwt_expiry` (3600 s en local). La couche vérifie la session avant chaque écriture ; la durée du jeton du projet hébergé est une décision du DT.
- Pas de plafond du nombre de documents par compte (quota) : décision du DT.
- Dépendances de développement de la racine (outil de test des règles Firestore) : vulnérabilités connues, hors production et hors CI ; `functions/` : 9 modérées en production, sous le seuil bloquant.
- Toujours hors périmètre : Pixel et iOS réels, projet hébergé permanent, migration réelle, cockpit relié.
