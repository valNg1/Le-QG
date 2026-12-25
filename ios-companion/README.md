# Le Général · Sommeil iPhone

Compagnon SwiftUI iOS 16+ qui lit uniquement les échantillons de sommeil Apple Santé (HealthKit, lecture seule) et synchronise la nuit terminée vers le compte Firebase personnel du titulaire. Ce lot ne change pas le scoring web ni les autres sources. L’application Web seule ne peut pas accéder à HealthKit.

## Vérification et déploiement

`swift test --package-path ios-companion` vérifie la normalisation à partir de données fictives. Le workflow Apple sleep companion checks compile l’application pour simulateur **sans signature**. Le simulateur n'établit ni la disponibilité de Santé sur un véritable iPhone, ni l'autorisation, ni la livraison en arrière-plan.

Pour un test appareil :

1. Ouvrir `ios-companion/LeGeneralSleep.xcodeproj` dans Xcode, sélectionner une équipe Apple Developer et enregistrer un identifiant d'application éligible. Activer HealthKit et Background Delivery dans Signing & Capabilities; les entitlements sont déjà déclarés.
2. Connecter un iPhone de test (iOS 16+) et compiler/signer avec Xcode. Pour une diffusion TestFlight, renseigner l'identité de distribution, la politique de confidentialité et les exigences App Store; aucune publication TestFlight ou App Store n'a été effectuée dans ce lot.
3. Sur l'iPhone, entrer le propre compte Le Général existant, accepter explicitement l'envoi de la dernière nuit et autoriser uniquement « Sommeil » en lecture dans Santé. Contrôler le réveil, la date et les phases sur [Le Général](https://legeneral.org).
4. Activer séparément l'envoi automatique. Vérifier une vraie nouvelle nuit en laissant l'application en arrière-plan. iOS décide quand réveiller l’application; aucune synchronisation à heure fixe n'est promise. Les données Santé peuvent être inaccessibles si l'appareil est verrouillé; l'ouverture du compagnon retente l'import. Un refus de lecture peut prendre la forme d’un résultat vide.
5. Contrôler qu'un compte différent ne reçoit jamais ces données, qu'une nuit supprimée n'est pas recréée par le mode automatique, et qu'une révocation des permissions empêche les nouveaux imports. Ne pas utiliser de données réelles pour les tests CI.

## Contrat et confidentialité

FireStore : `users/{uid}/data/piliers-apple-AAAA-MM-JJ` (jour du réveil, fuseau local de l'appareil), source `apple-health`, `night` en minutes de sommeil réellement classé, `start`, `end` ISO 8601, `light/deep/rem/awake` uniquement si disponibles, `inBed` si la même source prouve la durée au lit, timeline facultative : [{stage,startOffsetSeconds,endOffsetSeconds}]. Les étapes sans granularité restent « sleeping », aucun découpage N1/N2 inventé. Un intervalle contradictoire entre deux phases de sommeil devient « sleeping », éveil contradictoire devient « unknown »; les blancs restent des blancs. La source locale la plus détaillée est retenue sans agréger les nuits de plusieurs fabricants. Une durée seule ne produit pas d’hypnogramme artificiel. La nuit au sens du produit couvre au moins 30 minutes dans la fenêtre locale 22h–6h; les siestes de jour ne sont pas assimilées à la nuit.

Le document est privé au compte authentifié (les règles historiques Firestore n'ont pas changé). Écriture conditionnelle si la version serveur n'a pas changé, préservation d'un historique plus riche et d'un repère existant. Tombstone `deleted:true` conservé sauf réimport explicitement confirmé. Les autres sources et les saisies manuelles ne sont jamais modifiées. Les identifiants locaux de périphérique et de source HealthKit ne sont pas transmis.

Authentification Firebase REST selon l'approche du compagnon Android : clé client publique déjà utilisée, jetons dans le trousseau Keychain non synchronisé et lié à l'appareil, aucun mot de passe conservé. Pas de service account, pas de suivi publicitaire, pas de données de pas, sons, rythme cardiaque ou SpO₂, aucune donnée Santé dans iCloud. L'autorisation HealthKit est contrôlée par iOS, l'envoi par le consentement spécifique de l'utilisateur. Déconnexion efface la session et désactive la livraison; aucune suppression des nuits serveur implicite. Ne pas ouvrir les données d'un tiers. 
