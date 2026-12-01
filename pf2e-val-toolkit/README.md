# PF2e Val Toolkit — v0.8.0

Ajout de la campagne complète **Agents d'Absalom** à partir des deux volumes français fournis.

## Imports Agents d'Absalom

```text
foundry-imports/
└── Agents d'Absalom/
    ├── AOE-01-le-diable-du-palais-des-reves.json
    ├── AOE-02-soixante-pieds-sous-terre.json
    ├── AOE-03-pas-de-compromis.json
    ├── AOE-04-assaut-sur-le-pavillon-de-chasse-sept.json
    ├── AOE-05-dans-le-ventre-de-la-baleine-noire.json
    └── AOE-06-les-ruines-du-siege-radieux.json
```

Arborescence Foundry :

```text
Campagnes
└── Agents d'Absalom
    ├── Volume 1
    │   ├── AOE-01 - Le diable du Palais des rêves
    │   ├── AOE-02 - Soixante pieds sous terre
    │   └── AOE-03 - Pas de compromis
    └── Volume 2
        ├── AOE-04 - Assaut sur le pavillon de chasse Sept
        ├── AOE-05 - Dans le ventre de la Baleine noire
        └── AOE-06 - Les ruines du siège radieux
```

Les entrées sont des références de compendium : le resolver privilégie le pack
`pf2e.agents-of-edgewatch-bestiary`, puis cherche dans les autres compendiums PF2e.

Les créatures et dangers sont regroupés par chapitre pour cette première passe.

## v0.9.0 — Terminer le déplacement

Le Combat Tracker reçoit un bouton **Terminer le déplacement** pour le combattant dont c'est le tour.

Il efface uniquement l'historique de mouvement du token courant via l'API Foundry V14
`TokenDocument.clearMovementHistory()` ; il ne termine pas le tour et ne gère pas de compteur d'actions.

Le bouton est disponible au MJ et au propriétaire du personnage actif.
Une API est aussi exposée pour dépannage/macros :

```js
await game.pf2eValToolkit.endMovement();
```

## v0.10.0 — Actors locaux restaurés

Lors de l'import d'un scénario, une référence trouvée dans un compendium PF2e est désormais :

1. résolue vers son Actor officiel ;
2. copiée comme **Actor du monde** dans le dossier du scénario ;
3. réutilisée si le même scénario est réimporté ;
4. liée depuis le Journal vers cette copie locale.

La provenance du compendium reste enregistrée dans le flag :

```js
actor.getFlag("pf2e-val-toolkit", "sourceUuid")
```

Le module ne recrée donc pas le statblock : il clone l'Actor officiel tel qu'il existe dans PF2e/Foundry.

## v0.11.1 — Correctif Combat Tracker

Le bouton **Terminer le déplacement** n'est plus injecté sur la même ligne que
**Terminer le tour**. Il possède désormais sa propre ligne pleine largeur juste
au-dessus des contrôles de tour.

## v0.11.2 — Combat Tracker et retrait du lanceur de dés

- suppression complète du lanceur de dés du chat ;
- le bouton **Terminer le déplacement** est maintenant placé à l'intérieur de la
  barre native du Combat Tracker ;
- il prend une ligne complète au-dessus des contrôles natifs, qui restent sur
  leur propre ligne sans chevauchement.


## v0.12.0 — Scène de combat rapide

Le MJ sélectionne les tokens des personnages sur la scène actuelle puis lance :

```js
game.pf2eValToolkit.createCombatScene();
```

Une petite fenêtre demande le nom, la largeur et la hauteur en cases. Le module crée une scène vide avec grille carrée, sans murs et sans gestion de vision, copie les tokens sélectionnés près du centre et active automatiquement la nouvelle scène.

Une macro prête à copier est fournie dans :

```text
macros/Create Quick Combat Scene.js
```

## v0.12.1 — Visibilité totale des combats rapides

Les scènes créées par `createCombatScene()` désactivent explicitement la vision
limitée par token et le brouillard d'exploration de Foundry V14. Le niveau
d'obscurité est verrouillé à 0 : la scène est entièrement visible par défaut.

## v0.13.0 — Système extensible de patchs PF2e

Ajout d'une architecture dédiée aux modifications maison du système PF2e :

```text
scripts/
├── lib/
│   ├── effects.js
│   ├── targets.js
│   └── token-marks.js
└── patches/
    ├── index.js
    └── hunt-prey.js
```

### Registre central

`scripts/patches/index.js` contient `PATCH_REGISTRY`. Chaque patch expose au minimum :

```js
{
  id: "mon-patch",
  label: "Mon patch",
  enabled: true,
  init() { ... }
}
```

À terme, les nouveaux patchs PF2e doivent être ajoutés à ce registre plutôt que sous
forme de macros isolées ou de modifications manuelles des personnages.

L'API runtime est visible via :

```js
game.pf2eValToolkit.patches.list();
game.pf2eValToolkit.patches.get("hunt-prey");
```

### Premier patch : Hunt Prey / Chasser une proie

Le joueur continue d'utiliser l'action PF2e normale de sa fiche.

Le patch :

- reconnaît l'effet grâce au Rule Element natif `TokenMark` avec le slug `hunted-prey` ;
- ne modifie ni les fichiers du système PF2e ni ses compendiums ;
- conserve intégralement le `TokenMark` natif, donc les prédicats PF2e tels que
  `target:mark:hunted-prey` continuent de fonctionner ;
- si exactement une cible est sélectionnée, renomme l'effet en
  `🎯 Proie : <nom de la cible>` ;
- à la création d'une nouvelle proie, supprime automatiquement les anciens effets
  utilisant le même `TokenMark`, de façon à ne laisser qu'une seule proie active.

Une fonction de nettoyage est également exposée pour diagnostic :

```js
const patch = game.pf2eValToolkit.patches.get("hunt-prey");
await patch.api.cleanupActor(actor);
```

## v0.14.0 — Onglet « Actions générales »

Ajout d'un navigateur complet d'actions directement sur les fiches de personnages.

Le nouvel onglet **Actions générales** :

- lit dynamiquement le compendium système `pf2e.actionspf2e` ;
- ne copie aucune action sur les Actors ;
- n'édite aucun compendium PF2e ;
- ne retient que les dossiers système **Basic Actions / Actions de base** et
  **Skill Actions / Actions de compétence** ;
- regroupe les actions de compétence selon les sous-dossiers du compendium ;
- affiche le rang de compétence du personnage lorsqu'il peut être identifié ;
- propose une recherche instantanée ;
- filtre entre **Toutes / Base / Compétences** ;
- ouvre toujours la règle officielle depuis le compendium ;
- tente l'automatisation native `game.pf2e.actions` avec le personnage de la fiche
  lorsqu'une action PF2e automatisée existe ;
- sinon ouvre simplement la règle officielle au lieu de réimplémenter l'action.

Architecture :

```text
scripts/actions-browser/
├── index.js
├── action-index.js
├── action-runner.js
├── actor-skills.js
└── actor-tab.js
```

L'index est mis en cache côté client et peut être forcé à se reconstruire avec :

```js
await game.pf2eValToolkit.actionsBrowser.refresh();
```

Cette fonction d'interface reste séparée du système de patchs `scripts/patches/`.

## v0.14.1 — Correctif Actions générales

Correctifs suite au premier test sous Foundry V14 / PF2e 8.3.0 :

- correction du catalogue affichant `0 actions` lorsque l'index du compendium ne
  fournit pas l'ascendance des dossiers imbriqués ;
- conservation du classement dynamique par dossiers lorsqu'il est disponible ;
- ajout d'un fallback fondé sur les slugs système PF2e stables pour les actions
  de base et les actions de compétence du Player Core ;
- aucune règle n'est recopiée : noms, images, coûts et documents ouverts viennent
  toujours du compendium `pf2e.actionspf2e` ;
- l'onglet de navigation est désormais une icône avec infobulle, adaptée à la
  barre circulaire de la fiche PF2e ;
- les boutons `Toutes / Base / Compétences` sont forcés sur une ligne afin de ne
  plus être étirés par les styles généraux de la fiche.

## v0.14.2 — Vue compacte pour les Actions générales

Ajustement de l'interface après test en situation réelle :

- chaque action est maintenant affichée sur une **ligne compacte** ;
- l'icône est réduite ;
- le bouton **Utiliser** devient un petit bouton icône ;
- le coût en actions reste visible sous forme de petit badge ;
- l'objectif est de voir **un maximum d'actions à l'écran** sans énormes blocs verticaux.

Aucune logique métier n'a changé : il s'agit d'un correctif d'ergonomie/présentation.

## v0.14.3 — Actions générales réellement compactes

Le correctif précédent était encore écrasé par des styles globaux de la fiche PF2e.

Cette version change donc l'approche :

- suppression des gros `<button>` pour les actions et les filtres ;
- actions affichées en petites tuiles de 28 px de haut ;
- grille adaptative : plusieurs actions par ligne lorsque la fiche est assez large ;
- plus d'image par action pour maximiser la densité ;
- nom = ouvre la règle ;
- petit badge = coût en actions ;
- petit bouton ▶ = utilise l'automatisation PF2e ;
- règles CSS critiques injectées directement dans l'onglet pour éviter que les styles
  de la fiche PF2e ne les écrasent par ordre de chargement.

## v0.14.4 — Deuxième onglet « Actions guidées » (prototype comparatif)

Le premier onglet **Actions générales** est conservé tel quel afin de pouvoir comparer.

Un deuxième onglet, identifié par l'icône baguette magique, ajoute un prototype
**Actions guidées** :

- liste dédupliquée des actions générales ;
- affichage ultra compact ;
- `▶` : action directement supportée par le registre natif `game.pf2e.actions` ;
- `▾` : l'action nécessite d'abord un choix ;
- `i` : pas d'automatisation native détectée, ouverture de la règle officielle ;
- détection dynamique des variantes exposées par PF2e ;
- **Bondir** possède un choix guidé Horizontal / Vertical ;
- **Se souvenir** propose la liste des compétences de connaissance réellement présentes
  sur le personnage puis appelle l'action native PF2e avec la statistique choisie ;
- les autres actions à variantes utilisent les variantes exposées directement par
  `game.pf2e.actions`.

