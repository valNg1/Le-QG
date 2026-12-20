# Sommeil : Santé Connect (version approuvée)

Étendre le compagnon Android existant plutôt que demander un compte Google ou un accès cloud. « Synchroniser ma nuit » ouvre l’autorisation Android si nécessaire ; pas de lecture en arrière-plan. Envoyer seulement les minutes, la date du réveil et le repère déjà configuré dans Le Général pour stabiliser le calcul historique. Pas d’heures, de phases ou d’identifiants de la montre dans Firestore. Le dernier enregistrement de nuit terminé prévaut sur les siestes de la journée ; une nuit absente ne génère pas de zéro.

Le serveur conserve l’import dans un document séparé par date et par compte, dans l’espace privé existant. Les saisies manuelles de nuit et de sieste restent prioritaires et inchangées. Le site affiche la durée et sa provenance dans Sommeil ; le score utilise la même règle que pour une nuit saisie à la main. Le titulaire peut supprimer l’import. Un refus Android ou une source vide ne touche à aucune donnée.

Alternatives écartées : accès Google cloud (source déjà confirmée dans Santé Connect) et lecture en arrière-plan (inutile pour la première version).
