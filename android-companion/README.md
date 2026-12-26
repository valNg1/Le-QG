# Le Général — compagnon Android

Lit les pas et, avec une autorisation séparée, la durée et les phases disponibles de la dernière nuit dans **Santé Connect** ou une estimation locale via Google Sleep API. Envoi à la demande ou automatique après activation explicite vers **votre** compte Le Général.

## Ce que fait / ne fait pas l'application

| Fait | Ne fait pas |
|---|---|
| Lit les pas des 7 derniers jours quand vous appuyez sur « Synchroniser mes pas » | Aucun import automatique des pas |
| Envoie un document par jour vers `users/{votre uid}/healthSteps/{date}` | Aucune fréquence cardiaque, SpO₂, position ni enregistrement audio envoyé |
| Ne conserve pas votre mot de passe (seulement un jeton de renouvellement, privé au téléphone) | Aucune clé privée, aucun service account |
| N'envoie jamais de 0 pour un jour sans enregistrement | Aucune sauvegarde cloud du jeton (`allowBackup=false`) |

## Prérequis sur le Pixel

1. **Android 9 (API 26) ou plus.** Android 14 et plus : Health Connect est intégré au système. Android 13 et moins : installer l'application *Health Connect* depuis le Play Store.
2. **Une source de pas qui écrit dans Health Connect.** Le Pixel ne le fait pas tout seul : installez *Google Fit* (ou Fitbit), ouvrez-la une fois, et dans Health Connect › Autorisations des applications, vérifiez qu'elle a le droit d'**écrire** les pas. Sans cela, l'application répond « aucun pas ».
3. Un compte Le Général existant (email + mot de passe).

## Obtenir l'APK (sans Android Studio)

L'APK est compilé par GitHub (workflow **Android APK**).

1. Sur GitHub, dépôt `valNg1/Le-QG` › onglet **Actions** › **Android APK (Le Général)** › dernier run vert.
2. Section **Artifacts** › télécharger `le-general-android-debug-apk` (un `.zip` contenant `app-debug.apk`).
3. Sur le Pixel : extraire le zip, ouvrir `app-debug.apk`, autoriser « Installer depuis cette source » pour le navigateur ou le gestionnaire de fichiers utilisé.
4. Play Protect peut avertir que l'application n'est pas connue : c'est normal pour un APK de debug personnel.

Alternative (poste de développement avec Android SDK) :

```bash
cd android-companion
gradle testDebugUnitTest assembleDebug
# APK : app/build/outputs/apk/debug/app-debug.apk
```

## Première synchronisation (test réel)

1. Ouvrir **Le Général**, saisir l'email et le mot de passe, **Se connecter**.
2. **Autoriser la lecture des pas** (dialogue Health Connect, une seule permission : *Pas*).
3. Dans **Pas (facultatif)**, toucher **Synchroniser mes pas** : le message « Envoi réussi » n'apparaît que si Firestore a accepté l'écriture.
4. Ouvrir **Le Général › Santé › Santé & Équilibre** : les pas du jour apparaissent, avec la source et l'heure de synchro.

## Sommeil

La page s’ouvre sur le sommeil. Les pas restent disponibles sous **Pas (facultatif)**, sans lien avec les autorisations du sommeil.

1. Dans l’application Android, touchez **Synchroniser ma nuit** et autorisez le sommeil en lecture seule.
2. Votre application de suivi doit déjà écrire ses nuits dans Santé Connect. L’import retient une séance de nuit terminée, datée du réveil ; une sieste ne remplace pas la nuit.
3. Vérifiez la durée dans **Le Général › Sommeil** sur le web. Elle compte dans le score si une cible est définie ; une nuit saisie à la main est prioritaire. Les siestes manuelles ne sont pas modifiées.
4. Le document privé contient la date du réveil, la durée, la source, les horaires disponibles, les durées agrégées de phases connues et éventuellement le repère utilisé pour le score. Les phases Google restent absentes. Une nuit Santé Connect est prioritaire sur une estimation Google du même jour. **Supprimer l’import** efface ce document depuis l’onglet Sommeil. Vous pouvez aussi retirer l’autorisation Android à tout moment. L’import automatique du sommeil est désactivé par défaut.