Ce deuxième onglet est volontairement un prototype : son but est de comparer
l'approche « un bouton générique par action » avec une approche qui adapte
l'interaction au type réel d'action.

## v0.15.0 — Catalogue MJ + onglet guidé unique

Refonte du navigateur d'actions générales :

- suppression de l'ancien onglet « Actions générales » ;
- conservation du seul onglet « Actions guidées » ;
- catalogue fixe des 84 actions générales exportées depuis PF2e 8.3.0 ;
- aucun filtrage automatique selon la classe, les compétences ou l'équipement du PJ ;
- le MJ fixe explicitement les actions visibles via le bouton ⚙ de l'onglet ;
- la configuration est enregistrée en setting de monde ;
- toutes les 84 actions sont visibles par défaut tant que le MJ ne les masque pas ;
- option utilisateur « Nom anglais », décochée par défaut ;
- nom français seul par défaut, nom anglais ajouté à la demande ;
- affichage normal sur exactement 3 colonnes ;
- actions de compétence séparées par compétence ;
- une même action peut apparaître dans plusieurs compétences lorsque les règles le prévoient
  (par exemple Se souvenir ou Identifier la magie), tout en partageant un unique réglage MJ.

API MJ :

```js
await game.pf2eValToolkit.actionsBrowser.openSettings();
```

La logique d'interaction reste celle du prototype v0.14.4 pour le moment :
Bondir et Se souvenir ont leurs menus dédiés, les variantes exposées par PF2e sont
détectées dynamiquement, et les autres actions seront affinées progressivement.

## v0.16.0 — Clic = règle, ▶ = utilisation + menus guidés

Évolution du navigateur d'actions guidées :

- la tuile / le nom d'une action ouvre toujours sa règle officielle ;
- seul le petit bouton ▶ à droite tente réellement d'utiliser l'action ;
- les actions sans activation pertinente affichent une icône d'information à la place
  d'un faux bouton ▶ ;
- passage de 3 à **2 colonnes** ;
- conservation du classement des actions de compétence par compétence ;
- ajout de menus guidés pour :
  - Bondir ;
  - Se souvenir ;
  - Faire diversion ;
  - Prodiguer les premiers soins ;
  - Se produire ;
  - Subsister ;
  - S'échapper ;
  - Déchiffrer un texte ;
  - Identifier la magie ;
  - Apprendre un sort ;
  - Arrêter une chute ;
  - Se raccrocher in extremis ;
  - Soigner les blessures (macro PF2e officielle) ;
- les variantes utilisées correspondent aux paramètres officiels présents dans les
  descriptions PF2e (`variant=...`, `statistic=...`) ;
- les actions restantes continuent à utiliser l'automatisation native
  `game.pf2e.actions` lorsqu'elle existe.

Le menu MJ et la case « Nom anglais » de la v0.15.0 sont conservés.

## v0.16.1 — Actions courantes / situationnelles + accordéons

- les actions de base sont séparées entre **Actions courantes** et **Actions situationnelles** ;
- Actions courantes est ouvert par défaut ;
- Actions situationnelles est replié par défaut ;
- chaque compétence possède son propre panneau dépliable/repliable ;
- les compétences sont repliées par défaut ;
- boutons « Tout déplier » / « Tout replier » ;
- une recherche ouvre automatiquement les groupes contenant des résultats puis restaure leur état précédent ;
- les actions restent affichées sur **2 colonnes** dans chaque groupe ouvert.

Classement initial :

Courantes : Aider, Bondir, Chercher, Deviner les intentions, Faire un pas, Frapper,
Interagir, Lancer un sort, Lever un bouclier, Marcher rapidement, Mise à l'abri,
Préparer, Relâcher, Retarder, S'échapper, Se jeter à terre, Se relever, Signaler.

Situationnelles : Arrêter une chute, Creuser, Détourner le regard, Fixer un fulu,
Fixer un talisman, Investir un objet, Maintenir, Ramper, Révoquer, Se mettre en selle,
Se raccrocher in extremis, Voler.

## v0.16.2 — Maîtrise minimale des actions de compétence

Ajout de la matrice officielle issue de l'Écran du MJ PF2e 8.3.0,
page « Actions de compétence (Skill Actions) ».

- les actions placées dans la colonne « Actions qualifiées » affichent un badge
  **Qualifié** dans leur section de compétence ;
- l'action reste visible : le réglage de visibilité du MJ reste prioritaire et aucun
  pré-filtre automatique n'est réintroduit ;
- si le PJ est inexpérimenté dans la compétence concernée, la ligne est atténuée et
  son bouton ▶ est désactivé ;
- cliquer sur la ligne continue d'ouvrir la règle, même si le PJ n'est pas qualifié ;
- une même action peut être disponible dans une compétence et indisponible dans une
  autre selon les maîtrises du personnage ;
