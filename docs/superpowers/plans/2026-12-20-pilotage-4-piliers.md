# Plan V1 · Le Général, quatre piliers

**Objectif :** tester dans Le Général le suivi quotidien et hebdomadaire validé.
**Spécification :** ../specs/2026-12-20-pilotage-4-piliers.md
**Architecture :** calcul pur et testable, données privées Firebase ; lecture des repas et de leur référence via NutritionUI, sans duplication des photos.
**Technologies :** JavaScript sans dépendance d'exécution, Node test, HTML/CSS responsive, Firebase compat.

1. Moteur : écrire les cas d'acceptation avant le calcul des quatre scores et de l'agrégat hebdomadaire ; vérifier les zéros et le non-transfert.
2. Journal : garder l'historique existant lisible, écrire dans un espace privé dédié, conserver la référence de la journée, réconcilier la mise à jour après repas sans relire les images ; vérifier changement de compte, dates locales et sauvegardes réseau.
3. Accueil et navigation : reprendre météo et tâches prioritaires, ajouter cartes et graphique, relier les quatre onglets. Préserver les outils existants dans un accès secondaire.
4. Recette : vérifier saisie et relecture réelle dans une préversion, y compris au moins une photo iPhone, puis soumettre au PO avant toute mise en ligne.
5. Lot séparé : import opt-in Apple Santé / Health Connect avec contrôle des doublons et de la provenance.