### Phases et hypnogramme (0.6.0)

Le compagnon transmet maintenant les phases réellement présentes dans `SleepSessionRecord.stages`, avec leurs intervalles chronologiques. Chaque entrée `timeline` contient `stage`, `startOffsetSeconds` et `endOffsetSeconds` (secondes depuis `start`, horodatage ISO du début de nuit). Les stades légers, profonds, REM et éveillés sont conservés sans les inventer ; `sleeping` et `unknown` restent non classifiés, les lacunes restent des lacunes. Les intervalles superposés, hors session ou invalides sont rejetés. Aucun audio, donnée cardiaque ou localisation n'est importé. Le format de durée/score existant est inchangé ; une chronologie moins complète ne remplace ni par synchronisation automatique ni manuelle une chronologie déjà enregistrée.

La source reste `health-connect`. L'attribut facultatif `origin=sleep-as-android` est produit seulement si Santé Connect attribue explicitement le record au paquet `com.urbandroid.sleep`. Le secours Google ne transmet aucune phase.

- Pour tester sur le Pixel : dans Sleep, terminer une vraie nuit, ouvrir Paramètres > Services > Health Connect, vérifier le droit d'écriture du sommeil et exécuter la première synchro. Dans Santé Connect, vérifier qu'une entrée sommeil de Sleep est présente. Dans le nouveau compagnon, vérifier le droit de lecture du sommeil puis toucher « Synchroniser ma nuit » et vérifier les phases dans Le Général. Si seule la durée est disponible, la source n'a peut-être pas fourni les stades : ne pas inventer le graphique. Refaire avec l'autorisation de lecture en arrière-plan pour valider l'automatisation lors d'une seconde nuit.
- Sleep as Android documente l'export des phases par [Santé Connect](https://sleep.urbandroid.org/docs/services/health_connect.html) ; l'export effectif sur le Pixel reste à vérifier. Son [content provider local](https://sleep.urbandroid.org/docs/devs/content_provider_api.html) expose des champs `events` et `eventLabels`, mais ne spécifie pas leur encodage. Le POC en lecture seule [v0.1](https://github.com/valNg1/Le-QG/releases/tag/sleep-direct-poc-v0.1) permet de tester leur disponibilité locale sans envoi de données : tester « Lire la dernière nuit de Sleep » après autorisation avant de qualifier un accès direct. La documentation [SleepCloud](https://sleep.urbandroid.org/docs/devs/sleepcloud_api.html) décrit un format distinct, qui ne justifie pas de le présumer pour le provider local ; une intégration Cloud nécessiterait l'autorisation explicite du titulaire et une configuration OAuth.

## Synchronisation automatique (facultative)

Touchez **Activer la synchronisation automatique** dans le compagnon Android, puis autorisez le sommeil et sa lecture en arrière-plan si Santé Connect le permet. La détection Google sans montre est un secours indépendant à activer dans le même écran. Les événements Google déclenchent un traitement et le compagnon vérifie Santé Connect environ toutes les deux heures par WorkManager, selon disponibilité du réseau et de la batterie. Il peut aussi être retardé si Android restreint l'application. Aucun horaire exact promis.

L'import garde Santé Connect prioritaire et ne remplace ni les saisies manuelles ni les siestes. Un import identique n'est pas réécrit ; une nuit déjà importée par ce compagnon puis supprimée n'est pas recréée automatiquement. Après un changement de compte, la synchronisation nécessite une nouvelle activation. Le bouton de désactivation annule les tâches en attente ; la déconnexion efface la configuration locale. Le bouton manuel reste disponible.

### LEG-0003 : reprise automatique à l’ouverture (0.6.1)

Une nuit enregistrée dans Sleep ne prouve pas qu’elle a été exportée dans Santé Connect. L’ancienne version attendait exclusivement la tâche WorkManager et la permission supplémentaire d’arrière-plan ; ouvrir le compagnon ne déclenchait pas de lecture immédiate. Avec la synchronisation automatique déjà activée et l’autorisation ordinaire de lecture du sommeil accordée, ouvrir le compagnon tente maintenant automatiquement un import, même si la lecture en arrière-plan n’est pas disponible. La tentative est liée au cycle de vie de l’activité (annulée à la mise en arrière-plan) et reste soumise au consentement du compte, à sa génération d’activation et aux autorisations de la source. Une nuit supprimée volontairement n’est pas recréée, les phases conservées et les saisies manuelles restent protégées. Aucun nouveau droit n'est demandé automatiquement à l’ouverture.

La tâche périodique vérifie toujours les autorisations spécifiques d’arrière-plan. Le message indique si la lecture de Santé Connect a été refusée/indisponible, si aucune nuit récente n’a été exportée, ou si une nuit antérieure est la dernière disponible. Le secours Google reste un résultat distinct et une estimation, jamais des phases inventées.

**Recette sur téléphone (aucune donnée de production dans les tests) :** terminer une nuit dans Sleep, vérifier dans Santé Connect > données sommeil qu’un enregistrement a été écrit par Sleep et que Le Général Pas dispose du droit de lecture sommeil. Activer la synchronisation automatique. Ouvrir le compagnon sans toucher « Synchroniser ma nuit » et vérifier la date et la source du résultat ; ouvrir ensuite le web Sommeil. Pour valider le second chemin, autoriser aussi la lecture arrière-plan, laisser l'app non ouverte et le téléphone connecté lors d'une seconde nuit ; vérifier que l'import remonte au passage WorkManager (pas d'heure garantie). Sans export dans Santé Connect, la reprise ne peut pas donner les données de Sleep ; il faut résoudre la transmission entre les deux applications. Pour isoler un échec, vérifier l’état affiché puis comparer avec « Synchroniser ma nuit » une seule fois.

