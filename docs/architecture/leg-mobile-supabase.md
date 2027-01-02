# Le Général — lancement du projet mobile et migration Supabase

Date : 2 janvier 2027. Décision PO : « On lance le projet alors ».
Références : LEG-0019 (application unique sans compagnon), LEG-0020 (migration Firebase vers Supabase). LEG-0012 reste un correctif transitoire indépendant.

## Objectif et limites

Une application Le Général installable sur Android et iOS, avec les quatre piliers, la même interface et le même compte que le web. Dans l'onglet Sommeil : autorisation de lecture une seule fois, import au démarrage/reprise et en arrière-plan lorsque le système et la source le permettent. L'absence de source ou de phases ne devient jamais une donnée estimée artificiellement ni un score nul. Pas de compagnon ni de transfert manuel quotidien obligatoire. Les équipements/services de mesure déjà utilisés peuvent rester des sources facultatives. La mesure autonome des phases à partir du téléphone n'est pas démontrée et ne fait pas partie de ce lancement.

La production actuelle reste en service : aucune migration réelle, modification de DNS, dépense, publication de store ou écriture de données de santé dans Git. Une recette isolée sur données synthétiques, puis tests consentis sur appareils réels sont obligatoires. La dette de performance reste une idée non autorisée au développement.

## Choix d'architecture recommandé

1. **Hybride avec Capacitor** : embarquer le bundle web existant dans une coque mobile, en exposant des connecteurs natifs limités pour Santé Connect et HealthKit. Recommandé : conserve l'interface, le moteur de calcul et les tests. Pas de WebView chargeant du code distant arbitraire, pas de réutilisation de la coque compagnon comme application autonome.
2. Réécriture native Kotlin/Swift : plus de duplication de l'UX et du scoring, risque de régressions et coût de maintenance. Écartée pour le MVP.
3. PWA seule + services distants : utile pour COROS et autres API accessibles avec consentement mais insuffisant pour accéder aux bases santé locales et sans couverture universelle. À conserver en complément, pas comme seul mode grand public.

Plateforme cible : **Supabase Auth + Postgres + stockage privé**, backend de Le Général distinct des autres applications pour isoler les données et les droits. Le choix du projet, de la région, du plan et d'éventuels coûts n'est pas encore décidé. Le web publique reste disponible ; un bundle mobile versionné réutilise le même code métier. Les fonctionnalités serveur nutrition/COROS existantes restent opérationnelles jusqu'à leur migration sécurisée, sans obligation de changer d'hébergeur simultanément.

```
Web Le Général ───────────────┐
Android/iOS Le Général ───────┼── adaptateurs compte/données ── Supabase Auth/Postgres
   ├ Santé Connect (Android)  │                              ├ espace privé de chaque compte
   └ HealthKit (iOS) ─────────┘                              └ consentements/stockage privé
       APIs serveur COROS et nutrition : identité vérifiée, quotas et secrets serveur
```

## Inventaire vérifié sur le dépôt

Base d'étude main 5bcf2f3, web 3.4.40, 219 tests unitaires verts au démarrage. Aucun contenu utilisateur récupéré. Les modules métier JS sont séparés du DOM et testables ; index.html (5 804 lignes) regroupe l'interface et de nombreux appels Firebase. Service worker actuel sans cache. Ce n'est pas un simple changement de URL de base.

| Composant | Existant | Cible / chantier |
|---|---|---|
| Interface | index.html, piliers-ui.js, nutrition-ui.js, performance-ui.js, todo-ui.js, styles et PWA | bundle web isolé des modules hérités ; identité visuelle et parcours préservés |
| Auth | Firebase email/mot de passe, inscription, reset, vérification, écoute de session (index.html/auth-logic.js) | interface Auth abstraite, Supabase Auth, liaison de comptes par identifiant stable vérifié |
| Persistance | users/{uid}/data documents personnels, betaAccess, healthSteps/healthMeta, demandes nutrition | tables privées et clés uniques par propriétaire/source/date/id, adaptation des stores et écoute des modifications |
| Sommeil | HealthSleepReader, SleepAutoWorker, AutoSleepPolicy (Kotlin) ; HealthSleepReader et NightNormalizer (Swift) ; sleep-dashboard.js | reprendre les normaliseurs et lecteurs, les intégrer comme plugins dans Le Général ; garder les phases manquantes inconnues et la provenance |
| Nutrition | api/nutrition-analyze.js, functions/index.js, nutrition-worker.js, openai-photo.js ; consentement, révisions et quotas | maintenir mêmes garde-fous transactionnels, adapter vérification de jeton/consultation des consentements et identifiant quota ; secrets uniquement serveur |
| COROS | api/coros-sleep.js, OAuth/PKCE, origine web et vérification Firebase | adapter authentification, origines exactes du web et app, liens callback sécurisés, révocation ; ne pas relier les comptes par courriel seul |
| Héritage | règles Firestore groupes/memberships, events, mur, dîner ; anciennes vues | inventorier et préserver en archive privée, ne pas réactiver le foyer ni permettre accès admin à la santé |
| Photos | documents privés associés à repas/révisions | inventaire de tailles/formats/consentements ; bucket privé si nécessaire, aucun lien public |

