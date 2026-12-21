# Mise en service de l’analyse photo

La page GitHub Pages reste en place. Dans cette branche, la fonctionnalité est désactivée tant que le serveur n’est pas opérationnel.

1. Un administrateur Firebase du Général vérifie l’emplacement Firestore, le forfait Blaze, la version des règles actuellement publiée et les droits de déploiement. Ne pas changer de forfait ou activer une facturation sans l’accord du titulaire.
2. Configurer la clé OpenAI dans Secret Manager via la CLI Firebase : `firebase functions:secrets:set OPENAI_API_KEY --project le-qg-1a6e7`. Entrer la clé dans l’invite interactive, jamais dans le chat, Git, la page ou les logs. Limiter la clé au projet destiné à cette fonctionnalité. Configurer `NUTRITION_FUNCTION_REGION` selon les emplacements du déclencheur et de Firestore, et vérifier le modèle `NUTRITION_OPENAI_MODEL`.
3. Déployer la fonction `estimateNutritionPhoto` avec `--config firebase.nutrition.json` et les règles Firestore après inspection du diff de production. La nouvelle règle ne concerne que `nutritionAnalysisRequests`. Pas de migration des repas, des photos ou des comptes. Aucun déploiement global de Firebase n’est nécessaire.
4. Tester avec une photo générique de test, une session distincte et le consentement lié à ce compte. Vérifier que le repas est réutilisé sans doublon et que deux livraisons du même événement ne font pas deux appels.
5. Pour activer l’interface dans Le Général, passer `data-nutrition-analysis="off"` à `on` et incrémenter les versions de `nutrition-logic.js`, `nutrition-ui.js`, `piliers-ui.js`, `APP_VERSION` et `version.json`. Chaque compte choisit d’activer ou non l’analyse. On ne réanalyse pas les repas existants.
6. Arrêt : remettre le drapeau à `off`. Pour interdire aussi les photos venant d’une page déjà chargée et les demandes en attente, désactiver le traitement côté serveur. Les apports et les photos restent en place.

Tests locaux : `npm test` ; Playwright (`tests/nutrition-home.browser.cjs`) avec JPEG simulé ; émulateur Firestore pour l’isolation des demandes de deux comptes.
