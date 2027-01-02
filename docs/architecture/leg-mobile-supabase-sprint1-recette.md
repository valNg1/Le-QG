# LEG-0020 — preuve de recette Sprint 1 (2 janvier 2027)

## Périmètre et budget
Le PO a autorisé uniquement une recette gratuite dans l'organisation existante. Supabase a annoncé 0 de coût mensuel supplémentaire, mais la création d'un troisième projet actif gratuit a été refusée (limite 2). Aucun projet hébergé n'a été créé, suspendu, supprimé ou modifié. Le socle est validé techniquement par une recette éphémère locale dans un runner standard GitHub Actions pour dépôt public, sans stockage d'artefacts ni projet payant. Le runtime local sans Docker n'a pas démarré dans le sandbox (écriture de répertoire hors périmètre refusée) ; aucune escalade n'a été demandée.

## Preuves vérifiées
- Branche `feature/leg-0020-supabase-sprint1`; SHA testé `51aacc9adbd76c368176ffe86a8a0535eb9f2fbd`.
- [Exécution GitHub Actions 53270578993](https://github.com/valNg1/Le-QG/actions/runs/53270578993), succès, job 164970021269, 2 janvier 2027 à 08:13 UTC.
- CLI Supabase 3.8.0, vrai stack local éphémère Docker ; migration du schéma appliquée à une base vierge.
- 219 tests de référence + 9 tests locaux automatisés réussis. En complément, cinq contrôles E2E réels réussis : 
  1. Inscription de deux comptes synthétiques, confirmation e-mail capturée par Mailpit, connexion.
  2. Persistance par Data API, deux comptes indépendants, déconnexion/reconnexion.
  3. RLS côté serveur : lecture/insertion/modification/suppression de l'autre compte et changement de propriétaire refusés ; accès anonyme impossible.
  4. Isolation des profils et suppression de document par son seul propriétaire.
  5. Récupération du mot de passe via Mailpit ; ancien mot de passe refusé, nouveau accepté.
- Job de fermeture/suppression du stack jetable réussi. Aucune donnée ni adresse réelle utilisée, aucun secret de production, aucun e-mail externe, aucune modification de la production Firebase ou d'ADM.

## Limites / suite
Sprint 1 socle, sécurité et authentification vérifiés sur environnement réel mais jetable ; pas d'URL de recette hébergée pérenne, pas d'application mobile intégrée, pas de migration des utilisateurs historiques ni de photos, pas de test Realtime ni de stockage photo. Le moteur actuel reste intact en production. La recette intégrée Sprint 2 sur appareil réel requerra un environnement de recette persistant ou un serveur local/test accessible au terminal. Choix de l'hébergement à confirmer sans frais non approuvés. GO PROD et validation PO séparés.

## Décision proposée
Poursuivre le développement de LEG-0019 sur la branche de recette avec les contrats Supabase prouvés, sans toucher au site ou aux autres projets Supabase. L'impossibilité de créer un troisième projet gratuit ne bloque pas la réalisation locale ni la CI ; elle bloque une recette hébergée persistante jusqu'à un arbitrage ultérieur.
