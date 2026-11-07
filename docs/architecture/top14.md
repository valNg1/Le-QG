# Module Top 14

- Page : `rugby2026.html` (résumé dans `index.html`, module `rugby_mod`).
- Données : `data/top14.json` (classement, résultats de la dernière journée, prochaines rencontres avec horaires en heure de Paris, source, date de mise à jour).
- Logique pure testée : `top14-logic.js` / `tests/top14-logic.test.js`.

## Garanties
- La page ne rend rien qui ne passe pas `validateData` : 14 clubs, points = 4×V + 2×N + bonus, matchs joués = V+N+D, somme des différences nulle, victoires = défaites, classement trié, clubs connus, dates valides.
- Données absentes ou invalides : état « Données sportives indisponibles », aucun chiffre affiché.
- Fraîcheur calculée à l'ouverture et chaque minute : « Journée en cours » dès le premier coup d'envoi, « Mise à jour en attente » quand tous les matchs de la journée à venir sont terminés, ou plus de 21 jours sans mise à jour.

## Rafraîchissement
Le fichier est mis à jour par commit (demande « Mise à jour top 14 »). La page relit le fichier toutes les 10 minutes. Aucune récupération automatique depuis un site tiers : aucune source officielle exploitable n'a pu être validée depuis l'environnement de développement (pas d'API publique documentée sur top14.lnr.fr). Une récupération planifiée (GitHub Actions) pourra être ajoutée une fois une source stable vérifiée ; elle devra écrire le même format et passer la même validation.
