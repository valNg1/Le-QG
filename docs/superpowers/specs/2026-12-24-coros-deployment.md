# Déploiement COROS — après accord PO
- Utiliser `deploy/vercel-api.json` comme `vercel.json` du déploiement API. Garder le projet nutrition API Vercel existant, ajouter `api/coros-sleep.js` + `coros-logic.js`. Ne pas supprimer l'API nutrition ni ses fichiers/dépendances. MaxDuration 60 s chacun.
- Configurer le secret serveur `COROS_SESSION_KEY` (32 octets aléatoires encodés en base64, ne jamais afficher) et `COROS_LIVE_ENABLED=1`. Reprendre les variables Firebase/Redis de l'API existante, jamais exposer les jetons COROS au navigateur.
- Vérifier les endpoints publics sans utilisateur (401, CORS strict), puis la version web GitHub Pages et l'onglet Sommeil.
- Recette réelle : titulaire connecté au Général, Connecter mon compte COROS, autoriser dans COROS, retour sur le Général. Vérifier la dernière nuit, le REM et les autres ratios, puis suppression/déconnexion. Jusqu'à cette recette, aucune affirmation de fonctionnement réel OAuth ou de récupération de données réelles.
- Retour arrière : désactiver COROS_LIVE_ENABLED, conserver les documents utilisateurs et le compagnon Android. Les jetons expirent ; le titulaire peut révoquer dans COROS.
