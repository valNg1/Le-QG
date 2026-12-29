---
titre: Actualités : retirer la clé de la page grâce à un relais serveur
type: us
---
# US
## LEG-0018 — Servir les actualités par un relais sans exposer la clé
Priorité: haute
En tant que titulaire, je veux que les actualités passent par un serveur, afin que la clé du fournisseur ne soit plus lisible dans la page publique.
Critères d'acceptation:
- La page publique ne contient plus aucune clé NewsData.io et n'appelle plus ce fournisseur directement.
- Les neuf fils existants s'affichent comme avant ; toute autre demande est refusée sans consommer de quota.
- Les réponses sont gardées une heure en cache pour limiter les appels au fournisseur.
- Un titre ou un lien d'article ne peut pas exécuter de code dans l'application.
- L'ancienne clé est révoquée chez le fournisseur.
