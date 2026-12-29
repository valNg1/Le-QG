---
titre: Clôturer visuellement les jours passés sur le graphique d'évolution
type: us
---
# US
## LEG-0014 — Réserver les hachures aux périodes en cours
Priorité: normale
En tant que titulaire, je veux que les journées passées du graphique d'évolution ne soient plus hachurées, afin de lire leurs points acquis comme une journée terminée.
Critères d'acceptation:
- Les barres des jours passés sont pleines ; la journée en cours peut rester hachurée si ses données sont partielles.
- Les semaines passées ne sont pas hachurées ; la semaine en cours peut rester provisoire.
- Le score, les données manquantes et l'historique restent inchangés ; aucune valeur manquante n'est assimilée à zéro.
- Les détails historiques signalent les données partielles sans présenter une journée passée comme provisoire.

- La règle s’applique aux vues 7 jours, 30 jours et Semaine, tant au total qu’à chaque pilier isolé. Les détails des périodes closes utilisent « données partielles » et non « provisoire ».
