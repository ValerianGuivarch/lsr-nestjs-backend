# PF2 — Réputations individuelles, relations et intermèdes

[← Outils](../../OUTILS.md) · [← Espace de travail](../../PF2_WORKSPACE.md)

## Décision validée

Les réputations PF2 appartiennent par défaut au **groupe**. Chaque PJ peut avoir un **écart personnel** par faction, nul lorsqu'aucune ligne n'existe. Le score du personnage est le score collectif plus cet écart, plafonné à –50/+50.

Les seuils de réputation et les qualificatifs existants sont conservés : Neutre (–4 à +4), Apprécié (+5), Admiré (+15), Révéré (+30), Méprisé (–5), Détesté (–15), Pourchassé (–30). On les réutilise pour les Relations personnelles comme règle maison.

La page **Réputation** du wiki affiche Groupe en premier dans son sélecteur, puis les PJ autorisés. Une barre unique marque le groupe par un point et le personnage par une étoile, avec un segment d'écart (positif ou négatif). Le MJ peut modifier directement les valeurs sans saisir de motif. Aucun nouvel historique n'est enregistré ; l'ancienne table historique n'est pas supprimée.

## Données et permissions

- Table `pf2_reputation_character_modifier` : `reputation_id`, `player_npc_id`, `modifier`. Absence de ligne = 0 ; pas de duplication du score collectif.
- Table `pf2_player_character_relation` : `id`, `player_npc_id`, `name`, `description`, `score` et `linked_npc_id` facultatif.
- L'onglet **Contacts** (anciennement Relations) dans `Spécial:MesPersonnages` est distinct de l'onglet **Relations** (anciennement Contacts, liens narratifs). Pas de portrait. Un contact peut être liée à une fiche PNJ existante, si cette fiche est consultable par le PJ ; sinon aucun lien de fiche n'est proposé.
- L'onglet Contacts et son API sont réservés à Pépin, accessible à son propriétaire et au MJ. Seul le MJ peut créer, éditer et supprimer les contacts ou modifier les scores.
- Le sélecteur « Fiche PNJ associée » propose les PNJ publiés et les PNJ présents dans les Relations de Pépin, sans doublons ni PJ. Même côté MJ, les PNJ privés d'autres personnages ne sont pas proposés ; le backend vérifie la même visibilité avant toute association.

- Horoscope : onglet réservé à Eryn, modifiable par son propriétaire et le MJ, API interne `/api/pf2-mj/horoscopes/internal/:npcId`. La table `pf2_player_character_horoscope` conserve une date de naissance et le total d'Occultisme par personnage connu (PJ, PNJ publié ou contact privé visible). Le signe est dérivé du calendrier ; les portraits privés masqués restent masqués. Voir [la règle d'intermède d'Eryn](../pj/PJ-Eryn-Elyn.md).
- Les scores sont compris entre –50 et +50 ; aucun nouveau suivi chiffré additionnel par rapport à la Relation elle-même.

## Trois activités d'intermède

Le don **Animal social / Hobnobber**, déjà possédé par Pépin, débloque dans le toolkit les activités A et B. C'est une adaptation maison d'intermède ; les actions PF2 ordinaires restent applicables à tous selon les règles.

1. **Créer un contact** : Diplomatie — Recueillir des informations. Le PJ choisit un milieu ou groupe. DD indicatif 15 (courant), 20 (spécialisé), 25 (difficile), 30 (très fermé). Réussite : création de contact à **+1**. Réussite critique (DD+10 après règles de degrés) : création à **+1** et droit d'effectuer immédiatement l'activité B. Échec : rien ; échec critique : pas de contact, fausse piste possible. Le MJ détermine le DD.
2. **Entretenir un contact** : Diplomatie — Faire bonne impression, contre le **DD de Volonté** du personnage concerné. Adaptation persistante proposée : échec critique –1, échec 0, réussite +1, réussite critique +2. Le MJ valide l'évolution ; la règle officielle change d'abord l'attitude, pas une valeur de relation.
3. **Rendre service à une communauté** : le PJ choisit une faction du référentiel de réputations, un service réalisable et une compétence adaptée à ce service. Le MJ détermine le DD. Les points de réputation sont attribués en fonction du service réellement rendu (par exemple +1 mineur, +2 modéré, +5 ou plus majeur), **sur son écart individuel**, pas automatiquement au groupe.

Les activités respectent le temps de trajet et la disponibilité du PJ. On n'effectue pas nécessairement un jet par jour. **Les jets Foundry produisent une proposition de résultat, jamais une modification automatique du wiki** : le MJ applique les variations manuellement dans un premier temps.

## Technique

- API interne wiki / toolkit : `/api/pf2-mj/reputations/internal` et `/api/pf2-mj/relations/internal/:npcId`, avec contrôle d'identité/permissions côté wiki et backend.
- API de lecture publique `/api/pf2-mj/reputations/visible` : uniquement les intitulés des factions déjà visibles, sans scores ni groupes masqués.
- PF2e Val Toolkit : raccourcis intégrés à **PF2e HUD → Extras** pour un acteur possédant Hobnobber. Trois formulaires de jet, utilisant les compétences natives du système. La communauté est proposée via la liste de réputations visibles lorsque cette API est accessible, avec saisie libre de secours.
- Aucun script de migration d'Actor Foundry, aucun remplacement de dons et aucun changement automatique de réputation/Relations.
- Les tables sont initialisées par les services NestJS au démarrage du backend. Les fichiers source ne doivent pas être copiés à la main dans le déploiement : flux habituel branche → PR → CI → fusion → déploiement.

## Reste à vérifier après déploiement

