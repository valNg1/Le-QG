# LEG — Repas et apports du jour · 3.3.81
Source ADM : atelier longévité de Sébastien Calloud, préparateur physique ACBB
(resource 59396803-f2c2-476d-a021-fd2c78e08f6a), synthèse éditoriale à relire.
## Fonctionnel
- Repères de l’atelier pour le public sportif, contextualisés par la référence publique Anses.
- Journal par date : repas/boisson, nom, photo facultative, protéines/glucides/lipides/fibres/eau consommées, provenance des chiffres et note.
- Total par nutriment : données absentes distinctes de zéro, nombre de repas renseignés et estimations signalées. Aucune cible imposée, aucun calcul calorique.
- Ajout/modification/suppression et consultation par jour ; les compteurs évoluent après la confirmation serveur.
- Prise de photo caméra ou galerie, pas d’analyse automatique. JPEG réencodé côté navigateur, 768 px maximum, 350 000 caractères maximum.
## Technique
Pas de nouvel abonnement, stockage dans la collection Firebase personnelle existante users/{uid}/data.
Metadata performance-meal-YYYY-MM-DD-UUID ; image performance-photo-YYYY-MM-DD-UUID. Les photos ne sont pas lues dans les listes ; lecture explicite.
Batch atomique repas + photo. Suppression du jour et effacement global couvrent aussi les photos, sans toucher les pas, les tâches ou d’autres utilisateurs. Aucune modification des règles ni de l’authentification.
## Recette
1. Ouvrir Santé > Performance durable > Nutrition ; développer les repères.
2. Ajouter un déjeuner avec protéines 25 g, fibres 8 g, eau 300 mL et prendre une photo. Après sauvegarde constater les totaux.
3. Ajouter une collation avec protéines 10 g et fibres non renseignées : protéines 35 g, fibres 8 g et 1/2 déclarés.
4. Actualiser ; afficher la photo à la demande ; modifier puis supprimer la collation ; tester autre date et reconnexion.
5. Contrôler que les photos sont supprimées avec le repas ou la journée, et que sommeil, activité, pas et compte d’un autre utilisateur restent intacts.
