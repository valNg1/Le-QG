# LEG-0019 — Sprint 2, premier lot Android UAT

PO : « Oui, lance le sprint 2 ». Livraison de développement isolée, pas de publication.

## Preuves
- Branche feature/leg-0019-mobile-sprint2, SHA testé 31a5ce1381fe2eaeb59d23c166e5bcffcc28e526.
- [CI GitHub 53272070602](https://github.com/valNg1/Le-QG/actions/runs/53272070602), deux jobs verts : Android 164974815057 et navigateur 164974815322.
- 219 tests métier existants, quatre tests locaux du magasin/contrôleur et un parcours navigateur mobile réussis en CI. Les sept tests navigateur historiques nutrition/COROS exécutés localement réussissent également.
- Gradle testDebugUnitTest + assembleDebug : BUILD SUCCESSFUL. APK UAT package org.legeneral.mobile.uat, SHA256 1c3978ba5fc8620003e693dce45ce4db1f3232df93bb44bc6365090c23ee5c17. Contrôle du manifeste assemblé : permission READ_SLEEP présente ; pas d'INTERNET, READ_STEPS ni READ_HEALTH_DATA_IN_BACKGROUND.
- Pas de publication dans les stores, pas de release de production, pas de données réelles, pas d'appel aux API production, pas de nouvelle application compagnon.

## Comportement
Cockpit existant intégré par copie des modules CSS/JS à la compilation ; interface personnelle des quatre piliers inchangée dans le principe. En recette locale, comptes clairement fictifs, saisies fictives persistées par compte sur l'appareil. Contrat natif lecture sommeil Santé Connect, vérification permission avant et après lecture, aucune phase inventée. Prévisualisation réelle en mémoire uniquement si consentement. Lecture lors du retour au premier plan pendant l'activation dans la session, pas de travail en arrière-plan encore. Séparation des comptes, prévisualisation non persistante, navigation mobile et état manquant testés.

## Restant
Pas de recette physique Pixel ni iPhone, pas de preuve que Santé Connect reçoit effectivement les phases sur un appareil, pas de connexion du cockpit mobile à une base UAT persistante ni de migration réelle. Sprint 1 prouve déjà Auth/RLS/Data API dans un stack jetable ; adapter les accès documents (notamment lots atomiques/merge et suivi des modifications) au cockpit et tester sur Supabase local réel, puis configurer une recette mobile accessible sans écriture sur les comptes existants. Avant diffusion, réaliser revue indépendante sécurité/architecture, preuve des parcours Android/iOS, adapter services nutrition/COROS et stockages, et obtenir GO PROD explicite. Aucun audit indépendant n'a été exécuté à cette date.