Tester en compte MJ et en compte joueur : sélecteur et scores, visibilité des factions, CRUD des Relations, liens vers les fiches PNJ et trois raccourcis HUD avec le monde Foundry connecté. En particulier, tester la compatibilité des modales et du jet `actor.getStatistic(...).roll` avec le PF2e installé.

Le code du module est réutilisable pour d'autres PJ ; aucun identifiant d'acteur particulier n'y est figé.

## Correctif de l'édition MJ des réputations (5 novembre 2026)

La nouvelle sélection de vue « Groupe / personnage » ne doit jamais retirer au MJ
la possibilité de modifier directement les deux niveaux de réputation.

- En affichage **Groupe**, le MJ dispose de « Modifier le groupe » sur chaque faction.
- En affichage **PJ**, il dispose, sur la même faction, de **« Modifier le groupe » et « Modifier [nom du PJ] »** ; les quatre raccourcis ±1/±5 continuent d'agir sur la vue sélectionnée.
- Pour **Modifier [PJ]**, le MJ saisit le **score final souhaité** pour le personnage, entre –50 et +50. L'interface en déduit l'écart (score final − score collectif), qui est le seul nombre envoyé à l'API et stocké dans la table de modificateurs personnels. Cela préserve le modèle collectif + individuel et ne touche pas aux autres PJ.
- Si le score final nécessite un écart hors de –50 à +50, l'interface explique la limite réelle de la faction au lieu d'enregistrer une valeur incorrecte. Les valeurs sont validées et les annulations ne changent rien.
- Le droit d'écriture du wiki est **pf2sessions-admin** (attribué aux sysop), avec conservation du droit historique delete comme compatibilité. La lecture reste possible selon les règles actuelles ; les joueurs n'obtiennent pas de boutons d'administration.
- Les mutations passent toujours par pf2reputationsupdate (CSRF + vérification des droits) vers l'API interne ; aucune donnée existante n'est automatiquement modifiée par le correctif.

Fichiers : support/mediawiki/extensions/PF2PlayerCodex/includes/PF2ReputationBridge.php, resources/pf2-reputations.js et resources/pf2-reputations.css. Contrôles : resources/pf2-reputations.test.cjs, tests/ReputationBridgePermissionsTest.php et lint PHP.

### Correctif d'affichage des raccourcis (Foundry V14)

PF2e HUD utilise `ApplicationV2` et déclenche `renderApplicationV2`, **pas** l'ancien événement `renderApplication`. Lors du rendu de la barre latérale `extras`, le Toolkit injecte les trois raccourcis dans l'élément HTML en cours de rendu avec l'Actor réel de PF2e HUD, même si aucun token n'est sélectionné. Les raccourcis sont réservés aux personnages possédant le don Hobnobber et ne modifient jamais les relations/réputations automatiquement. Test de régression : `node pf2e-val-toolkit/tests/interlude-hud-v14.mjs`.

## Correctif de sérialisation des droits (5 novembre 2026)

Le contrôle PHP des droits pouvait fonctionner, mais son champ canEdit était
envoyé comme booléen à l'Action API de MediaWiki. Cette API représente une
valeur vraie par une chaîne vide, que le JavaScript interprétait à tort comme
false. Les boutons d'édition MJ étaient donc masqués.

Désormais l'API envoie explicitement canEdit: 1 ou canEdit: 0 et le JavaScript
reconnaît aussi les anciens indicateurs MediaWiki canEdit: chaîne vide.
Les tests reproduisent les deux variantes ainsi que les valeurs non-admin.
Les réputations enregistrées et les permissions des utilisateurs ne changent pas.

## Compatibilité des menus PF2e HUD (8 novembre 2026)

Les trois boutons des activités d'intermède ne sont plus injectés dans
la structure de la sidebar Extras de PF2e HUD : ils débordaient sur les
barres d'action et pouvaient bloquer les menus natifs. Le Toolkit ne
déplace ni ne masque plus les propres actions de PF2e HUD.

Les activités restent accessibles via des macros natives déposées
dans Extras, avec l'API du Toolkit openInterludeActivity(actor, kind).
Consulter la section 0.44.16 du README du toolkit pour les exemples.
Le don Animal social reste nécessaire aux deux activités de contact ;
l'activité de service communautaire n'exige pas ce don.
Aucune donnée de réputation n'est modifiée automatiquement.

## Activités Foundry → carnet de Pépin (29 novembre 2026)

- **Création** : Pépin choisit un nom, une courte description et la difficulté du milieu (Courant DD 15, Spécialisé DD 20, Difficile DD 25, Très fermé DD 30). Après son jet de Diplomatie, **le bouton de création n'est proposé qu'en cas de réussite**. Le contact enregistré obtient +1 et conserve son DD de difficulté ; aucune nouvelle fiche PNJ MJ n'est créée.
- **Entretien** : Foundry propose les contacts existants avec leur nom et DD, avec la possibilité de lancer 1 à 4 tests à la suite. Réussite critique +2, réussite +1, échec 0, échec critique −1 ; clamp de −50 à +50. Les contacts historiques sans DD doivent être qualifiés par le MJ avant de pouvoir être entretenus via Foundry.
- **Synchronisation** : l'instance Foundry du MJ vérifie le message de jet PF2e, son auteur, l'Actor et le DD, puis écrit via la clé de relais MJ existante. Le backend applique chaque identifiant de jet une seule fois. La clé secrète n'est jamais envoyée au joueur.
- **Communauté** : les factions publiques portent désormais une difficulté stockée (défaut Courant 15). Les exceptions définies par le MJ sont attribuées une seule fois lors de la migration. Foundry utilise cette difficulté pour le jet ; la récompense de réputation demeure validée par le MJ en fonction du service.
- Le wiki explique les trois actions, affiche les DD, reste en lecture pour Pépin et en correction manuelle pour le MJ ; l'association à une fiche PNJ reste réservée au MJ.
