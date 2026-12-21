# Nutrition : estimer après l’enregistrement d’une photo

Enregistrer immédiatement le repas et sa photo, puis remplir automatiquement les apports manquants si l’utilisateur a activé l’analyse. Pas de deuxième validation, pas de doublon, résultat modifiable et affiché comme estimation. Absence, incertitude ou erreur : garder le repas et la photo, ne pas inventer de zéro. Ne pas analyser le journal rétroactivement.

Choix : une fonction liée au stockage Firebase existant plutôt qu’une clé dans la page, une analyse dans le navigateur ou un nouvel hébergement du site. Le traitement continue après fermeture de la page. OpenAI reçoit seulement un JPEG réencodé de la photo autorisée, sans compte, note, historique ni stocker de réponse côté API. Le service peut appliquer sa propre politique de rétention. Pas d’appel si le consentement est absent ou révoqué.

Une demande est liée à une version de photo (identifiant aléatoire) et au compte. Préserver les valeurs manuelles, ne jamais remettre un repas ou une photo effacés, et rejeter un résultat reçu après une modification concurrente du repas. Encadrer les coûts en limitant les analyses à six par jour par compte et trente au total par jour en UTC. Sans déploiement effectif du serveur, ne pas activer l’interface en production.