## Détection sans montre (facultative)

Sur Android 10+, activez « Activer la détection sans montre (Google) » et autorisez uniquement l’activité physique. Elle se poursuit localement et reçoit les événements Google Play Services ; le téléphone n’envoie rien au Général avant « Synchroniser ma nuit » ou l’activation explicite de l’import automatique. Une nuit estimée n’est pas une mesure médicale ni une estimation des phases REM ou profond. Le résultat local est lié au compte et effacé à la déconnexion ou à la désactivation. L’ancien POC reste indépendant. Si aucune nuit n’est reçue, aucune valeur n’est créée.

## Cas particuliers

- **Autorisation refusée** : l'application l'indique et propose d'ouvrir les réglages Health Connect (après deux refus Android n'affiche plus le dialogue).
- **« Refusé par les règles Firestore »** : les règles de `firestore.rules` (sections `healthSteps` / `healthMeta`) ne sont pas encore publiées dans la Console Firebase.
- **« Clé Firebase refusée »** : si la clé web est restreinte aux référents HTTP, l'application envoie `Referer: https://legeneral.org/`. Si l'erreur persiste, vérifier dans Google Cloud Console › Identifiants que ce référent est autorisé.

## Révocation et suppression

- **Couper l'accès de l'application** : bouton « Se déconnecter » (efface le jeton du téléphone).
- **Retirer la lecture des pas** : Réglages Android › Applications › Health Connect › Autorisations des applications › Le Général Pas.
- **Effacer les données envoyées** : bouton « Supprimer mes données de santé » dans le module Santé & Équilibre du site.

## Développement

- `SyncLogic.kt` : logique pure (jours, format Firestore), couverte par `SyncLogicTest.kt`.
- `Auth.kt` / `Firestore.kt` : API REST officielles Firebase (Identity Toolkit, Secure Token, Firestore `documents:commit`). Aucun SDK Firebase.
- Les horodatages `syncedAt` / `lastSyncAt` sont posés **par le serveur** (`REQUEST_TIME`).
