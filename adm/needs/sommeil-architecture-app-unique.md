---
titre: Sommeil — architecture Le Général sans application compagnon
type: need
---
# Need
Décision PO du 2 janvier 2027 : « De façon générale, le fait d'avoir une application à côté du général pour lire les data de sommeil n'est pas une architecture que je valide en tant que PO car cela empêche la diffusion du général au grand public »
Le Général doit être l'interface unique de suivi et d'accès aux données de sommeil, sans application supplémentaire dédiée au transfert ni manipulation quotidienne de fichiers.

# Spec fonctionnelle
## Parcours grand public
Une seule application Le Général : connexion facultative d'une source de sommeil compatible, autorisation explicite une fois, récupération automatique lorsque la source expose les données. Afficher durée, phases disponibles et provenance sans estimer les phases absentes. Le navigateur reste utilisable ; aucune installation d'un POC/compagnon obligatoire. Un import local éventuel reste un secours, non le parcours nominal. Si la source ne fournit aucune donnée, informer clairement l'utilisateur. Un dispositif de mesure existant peut être une source, sans constituer un compagnon Le Général.
## Compatibilité
Android et iOS : cible à confirmer. Sources connectables directement par API avec consentement : à confirmer selon disponibilité, droit d'accès et données exposées.

# Spec technique
Étude préalable : Le Général mobile intégrant Health Connect sur Android et HealthKit sur iOS (autorisations de lecture limitées) ou connexions directes aux services de mesure compatibles, en conservant le produit web et son compte. Les accès natifs ne sont pas directement disponibles depuis une simple page web. Choix de l'architecture, des fournisseurs et du mode de distribution à confirmer par le PO. Préserver les données existantes, le score, les quatre piliers et la sécurité des comptes. Aucun déploiement ni développement autorisé par cette seule décision d'architecture.

# US
## LEG-0019 — Récupérer mes données de sommeil dans Le Général sans application compagnon
Priorité: haute
En tant qu'utilisateur grand public, je veux consulter mes nuits dans Le Général, sans installer une application relais ou ouvrir plusieurs applications chaque matin, afin de disposer d'une expérience simple et autonome.
Critères d'acceptation:
- Parcours vérifié sur téléphone réel sans compagnon distinct ni import manuel quotidien.
- Permission de lecture explicite, révocable, et source clairement affichée.
- Durée et phases effectivement accessibles ; données indisponibles signalées, jamais inventées.
- Aucun impact sur l'historique, les autres piliers et le score actuel.
- Recette PO du parcours avant diffusion grand public.
