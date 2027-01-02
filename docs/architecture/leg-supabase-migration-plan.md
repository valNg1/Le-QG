# LEG-0020 — Plan de migration Firebase → Supabase et retour arrière

Statut : plan de développement, **aucune exécution réelle**. Aucune donnée de production, aucun compte réel, aucun export Firebase n'est nécessaire ni autorisé par ce document. Firebase reste la production jusqu'à un GO PROD explicite du PO, après audit Codex et contre-recette DT.

## 1. Ce qui est déjà prouvé (données synthétiques uniquement)

| Sujet | Preuve |
|---|---|
| Isolation par compte, RLS refus par défaut | `tests/supabase-uat/rls.test.cjs`, `rpc.test.cjs` (audit des politiques), recette réelle GoTrue/PostgREST en CI |
| Sémantique `set` / `merge` / `delete`, lot atomique (1 à 50 opérations, retour arrière intégral) | `rpc.test.cjs`, `document-layer.test.cjs`, PostgreSQL réel |
| Concurrence (fusions parallèles, ordres inversés, comptes simultanés) | `concurrency.test.cjs` sur un vrai serveur PostgreSQL multi-connexions |
| Parité avec le magasin local de recette du cockpit | `document-layer.test.cjs` : mêmes scénarios sur `uat-db.js` et sur la couche Supabase |

## 2. Correspondance des données

| Firestore | Supabase | Règle de conversion |
|---|---|---|
| `users/{uid}/data/{docId}` | `public.leg_documents(owner_id, document_key, payload)` | 1 document = 1 ligne ; `docId` = `document_key` (même motif `^[A-Za-z0-9._:-]{1,255}$`) ; contenu JSON conservé tel quel |
| Profil `users/{uid}` (nom, avatar, onboarding) | `public.leg_profiles` | champs minimaux ; aucun rôle ni drapeau d'administration importé |
| `users/{uid}/betaAccess`, `healthSteps`, `healthMeta` | à inventorier avant import | l'accès « solo » devient la simple existence du compte ; pas d'import des jetons |
| `Timestamp` Firestore (ex. `createdAt` d'une demande nutrition) | chaîne ISO-8601 UTC dans le JSON | conversion explicite et listée par clé ; valeur serveur remplacée par l'heure de l'import si absente |
| Groupes, `memberships`, événements, mur, dîner (héritage) | archive privée par propriétaire ou non migré | décision PO ; le foyer n'est pas réactivé et aucun accès administrateur aux données de santé n'est créé |
| Photos de repas | bucket privé, chemin `owner_id/…` | recette Storage séparée, aucun lien public, consentement conservé |

Les valeurs non représentables en JSON (`undefined`, dates natives, `NaN`) sont refusées par le client **et** par le serveur ; le magasin local de recette applique désormais la même règle.

## 3. Identité et authentification

- Table serveur `leg_private.legacy_identity_map(firebase_uid → owner_id)`, inaccessible aux rôles client, unicité dans les deux sens.
- Aucun rapprochement par adresse e-mail seule : le lien se fait par une preuve de contrôle du compte (connexion Firebase réussie puis création Supabase dans la même session, ou lien de réinitialisation envoyé à l'adresse).
- Les mots de passe ne sont pas promis compatibles : réauthentification ou réinitialisation à prévoir, à confirmer par test avant toute communication aux utilisateurs.
- Identités : pas de migration par lot des mots de passe hachés avant étude du schéma de hachage Firebase et accord du PO.

## 4. Étapes d'exécution (chaque étape a un critère de sortie)

1. **Inventaire** (lecture seule, côté serveur autorisé) : comptage par propriétaire et par préfixe de clé (`piliers-v1-`, `piliers-hc-`, `coros-`, etc.), tailles, types de valeurs. Sortie : rapport sans contenu.
2. **Répétition à blanc (dry-run) sur données synthétiques** : générateur de jeux fictifs aux formes réelles (y compris jours sans sommeil, phases absentes, `Timestamp` converti) ; import vers un Supabase local jetable ; rapprochement complet.
3. **Import idempotent** : upsert par `(owner_id, document_key)`, reprise possible après interruption, journal d'exécution sans contenu (compte de documents par type, empreintes).
4. **Rapprochement** : par compte et par préfixe, nombre de documents, empreinte SHA-256 du JSON canonique (clés triées) comparée des deux côtés ; écarts listés par clé, jamais par valeur ; refus si un écart subsiste.
5. **Recette intégrée** : non-régression des quatre piliers et des scores (calculs sur les deux bases et comparaison), sommeil avec phases inconnues ≠ 0, nutrition photo/texte/simulation, historique.
6. **Bascule** : uniquement après GO PROD. Gel des écritures (fenêtre courte, message utilisateur), import final, rapprochement, changement de configuration, surveillance.

## 4 bis. Ce qui reste hors de ce lot

Connexion du cockpit mobile à un projet Supabase hébergé (le quota gratuit empêche un projet UAT permanent ; aucun coût engagé), Realtime, Storage, jetons serveur nutrition/COROS, import réel.

## 5. Retour arrière

- **Avant la bascule** : rien à défaire. Firebase reste la seule source de production et n'est jamais modifié par l'import.
- **Pendant la fenêtre de bascule** : si un rapprochement échoue, on ne bascule pas ; le web continue sur Firebase, les données Supabase importées sont jetables (suppression complète du schéma de recette).
- **Après la bascule** : la version web et mobile précédente (adaptateur Firebase) reste déployable ; Firebase n'est ni supprimé ni fermé tant que la reprise n'a pas été testée. Un export inverse (Supabase → Firebase) des documents modifiés depuis la bascule, rapproché de la même manière, est préparé et répété **sur données synthétiques** avant le GO PROD. Sans export inverse validé, pas de bascule.
- **Sauvegardes** : copie chiffrée de l'export Firestore et du dump Supabase avant l'import final ; clés de chiffrement hors dépôt.

## 6. Sécurité et gouvernance

- Aucune clé `service_role`, aucun secret ni donnée réelle dans le client, le dépôt ou les journaux ; l'import réel utilisera un secret serveur hors dépôt, créé pour l'occasion et révoqué ensuite.
- Fonctions SQL en `SECURITY INVOKER`, `auth.uid()` comme seul propriétaire, exécution limitée à `authenticated`, listes d'opérations bornées (50 opérations, 256 Kio par document, 1 Mio par lot).
- Chaque migration ou fonction appliquée a son fichier versionné dans `supabase/migrations/` ; aucune modification hors Git.
- Production inchangée : aucun déploiement, aucun DNS, aucun coût, aucune publication de store.

## 7. Répétition du lot 3 (données synthétiques)

`tests/supabase-uat/migration.test.cjs` répète les étapes 3 et 4 et le retour arrière : import interrompu puis repris puis rejoué, rapprochement par compte et par préfixe (`supabase-uat/reconcile.cjs`), refus de toute différence, contrôle préalable, migration avant, retour arrière, nouvelle application, annulation de l'import. Aucune valeur de document dans les journaux ni dans les rapports d'écarts.
