# Performance durable — pilote Le Général (v3.3.80)

## Besoin et périmètre
Tester pour de vrai les trois piliers et le pilotage des habitudes issus du
macro-synopsis ADM LON (Everboarding — Performance durable, source atelier de
Sébastien Calloud, préparateur physique ACBB). Pilote personnel dans **Santé →
Performance durable**, indépendant de la future capsule de formation.

- Journal sur la journée choisie : sommeil (durée, ressenti), nutrition (habitude, note facultative), activité physique (minutes et/ou pas).
- Trois habitudes libres, état fait / en partie / pas fait / non renseigné.
- Revue 7/30 jours, nombre de jours renseignés, statistiques descriptives sur valeurs présentes uniquement.
- Les pas disponibles via le compagnon Android Health Connect sont lus dans la collection existante. Pas manuels possibles par jour, priorité explicite (pas de cumul ni écrasement de la source).
- Sommeil : saisie manuelle ; aucune source de sommeil n'est actuellement branchée. Pas de nouvelle permission, API payante, IA, score de santé, recommandation médicale, poids ou comptage calorique.
- Effacement individuel du jour ou de tout le journal et de ses habitudes, sans supprimer les pas synchronisés ou les autres données.

## Architecture / confidentialité
Aucune migration, aucune modification du schéma ou des règles Firestore, aucune
modification d'authentification. Documents distincts dans la collection privée
déjà utilisée pour les tâches personnelles : `users/{uid}/data/performance-day-YYYY-MM-DD`
et `users/{uid}/data/performance-settings`. Les règles versionnées de `data/{docId}`
refusent tout accès à un UID différent, y compris les admins du foyer.
La lecture des pas utilise exclusivement `users/{uid}/healthSteps`, dans la
fenêtre de 30 jours. Les lectures serveur sont ponctuelles (ouverture/actualisation),
pas de polling. Aucune valeur de démonstration ni cache applicatif local.
La fermeture du module ou le changement d'authentification vide son DOM.
Les informations ne sont pas collectées par ADM : seul le besoin produit y est tracé.

## Recette
- Ouvrir Santé → Performance durable avec son compte habituel.
- Saisir une journée, enregistrer, sortir puis rouvrir ; reprendre la date et vérifier.
- Saisir les trois habitudes, les retrouver et renseigner leur réalisation.
- Si Health Connect a des pas : voir la provenance ; saisir puis effacer un nombre
  de pas manuel pour vérifier la priorité et le retour de la valeur synchronisée.
- Sans synchronisation sommeil/pas : vérifier la mention explicite et la saisie manuelle.
- Consulter les périodes 7/30 jours ; aucun jour non renseigné ne devient zéro.
- Tester un second appareil avec le même compte ; vérifier que le journal est retrouvé.
- Avec un autre utilisateur : aucun accès à la première personne.
- Effacer une journée ; vérifier que les pas synchronisés et les autres modules restent.
- Vérifier Santé & Équilibre et le retour au menu Santé.
- Les tests Node couvrent logique, erreurs de sauvegarde et chemin des données.
  Le test de sécurité Firestore doit être exécuté avec l'émulateur ; il ne présume
  pas de la configuration réellement publiée sur Firebase.
