# Le Général — règles de développement

## Pont GitHub → ADM (obligatoire pour toute IA)

Chaque commit sur `main` se termine par ces lignes, lues automatiquement par l'ADM :

```
ADM: GO DEV LEG-0000
PO: "phrase exacte du PO"
Outil: chatgpt | codex | claude-code | val
```

- Commandes : `NEED adm/needs/<nom>.md`, `GO DEV <clé>`, `GO PROD <clé>`, `VALIDÉ <clé>`, `REFUSÉ <clé> : motif`, `BUG <clé> : description`. Une commande par ligne, plusieurs lignes possibles.
- Nouvelle demande du PO : créer d'abord la fiche depuis `adm/needs/_MODELE.md`, la pousser avec `NEED`, puis récupérer (`git pull`) les clés que le pont écrit dans la fiche. Ne jamais inventer une clé.
- Retouche simple : fiche `type: us`, avec la seule section US.
- Clé inconnue ou ambiguë : demander au PO quelle US est concernée.
- Ne jamais écrire `VALIDÉ` ou `REFUSÉ` sans phrase explicite du PO, recopiée telle quelle dans `PO:`. « Pousse » vaut `GO PROD`, pas `VALIDÉ`.
- `GO PROD` ne marque l'US livrée qu'après preuve du déploiement. « Livré » ne vaut jamais « validé ».
- Aucune modification de production (code, base, fonction) hors Git : toute migration ou fonction appliquée a son fichier, du même nom, dans le dépôt.
- Dépôt public : aucune donnée personnelle, de santé ou secrète dans les fiches et les commits.