- les actions absentes de la table officielle (par exemple certaines actions
  spécialisées issues d'autres sous-systèmes) ne reçoivent pas de prérequis inventé ;
- correction du libellé français de compétence « Tromperie » vers **Duperie**.

Exemples confirmés par la table PF2e :
- Vol : Crocheter une serrure et Désamorcer un dispositif nécessitent Qualifié ;
- Athlétisme : Désarmer nécessite Qualifié ;
- Duperie : Feinter nécessite Qualifié ;
- Médecine : Soigner la maladie, Soigner le poison et Soigner les blessures
  nécessitent Qualifié ;
- Survie : Couvrir ses traces et Pister nécessitent Qualifié.

## v0.17.0 — Runtime PF2e exact + ciblage + Larcin

Cette version s'appuie sur l'export runtime réel de PF2e 8.3.0.

### Exécution des actions

Le navigateur distingue désormais correctement :

- les actions modernes de la `Collection game.pf2e.actions`, exécutées via
  `Action.use(options)` ;
- les helpers PF2e historiques exposés directement sur `game.pf2e.actions`.

Cas particuliers vérifiés et pris en charge :

- **Désamorcer un dispositif** : Item `disable-a-device` → runtime `disable-device` ;
- **Lever un bouclier** → `game.pf2e.actions.raiseAShield(...)` ;
- **Fabriquer** → helper PF2e `craft(...)`, avec le sélecteur d'objet natif ;
- **Réparer** → helper PF2e `repair(...)`, avec le sélecteur d'objet natif ;
- **Gagner de l'argent** → dialogue PF2e natif `earnIncome(actor)` ;
- **Soigner les blessures** → dialogue PF2e natif `treatWounds(...)`.

`Soigner les blessures` n'affiche donc plus un menu Toolkit à un seul bouton : cliquer
sur ▶ ouvre directement le vrai dialogue PF2e, qui gère notamment Chirurgien,
Médecine naturelle, Chirurgie risquée, Guérison mortelle et les DD de maîtrise.

### Cibles

Lorsqu'une seule cible Foundry est ciblée, elle est maintenant transmise aux actions
modernes avec `options.target`. Cela permet à PF2e d'utiliser directement la cible
pour ses DD et contextes de test quand l'action le prévoit.

### Traduction française

Les clés PF2e 8.3.0 ont été confirmées :

- `PF2E.Skill.Thievery` ;
- `PF2E.ActionsCheck.thievery`.

Le Toolkit remplace donc en français **Vol** par **Larcin** pour la compétence
Thievery, et « Test de Vol » par « Test de Larcin ». Les sections du navigateur
utilisent également « Larcin ».

Les occurrences de « Vol » qui signifient réellement voler dans les airs ou
l'abréviation de Volonté ne sont pas modifiées.

## v0.18.0 — Sans filtre + statut d'automatisation

Le navigateur affiche maintenant un second réglage client, **Sans filtre**, à côté de
**Nom anglais**.

- décoché par défaut : masque les actions dont une incompatibilité peut être déterminée
  de façon fiable à partir du personnage ;
- coché : réaffiche ces actions grisées, avec leur raison, mais sans autoriser le ▶ ;
- le filtre du MJ reste prioritaire : une action masquée par le MJ ne réapparaît jamais
  via « Sans filtre » ;
- les conditions purement contextuelles que Foundry ne peut pas déterminer avec
  certitude ne sont pas utilisées pour masquer une action.

Compatibilités actuellement vérifiées :
- maîtrise minimale **Qualifié** par compétence ;
- Vitesse de vol pour **Voler** et **Arrêter une chute** ;
- Vitesse de creusement pour **Creuser** ;
- bouclier tenu pour **Lever un bouclier** ;
- état **À terre** pour **Se relever** et **Ramper** ;
- états **Agrippé / Immobilisé / Entravé** pour **S'échapper** ;
- capacité de lancement de sorts détectable pour **Lancer un sort** ;
- objet tenu pour **Relâcher** ;
- **Se jeter à terre** est masqué si le personnage est déjà À terre.

Chaque ligne possède aussi une icône stable décrivant son niveau d'automatisation :
⚡ direct, ☰ menu d'action, 🎲 choix de jet, 🪟 assistant PF2e, ⛔ non automatisé.

La classification des 84 actions est volontairement stockée dans
`scripts/actions-browser/automation-catalogue.js`, au lieu d'être devinée dynamiquement
depuis l'API PF2e. La matrice complète de test se trouve dans `ACTION-TEST-MATRIX.md`.

**Chercher** possède maintenant un menu guidé avant le test de Perception, et **Aider**
propose un choix de statistique/compétence avant de lancer le test.

Correction incluse : la section de compétence **Larcin** est bien présente dans l'ordre
d'affichage (un ancien `Vol` subsistait encore dans `SKILL_GROUP_ORDER` en 0.17.0).

## v0.19.0 — Déclarations, Bondir interactif et corrections du premier test

### Icônes visibles sur chaque action

Les catégories utilisent désormais directement des glyphes Unicode dans les lignes,
et pas seulement dans la légende :

- ⚡ direct ;
- ☰ menu/carte d'action ;
- 🎲 choix de jet ;
- ▣ assistant PF2e ;
- 📖 déclaration dans le chat ;
- × non automatisé.

### Déclarations

Faire un pas, Interagir, Préparer, Relâcher, Retarder et Signaler ont maintenant un
bouton 📖. Il publie une carte courte dans le chat avec le rappel utile et un lien vers
la règle officielle.

Cette couche appelle également le hook `pf2eValToolkit.actionUsed`. Le compteur
optionnel d'actions de combat n'est pas encore affiché, mais pourra se brancher sur ce
hook plus tard sans réécrire les actions.

### Bondir

Bondir ne lance pas de test. Son bouton publie une carte rappelant :

- saut horizontal : 3 m, ou 4,50 m avec une Vitesse d'au moins 9 m ;
- saut vertical : 0,90 m vers le haut et 1,50 m horizontalement.

La carte contient deux boutons :

- Sauter en longueur — Athlétisme ;
- Sauter en hauteur — Athlétisme.

Ces boutons lancent les vraies actions PF2e correspondantes.

### Corrections

- Chercher est désormais direct : plus de menu intermédiaire inutile.
- Marcher rapidement a été retiré du navigateur.
- Lever un bouclier utilise un fallback robuste : l'effet PF2e
  `Effect: Raise a Shield` est appliqué directement si un bouclier est manié.
- Mise à l'abri demande d'abord le niveau d'abri, puis applique `Effect: Cover` avec
  la sélection déjà préremplie afin d'éviter le choix tardif de l'effet natif.

## v0.20.0 — Panache automatique + Frapper / Aboutissement assuré

### Bretteur : Panache

Le Toolkit post-traite désormais les résultats retournés par l'API Action de PF2e.

Lorsqu'une action possède **Bravade**, qu'elle réussit (succès ou succès critique) et que
le personnage est engagé dans un combat actif, le Toolkit ajoute automatiquement
l'effet officiel :

`Compendium.pf2e.feat-effects.Item.uBJsxCzNhje8m8jj`

La détection de Bravade ne repose pas sur du texte français. Elle lit les Rule Elements
structurés du personnage :

- Déplacement acrobatique est reconnu via la capacité Panache ;
- les actions ajoutées par un style de Bretteur sont détectées via `ItemAlteration`
  (`traits += bravado`) ;
- cela couvre par exemple Se produire pour Danseur de combat et Feinte / Faire diversion
  pour Escrimeur.

Le patch ne crée pas plusieurs Panaches si l'effet est déjà présent. Le GM retire aussi
les effets Panache des participants lorsque le Combat Foundry est supprimé.

### Frapper

**Frapper** passe de « non automatisé » à **menu d'action**.

Le Toolkit lit `actor.system.actions` et utilise les vraies Strikes PF2e. Le joueur peut :

1. choisir l'arme / attaque si plusieurs sont disponibles ;
2. choisir la pénalité d'attaques multiples ;
3. lancer la vraie Frappe PF2e contre la cible Foundry.

### Frappe précise et Aboutissement assuré

Aucun nombre de dés n'est codé en dur dans le Toolkit.

Si le personnage possède l'effet Panache et l'action Aboutissement assuré, Frapper propose :

- **Frappe normale** ;
- **Aboutissement assuré**.

Pour l'Aboutissement, le Toolkit transmet les roll options PF2e :

- `finisher`
- `finisher:confident`

au jet d'attaque natif, puis consomme l'effet Panache une fois l'attaque effectuée.

Les dégâts sont ensuite calculés par les Rule Elements déjà présents sur **Frappe précise**.
Ainsi le nombre de d6 suit automatiquement le niveau du Bretteur : au niveau 1, par
exemple, le personnage a 2d6 de précision sur un Aboutissement compatible, sans formule
dupliquée dans le module.

## v0.21.0 — Actions transversales + ordre FR + Larcin partout

### Catalogue

Les actions multi-compétences ne sont plus dupliquées dans chaque rubrique :

- **Se souvenir** est maintenant dans **Actions courantes** ;
- **Identifier la magie** est également dans **Actions courantes** ;
- **Déchiffrer un texte**, **Apprendre un sort**, **Subsister** et
  **Gagner de l'argent** sont affichées une seule fois dans
  **Actions situationnelles**.

Leur menu 🎲 / assistant continue à demander la compétence pertinente.

Pour les actions transversales qui exigent Qualifié, le filtre vérifie maintenant
qu'au moins une compétence valable satisfait la maîtrise avant d'afficher l'action.

### Ordre des compétences

Les rubriques de compétences sont triées avec `localeCompare(..., "fr")` sur leur
**nom français**, et non plus dans l'ordre historique anglais de PF2e.

### Larcin

L'override français `Vol` → `Larcin` est maintenant réappliqué au hook `ready`, après
que PF2e a construit son `CONFIG`. `CONFIG.PF2E.skills.thievery.label` est également
forcé à `Larcin`.

Cela corrige notamment la page native **Maîtrises**, qui pouvait encore conserver
`Vol` malgré le remplacement dans le navigateur d'actions.

### Nettoyage et déclarations

**Voler** et **Creuser** sont retirés du navigateur comme Marcher rapidement : il s'agit
essentiellement d'utiliser une Vitesse de déplacement.

Fixer un fulu, Fixer un talisman, Investir un objet, Ramper et Se mettre en selle
deviennent des actions 📖 déclaratives au lieu d'être marquées non automatisées.

### Mise à l'abri

Le double choix a été supprimé. Le Toolkit lance directement l'action PF2e et laisse
son **unique sélecteur natif** choisir le niveau d'abri. Une carte courte est ensuite
ajoutée au chat pour conserver une trace de l'action.

Lever un bouclier, Détourner le regard, Se jeter à terre et Se relever ajoutent également
une petite trace textuelle après leur effet automatique.

## v0.22.0 — Import de scénario en français + dossier Actors MJ

### Actors temporaires

Les Actors clonés depuis les compendiums sont maintenant rangés séparément des Journals :

```text
Actors
└── MJ
    └── Société des Éclaireurs
        └── Introductions
            └── INTRO-01 - La Seconde Confirmation
```

Les Journals restent dans :

```text
Journals
└── Campagnes
    └── Société des Éclaireurs
        └── Introductions
            └── INTRO-01 - La Seconde Confirmation
```

Cela permet de supprimer facilement les Actors temporaires du scénario après la partie sans toucher aux Journals de campagne.

### Noms français

Un Actor résolu peut continuer à utiliser un `lookup` anglais pour retrouver de manière robuste son entrée de compendium, mais la copie créée dans le monde prend désormais le `name` fourni dans le JSON de scénario.

Le scénario Intro n°1 est donc livré avec :
- titre et rencontres en français ;
- lieux et notes en français ;
- créatures et dangers nommés en français quand le guide français fournit un équivalent ;
- noms propres conservés tels quels.

### Nouveau fichier

`foundry-imports/PFS-INTRO-01-La-Seconde-Confirmation.json`

Ce fichier couvre le danger des sables mouvants ainsi que les rencontres A, B, C1, C2, C3 et C4, avec toutes les variantes de créatures et les hazards associés.

## v0.22.1 — Ember ouvre PF2e Merchant depuis son Token

Le Toolkit intercepte maintenant le double-clic gauche sur le Token du Loot Actor `Ember`.

- double-clic sur Ember : ouvre `PF2e Merchant` ;
- `Maj` + double-clic en tant que MJ : ouvre la fiche Actor normale ;
- si PF2e Merchant est désactivé ou indisponible : comportement Foundry normal ;
- tous les autres Tokens restent inchangés.

Pour rendre un autre Loot Actor compatible sans coder son nom :

```js
const actor = game.actors.getName("Nom du marchand");
await game.pf2eValToolkit.merchantTokens.enable(actor);
```

Pour retirer ce comportement :

```js
const actor = game.actors.getName("Nom du marchand");
await game.pf2eValToolkit.merchantTokens.disable(actor);
```

Ember est reconnue automatiquement pour rester compatible avec le marchand déjà créé.

## v0.22.2 — PF2e Merchant en français

Le Toolkit fournit maintenant la localisation française de l'interface de PF2e Merchant lorsque Foundry est utilisé en français.

Cela couvre notamment :
- boutique, catégories, filtres, panier et achats ;
- vente et rachat ;
- détails des objets ;
- offres du jour et liste de souhaits ;
- coffre personnel ;
- import depuis les compendiums et génération de stock aléatoire ;
- réglages MJ, services et historique ;
- liaison de tuiles au marchand.

Les noms et descriptions des objets restent fournis par le système PF2e et son module de traduction français ; cette localisation ne modifie pas les données d'objets.

## v0.22.3 — Boutique joueur sécurisée

L'intégration PF2e Merchant du Toolkit utilise maintenant une politique de permissions plus sûre pour les marchands configurés :

```text
MJ      → contrôle complet
Joueurs → Observateur
```

PF2e Merchant tente normalement de promouvoir automatiquement les joueurs en `OWNER` lorsque le MJ ouvre un Loot marchand. Le Toolkit intercepte cette modification pour ses propres marchands et conserve les joueurs en `OBSERVER`.

Les achats utilisent alors le relais MJ déjà prévu par PF2e Merchant :
- le client joueur choisit automatiquement `game.user.character` ;
- à défaut, PF2e Merchant utilise un personnage que ce joueur possède ;
- le MJ connecté exécute la transaction ;
- l'argent est retiré du PJ ;
- l'objet est ajouté à l'inventaire du PJ ;
- le stock et la bourse du marchand sont modifiés côté MJ.

La fenêtre de boutique affiche aussi, côté joueur :

```text
Achat pour : Nom du personnage
```

Si aucun personnage n'est associé au compte, la boutique affiche `Aucun personnage associé`.

`Ember` et `Boutique d'Ember` / `Boutique d’Ember` sont reconnues automatiquement. Les autres marchands peuvent toujours être activés avec :

```js
await game.pf2eValToolkit.merchantTokens.enable(actor);
```

`Maj` + double-clic sur le Token reste disponible au MJ pour ouvrir la fiche Loot normale.

## v0.22.4 — Correctif blocage côté joueur

Correction d'un blocage possible à l'ouverture de PF2e Merchant côté joueur.

La v0.22.3 observait tout le DOM Foundry afin d'ajouter la ligne `Achat pour : <PJ>`.
Cette observation pouvait se déclencher elle-même en boucle lors de la réécriture
du badge et saturer le client joueur.

La v0.22.4 supprime complètement cette observation globale. Le badge est maintenant
injecté par quelques tentatives temporisées uniquement après l'ouverture du marchand.

Le reste du comportement v0.22.3 est conservé :
- joueur en Observateur du marchand ;
- contrôles MJ cachés par PF2e Merchant ;
- achat relayé au MJ connecté ;
- personnage acheteur choisi via `game.user.character`, avec fallback sur un PJ possédé ;
- traduction française conservée.

## v0.23.0 — Achat natif + moteur Bravade

### Marchands PF2e natifs

Les Loot Actors en mode `Merchant` affichent maintenant côté joueur un bouton
**Acheter** sur chaque ligne d'objet.

Le bouton ne réimplémente pas l'économie PF2e : il appelle le workflow natif
`ActorSheetPF2e.moveItemBetweenActors()`.

Cela conserve donc :
- le dialogue PF2e de quantité ;
- le calcul du vrai prix de l'objet ;
- le contrôle des fonds ;
- le retrait automatique des pièces au PJ ;
- le paiement du marchand ;
- le transfert / empilement natif de l'objet.

Le personnage acheteur est :
1. le personnage assigné au compte Foundry (`game.user.character`) ;
2. à défaut, l'unique personnage possédé par l'utilisateur.

Si plusieurs personnages sont possédés et qu'aucun n'est assigné, le Toolkit
refuse de deviner et demande d'assigner le personnage actif.

### Bravade — contexte PF2e générique

Le Toolkit ne maintient plus de liste codée en dur par style de Bretteur.

Il lit les Rule Elements structurés présents sur le personnage :
- `ItemAlteration` ajoutant le trait `bravado` à une action ;
- `RollOption` fournissant `item:trait:bravado` pour une action.

Pour toute action exécutée depuis le navigateur du Toolkit et détectée comme
Bravade, le Toolkit transmet désormais à `Action.use()` :

```text
item:trait:bravado
self:action:trait:bravado
```

PF2e 8.3.0 fusionne ces options avec les roll options natives de l'action. Les
Rule Elements du personnage restent donc la source de vérité. Cela permet
notamment à `Combattant stylé` de reconnaître correctement le test et
d'appliquer son bonus de circonstances lorsque ses propres prédicats sont
satisfaits.

Le post-traitement Panache existant utilise le même détecteur :
- Bravade réellement accordée au personnage ;
- rencontre de combat commencée ;
- personnage présent dans le combat ;
- réussite ou réussite critique ;
- Panache absent ;
- application de l'effet officiel Panache.

Les actions lancées hors du navigateur du Toolkit ne sont pas interceptées par
ce moteur dans cette version.

## v0.23.1 — Bravade : correction de Se produire

Correction du cas Danseur de combat / `Se produire`.

La cause était différente de la détection de Bravade : l'action PF2e `Perform`
n'a pas de DD générique fixe. Sans DD, PF2e peut produire un jet mais aucun
degré de réussite (`success`, `criticalSuccess`, etc.). Le Toolkit refusait
donc correctement de deviner une réussite, mais ne pouvait pas accorder le
Panache.

Pour un personnage possédant `Représentation fascinante` :
- si exactement une cible est sélectionnée, `Se produire` utilise maintenant
  le DD de Volonté de cette cible ;
- PF2e renvoie alors un vrai degré de réussite ;
- sur réussite / réussite critique pendant une rencontre de combat, l'effet
  officiel Panache est appliqué.

Le trait `bravado` est désormais aussi transmis à PF2e comme vrai trait
d'action, en plus des roll options. Cela permet à PF2e d'afficher le trait et
de générer lui-même `item:trait:bravado`.

La détection Bravade est renforcée :
1. `Déplacement acrobatique` reste un invariant de la capacité Panache ;
2. les traits préparés sur les Actions de l'Actor sont lus directement ;
3. les `ItemAlteration` et `RollOption` structurés restent le fallback générique.

Le Toolkit ne donne jamais automatiquement Panache à un jet Bravade sans
degré de réussite connu.

## v0.24.0 — Onglet États & conditions

Un nouvel onglet est ajouté aux fiches de personnages, à côté de l'onglet
Actions guidées.

L'onglet charge dynamiquement les Conditions depuis le compendium officiel
`pf2e.conditionitems`. Le Toolkit ne copie donc ni les règles ni les
traductions : les noms, descriptions, liens et mises à jour proviennent
directement de la version PF2e installée.

Organisation proposée :

```text
Visibilité & sens
Position & entraves
Économie d’actions
Mental & comportement
Affaiblissements
Survie & blessures
Attitudes sociales
Autres états
```

Une condition ajoutée plus tard par PF2e qui n'est pas encore connue du
classement apparaît automatiquement dans `Autres états`.

Fonctions :
- recherche instantanée ;
- sections repliables + tout déplier / tout replier ;
- résumé court de chaque condition ;
- clic sur la condition : règle PF2e complète directement dans l'onglet ;
- bouton livre : ouverture de la fiche officielle de la condition ;
- les conditions actuellement actives sur le personnage sont mises en
  évidence ;
- bandeau `Sur le personnage` avec accès rapide aux conditions actives ;
- les conditions à valeur affichent leur valeur (`Effrayé 2`, etc.).

## v0.24.1 — États compacts

L'onglet `États & conditions` reprend maintenant la densité visuelle de
l'onglet Actions :

- icônes officielles limitées à 22×22 px ;
- lignes d'environ 29 px ;
- deux colonnes ;
- plus de résumé sur deux lignes dans la vue principale ;
- le résumé reste disponible au survol ;
- clic sur la ligne pour déplier la règle complète ;
- bouton livre compact à droite ;
- conditions actives affichées sous forme de badges textuels compacts.

L'objectif est de pouvoir parcourir rapidement les états sans transformer
chaque condition en grande carte illustrée.

## v0.25.0 — XP cumulative de carrière

Le Toolkit ajoute une surcouche d'XP destinée à la table ouverte sans
remplacer les données mécaniques PF2e.

Principes :
- le vrai niveau reste `system.details.level.value` ;
- l'XP cumulative est stockée dans un flag du module ;
- le niveau est automatiquement synchronisé avec le seuil atteint ;
- la zone d'XP native de la fiche est remplacée visuellement par l'XP carrière ;
- aucune classe ou méthode PF2e n'est monkey-patchée ;
- les mises à jour passent par `Actor.update()` et les hooks Foundry ;
- une modification manuelle du niveau recale automatiquement l'XP carrière.

Exemple au niveau 11 :

```text
84 500 / 105 000 XP
```

Le champ accepte également des deltas :

```text
+300
-50
```

Le réglage monde `XP de carrière (table ouverte)` permet de désactiver la
surcouche.

Voir `CAREER-XP.md` pour l'architecture complète et l'API.

## v0.25.1 — XP carrière indicative uniquement

- XP carrière séparée dans les flags du Toolkit ;
- affichée à la place de l'XP PF2e sur la fiche ;
- joueurs en lecture seule ;
- MJ peut saisir temporairement la valeur ;
- aucune modification de l'XP native PF2e ;
- aucune modification du niveau PF2e ;
- niveau théorique affiché uniquement à titre informatif.

## v0.26.0 — XPC synchronisée depuis l’API

L’XPC est calculée depuis les séances de l’API PF2 / SQLite. Le Toolkit ne
crée ni ne modifie de Journal Foundry pour ce registre ; la macro déclenche une
synchronisation complète depuis l’API.

```js
game.pf2eValToolkit.careerXp.get(actor);
```

## v0.27.0 — Illustrations officielles des scénarios

L'importeur accepte maintenant un champ optionnel `image` sur une définition
Actor :

```json
{
  "key": "vengeant-thorn-12",
  "name": "Vengeant Thorn — sous-tier 1–2",
  "type": "reference",
  "uuid": "Compendium.…",
  "image": "modules/pf2e-val-toolkit/assets/scenarios/PFS-S01-04/vengeant-thorn.webp"
}
```

Lors du clonage d'un Actor de compendium, cette image remplace uniquement :

```text
Actor.img
Actor.prototypeToken.texture.src
```

Les statistiques et toutes les données mécaniques continuent de provenir de
l'Actor PF2e officiel.

Un réimport applique aussi l'image aux Actors déjà clonés : il n'est donc pas
nécessaire de supprimer puis recréer le dossier du scénario.

### S01-04 — Bandits d’Immenwood

Les illustrations officielles disponibles aux pages d'art du PDF ont été
extraites et intégrées au module sous :

```text
assets/scenarios/PFS-S01-04/
```

Arts inclus : écureuil rabique, druide halfelin, loup, tourbillon vivant,
pince des récifs, éclaireur diable des mers et Vengeant Thorn.

Les variantes de sous-tier partagent la même illustration lorsqu'elles
représentent le même personnage ou la même créature.

## v0.28.0 — Cartes de scénario

Le JSON peut maintenant déclarer un `assets.root` et des `maps`.

Les images relatives sont résolues depuis `assets.root`; les chemins absolus
Foundry (`modules/`, `worlds/`, `systems/`) et les URL restent compatibles.

Chaque map crée une vraie Scene Foundry, rangée sous l'arborescence MJ du
scénario. Les rencontres du Journal affichent un lien direct vers leur Scene,
et une page `Cartes` liste toutes les cartes du scénario.

La réimportation met à jour le fond / dimensions / grille de la Scene mais ne
supprime pas ses documents embarqués (Tokens, murs, lumières, dessins, notes).

Pour S01-04, quatre cartes sont fournies :
- A — taverne / écuries ;
- B1 — Immenwood ;
- B2/B3 — route de l'Immenwood ;
- C — Haute Côte.

Les images ont été normalisées pour une grille exacte de 50 px = 5 ft.

### Préparation au futur paquet JSON + assets

Pour cette version les images restent dans le Toolkit, mais le schéma n'en
dépend plus : `assets.root` est le seul point d'ancrage. Une future version
pourra donc importer un ZIP/dossier contenant le JSON et ses assets dans le
monde Foundry, puis utiliser exactement le même JSON.

## v0.29.0 — Import JSON ou paquet ZIP

La même commande accepte désormais :

```js
game.pf2eValToolkit.importScenario();
```

### JSON

Un `.json` fonctionne comme avant. Aucun asset n'est extrait. Si le JSON ne
contient pas d'images/cartes, le Toolkit importe simplement Actors + Journal et
les Actors référencés conservent l'art natif PF2e.

### ZIP complet

Convention :

```text
scenario.zip
├── scenario.json
└── assets/
    ├── vengeant-thorn.webp
    ├── ...
    └── maps/
        ├── a-taverne.webp
        └── ...
```

Le Toolkit lit le JSON, extrait les assets et les envoie dans :

```text
worlds/<world-id>/pf2e-val-toolkit/scenarios/<scenario-id>/
```

Puis il utilise ce dossier comme `assets.root`.

Les illustrations de PNJ/créatures fournies par le paquet deviennent, dès la
création :
- le portrait de l'Actor ;
- l'image de son prototype Token.

Les cartes fournies créent les Scenes définies dans `maps`.

### Scenes

Les Scenes importées sont des cartes de table simples :
- vision Token désactivée ;
- brouillard d'exploration désactivé ;
- obscurité 0 ;
- aucune Ambient Light créée ;
- aucune playlist / son ;
- aucune météo.

Donc un joueur voit toute la carte lorsqu'elle est activée.

La réimportation ne supprime pas les Tokens, murs, lumières, dessins ou notes
ajoutés manuellement par le MJ.

Les assets S01-04 ne sont plus stockés dans le Toolkit en v0.29.0 : ils sont
dans le paquet de scénario ZIP.

## v0.29.1 — Barre d'onglets compacte

La fiche personnage PF2e reçoit un petit ajustement visuel :

- le large libellé `Personnage` au début de la barre est supprimé ;
- si ce libellé correspond au premier onglet, il devient une simple icône
  personnage avec tooltip ;
- les onglets PF2e, Actions guidées et États sont centrés ensemble ;
- les onglets ajoutés par le Toolkit gardent une largeur fixe compacte.

L'objectif est de faire tenir l'onglet États sans devoir agrandir la fiche.

## v0.29.2 — Correction cartes Foundry V14

Foundry V14 stocke désormais le fond d'une Scene sur son document `Level`.
L'ancien `Scene.background` n'est plus la donnée canonique.

L'importeur :
- crée/met à jour la Scene ;
- récupère son `firstLevel` ;
- écrit l'image dans `Level.background.src` ;
- crée un Level s'il n'existe exceptionnellement pas ;
- conserve vision Token désactivée, fog désactivé et obscurité 0.

Réimporter un ZIP déjà extrait suffit : les quatre fichiers WebP déjà présents
dans le dossier du monde sont réutilisés et les Scenes existantes reçoivent
leur fond correctement.

## v0.30.0 — version nettoyée

Cette version repart de la dernière version réelle du dépôt (`0.29.2`) et
remet la numérotation à plat.

- XPC maître : `flags.pf2e-val-toolkit.xpc`.
- progression selon la courbe historique cumulée, pas `XPC / 1000`;
- aucune reconstruction d'XPC depuis le niveau/XP PF2;
- XPC recalculée depuis l'API des résumés au chargement par un MJ ;
- Hunt Prey custom supprimé;
- Panache/Bravade/Aboutissement assuré custom supprimés;
- grilles de cartes mesurées (`columns`, `rows`, `bounds`) + ancien
  `grid.size`;
- Foundry V14 : offsets via `Scene.shiftX/shiftY`, fond via
  `Scene.firstLevel.background.src`;
- scènes importées toujours totalement visibles.

## v0.35.0 — Tokens PNJ et PF2e HUD

- Les noms des PNJ sont affichés pour tous et les doublons d’un même Actor
  reçoivent un suffixe (`Gobelin A`, `Gobelin B`, etc.) sans écraser les noms
  personnalisés.
- PF2e HUD peut trier localement la sidebar Compétences et masquer les doublons
  de « Se souvenir » lorsque son action générique native est disponible.

## 0.36 — Effets rapides et contexte de cible

- Les liens vers des **Conditions** et **Effects** PF2e dans les cartes de chat reçoivent un bouton 🎯 pour les appliquer aux tokens ciblés.
- Une Condition peut être appliquée sans durée ou via un petit minuteur (1 round, 3 rounds, 1 minute ou durée personnalisée). Le Toolkit utilise la Condition PF2e officielle dans un Effect technique invisible ; il ne recode pas la mécanique de la Condition.
- Les Effects PF2e existants sont appliqués tels quels, avec leurs Rule Elements et leur durée native.
- L'onglet **États & conditions** sert aussi de palette de secours grâce au même bouton 🎯.
- Un bloc **Contexte contre la cible** rend visibles quelques mécanismes que PF2e calcule sans poser de statut : prise en tenaille (via le calcul PF2e natif), condition Dépourvu explicite, marques PF2e et distance. Ce bloc est volontairement non exhaustif.
- Si un joueur cible un acteur qu'il ne possède pas, Socketlib est utilisé pour demander au client MJ d'appliquer l'effet. Sans Socketlib/MJ connecté, l'application est refusée proprement.


## v0.43.0 — Capacités quotidiennes des familiers

Dans la fiche d'un familier PF2e, le bouton **Capacités** ouvre un sélecteur
construit à partir du compendium officiel `pf2e.familiar-abilities`. Le module
utilise le **maître lié** (`system.master.id`) et le compteur PF2e calculé
`master.system.attributes.familiarAbilities.value`, réserve la capacité imposée
par le patron *Tisseur de fils* (Tsuyi) et affiche les choix libres.

Les règles techniques actuellement vérifiées : dépendance *Livreur d'objet* →
*Dextérité manuelle*, *Élémentaire* → *Résistance*, réserve de focalisation,
capacités alchimiques et seuils de rang pour Batterie de sorts et Incantation.
L'écran signale explicitement que **le contrôle n'est pas exhaustif** : certains
prérequis textuels ou d'accès restent à arbitrer par le MJ. Il ne déduit
**aucune capacité obligatoire de l'apparence** du familier. Les capacités
personnalisées déjà présentes hors compendium sont conservées.

**Correction ponctuelle Sashka** : à la prochaine ouverture du monde par un MJ
avec le toolkit actif, la migration vérifie son acteur par identifiant et nom,
puis remplace son don « Dévouement : Maître familier » (emplacement de classe
de niveau 2) par le don de classe « Familier » de l'ensorceleur, sans écraser
d'autres données. Si la source officielle est introuvable, elle s'arrête et
affiche une erreur ; elle ne supprime jamais le don initial sans création
réussie du nouveau. Cette migration est idempotente.

## v0.43.1 — Filtrage, détails et favoris familiers

Le sélecteur masque par défaut les capacités dont les restrictions reconnues
ne sont pas satisfaites (les capacités actuellement sélectionnées restent visibles
pour permettre de corriger une configuration invalide). Une case permet de
afficher toutes les capacités. Chaque entrée propose une description dépliable
et une étoile pour gérer des favoris persistants, propres au familier, stockés
dans son flag `pf2e-val-toolkit.familiarFavorites`. Un filtre « favoris
uniquement » est également disponible. Si une fiche contient trop de capacités,
le compteur explicite l'excès et la validation reste bloquée jusqu'à correction.

## v0.43.2 — Descriptions familiers sans débordement

Descriptions converties avec `TextEditor.enrichHTML` pour résoudre les UUID
Foundry et rendre les liens cliquables. Largeur du dialogue fixe et contrainte
à l'écran, avec retour à la ligne dans les détails. La case « Afficher les
informations » (désactivée initialement) ouvre ou referme toutes les descriptions ;
les boutons individuels restent disponibles.

## v0.43.3 — Capacités imposées réellement inscrites sur le familier

Pour le patron *Tisseur de fils*, la capacité `familiar-of-balanced-luck` est
retrouvée dans le compendium officiel et automatiquement ajoutée à l'acteur
familier lors de l'ouverture du sélecteur par son propriétaire, si absente.
Elle est exclue des choix quotidiens et du quota libre, ne peut pas être retirée
à l'enregistrement et n'est jamais dupliquée. Le nombre de choix libres reste
égal au maximum PF2e moins les capacités imposées. Les familiers sans capacité
imposée restent inchangés.

## v0.43.4 — Accès au sélecteur dans la fiche familière

Le bouton « Préparer » est placé dans l'en-tête de la section **Capacités**,
à côté du bouton PF2e natif « Naviguer », au lieu de la barre de fenêtre.
Il est injecté lors du rendu de la fiche et ne modifie pas les templates PF2e.

## v0.44.0 — Pilotage LiveKit A/V par le MJ

- Sous Foundry 14 + LiveKit AVClient 0.6.8, un bouton **Communications MJ**
  (icône A/V, outils de tokens) ouvre les trois modes : **Arrêt complet**,
  **Audio uniquement** et **Audio + vidéo**.
- Source de vérité unique : `core.rtcWorldSettings.mode` (0, 1, 3) ;
  synchronisation native Foundry pour tous les clients et les arrivants tardifs.
  Le contrôle est accessible seulement aux GM, indépendant de début/fin de séance.
- Première installation : les communications passent à **Arrêt complet**
  (flag mondial `pf2e-val-toolkit.avControlInitialized`). Cet arrêt
  initial interrompt une communication éventuellement en cours ; prévoir le
  premier rechargement en dehors d'une conversation. Les nouveaux chargements
  démarrent avec les micros coupés et les caméras masquées pour chaque joueur.
- Le mode audio seul empêche la publication vidéo ; l'arrêt complet
  déconnecte LiveKit et libère localement les pistes audio/vidéo. À la
  réactivation, les périphériques restent privés jusqu'à une action du joueur.
  Entre deux modes actifs, un micro volontairement activé reste actif.
- Option indépendante **Masquer les panneaux vidéo** : masque l'image,
  conserve les contrôles audio et le flux éventuel. L'état du monde est
  `pf2e-val-toolkit.avHideVideoPanels`.
- Infobulles des commandes de caméra : au-dessus, avec un délai de 700 ms,
  sans interception des clics.
- La synchronisation agit sur les **clients Foundry chargés avec le toolkit** ;
  elle ne constitue pas une règle de sécurité imposée aux clients LiveKit
  externes ni une révocation cryptographique des jetons.
- Tests locaux sans serveur : `node pf2e-val-toolkit/tests/livekit-mj-controls.mjs`.
  L'essai end-to-end multi-clients dans un navigateur Foundry reste nécessaire.

## v0.44.1 — Capture audio/vidéo différée

Le démarrage d'une session LiveKit ne demande plus immédiatement l'accès
aux périphériques lorsque les réglages locaux sont « micro coupé / caméra
masquée ». L'acquisition est différée jusqu'au premier choix volontaire du
joueur (boutons Foundry ou push-to-talk lorsque le micro a été autorisé).
Une activation de caméra réutilise `changeVideoSource` et une activation du
micro `changeAudioSource` sans patcher les fichiers du module LiveKit tiers.

## v0.44.2 — Réactivation A/V et barre d'outils MJ dédiée

- Les commandes **Communications MJ**, **Groupe actif**, **Créer un PNJ rapide**
  et **Improviser une rencontre** résident dans une nouvelle catégorie **Outils MJ**
  des commandes de scène, distincte des tokens (MJ uniquement). Les callbacks
  d'origine sont conservés, les boutons ne sont pas dupliqués.
- Lorsqu'une tentative LiveKit échoue, le client affiche une erreur explicite
  et permet de **réessayer en cliquant sur le même mode**, sans imposer un détour
  par « Arrêter tout ». La réussite locale est annoncée après confirmation de
  `AVMaster.connect()`, et non à la seule écriture de la configuration.
- Tests : `node pf2e-val-toolkit/tests/livekit-mj-controls.mjs` et
  `node pf2e-val-toolkit/tests/mj-scene-controls.mjs`.

## v0.44.3 — Compatibilité LiveKit v1.9.4 / RTC legacy

Le serveur LiveKit installé utilise `livekit/livekit-server:v1.9.4` et ne
propose pas `/rtc/v1` (`/rtc/v1/validate` renvoie 404), contrairement au
client `livekit-client` 2.19.x embarqué par `avclient-livekit` 0.6.8.
Le toolkit positionne maintenant `liveKitRoom.options.singlePeerConnection = false`
**lors de la création de chaque Room**, avant `connect()`. Cela utilise
directement le signalement `wss://livekit.l7r.fr/rtc` et évite les échecs
potentiels du repli automatique v1→v0, sans modifier le module tiers ni
redémarrer le serveur. Après une mise à jour du serveur vers une version
compatible `/rtc/v1`, réexaminer cette contrainte pour profiter du mode
connexion unique. Test de non-régression dans `tests/livekit-mj-controls.mjs`.

## v0.44.4 — Premier affichage du dock A/V après démarrage manuel

Dans Foundry 14, `CameraViews` est une `ApplicationV2` et ne dessine pas sa
première fenêtre avec `render()` sans `{force:true}`. Lorsque le monde
démarrait en mode **Arrêt complet**, LiveKit pouvait ensuite établir une
connexion valide mais l'interface des caméras/micros restait invisible.

À la connexion réussie, le toolkit attend maintenant `ui.webrtc.render({force:true})`.
À l'arrêt global, il ferme explicitement le dock existant. Une erreur de
rendu est remontée au MJ au lieu d'annoncer faussement la réussite totale.
Test de régression : `tests/livekit-mj-controls.mjs` couvre le rendu initial
forcé et la fermeture du panneau à l'arrêt.

## v0.44.5 — Réactivation des périphériques après arrêt / reprise

Foundry 14 ajoute implicitement `muted`/`hidden` dans `AVSettings.getUser()`
lorsque `client.isAudioEnabled()` / `isVideoEnabled()` ne trouve pas de piste.
Or le toolkit diffère précisément la création de ces pistes : le clic du joueur
ne pouvait pas passer le test `canUserShareAudio/Video()` et l'acquisition
restait bloquée. Le toolkit utilise désormais l'intention explicite
`rtcClientSettings.users[localUserId].muted/hidden` pour le seul utilisateur
local, tout en conservant les permissions Foundry et la validation des sources.
La capture reste différée et aucune caméra/micro ne s'ouvre automatiquement.
Le drapeau de diffusion audio de LiveKit est aussi réinitialisé à l'arrêt,
ce qui évite un court-circuit au prochain démarrage.

Test de non-régression : émulation de `AVSettings#getUser()` v14 puis cycle
**arrêt → relance → activation individuelle** dans
`tests/livekit-mj-controls.mjs`.

## v0.44.6 — Proposition d’activation des périphériques à l’arrivée

Quand le joueur ouvre Foundry et rejoint une session LiveKit autorisée par le
MJ, une fenêtre propose une activation **volontaire** des périphériques
initialement coupés :

- Mode MJ « Audio uniquement » : **Activer le micro** ou **Refuser**.
- Mode MJ « Audio + vidéo » : **Activer le micro**, **Activer micro et caméra**
  ou **Refuser**. Si la permission audio n'existe pas, une option caméra
  seule est présentée à la place, lorsqu'elle est autorisée.
- En mode « Arrêt complet », sans connexion LiveKit établie ou si le joueur
  a déjà un périphérique actif : aucune fenêtre.

Le refus, la fermeture de la fenêtre et la touche Échap ne changent aucun
réglage : le joueur peut activer ensuite le micro ou la caméra dans Foundry.
La proposition est présentée **une seule fois par chargement de page** (y
compris si l'autorisation MJ arrive après l'ouverture de la page), jamais
à chaque rendu ou bascule de mode. Un changement d'autorisation par le MJ
pendant l'affichage de la fenêtre est revérifié avant toute activation.

Le popup s'appuie sur `AVSettings#set('client', 'users.<id>.muted/hidden',
false)` et les mécanismes natifs du module LiveKit ; aucune piste ne se crée
avant l'accord explicite. Les modes vocaux du joueur (dont push-to-talk)
restent inchangés. Tests : `tests/livekit-join-consent.mjs`.

## v0.44.9 — Responsabilités du Toolkit et XPC

Le Toolkit ne crée ni ne répare de personnage nommé au chargement du monde.
Les données et ajustements ponctuels des personnages, familiers et sorts
relèvent des documents Foundry et de son interface/API habituelle.

Le système XPC ne synchronise que les Actors de type character possédés
par un joueur (propriété native hasPlayerOwner). Les fiches de personnages
uniquement gérées par le MJ ne sont plus réécrites depuis les résumés des PJ.
Test : tests/xpc-progression.mjs.

## v0.44.10 — Nettoyage ponctuel des cartes, autorisé par le MJ

Traitement temporaire `scripts/map-maintenance-once.js`, déclenché lors de l'arrivée du MJ actif dans le monde `test-pf2`, **une seule fois** via la préférence de monde `mapCleanupOneTime20261104`. Il recalcule les groupes de doublons Racooze par dossier, slug, scène source, variante, fingerprint, taille et grille ; conserve l'exemplaire avec le plus de contenu MJ, puis supprime les copies strictes. La suppression utilise les APIs Foundry et télécharge une sauvegarde JSON ; aucune écriture directe de LevelDB. Il traduit aussi les scènes et dossiers via `scripts/map-maintenance-translations.json` sans modifier les chemins d'images ni les IDs Racooze. Un rapport est téléchargé et conservé dans la préférence de monde. L'opération est désactivée après réussite et le code temporaire devra être retiré du Toolkit après contrôle.

Tests : `tests/map-maintenance-once.mjs` ; syntaxe JS vérifiée. Au 4 novembre 2026, le relais ne voit pas de client Foundry actif : **installation déployée, opération dans le monde pas encore exécutée**. L'absence de session MJ implique une connexion/recharge pour que le traitement démarre.


## v0.44.12 — Partager le portrait d'un personnage dans le chat

Le MJ dispose d'un quatrième bouton **Partager le portrait dans le chat** (icône de partage), **en bas à gauche de l'image** sur les fiches d'Actor PF2e. Le bouton apparaît au survol, en face du bouton natif « Voir l'image ». Les contrôles Tokener et Quick Upload restent inchangés.

- Un clic publie l'illustration de `Actor.img` dans le **chat public Foundry** pour les joueurs ; aucun autre renseignement de la fiche, nom de monstre ou identifiant d'Actor n'est inséré dans le message.
- Les images horizontales comme verticales sont dimensionnées sans recadrage (`max-width: 100%`, `object-fit: contain`).
- Le bouton est **réservé au MJ**, sans permission pour les joueurs ; il ne modifie ni l'Actor, ni le portrait, ni le token.
- Si le portrait n'est pas partageable, une notification locale avertit le MJ au lieu de publier un message cassé.
- Code : `scripts/portrait-chat-share.js` et `styles/portrait-chat-share.css`. Tests : `tests/portrait-chat-share.mjs`.

**Attention :** le nom ou l'identité du monstre ne sont pas ajoutés au texte du chat, mais le **chemin du fichier image peut lui-même contenir un nom révélateur**. Prévoir un nom de fichier neutre pour une créature dont l'identité doit rester cachée.


## v0.44.13 — Coffres personnels et coffre du groupe à la Loge des Éclaireurs (PR)

Sur **La Loge des Eclaireurs**, le Toolkit ajoute au bout de chaque ligne d'objet physique de l'inventaire d'un PJ :

- **Coffre personnel** (icône petite boîte) : envoie la pile vers le coffre lié à ce PJ.
- **Coffre du groupe** (icône de boîtes empilées) : envoie la pile au coffre commun.
- Sur une fiche de coffre personnel ou collectif, **Récupérer** (icône main) renvoie l'objet dans l'inventaire du PJ actif.

**Un clic transfère la pile entière ; Maj + clic transfère une seule unité.** La fiche conserve les boutons natifs Porter, Éditer et Supprimer. Les transferts utilisent la fonction native de PF2e, transferItemToActor(), avec fusion des piles et relais MJ natif lorsque le coffre est accessible en tant qu'observateur. Les objets à quantité nulle et les contenants remplis sont refusés. Le Toolkit ne réimplémente pas les transferts et ne modifie aucun Actor au démarrage.

Les boutons n'apparaissent que si **la scène actuellement affichée** est la Loge (identifiant dans lodgeSceneId). Un joueur doit utiliser le **PJ actuellement assigné à son compte Foundry** (game.user.character) ; pas de déduction d'un autre personnage qu'il possède. Un joueur ne peut envoyer un objet qu'au coffre personnel de ce personnage ou au coffre commun, et récupérer des objets que depuis son coffre ou le coffre commun. Un MJ peut administrer les PJ et leurs coffres.

### Association sans nouvelle intervention technique

L'association automatique fonctionne avec la convention de noms déjà utilisée :

- PJ : « Jilkra (Jupi) » → Actor loot « Coffre de Jilkra ».
- PJ : « Ruhtra (Arthur) » → Actor loot « Coffre de Ruhtra ».

Les accents et la casse sont normalisés. En cas de zéro ou plusieurs correspondances, l'action n'est pas proposée. **Aucun identifiant de PJ ou de propriétaire n'est figé dans le code.**

Pour des noms différents, un MJ peut aller dans **Paramètres du module → PF2e Val Toolkit → Coffres : associations manuelles (JSON)** et saisir par exemple :

    {"4N3WqzZHJ5KTTINr":"UdzbGJTIsO5Xf4RY"}

Les identifiants sont ceux de l'Actor du PJ et de son coffre. Pour un nouveau PJ, créer un Actor loot « Coffre de [nom du PJ] », attribuer le propriétaire individuel et placer un token dans la Loge : la prochaine ouverture de sa fiche suffit, sans modifier le Toolkit.

Autres paramètres de monde modifiables par le MJ : lodgeSceneId (scène) et lodgeGroupChestId (coffre collectif). Les valeurs initiales pointent vers les identifiants Foundry actuels du monde test-pf2.

### Permissions / limites

Les **12 coffres personnels** de La Loge des Eclaireurs ont été corrigés dans Foundry le 5 novembre 2026 par l'API Document : propriété générale à 0, en conservant le propriétaire (niveau 3) et le MJ. La propriété n'est donc plus accordée à tous les joueurs. Le coffre commun est un Actor loot visible avec accès général Observateur (niveau 2), permettant les transferts natifs supervisés par un MJ connecté.

Foundry applique les permissions documentaires **par compte utilisateur**, pas par personnage assigné. Le Toolkit bloque ses boutons lorsque le personnage actif ne correspond pas, mais cette restriction d'interface ne remplace pas un verrou serveur : un utilisateur encore propriétaire d'un coffre peut interagir par les outils natifs. Une interdiction stricte selon le personnage actif, y compris hors de l'interface Toolkit, demanderait un contrôle moteur/serveur distinct. L'implémentation actuelle privilégie les permissions natives sans patch invasif.

Tests automatisés : node pf2e-val-toolkit/tests/lodge-stashes.mjs. Après fusion de la PR, recharge Foundry, ouvre la Loge, teste un transfert avec un compte joueur et un MJ en ligne, puis contrôle le retrait et l'accès à un coffre d'un autre joueur.

## Placement du groupe actif sur une scène (v0.44.14)

Dans **Groupe actif**, le bouton **Placer les absents sur la scène** permet désormais au MJ de cliquer sur le point où placer le groupe. Les PJ encore absents sont regroupés autour du point choisi (grille respectée et position limitée à la zone de scène). **Échap** ou **clic droit** annule sans rien créer. Les PJ déjà présents ne sont pas dupliqués.

## v0.44.15 — Présentations Discord sans doublons

Le backend envoie désormais les présentations de la commande personnage
directement dans le chat Foundry via le relais, indépendamment d'un navigateur
MJ. Le toolkit reconnaît l'identifiant de chaque présentation aussi bien
dans son ancien flag de ChatMessage que dans le marqueur HTML ajouté par
la publication serveur. Une présentation existante est actualisée, pas
republiée. En cas d'absence de Foundry, une file serveur SQLite durable
réessaie la livraison. Test de détection client :
node pf2e-val-toolkit/tests/discord-character-chat.mjs.

### v0.44.16 — PF2e HUD V14 : correction des menus des joueurs (8 novembre 2026)

L'intégration précédente ajoutait directement trois boutons d'intermède
dans le contenu interne de la sidebar Extras de PF2e HUD 2.55.2.
Sur certains écrans, ces boutons débordaient sur le HUD et la hotbar,
notamment avec Pépin. Le tri et le masquage manuel d'actions dans la
sidebar Compétences déplaçaient aussi les éléments natifs de PF2e HUD et
risquaient d'interférer avec les menus des personnages.

**Correctif de compatibilité :** plus aucune injection de boutons ni
réorganisation des éléments HTML de PF2e HUD. Les anciens boutons injectés
sont masqués par CSS et supprimés lors du rendu des sidebars. Les anciens
réglages de tri/regroupement sont masqués. Aucun personnage, macro native,
historique de jet ni réputation n'est modifié par ce correctif.

Les formulaires d'intermède restent accessibles par les **macros natives**
de Foundry, que le joueur peut placer dans Extras par le glisser-déposer
prévu par PF2e HUD. Le Toolkit expose sur son API
game.modules.get("pf2e-val-toolkit").api.openInterludeActivity(actor, kind).

Exemple de code d'une macro Script pour **Créer un contact** :

    const personnage = typeof actor !== "undefined" ? actor :
      (canvas.tokens.controlled[0]?.actor || game.user.character);
    await game.modules.get("pf2e-val-toolkit").api.openInterludeActivity(personnage, "create");

Remplacer le dernier argument par "maintain" pour **Entretenir un
contact**, ou "community" pour **Rendre service à une communauté**.
Les deux premiers nécessitent le don Animal social (Hobnobber).
La propriété du personnage reste obligatoire. Les jets ne modifient
jamais automatiquement les réputations du wiki.

Tests : interlude-hud-v14.mjs et interlude-actions.mjs.

### v0.44.18 — Étudier un thème astral

L’activité `openInterludeActivity(actor, "horoscope")` lance directement
le test natif d’Occultisme du personnage, sans formulaire, DD, cible,
message supplémentaire ni écriture wiki. Elle est accessible au
propriétaire du personnage ou au MJ.

Pour Eryn, créer une macro Script native « Étudier un thème astral »
réservée à son propriétaire et au MJ, puis l’ajouter à Extras par le
mécanisme natif du HUD. La macro vérifie le personnage concerné ; le
Toolkit reste générique. Ne pas injecter de bouton dans le DOM du HUD.

### v0.44.19 — Contacts de Pépin

Le raccourci `maintain` affiche désormais « Entretenir un contact ».
Les macros natives déjà créées conservent leur fonctionnement ; leur nom
affiché dans Extras doit également être renommé dans Foundry.

### Versements de fin de séance (0.44.20)

Le MJ actif de `test-pf2` interroge la file SQLite des pièces toutes les 30 secondes via la clé de synchronisation Discord/Foundry existante. L'opération utilise `actor.inventory.addCoins` sans autoriser `execute-js`. La réservation et le flag `sessionCoinAwards` par séance/PJ protègent des doubles versements ; les opérations ambiguës ne sont jamais rejouées automatiquement. La console MJ peut relancer uniquement la synchronisation (`game.modules.get('pf2e-val-toolkit').api.syncSessionCoins()`), sans rejouer les pièces déjà versées. Voir `docs/pf2/discord-session-end.md`. Test : `node pf2e-val-toolkit/tests/session-coin-awards.mjs`.


## v0.44.25 — Formes quotidiennes de Prisme

Les neuf formes de la Chasse Sauvage apparaissent automatiquement dans **Préparer**, uniquement sur les Actors de type familier nommés exactement `Prism` ou `Prisme` (majuscule initiale). Aucun bouton d'activation. Le choix du jour est enregistré par Actor (flag `familiarHuntForms.form`). Les autres familiers gardent le sélecteur classique. Seuls le Vol du faucon et du corbeau ainsi que l'Amphibie de la loutre sont verrouillés, décomptés du maximum PF2e. Toutes les capacités des six autres formes sont librement remplaçables. Le chat présélectionne Télépathie tactile et Ambassadeur. Les éventuels emplacements supplémentaires sont libres. Les capacités de patron et personnalisées restent préservées. Annuler ne change ni la forme ni les capacités. Enregistrer utilise les Items du compendium PF2e et change le portrait de l'Actor et du prototype de token ; les tokens de scène déjà placés ne sont pas réécrits. Les illustrations fournies par le MJ sont incluses dans le module. La genette présélectionne Escalade et Vision dans le noir, toutes deux facultatives. À la première ouverture par un propriétaire, le Toolkit ajoute les capacités de toutes les formes aux favoris existants (flag `familiarHuntFavoritesVersion`) ; les modifications ultérieures des favoris restent libres.

Déplacement rapide (vol) est présélectionné via le ChoiceSet natif. Le chien présélectionne Vision des âmes et Partage des sens ; le loup, Démonstration menaçante et Écholocalisation ; le renard, Fouisseur et Perception des vibrations. Compétent n'est plus proposé par défaut, mais les favoris existants sont préservés ; Odorat reste un favori alternatif. La version 2 de l'initialisation des favoris ajoute les nouvelles capacités sans supprimer les précédentes. Les portraits de l'aperçu conservent leur ratio naturel, sans recadrage ; le sélecteur affiche le nom et la spécialité dans la même option (Chat, Chien, etc.). La fenêtre est limitée à la hauteur disponible, la liste défile et les boutons Enregistrer/Annuler restent visibles. Le sélecteur vérifie le prérequis de rang 3 de Médecin (Medic). Lien de sort mineur ne crée pas automatiquement un sort dans le répertoire de l'ensorceleuse ; suivre sa règle textuelle. Aucun point de focalisation n'est accordé automatiquement par le choix de la forme. Test : `node pf2e-val-toolkit/tests/familiar-forms.mjs`. Validation interactive requise avec un compte joueur, notamment les choix natifs et les portraits.

## Épreuves coopératives — 0.44.35

Mise à jour 0.44.36 : cinq accords sur huit constellations, tirage sans répétition ; compteur 0/5, nouvelle constellation uniquement après succès, erreur +5, réduction unique de 10 à la cinquième réussite. Relancer une épreuve après rechargement.

### Utilisation

Foundry V14, monde ouvert avec le MJ actif : outils de jetons → **Épreuves coopératives** (puzzle). Choisir l'opérateur connecté, la durée indicative (600 s), l'intervalle (30 s) et la hausse (5 points). Cliquer sur Démarrer. Les joueurs contrôlent un jeton propriétaire. Pause, reprise, arrêt, ajustement ± et résolution manuelle depuis le panneau MJ ; état monde persistant. Aucun panneau web d'administration.

La pression commence à 7 %, chaque faute ajoute 5 points et chaque première stabilisation retranche 10 points. Pression minimale 0, **pas de maximum et aucun arrêt automatique à 100 % ni au dépassement de durée**. Le chronomètre affiche le dépassement. La réussite automatique requiert les six mécanismes stabilisés. La synchronisation repose sur `game.time.serverTime`. Après mise à jour, arrêter l'ancienne épreuve, recharger tous les clients et en démarrer une nouvelle.

### Mécanismes et notices

| Mécanisme | Règle actuelle |
|---|---|
| Conduits | 3–6 conduits aléatoires ; notice détaillée originale pour 1–6. Liste numérotée, pastilles, état et Isoler/Rétablir. Première règle applicable ; un seul bon conduit isolé. Restaurer sans pénalité ; pas de récompense répétée. |
| Runes | Dix lignes de six symboles recouvrants ; trois séries de quatre symboles à appartenance unique, ordre lu dans la ligne. Trois permutations distinctes, grandes touches et témoins. Erreur : reprise de la série. |
| Pulsations | Quatre lampes sur la scène. Séquence initiale de 4, 700 ms avant le premier signal, 850 ms par pulsation (550 ms allumée), attente 10 s et boucle. Premier double-clic interrompt et compte. Même ordre. Faute : +5, clignotement 3 s, noir 1 s, rediffusion. Inactivité 10 s : reprise sans faute. Séries jusqu'à 12 ; toutes les lampes restent allumées après réussite. |
| Circuit | Labyrinthe 5×5, plan réservé à l'expert, pavé directionnel sans position côté opérateur. Déplacement accepté/refusé ; mur +5 et position inchangée. Réinitialiser à A1 sans pénalité avant réussite. Position visible au MJ. |
| Rose des plans | Douze gemmes, huit constellations possibles ; cinq distinctes tirées au départ. Choix du cardinal puis validation, progression 0/5 à 5/5. Pas de changement périodique ni de pénalité d'inactivité. Après le cinquième accord, demeure stabilisée. |
| Soupape | Une activation −10 points, recharge 60 s, pas de maintien. Première purge compte comme stabilisation ; les suivantes sont possibles jusqu'à la réussite globale. |

Les notices sont des textes d'atelier maison attribués à Wakeiwa Atikak, sans logo décoratif, sans instructions d'interface. Source partagée des règles : `scripts/cooperative-trials/rules.js` ; moteur pur : `engine.js` ; notices : `manuals.js`. Aucun ordre correct des runes ni position du circuit n'est envoyé à l'opérateur dans sa projection d'état.

### Proximité et permissions

Repères de mécanisme : joueurs à 2,5 cases maximum, lampes Simon à 1,5 case (également en test MJ). Notices : 1,5 case et jeton sélectionné même pour le MJ, fermeture si éloignement ; réservé aux experts hors test MJ. La purge appartient à l'équipe experte. Les Notes sont liées à un journal d'ancrage générique ; les véritables journaux de notice restent privés et leur contenu est montré dans une fenêtre dédiée après vérification de proximité. Au démarrage, actualiser les notices et retirer les anciens droits explicites des journaux et pages avec des niveaux numériques NONE (0), jamais de marqueur `ownership.-=` ou de valeur null (diff invalide dans Foundry 14). Relire les droits avant lancement.

Le socket natif et les contrôles d'interface sont conçus pour une table de confiance, pas une barrière de sécurité contre l'inspection du code client ou la falsification de messages. Les textes statiques résident dans le module client.

### Génération et adaptation des salles

- **Créer une salle** : préréglage vierge 2600 × 1900, deux zones, six notices, dix repères de mécanisme ; pas d'Actor.
- **Créer salle illustrée** : nouvelle scène avec carte privée `worlds/test-pf2/images/scenes/agents-dabsalom/rati.png` (1000 × 1136 px ; scène 3000 × 3408, grille 100 px, marge nulle, grille masquée). Vérifier le fichier avant création. Fond enregistré explicitement dans le document Level (V14). Si le fond manque sur une scène existante, **Réparer le fond** renseigne uniquement le niveau initial sans écraser un fond différent.
- Le préréglage illustré place les mécanismes au nord, manuels et purge au sud. Plus de cloison centrale. Obstacles de déplacement uniquement sur les conduits verts et les trois machines centrales ; murs périphériques. Tracé approximatif à contrôler sur la carte. Aucun écrasement de scène, aucun placement de PJ automatique.
- Repères de Notes déplaçables par le MJ avec l'outil Notes. Icônes thématiques agrandies (120 px, 94 px pour les lampes) et nouveaux chemins de textures `-large.svg` pour contourner le cache. Styles chargés explicitement avec version ; dimensions essentielles intégrées aux consoles. Carte du circuit compacte dans le manuel.
- Au premier démarrage sur la salle illustrée existante, ajouter les obstacles manquants (sans supprimer ni déplacer les murs ou les notes). Flag `cooperativeObstaclesV1` pour ne pas restaurer automatiquement les obstacles retirés ensuite par le MJ. Le bouton **Actualiser les repères et obstacles** relance explicitement la mise à jour ; ne pas l'utiliser si l'on souhaite conserver la suppression manuelle d'un obstacle prédéfini. La cloison supprimée n'est jamais ajoutée par cette migration. Aucun changement au simple chargement de Foundry.
- L'illustration privée reste sur le serveur, hors Git. Les nouvelles configurations ne s'appliquent qu'à une épreuve démarrée après rechargement, pas à une partie déjà en cours.

### Vérifications et historique

Tests : `node pf2e-val-toolkit/tests/cooperative-trials.mjs` et contrôle syntaxique du module. Les tests de la 0.44.35 passent : conduits (toutes les combinaisons 1–6), unicité des séries, permutations, Simon, circuit, pression >100 et durée dépassée, rose fixe, purge, permissions, bornes des obstacles. Validation avec deux comptes réels encore nécessaire : proximité, lecture et fermeture, permissions, activation des lampes, rendu CSS, boutons, reprise et obstacles. Le MJ a confirmé le fond de la salle illustrée et retiré la cloison ; installation du module 0.44.35 vérifiée sur le mini-PC le 28 novembre 2026, migration et rendu effectif après cette mise à jour non confirmés.

Historique Git : [#61 prototype](https://github.com/ValerianGuivarch/lsr-nestjs-backend/pull/61), [#62 Simon](https://github.com/ValerianGuivarch/lsr-nestjs-backend/pull/62), [#63 salle illustrée](https://github.com/ValerianGuivarch/lsr-nestjs-backend/pull/63), [#64 proximité](https://github.com/ValerianGuivarch/lsr-nestjs-backend/pull/64), [#65 fond Level](https://github.com/ValerianGuivarch/lsr-nestjs-backend/pull/65), [#66 permissions](https://github.com/ValerianGuivarch/lsr-nestjs-backend/pull/66), [#67 retours MJ](https://github.com/ValerianGuivarch/lsr-nestjs-backend/pull/67). Les anciennes règles (plafond 100 %, arrêt à l'échéance, rotation périodique, purge maintenue, cloison et anciennes interfaces) sont obsolètes.


### 0.44.37 — Intermèdes de Pépin synchronisés avec le wiki

Les macros Extras préexistantes continuent d'appeler `openInterludeActivity(actor, "create" | "maintain" | "community")`.
**Créer un contact** : nom, description et difficulté (DD 15/20/25/30), un jet public de Diplomatie, puis bouton « Créer le contact » proposé uniquement après réussite. Le carnet est mis à jour automatiquement via l'instance MJ connectée.
**Entretenir un contact** : liste des contacts avec leur difficulté et DD ; choix de 1 à 4 jets successifs ; +2/+1/0/−1 selon les degrés de réussite, appliqués une seule fois par message de jet.
**Rendre service à une communauté** : liste des factions visibles et de leurs difficultés depuis le backend, 1 à 4 jets et validation narrative par le MJ avant attribution des points de réputation personnelle.

Une session du MJ doit rester connectée, avec sa clé de synchronisation Foundry déjà configurée. Le joueur ne reçoit pas cette clé et n'a pas de droit d'écriture direct sur l'API du wiki. Les contacts antérieurs sans DD doivent être qualifiés par le MJ avant d'être entretenus. Le carnet wiki affiche les règles et les DD ; les modifications administratives et l'association à une fiche PNJ restent réservées au MJ.

## v0.44.40 — Compatibilité française PF2e Leveler : dons d'archétype-compétence

Le sélecteur Leveler 3.7.9 ne trouvait pas Solo Dancer et des dons similaires en français : le filtre d'archétype cherchait `Dedication` dans les prérequis alors que PF2e les traduit en `Dévouement`. Le Toolkit restaure les candidats dans les catégories « compétence » et « archétype », en laissant les contrôles de niveau, de prérequis et les restrictions de contenu au module d'origine.

Patch léger, sans modification des compendiums ni des fichiers de Leveler, strictement limité à la version testée 3.7.9. Test : `node pf2e-val-toolkit/tests/leveler-french-dedication.mjs`.


### 0.44.42 — Contacts de Pépin : récupérer un jet réussi sans le rejouer

Correction de l'identification des jets PF2e v14 : un message de chat expose
`author.id` (et non nécessairement `user.id`). L'absence de ce contrôle
empêchait l'affichage du bouton de confirmation après un succès.
Le client et le MJ normalisent désormais l'auteur de la même façon.

Pour le jet réussi existant, ouvrir de nouveau la macro **Créer un contact** :
le Toolkit propose **Reprendre ce jet** (sans consommer une autre activité).
Renseigner le nom et la description, puis confirmer « Créer le contact ».
La reprise n'est possible que pour un test de Diplomatie de Pépin identifié
comme création de contact, réussi, vieux de moins de 48 heures ; l'API garantit
qu'un jet ne peut être enregistré qu'une seule fois.

Si la création ne peut pas être synchronisée, un message d'erreur est montré.
L'action de création n'est jamais présentée comme réussie sans confirmation du
backend. La macro reste réservée au propriétaire de Pépin et au MJ.
