---
titre: Harmoniser Le Général sur Supabase
type: need
---
# Need
Décision PO du 2 janvier 2027 : « Ok 
Par contre on avait aussi dit de migrer vers supabase comme toutes les app everboarding »
La cible d'architecture de Le Général comprend l'application mobile unique (LEG-0019) et Supabase pour remplacer Firebase, afin d'aligner le socle technique sur les autres applications Everboarding. La migration est une évolution distincte, pas une condition d'un correctif d'import Sleep.

# Spec fonctionnelle
## Continuité de service
Conserver les comptes, historiques, autorisations, les quatre piliers, la saisie et le calcul des scores actuels. Continuité de connexion et modalités de réauthentification à confirmer après étude de l'authentification existante. Aucune perte de données, aucun partage inter-utilisateurs.

# Spec technique
Inventorier Firebase Auth, Firestore, règles d'accès, stockage, fonctions et dépendances API. Proposer une correspondance vers Supabase Auth, Postgres et stockage privé lorsque nécessaire ; choix du projet, région, coûts et modalités de migration à confirmer. Tester initialement sur données synthétiques ; plan chiffré de migration et de réconciliation, contrôle RLS par propriétaire, validation des API, sauvegarde et retour arrière. Ne pas exposer les clés privilégiées ni les données personnelles ou de santé dans Git. Conserver Firebase en production jusqu'à la recette de migration et le GO PROD explicite. Aucun transfert, suppression ni modification d'une base réelle autorisé par cette seule décision.

# US
## LEG-0020 — Migrer le socle de Le Général de Firebase vers Supabase
Priorité: haute
En tant qu'utilisateur, je veux conserver mon compte, mes données et toutes mes habitudes lors du changement de socle technique, afin que Le Général fonctionne comme les autres applications Everboarding.
Critères d'acceptation:
- Inventaire et plan de migration validés ; données de test isolées pour la recette.
- Comptes et historiques réconciliés sans perte ni doublons ; authentification et récupération de compte vérifiées.
- Politiques d'accès testées en positif et en négatif entre deux comptes distincts.
- Non-régression des quatre piliers, du scoring et des intégrations.
- Plan de retour arrière testé ; bascule uniquement après GO PROD du PO.
