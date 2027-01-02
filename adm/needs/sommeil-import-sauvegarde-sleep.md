---
titre: Import local des sauvegardes Sleep as Android
type: us
---
# US
## LEG-0012 — Importer ma nuit et ses phases depuis Le Général
Priorité: haute
En tant qu’utilisateur, je veux sélectionner depuis Le Général une sauvegarde locale de Sleep as Android actualisée par l'application, afin de consulter la durée et les phases sans ouvrir Sleep chaque matin ni installer une application.
Critères d'acceptation:
- Import ZIP ou CSV dans l'onglet Sommeil, avec aperçu de la nuit de la date choisie et confirmation explicite.
- Lire le format Sleep documenté, les intervalles horodatés seulement lorsqu'identifiables (léger, profond, REM, éveils), afficher les inconnues sans les inventer.
- Traiter le fichier localement dans le navigateur, n'enregistrer que les métriques utiles dans l'espace privé ; aucun commentaire, localisation, audio, autres fichiers ou données personnelles dans Git.
- Conserver les imports et déclarations existants, permettre la suppression de cet import séparément ; le barème reste inchangé et une saisie manuelle reste prioritaire.
- Signaler clairement fichier incomplet, invalide ou non actualisé ; ne jamais imputer une autre nuit à la date courante.
- Tests unitaires et mobiles sur données synthétiques ; accès au dossier de sauvegarde sur Android réel à confirmer.

**Anomalie du 31 décembre 2026 :** message « Le ZIP ne contient pas sleep-export.csv » alors que l’aperçu Android du contenu de l’archive affiche ce nom. Le lecteur local recherche strictement le nom dans le répertoire central ZIP. Examiner les métadonnées de l’archive (noms d’entrées, encodage, séparateurs) sans lire ni publier les données de sommeil. Contournement ponctuel : sélectionner le CSV extrait directement, sans modifier la configuration Sleep. Cause exacte et recette encore à confirmer.

**Réapparition du défaut le 2 janvier 2027 :** l'import signale que le ZIP ne contient pas l'export Sleep malgré la livraison 3.4.40. Le test synthétique de passage du 31 décembre au 1er janvier fonctionne sur le lecteur déployé ; l'archive réelle n'a pas été examinée. L'étape suivante est d'identifier les noms et métadonnées des entrées réellement sélectionnées, sans consulter les données de sommeil ni les publier. Ne pas élargir le lecteur à des CSV arbitraires sans reproduction du défaut.
