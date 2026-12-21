# Recette PO — Performance durable 3.4.1

La branche garde les deux commits du DT et la branche d’analyse photo. Aucune fusion vers main, aucun déploiement Firebase, aucun accès aux données réelles dans la recette. Le compagnon Android et la synchronisation Santé Connect ne sont pas modifiés.

## Corrections pendant la reprise
- Sur écran court, l’action du jour reste au-dessus de la barre fixe. Jauge et quatre bulles restent dans une seule composition, raccourcis illustrés et animations coupées si le mouvement réduit est demandé.
- Une routine de mobilité sauvegardée apparaît comme telle même si une séance prévue doit encore être renseignée. Les états partiels sont explicités aussi dans Sommeil, Nutrition et Mental. Les 13 points gagnés dès la routine sont affichés comme provisoires dans Mobilité si une séance est prévue et non renseignée. Le barème final, le score global et le stockage ne changent pas.
- Les scripts Nutrition de la branche intégrée ont leur propre version de cache. L’analyse automatique reste désactivée sur le site réel, en attente d’accès Firebase et du secret OpenAI. Elle est simulée dans la recette.

## Vérification
- 117 tests Node et parcours Playwright : quatre bulles, visibilité de l’action, mouvement réduit, historique 7/30 jours/semaine, capture de photo et estimation simulée, import Santé Connect simulé, saisie puis relecture après actualisation des quatre piliers.
- Formats mobiles vérifiés : 320×640, 360×640, 390×664, 412×780 et 430×844.
- Émulateur Firestore : 31/32. Le seul échec (liste des demandes d’adhésion d’un foyer pour son admin) est reproduit sur main avant intégration. Les tests d’isolation des photos et du sommeil passent. Aucune règle Firestore n’a été publiée.
- Santé Connect réel sur Android à valider côté PO ; la recette utilise une nuit fictive.
