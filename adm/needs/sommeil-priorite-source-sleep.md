---
titre: Fiabiliser la synchronisation automatique Sleep
type: us
---
# US
## LEG-0011 — Préférer la nuit Sleep détaillée à une estimation concurrente
Priorité: haute
En tant qu’utilisateur, je veux retrouver automatiquement la nuit provenant de Sleep as Android, afin de disposer des phases transmises par Santé Connect.
Critères d'acceptation:
- La synchronisation automatique existante est indépendante des pas et conserve le consentement.
- Préférer les phases effectivement disponibles de Sleep, lorsque les enregistrements se rapportent à la même nuit, plutôt qu’une durée générique plus longue ; exclure les fragments et les siestes.
- Google Sleep reste un secours, sans phases inventées et sans écraser une nuit plus détaillée.
- Afficher la source réellement conservée, sans modifier le score ni les déclarations manuelles.
- Test Kotlin de non-régression et compilation du compagnon ; recette réelle sur Android à confirmer.