## Plan de réalisation (jalons avec critères de sortie)

**Sprint 0 — cadrage (ce document)** : cartographie des dépendances, choix hybride, deux US ADM, baseline des tests. Aucune base réelle touchée.

**Sprint 1 — socle de recette isolé (LEG-0020)** : contrat d'auth et de persistance, schéma SQL versionné, RLS en refus par défaut ; au moins deux comptes synthétiques A/B. Vérifier création, session, reset, lecture/écriture personnelle, interdiction croisée de lecture/écriture/suppression, révocation, conservation des identifiants. Adaptateur des stores documentaires vers Postgres (compatibilité JSONB temporaire pour les champs évolutifs, sans perte) puis modèles relationnels où utiles. Préserver les données historiques et scores. Aucun compte réel importé.

**Sprint 2 — app mobile unique (LEG-0019)** : package web local, vérification du démarrage, quatre piliers, authentification, navigation et persistance sur Android de recette. Extraire les lecteurs natifs existants en interface HealthSource ; permissions lecture sommeil seulement, état permission refusée/révoquée, gestion d'erreur, absence de données, priorité des sources et déduplication. Premier test E2E Android sur données synthétiques puis Pixel réel avec consentement. Le risque principal est que Santé Connect ne contienne pas de session écrite par une source : aucun code ne peut récupérer une phase absente. Prévoir connexion directe à une source autorisée à évaluer, sans inventer de phases. Appliquer le même contrat à iOS avec HealthKit, vérifier un iPhone réel et signature avant distribution. Ne pas présenter la compilation comme preuve de données réelles.

**Sprint 3 — préparation migration (LEG-0020)** : cartographie exhaustive des documents legacy et actifs, plan de liaison Firebase UID → Supabase UUID dans une table privée strictement unique. Définir maintien de session ou réauthentification sûre selon possibilités vérifiées ; l'adresse de compte n'est pas une preuve d'identité suffisante. Prévoir sauvegarde chiffrée, dry-run, comparaison comptes et volumes par type, contrôle dates/ID/score/provenance/photos, doublons, reprises idempotentes. Exécuter uniquement sur données synthétiques puis copie réelle autorisée et isolée. Aucun export réel avant approbation du périmètre et des accès.

**Sprint 4 — recette intégrée** : non-régression des 4 piliers, import Sleep, COROS, reconnaissance nutrition photo/texte, simulation sans impact, alcool et excès, tâches, historique, séparation comptes, vitesse mobile. Tests d'échec réseau, réplication, seuils date et fuseau, absence de source. RLS/Storage/Realtime et API vérifiés en positif/négatif, tests mobiles Android/iOS, audit de sécurité indépendant et recette PO.

**Sprint 5 — bascule et diffusion** : après GO PROD explicite, fenêtre choisie avec arrêt temporaire des écritures ou mécanisme de rattrapage validé ; dernière sauvegarde, import final idempotent et rapprochement, bascule contrôlée, vérifications et surveillance. Réversibilité prouvée avant bascule : pas de suppression de Firebase tant que reprise et réconciliation post-bascule ne sont pas validées. Stores soumis uniquement après validation PO, politique confidentialité, autorisations, signature et coûts confirmés ; pas de diffusion automatique.

## Risques à traiter en premier

- Données de santé accessibles uniquement par leur propriétaire ; pas d'admin/foyer. RLS par propriétaire sur toutes les tables exposées, vérification de réaffectation interdite, pas de clé service/secret en frontend, storage non public. Logs dépersonnalisés, aucune donnée réelle dans les fixtures.
- Auth et identité : les mots de passe Firebase utilisent un schéma de hachage susceptible de nécessiter une transition ou réauthentification ; ne pas promettre la compatibilité des mots de passe avant preuve. L'identité stable de chaque utilisateur pilote la migration.
- Ne pas coupler la bascule de base à la première compilation mobile. Le web reste fonctionnel pendant le projet.
- Santé Connect/HealthKit dépend de la présence et qualité des données sources. Une seule interface n'implique pas que toutes les données santé soient mesurées directement par le téléphone.
- Mise à jour native et droits stores : évaluer signature, consentements santé et exigences de distribution, sans dépense ni souscription non approuvée.

## Sources techniques

- [Capacitor : intégration d'une application web et plugins natifs](https://capacitorjs.com/docs/getting-started)
- [Android : expériences sommeil et permissions Health Connect](https://developer.android.com/health-and-fitness/health-connect/experiences/sleep)
- [Apple : autoriser HealthKit](https://developer.apple.com/documentation/HealthKit/authorizing-access-to-health-data)
- [Supabase : migration Auth Firebase](https://supabase.com/kb/guides/migrate-from-firebase-auth) et [migration Firestore](https://supabase.com/kb/guides/migrate-from-firestore-data).
- [Supabase : Auth Firebase en coexistence transitoire](https://supabase.com/docs/guides/auth/third-party/firebase-auth) ; n'est pas l'architecture finale et doit faire l'objet d'une étude de sécurité.
