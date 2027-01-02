# LEG-0020 — Isolation des prévisualisations Vercel

Statut : **partiellement prouvé**. Le dépôt prouve ce qu'il peut prouver (section 1). Les réglages du tableau de bord Vercel ne sont pas lisibles depuis le dépôt ni depuis la CI : leur vérification est une étape du DT, sans lire aucune valeur (section 2). Tant qu'elle n'est pas faite et consignée, ce point n'est **pas** considéré comme levé.

Deux projets Vercel construisent chaque branche et chaque PR : `le-general-news` (dossier `news-relay`) et `le-general-private-migration` (racine du dépôt : site statique et fonctions `api/`).

## 1. Ce que le dépôt prouve (test `tests/preview-isolation.test.js`, exécuté à chaque PR)

| Affirmation | Contrôle automatique |
|---|---|
| Aucun workflow déclenché par une PR ne reçoit de secret, de jeton d'écriture ni d'identité cloud | `pull_request_target` et `workflow_run` interdits ; aucun `${{ secrets.* }}` hors `GITHUB_TOKEN` ; aucune permission `contents: write` ou `id-token: write` sur un workflow de PR |
| Les workflows avec écriture ou identité ne tournent que sur `main` | `adm-sync.yml` ; **exception connue** : `android-apk.yml` (écriture de la release de débogage depuis toute branche touchant `android-companion/**`, sans secret ni identité), signalée au DT |
| Les recettes Supabase n'utilisent que la pile locale jetable | aucune URL de projet hébergé, aucune clé `service_role`, clé secrète refusée par la recette réelle, pas de `supabase link`/`db push` |
| Le code servi par Vercel ne charge pas la couche Supabase de recette | aucune référence dans `api/`, `news-relay/`, `index.html`, `sw.js`, `vercel.json` |
| Les variables lues par les fonctions sont une liste fermée | ajouter une variable fait échouer le test tant que cette page n'est pas mise à jour |
| Le mode actif des fonctions COROS et nutrition exige un drapeau explicite | `COROS_LIVE_ENABLED === '1'` et `NUTRITION_LIVE_ENABLED === '1'` |

La PR #14 ne modifie ni `api/`, ni `news-relay/`, ni `vercel.json`, ni `index.html` : ce que ses prévisualisations servent est identique à ce que sert la base.

## 2. Ce que le DT doit vérifier dans Vercel (non prouvé à ce jour)

Aucune valeur n'est lue : `vercel env ls` n'affiche que le nom, l'environnement et la date. Ne jamais utiliser `vercel env pull`, ni le bouton d'affichage d'une valeur.

```bash
vercel env ls production --scope hazumi1   # depuis un dossier lié à chaque projet
vercel env ls preview    --scope hazumi1
```

| Contrôle | Résultat attendu pour conclure « isolé » |
|---|---|
| Variables secrètes (`OPENAI_API_KEY`, `NEWSDATA_API_KEY`, `KV_REST_API_*`, `UPSTASH_REDIS_REST_*`, `COROS_SESSION_KEY`, `NUTRITION_FIREBASE_WEB_API_KEY`) | présentes en **Production uniquement**, ou présentes en Preview avec des valeurs **distinctes** (autre base Redis, autre projet OpenAI plafonné, clé de test), jamais les mêmes que la production |
| `NUTRITION_LIVE_ENABLED`, `COROS_LIVE_ENABLED` | absentes de Preview et de Development |
| Protection des déploiements (Réglages → Deployment Protection) | authentification Vercel ou mot de passe activés pour les prévisualisations |
| PR issues de forks | exécution nécessitant une autorisation d'un membre de l'équipe |
| Variables système exposées | sans conséquence tant que les deux lignes précédentes tiennent |
| Accès au projet | seuls les membres nécessaires ; pas de jeton d'API partagé en dehors du DT |

Consigner le résultat (oui / non par ligne, date, auteur) dans l'issue #13, **sans valeur et sans copie d'écran contenant une valeur**.

## 3. Risque résiduel connu

Les fonctions ne testent pas `VERCEL_ENV` : leur seule garde est le drapeau `*_LIVE_ENABLED`. Si un secret de production est présent en Preview avec le drapeau actif, une prévisualisation est en mode réel, et le code d'une branche peut lire ses variables. Une garde `VERCEL_ENV === 'production'` rendrait l'isolation indépendante des réglages. Elle change le comportement du code destiné à la production : **proposition à décider par le DT**, non incluse dans ce lot.

Toute donnée réelle ou secret reste exclu de ce dépôt public.
