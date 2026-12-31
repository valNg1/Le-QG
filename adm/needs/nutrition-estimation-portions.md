---
titre: Estimer les repas saisis sans photo avec des portions standard
type: us
---
# US
## LEG-0008 — Estimer les portions usuelles à partir d'une description
Priorité: haute
En tant que titulaire, je veux obtenir une estimation des apports d'un repas décrit sans photo, même si je ne connais pas les grammes, afin de renseigner rapidement mon journal.
Critères d'acceptation:
- Un aliment courant avec une quantité exprimée en unités usuelles (nombre, tranche, tasse, portion) ou un repas de composition reconnaissable peut être estimé avec des portions standard explicites, même en français.
- Les quantités sont approximatives et modifiables ; un aliment ou une quantité réellement indéterminable reste à préciser et n'est pas assimilé à zéro.
- Le repas déjà enregistré peut être réestimé sans doublon ni écraser les apports déjà saisis.
- L'attente et le résultat sont visibles près du bouton ; une erreur permet de réessayer sans perdre la saisie.
- Les quotas, le consentement, le barème et la confidentialité restent inchangés.

## Recette complémentaire — portions de plats préparés
- Un plat composé usuel décrit avec des accompagnements dénombrés doit pouvoir être estimé sur la base de portions habituelles, sans imposer les grammes ni une recette exacte. Les hypothèses restent estimatives et modifiables.
- Une relance avec une masse plausible et des apports valides doit être acceptée même si le fournisseur choisit le libellé estimable ; une masse absente ou incohérente ne devient pas une portion confirmée.
- Les repas indéterminables restent à préciser. Les parcours photo, simulation, consentement et quotas sont préservés.

**Anomalie du 31 décembre 2026 :** estimation de repas texte indisponible. Reproduction contrôlée : un fruit et un repas composé fictifs renvoient HTTP 503 ; une boisson alcoolisée renvoie HTTP 200. Journal OpenAI : `invalid_response`, sans erreur 401. Le parseur rejette actuellement un aliment solide si le modèle fournit un degré d’alcool nul et aucun volume ; défaut reproduit par test unitaire. Correction et diagnostic de réponse à vérifier lors de la recette en production. La clé n’est pas à renouveler sur cette seule preuve.
