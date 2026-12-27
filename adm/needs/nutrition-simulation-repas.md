---
titre: Simuler les apports d'un repas avant validation
type: us
---
# US
## LEG-0015 — Simulation nutritionnelle sans impact sur le score
Priorité: normale
En tant qu'utilisateur du Général, je veux simuler les apports d'un repas avant de le valider afin de pouvoir comparer ou ajuster mes choix alimentaires sans modifier mon score ni mon journal.
Critères d'acceptation:
- Un accès « Simuler un repas » dans Nutrition permet d'estimer un repas à partir d'une description, et, si l'analyse photo est autorisée, d'une photo.
- Les apports estimés (calories, protéines, glucides, lipides, fibres lorsque disponibles) sont affichés comme une simulation, avec les portions estimées et des valeurs modifiables ; les apports inconnus restent non renseignés.
- Aucune estimation, modification, annulation ou fermeture de la simulation ne crée de repas dans le journal ni ne change les totaux, le score, l'historique ou les recommandations du jour.
- Un bouton explicite « Valider et enregistrer le repas » enregistre une seule fois les apports retenus dans le repas et la journée choisis, puis actualise les compteurs suivant les règles de scoring existantes.
- L'annulation laisse les données existantes intactes. En cas d'échec d'estimation ou d'enregistrement, aucun doublon ni ajout implicite.
- Les parcours actuels d'enregistrement de repas, d'analyse photo et d'estimation textuelle continuent de fonctionner ; aucune modification du barème.
- Tests de non-régression et tests mobiles : simulation texte/photo, annulation, validation unique, échec et score inchangé avant validation.
