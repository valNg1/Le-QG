---
titre: Nutrition — alcool et énergie des boissons
type: us
---
# US
## LEG-0017 — Estimer et comptabiliser l'alcool et les portions liquides
Priorité: haute

En tant qu'utilisateur, je veux que les estimations de boissons tiennent compte de l'alcool et du volume afin que le bilan énergétique soit complet et que l'alcool ne rapporte aucun point.

Anomalie : les estimations de boissons alcoolisées omettent l'alcool dans les apports et les kcal.

Critères d'acceptation:
- Reconnaitre les boissons alcoolisées, estimer leur volume en mL et distinguer l'alcool en g ; distinguer explicitement zéro et inconnu.
- Énergie = protéines × 4 + glucides digestibles (hors fibres) × 4 + lipides × 9 + fibres × 2 + alcool × 7.
- Verre de vin rouge 150 mL à 13 % : environ 0,1 g protéines, 3–4 g glucides, 0 g lipides/fibres, 15,4 g alcool, 120–125 kcal. Vérifier bière, spiritueux, cocktails, boissons sans alcool.
- Même logique pour estimation photo, texte, simulation et journal; valeurs estimées modifiables; simulation sans enregistrement ni score.
- Alcool hors des apports donnant des points. Appliquer la pénalisation des excès caloriques quand un repère est applicable ; vérifier règle existante et ne pas inventer de barème non validé.
- Ne pas réécrire les repas et scores historiques. Aucun changement de production sans GO PROD.

**Recette et précision technique**
- Le moteur antérieur applique un plafond progressif des apports, mais la zone calorique était informative. Proposition soumise à recette : au-delà de la borne haute calorique personnelle, plafond = 25 × borne haute / kcal connues, retenu au minimum du score des apports déjà calculé ; jamais de double pénalité, jamais de bonus. Les apports inconnus ne sont pas inventés ; si les kcal connues dépassent déjà la borne, le dépassement est certain même si le bilan est partiel.
- Pourcentage volumique explicite : alcool = volume mL × titre / 100 × 0,789 g/mL. Pour mélange de boissons ou cocktail, estimer les composants identifiables ; ne pas supposer un alcool sur une image ambiguë.
- Champs facultatifs alcool (g) et volume (mL), aucun nouveau repère par macro ; conservation des valeurs historiques sans migration.
