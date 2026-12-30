---
titre: Éviter les refus de portion sur les repas photographiés
type: us
---
# US
## LEG-0009 — Estimer les portions usuelles d'un repas photographié
Priorité: haute
En tant que titulaire, je veux obtenir une estimation des apports d'un repas photographié reconnaissable sans devoir le peser.
Critères d'acceptation:
- Un bol, une assiette ou une tasse de composition identifiable peut être estimé avec une portion usuelle, en distinguant les aliments visibles et l'incertitude.
- Si l'analyse reconnaît le repas mais demande un poids, effectuer une seule relance bornée visant une portion standard, sans attribuer de valeurs à un contenu indéterminable.
- L'estimation reste modifiable et la masse supposée est affichée ; si la portion ne peut réellement pas être estimée, conserver le repas et demander une précision.
- Aucune estimation existante ou saisie manuelle n'est écrasée ; pas de doublon ; quotas et consentement inchangés.
- Les estimations sans photo restent fonctionnelles.

**Anomalie du 30 décembre 2026 :** en production (3.4.39, API 3.4.38), les analyses photo et texte renvoient HTTP 503 lors de tests contrôlés. L’API accepte les requêtes authentifiées et la variable de configuration existe ; sa validité et le service amont en défaut restent à confirmer. Aucun résultat privé ni identifiant n’est conservé. Diagnostic de l’amont à compléter avant correction.

**Diagnostic confirmé après déploiement :** deux tests contrôlés distincts (photo publique et texte fictif) renvoient HTTP 503 côté application. Le journal serveur identifie dans les deux cas l’amont OpenAI en HTTP 401. Le service d’authentification de l’API OpenAI rejette les identifiants configurés ; remplacement sécurisé du secret et redéploiement requis avant nouvelle recette. Le diagnostic ne constitue pas une résolution du bug.
