# Agents d'Absalom — suivi de campagne

[← Index des campagnes](../../CAMPAGNES.md) · [Absalom et ses institutions](../univers/Absalom.md) · [Fronts transverses](Fronts-de-campagne.md)

> **Statut : adaptation fortement condensée en cours.** La campagne publiée n'est plus destinée à être jouée telle quelle. La continuité maison est un **mini-arc autonome du Festival Radieux** en deux séances, sans Quatuor du Crépuscule.

## État runtime — restructuration du 21 novembre 2026

La base de données a été réorganisée pour repartir sur une version courte propre :

- **Agents d’Absalom — version originale** (`agents-of-edgewatch-original`) conserve l’intégralité de la structure publiée, les six aventures et les anciens identifiants de scénarios. Elle est **écartée / non sélectionnée** dans la curation.
- Les anciens identifiants de scénarios (`agents-of-edgewatch-adventure-1` à `-6`) restent attachés à cette version originale afin de préserver les références techniques et les contenus Foundry existants.
- La campagne active `agents-of-edgewatch` est renommée **Agents d’Absalom — Festival Radieux**.
- Elle ne comporte plus que deux groupes narratifs :
  1. **Avant le Festival** (`agents-of-edgewatch-before-festival`) ;
  2. **Festival Radieux** (`agents-of-edgewatch-radiant-festival`).
- Les cinq premiers modules déjà joués ont été recopiés dans **Avant le Festival** et restent marqués joués dans la curation.
- L'ancien module **L’hôtel des meurtres** est conservé seulement dans l'archive. Le module provisoire **Enquête sur l’hôtel** a été supprimé le 27 novembre ; son enjeu est absorbé par le mini-arc, avec résolution au Palais des rêves en partie 2.
- Le groupe **Festival Radieux** comporte désormais deux modules jouables, **Festival Radieux — Partie 1** et **Festival Radieux — Partie 2**, avec modèles enregistrés en SQLite. Les cinq modules joués ne sont pas modifiés.
- Un export de sauvegarde du catalogue avant transformation est conservé sur le mini-PC dans `/home/valou/services/pf2-data/_AI/catalogue-backups/agents-of-edgewatch-before-radiant-short-20261121.json`.

## Cadre

*Agents d'Absalom* fournit le matériau de base autour d'Absalom pendant le **Festival Radieux de 4720**, de la garde de la Falaise, de Hendrid Pratchett, du Ratisseur de tombes et du Quatuor du Crépuscule.

Le matériau publié sert désormais surtout de **réservoir de scènes, factions et révélations**, sans obligation de suivre la progression niveaux 1–20.

## Décision structurante — mini-arc autonome du Festival Radieux

La continuité abandonne désormais **entièrement le Quatuor du Crépuscule pour ce mini-arc**. Aucun membre du Quatuor n'est à l'origine des événements, ne manipule Pratchett et n'a besoin d'être révélé ou suggéré.

La campagne publiée sert uniquement de réservoir de scènes, lieux, PNJ et idées. Le mini-arc du Festival doit fonctionner et se conclure **entièrement avec Hendrid Pratchett comme mastermind**.

Éléments à intégrer :
- incidents de sécurité pendant le Festival ;
- sabotage / poison touchant un spectacle de cirque ou une ménagerie ;
- disparition puis réapparition du **Ratisseur de tombes** ;
- action liée au contrôle ou à la manipulation de l'information ;
- reprise des disparitions de visiteurs ;
- **Palais des rêves** et confrontation finale avec **Hendrid Pratchett**.

Le mini-arc est désormais prévu en **deux séances de quatre heures**, du 1er au 11 puis du 12 au 21 Kuthona.

## Adaptation MJ — Pratchett comme auteur central du mini-arc

### Principe

**Hendrid Pratchett** devient le principal antagoniste du mini-arc du Festival.

Il reste :
- propriétaire du **Palais des rêves** ;
- tueur en série ;
- fanatique de **Norgorber** ;
- principalement attiré par l'aspect du **Père Écorcheur**.

Dans l'adaptation, il ne se contente toutefois pas de tuer discrètement des clients : il tente d'accomplir pendant le Festival un **rite personnel de dévotion aux quatre aspects de Norgorber** afin d'obtenir une bénédiction, un signe divin ou un gain limité de puissance.

L'échelle doit rester volontairement inférieure à celle du Quatuor publié :
- pas de renversement du primarque ;
- pas de prise de pouvoir sur Absalom ;
- pas d'étincelle divine majeure ;
- pas d'obligation de révéler le Quatuor.

Le rite est une œuvre personnelle de Pratchett, sans lien avec le Quatuor.

### Positionnement de Pratchett

Pratchett doit être traité comme un antagoniste **intelligent, ambitieux, vaniteux et capable de planifier longtemps à l'avance**.

Son profil public reste celui déjà établi : propriétaire du **Palais des rêves**, hôtel haut de gamme du Précipice, dandy mondain, charmeur et notable local. Les PJ l'ont déjà rencontré brièvement sous cette identité.

Le Palais des rêves peut avoir hébergé ponctuellement des architectes, ingénieurs, délégations et responsables liés aux travaux du Festival. Cette position permet à Pratchett :
- d'écouter et observer ses clients ;
- d'obtenir des plans, habitudes et informations techniques ;
- d'identifier Wakeiwa Atikak, Blune Bandrevaleur et d'autres acteurs du Ratisseur ;
- de voler ou recopier discrètement des documents ;
- de bâtir ses plans sans jamais appartenir officiellement au comité du Festival.

Il n'est donc **pas membre de l'organisation du Festival**, ce qui évite de le rendre immédiatement suspect.

## Les quatre aspects de Norgorber — repères pour le rite

Les quatre aspects utiles sont :

- **Père Écorcheur** — meurtre, violence, assassinats, torture.
- **Noirs Doigts** — poison, maladie, alchimie meurtrière.
- **Faucheur de Réputation** — secrets, mensonges, information, réputation détruite et manipulation.
- **Maître Gris** — vol, furtivité, larcin et crime clandestin.

### Répartition des quatre actes — adaptation retenue le 28 novembre

- **Père Écorcheur** : les disparitions et meurtres du Palais préparent le dernier hommage, le meurtre du dignitaire osirien Nesret Ankhari, rencontré par les PJ en partie 1. Il est mort quand les agents arrivent dans le sanctuaire, sauf prévention effectivement réussie par leurs actions antérieures.
- **Noirs Doigts** : les troubles déjà joués de la ménagerie sont, dans l'adaptation, une première expérience de Pratchett. Il contamine ensuite l'accessoire magique du grand spectacle officiel du 16 Kuthona. Le succès de l'hommage dépend de la propagation réelle.
- **Maître Gris** : le vol impossible du Ratisseur, préparé grâce aux plans obtenus par l'hôtelier ; la catastrophe lors de son retour amplifie la récompense, sans être nécessaire pour que le vol ait été accompli.
- **Faucheur de Réputation** : faux ordre de déplacement du Ratisseur imitant le cachet de Lavarsus, pour faire croire que Lavarsus a autorisé le transfert du Ratisseur et suspendu les recherches. La calomnie et le discrédit sont l'acte rituel, indépendamment d'une condamnation définitive.

Le rite est personnel. Pratchett obtient progressivement des faveurs limitées pendant le combat final ; il ne devient pas un avatar complet. Les actes peuvent être contrariés et leurs faveurs interrompues.

## Éléments déjà établis ou à conserver

- Les PJ ont déjà été confrontés à plusieurs incidents autour du Précipice et du futur Festival.
- Le **Ratisseur de tombes** a disparu de façon spectaculaire et demeure une question ouverte.
- Des visiteurs ont déjà disparu, mais l'enquête n'a pas permis de remonter jusqu'au Palais des rêves.
- Pratchett cible principalement des **visiteurs de passage**, ce qui explique pourquoi plusieurs disparitions ont été détectées tardivement.
- La période du Festival doit rendre la détection de nouvelles disparitions particulièrement difficile et donner aux PJ une raison d'organiser la surveillance en amont.
- Le Palais des rêves reste la conclusion naturelle du mini-arc.

## Festival Radieux — format maison

Pour cette adaptation, le Festival Radieux est condensé sur **trois semaines**.

Dates maison retenues :
- **1 Kuthona** : ouverture du Festival ;
- **11 Kuthona** : célébrations de l'Ascension de Cayden Cailean ;
- **21 Kuthona** : **Crystalhue**, fête de Shelyn liée à la lumière, aux couleurs et à la beauté, utilisée comme cérémonie de clôture du Festival.

> Le scénario publié place le Festival sur tout un été et omet volontairement les dates précises. Les dates ci-dessus sont donc une adaptation de continuité.

Pendant cette période, les aspirants Éclaireurs affectés comme agents spéciaux auprès de la garde de la Falaise doivent rester disponibles à Absalom.

## Structure du mini-arc — conducteur actif (28 novembre, soir)

Partie 1 : Grande Loge (arrivée des Chasseurs et des Chouchous, Veska kitsune désagréable avec Tsuyi, Galahen parle à Tareth) ; Corvan conduit les PJ auprès d’Ambrus et apprend la suspension avec eux. Ambrus accompagne les PJ au poste et parle à Asilia pendant que Valsombre donne les ordres. Corvan reste à la Loge. Ambrus rappelle que les Éclaireurs sont disponibles, notamment Corvan et les chefs de faction. Aucune intervention systématique des chefs pendant les incidents.

Le lendemain : réunion de Blune (architecture et infrastructures), Wakeiwa (inventions et machines), Ama Uomi (accueil, délégations, spectacles). Wakeiwa a conçu le Ratisseur pour déblayer l’Étreinte du Tyran, reconnaît une disparition anormale et dissimule sa connaissance des protéens asservis ; pas de tri de souvenirs. La fiche d’Asilia (humaine, capitaine de la Gardétoile, rôdeuse 12), de Valsombre (humain, enquêteur vétéran N14, chauve, cicatrices, méfiant) et d’Ambrus (humain) est enrichie dans le conducteur. Deux variantes de Lavarsus restent au choix.

Patrouilles : 2d10 ; numéro déjà joué = action libre sans relance. La démonstration des Merveilles peut remplacer discrètement un tirage inédit ; conserver le numéro non joué. Les 19 incidents sont réécrits avec le lieu, les personnes, la cause et des solutions, identiques dans les deux préparations. Les journaux sont L’Étoile de la semaine et Les Yeux d’Absalom (journal à scandales de Vancaskerkin). Aucun rendez-vous imposé avec Nesret en partie 1.

### Réserve d’incidents (titres actifs)

- 02 — Étang Neigivre — les mains du lac
- 03 — Labyrinthe de l’effroi — une haie impossible
- 04 — Hall des Nations — un scandale diplomatique
- 05 — Camp d’Esker — des contrats inquiétants
- 06 — Hall des Nations — l’invention disputée
- 07 — Une arrestation injustifiée
- 08 — La Chèvre Engraissée — les paris truqués
- 09 — Parterre d’argent — les pickpockets
- 10 — Pagode Libellule — l’enfant perdu
- 11 — Étang Neigivre — le Canard pourpre
- 12 — Un visiteur porté disparu
- 13 — La presse s’empare de l’affaire Lavarsus
- 14 — Rue Radieuse — commerçants en colère
- 15 — Coupole martiale — un souvenir trop réel
- 16 — Lac vivant — les feux de Beckabee
- 17 — Parc à bestiaux — une bête en liberté
- 18 — Hall des Nations — les ombres s’échappent
- 19 — Parade Radieuse — le char en flammes
- 20 — Château de corail — le sas se fissure

Partie 2 : deux nouvelles démonstrations successives, choix du meilleur cirque pour la finale, dilemme du poison (protéger les Merveilles ou maintenir leur chance de gagner), spectacle puis disparition de Nesret et Palais des rêves.

## Ratisseur de tombes — canon utile

Dans le scénario publié :
- l'inventrice du Ratisseur est **Wakeiwa Atikak** ;
- l'engin devait à l'origine servir à excaver les restes de l'Étreinte du Tyran ;
- **Blune Bandrevaleur** obtient de l'utiliser pour les travaux du Précipice ;
- grâce à la **canne du Maelström**, Blune lie des protéens au moteur ;
- l'intérieur de la machine déforme l'espace et le temps comme un demi-plan et est plus vaste qu'il ne devrait l'être ;
- pour l'arrêter, il faut normalement entrer dans la machine, couper deux couplages de puissance puis le noyau principal.

Pour l'adaptation basse puissance, conserver surtout l'idée suivante :
**des forces beaucoup plus puissantes peuvent tenter de contenir le Ratisseur à l'extérieur tandis que les PJ, présents au bon endroit au bon moment, doivent intervenir à l'intérieur sur des sous-systèmes adaptés à leur niveau.**

Pratchett est le responsable du vol et du sabotage ; il exploite les informations obtenues grâce à son hôtel. Le conducteur utilise une plaque de rappel occulte fictive et un retour préprogrammé ; le détail métaphysique reste libre.

## Repères du scénario publié mis en réserve

Les éléments suivants ne sont plus des obligations pour le mini-arc :
- Main de cuivre ;
- progression par les catacombes vers la Dépiauteuse ;
- Jonis Flakfatter et le fléau des Noirs Doigts à grande échelle ;
- arrestation de Wynsal ;
- Baleine noire ;
- Miogimo ;
- ascension d'Olansa ;
- Étincelle radieuse ;
- final de la Reine grise.

Ils restent uniquement dans la version publiée archivée, pas dans notre Partie 2.

## À vérifier et à préparer avant jeu

- Valider groupe réel, DD, niveau des rencontres et durée de la salle A7 ; les profils maison sont écrits pour quatre PJ N2.
- Tester le Toolkit sur la scène existante avec deux comptes ; vérifier la disposition et les obstacles.
- Préparer dans Foundry les scènes nécessaires au parcours A1–A9 et E1–E37, les Actors des fragments, dangers, ombres et Pratchett ; la mécanique décrite sur papier ne garantit pas leur création.
- Vérifier les portraits importants (Wakeiwa, Nesret, Ralso, Pratchett) et présence/affiliation des artistes dans la continuité. Trois portraits du Ratisseur sont déjà importés, voir ci-dessous.
- Valider l'équilibrage du rituel final du Ratisseur et des quatre faveurs de Pratchett. Reporter les résultats réellement joués, pas les valeurs proposées.
- Les modèles et conducteurs sont actualisés ; les statuts de préparation et de partie jouée ne sont pas modifiés par cette réécriture.

## Hypothèse de travail — Palais des rêves comme source d'information

Le **Palais des rêves** est un hôtel récent mais haut de gamme du Précipice. Pendant les années et mois de préparation du Festival, des architectes, techniciens, délégations et responsables de chantier peuvent y avoir séjourné.

Pratchett profite de cette clientèle :
- observation via les passages secrets de son hôtel ;
- écoute des conversations ;
- copie de notes et plans laissés dans les chambres ;
- récupération de documents ou objets jetés ;
- manipulation de Ralso et de contacts criminels pour obtenir du matériel supplémentaire.

C'est ainsi qu'il découvre l'existence des propriétés extraordinaires du Ratisseur et finit par décider d'en faire l'acte du **Maître Gris** de son rite.

Le vol du Ratisseur est donc **son idée, son exploit et sa responsabilité**, le conducteur retient le déphasage et la plaque de rappel occulte comme explication maison, sans décrire de procédé technique réel.

## Cirques et acte des Noirs Doigts

Les **Merveilles Vagabondes** et la **Ménagerie Céleste** de Dusklight concourent au Festival. Ne pas réintroduire Myron après sa mort. Professeur Zarlian Kyosophus, Dusklight, Daring Danika, Viktor Volkano, Jellico Bounce-Bounce, Hesper et Meitas Jaxis sont répertoriés dans les conducteurs ; vérifier leur présence et leur affiliation selon la continuité jouée, et ne pas forcer Vaga à participer.

- Partie 1, aide facultative : dossier MV-4 (treuil, axe et sangles) envoyé par erreur au pavillon d'Alkenastre ; MA-4 concerne la troupe rivale. Récupérer le matériel, sécuriser l'agrès, convaincre l'homologateur (deux objectifs sur trois), puis répétition. Une solution au sol permet de maintenir la candidature même après un échec. Ce problème est ordinaire, sans poison ni implication de Pratchett.
- La sélection officielle peut être acquise en partie 1 si les décisions le justifient ; sinon courte compétition en partie 2, fondée sur la popularité et une répétition. Ne pas refaire une décision déjà prise.
- Partie 2, Pratchett vise le spectacle choisi, pas une troupe par rancune. Q-16 est le cristal d'or de finale autorisé ; Q-17 est le remplacement à rune noire et visa absent, chargé d'une quintessence alchimique fantastique qui ne s'active qu'au spectacle. Le dépôt dessert plusieurs clients dont le Palais ; la facture précise E30 confirme l'auteur. Les troubles de la ménagerie antérieure constituent un essai dans l'adaptation, pas une révélation canonique.
- Prévention réelle avant activation par inspection de la piste, du registre en coulisses, des malaises à l'atelier/enclos ou d'un témoin dans les gradins. Un indice crédible permet d'isoler le cristal ; ne pas imposer la crise.
- Si activation : trois rounds PF2, quatre secteurs P/C/A/G, trois objectifs (source, victimes, foule). À la fin de chaque round, un secteur intact adjacent est menacé si la source reste active. Ne jamais recontaminer un secteur évacué. Actions concrètes et DD16 (hypothèse N2), trois actions par PJ ; la garde prend le relais à la fin du troisième round. Degré N : 0 prévention, 1 activation localisée maîtrisée, 2 source encore active ou deux secteurs ou plus menacés. Garder les preuves même si la catastrophe est évitée.

## Affaire Lavarsus — deux variantes exclusives

Choix MJ à faire avant la séance : conserver une seule version et ses preuves correspondantes en partie 2. Les deux versions sont présentes côte à côte dans les conducteurs.

### Version 1 — faux ordre de déplacement

Le fantôme qui tuait les anciens esclaves a été retrouvé ; cette affaire est terminée et n’a aucun rapport avec la disparition du Ratisseur. L’ancien dossier R-17 et la piste du détournement d’argent sont abandonnés.

Pratchett a dérobé le Ratisseur puis fabriqué un ordre de déplacement au nom de Lavarsus avec imitation du cachet. Le greffe reçoit cet ordre le lendemain de la disparition : transfert pour maintenance hors du Précipice, suspension des recherches. Lavarsus est suspendue à l’ouverture du Festival, pas condamnée.

- L’ordre contesté et le registre du greffe sont accessibles. Le greffier n’a pas reçu le document de la main de Lavarsus.
- Wakeiwa confirme que ni départ, ni destination, ni autorisation technique ne figurent dans son carnet. Les PJ peuvent interroger Lavarsus, le greffier et Wakeiwa ; Asilia conserve les pièces et poursuit la procédure hors champ.
- Partie 2, bureau de Pratchett (E30) : brouillon de l’ordre, essais d’imitation du cachet et corrections manuscrites prouvent la falsification. Les pièces saisies permettent la réhabilitation. Respecter une découverte anticipée effective.
- Corvan n’intervient que si les PJ vont spontanément le consulter ; il n’est pas enquêteur ni responsable de la garde.

### Version 2 — accusation de complicité dans le vol

Lavarsus aurait averti le voleur, détourné la surveillance et étouffé l’alerte. Elle ne serait pas l’auteur matériel du vol. Les trois pièces à charge : billet attribué à Lavarsus (« Le chemin sera dégagé comme convenu. Mes agents n’interviendront pas. Une fois le Ratisseur disparu, je m’occuperai des rapports. »), véritable réaffectation ordinaire d’une patrouille rapprochée d’une fausse mention au registre, bourse de 30 po déposée parmi ses affaires avec billet de paiement. Tous les éléments incriminants sont fabriqués par Pratchett ; la réaffectation était justifiée et ne doit pas réécrire une scène déjà jouée.

En partie 1, Lavarsus montre l’ordre de service légitime, le greffier possède encore le signalement initial et nie avoir reçu de consigne de le supprimer, la bourse n’a pas de témoin de remise ; Wakeiwa confirme l’absence de déplacement normal. Asilia suspend et vérifie hors champ ; Corvan ne participe pas. En partie 2 (E30), le brouillon du billet avec essais de signature, la copie annotée du registre et la note « 30 po — bourse à déposer au poste ; aucune remise à L. » établissent la mise en scène. Les plans et la plaque de rappel prouvent séparément le vol. Aucun lien avec le fantôme des anciens esclaves.

Degré Faucheur : 0 si réhabilitation publique anticipée, 1 accusation contestée mais suspension, 2 discrédit durable. Ce degré sert désormais au bilan narratif, pas au tirage des faveurs ni à la culpabilité réelle de Lavarsus.

## Continuité maison — Lavarsus

Dans cette campagne, **le lieutenant Lavarsus est une femme**. Le PNJ canonique et le personnage secondaire plus conciliant ont été fusionnés pour réduire le nombre d'interlocuteurs.

Lavarsus est :
- la cheffe opérationnelle de la **garde de la Falaise** ;
- le contact direct des PJ / aspirants Éclaireurs affectés comme agents spéciaux ;
- la responsable de leur intégration aux interventions locales du Précipice ;
- une figure plus accessible et coopérative que le Lavarsus canonique, tout en conservant son autorité et son expérience.

Toute future préparation doit utiliser **elle / la lieutenant Lavarsus** et ne pas recréer le second officier fusionné.


## Ratisseur — parcours actif révisé (28 novembre, soir)

Le 11 Kuthona, les PJ sont proches de la machine quand elle revient, écrase des étals et repart. Ils s’arriment au flanc, ouvrent la porte, peuvent utiliser corde, échelle, toit, magie ou glissière ; un échec ne bloque pas l’entrée. Intérieur immense, couloirs et miroirs donnant sur le Festival, ciel sombre et manifestations. Premier combat : un petit protéen furieux (profil maison N2 indicatif). La garde et les Éclaireurs contiennent les créatures dehors et demandent aux PJ de gérer l’intérieur. Pas de sauvetage du technicien, refuge Kaeron/Murmure ni tri de souvenirs. La plaque étrangère porte le symbole du Maître Gris. L’épreuve coopérative des six mécanismes est inchangée ; la rose a cinq accords. À la résolution, la machine s’arrête et le noyau s’ouvre. Le rituel suit directement, sans deuxième défi de valves obligatoire. Second combat : un protéen plus puissant jaillit du dernier conduit (profil N4 indicatif pour quatre PJ N2), puis bilan. Le DD du rituel dépend de la pression finale. Aucune destruction générale imposée. Les deux Actors et leur placement restent à préparer.

### Épreuve coopérative du couplage A7 — état de référence au 28 novembre 2026

**Décision MJ, adaptation maison :** remplacer le casse-tête de cristaux à guidage aveugle prévu dans le conducteur du 27 novembre par une salle de maintenance interactive inspirée de la communication asymétrique de Keep Talking. Un PJ opérateur manipule les mécanismes, les autres cherchent les notices et lui dictent leurs conclusions ; ils peuvent aussi actionner la soupape. Aucun DD obligatoire pour résoudre les six mécanismes. Les PJ se déplacent physiquement dans la salle. L'épreuve reste le couplage A7 du parcours A2/A5 → A6 → A7 → A8 → A9 ; elle ne remplace ni les secours ni le cœur de la machine.

**Règles en vigueur (Val Toolkit 0.44.36, déployé et vérifié sur le mini-PC le 28 novembre) :**

- Pression initiale 7 %, hausse par défaut de 5 points toutes les 30 s (intervalle et hausse réglables), erreur +5 points, première réussite de chaque mécanisme −10 points. Pression minimale 0 %, **aucun plafond**, aucun arrêt automatique à 100 % ou à la fin du temps indicatif. Durée proposée 600 s ; le panneau montre le dépassement. Le MJ peut mettre en pause, reprendre, ajuster, arrêter ou résoudre. La réussite automatique intervient quand les six mécanismes sont stabilisés.
- **Conduits :** liste numérotée de couleurs et état actif/isolé ; 3 à 6 conduits tirés au sort à chaque partie. La notice comporte les règles pour 1 à 6 conduits ; appliquer la première règle valable pour le nombre affiché. Un seul bon conduit isolé valide l'épreuve. Isoler un mauvais conduit ou un second conduit coûte +5 ; rétablir un conduit ne coûte rien. La récompense n'est donnée qu'une fois.
- **Sceaux runiques :** dix lignes de six symboles, avec recouvrements. Trois séries de quatre symboles tirées parmi les combinaisons appartenant à une seule ligne ; l'opérateur ne voit que ses quatre touches. L'expert dicte l'ordre de la ligne, sans activer les autres symboles. Les trois permutations de saisie sont distinctes. Erreur : recommencer la série en cours, +5. Grandes touches et témoins de progression.
- **Pulsations du Maelström :** quatre lampes colorées directement sur la carte ; séquence initiale de quatre couleurs, diffusion répétée après 10 s. Premier double-clic = première saisie et interruption de la diffusion ; reproduire l'ordre identique. À chaque série correcte, ajouter une pulsation, jusqu'à douze. Une faute fait clignoter les quatre lampes 3 s puis les éteint 1 s avant rediffusion ; dix secondes sans saisie relancent sans pénalité. À la réussite, les quatre lampes restent allumées.
- **Circuit planaire :** l'expert dispose du plan 5×5 de A1 à E5 ; l'opérateur ne voit ni grille ni position, uniquement quatre directions et un retour accepté/refusé. Mur = +5, sans déplacement ; rappel à A1 sans pénalité. Le MJ voit la position.
- **Rose des plans :** douze gemmes en deux rangées ; cinq constellations distinctes tirées parmi huit au départ. La notice associe chaque motif à un cardinal. Choisir Nord/Est/Sud/Ouest puis sceller l’accord. Compteur 0/5 à 5/5 ; nouvelle constellation seulement après réussite. Mauvaise validation +5, constellation inchangée ; aucune pénalité d’inactivité. Réduction unique de 10 points et stabilisation au cinquième accord.
- **Soupape :** une activation immédiate réduit la pression de 10 points, première purge comprise ; recharge de 60 s, pas de maintien ou de relâchement. Les purges suivantes restent utiles jusqu'à la réussite globale.

Les six notices courtes sont des textes d'atelier **maison**, signés Wakeiwa Atikak (inventrice canonique). Pas de références aux jetons ni aux clics dans leur texte, pas de grand logo décoratif. L'accès passe par les repères thématiques : sélection d'un jeton propriétaire à 1,5 case maximum, fermeture en s'éloignant. Les mécanismes exigent normalement une proximité de 2,5 cases pour les joueurs ; les lampes 1,5 case, même en test MJ. Les manuels sont réservés aux experts, avec exception de test MJ. Voir le [fonctionnement technique Foundry](../outils/foundry.md#épreuves-coopératives-du-ratisseur) et le [README du Toolkit](../../pf2e-val-toolkit/README.md#épreuves-coopératives--04435).

**Carte Foundry :** deux scènes de test existent dans le dossier Agents d'Absalom du monde `test-pf2` ; utiliser **Le Ratisseur de tombes — carte** plutôt que recréer une salle. Image privée BirdieMaps `rati.png`, source 1000 × 1136 px, scène 3000 × 3408, grille 100 px, marge nulle et grille Foundry invisible. Le MJ a confirmé l'affichage du fond et supprimé lui-même la cloison horizontale : ne pas la remettre. Les obstacles de déplacement suivent les conduits verts et les trois grandes machines centrales (pas d'occlusion de vision) ; ils sont préparés dans le préréglage et ajoutés une seule fois sur la scène existante lors de la prochaine épreuve. Ne pas déplacer les repères déjà ajustés par le MJ. Icônes agrandies à 120 px, lampes à 94 px. Aucun Actor créé automatiquement.

**État des tests :** le MJ a essayé les mécanismes et signalé le manque de lisibilité, les arrêts à 100 %, la molette changeante et le maintien de purge ; la 0.44.35 répondait à ces retours ; la 0.44.36 ajoute les cinq accords. Les tests automatisés du moteur passent (règles des conduits exhaustives, unicité et permutations des runes, Simon, circuit, pression au-delà de 100 %, temps dépassé, molette fixe, recharge, bornes des obstacles, permissions). La version est installée ; le rendu du nouveau pavé et des touches, la taille des pictogrammes, le placement des obstacles et une partie à deux comptes restent à valider sur le client après rechargement. La migration de la salle elle-même n'est pas confirmée.

**Report effectué le 28 novembre :** conducteur et modèle de Partie 1 révision 9 utilisent désormais cette salle à la place du défi de cristaux. Solution de secours et limite indicative de temps prévues. La pression n'est pas la catastrophe ; ni arrêt ni catastrophe automatique à 100 %. Le DD du rituel final peut dépendre de la pression (proposition ci-dessous). Les essais techniques ne constituent pas des événements joués. Validation en situation et DD réels à confirmer.


## Le Retour à l'Ancrage — rituel de stabilisation

Décision MJ : la fin de Partie 1 doit être un **véritable rituel inspiré de PF2**, joué ensemble après les couplages, plutôt qu'un simple bouton ou un combat obligatoire. Le conducteur inclut une explication des règles de base et une version adaptée, avec texte d'invocation, gestes et conséquences.

### Règles PF2 de référence

Voir [Rituals](https://pathdb.net/rules/rituals) (règles de jeu). Durée normalement au moins une heure. Un rituel ne dépense pas d'emplacement de sort et son incantateur n'a pas besoin d'être un lanceur de sorts ; il doit connaître le rituel, remplir les exigences de compétence et pouvoir effectuer un rituel de ce rang (moitié du niveau arrondie au supérieur). Les participants secondaires ne sont pas soumis à la même restriction générale de niveau. Le MJ peut adapter les exigences selon les circonstances. Le DD principal est très difficile pour un niveau égal au double du rang, les DD secondaires standards du même niveau. Rang 1 : principal DD21, secondaires DD16.

Les participants secondaires font leurs tests avant le principal : réussite critique +2 de circonstance ; réussite aucun modificateur ; échec −4 de circonstance ; échec critique −4 de circonstance et degré du test principal abaissé d'un cran. Les bonus ou malus de circonstance identiques ne s'additionnent pas ; respecter les degrés du résultat. Les effets de fortune/infortune ne s'appliquent pas aux tests de rituel. Puis test principal, résolution selon le degré du rituel.

### Adaptation active

Rituel d’urgence rang 1, cristaux et ancrages déjà présents. Secondaires Artisanat, Religion et Athlétisme DD16 ; principal Arcanes ou Occultisme, DD16 à moins de 25 %, DD18 de 25 à 49 %, DD21 de 50 à 99 %, DD26 à 100 % ou davantage (dernier seuil à confirmer). Résultats : critique, libération et noyau réparable ; réussite, arrêt et réparations importantes ; échec, décharge et dégâts au noyau ; échec critique, noyau sacrifié. Le second protéen surgit avant la fermeture complète de la brèche, quel que soit le résultat.

## Partie 2 — Nesret, Palais des rêves et ascension

**Nesret Ankhari**, personnage maison : humain d'Osirion, envoyé d'un comité de prêteurs d'antiquités, d'une cinquantaine d'années, robe ivoire, broche de lapis en scarabée. Rencontre normale avec le comité et Wakeiwa le premier jour : conservation des souvenirs et prêt d'objets, séjour au Palais des rêves, allocution annoncée le 21. Le nom et le portrait physique sont des choix de préparation, pas une figure canonique. Son portrait spécifique reste à trouver ou créer. L'ancienne captive Nalia Serevan est abandonnée.

Le dernier jour, son assistant constate son absence à la cérémonie de Shelyn, dément le faux départ annoncé par l'hôtel et fournit directement l'adresse. Les PJ ne passent pas la séance à chercher l'hôtel. Par défaut, Nesret est **déjà mort**, dernier hommage du Père Écorcheur, lorsqu'ils découvrent E36. Si une action préventive effective a sauvé Nesret plus tôt, ne pas substituer une autre victime de force. L'absorption des faveurs, et non la vie du dignitaire, est l'enjeu immédiat du combat.

### Palais express

Tome 1, *Le Diable du Palais des rêves*, pp. 46–66 imprimées. Parcours : E1 réception (Ralso, départ mensonger) → E2 vestiaire (effets Takeko Lon et Nesret) et E3 hall (portrait) → E24 facultatif (journal, clé, histoire de Cora, poupées inertes) → E30 bureau et placard-escalier → E31 cave → E36 sanctuaire (fosse visible, masque, registre, corps identifié dignement) → E37 laboratoire. E21 possible sauvetage de Kemeneles et Lyrma si compatible avec les faits déjà joués ; E16 piège facultatif adapté ; E32–35 non obligatoires. Issue E37 vers E32, à bloquer si l'on a prévu la garde. Ralso est une complice, pas le boss ; négociation, arrestation ou fuite. Pas de donjon complet à nettoyer. Préserver les objets et registres ; ne pas déclarer tous les disparus morts sans preuve.

Quatre pièces E30 : brouillon du faux ordre et essais de cachet, plan de Wakeiwa et croquis de la plaque, paiement Q-17 par le Palais, ordre concernant l'invité d'Osirion du 20. Le journal de Ralso et le registre E36 sont des preuves autonomes. Le rapprochement révèle la responsabilité de Pratchett dans les quatre actes et permet le réexamen de Lavarsus. Le théâtre de la preuve ne doit pas empêcher une enquête anticipée crédible.

### Boss final — quatre faveurs aléatoires de Norgorber (décision du 28 novembre, soir)

Pratchett dispose d’une petite effigie de Norgorber à quatre visages. Au début de chacun de ses tours, lancer 1d4, y compris au premier tour ; chaque aspect peut revenir plusieurs fois. Un seul pouvoir par tour, déclenchement gratuit, trois actions habituelles. Aucun cumul de bonus passifs des anciens sceaux. Les effets durables (poison, objet volé, illusion jusqu’à la fin du prochain tour du PJ) restent suivis. Les degrés des hommages servent au bilan, ne modifient pas le tirage. L’ancien système de quatre absorptions dans un ordre fixe est abandonné dans la préparation active.

| d4 | Aspect | Faveur |
| --- | --- | --- |
| 1 | Père Écorcheur | Tous les jets d’attaque de Pratchett ce tour gagnent un degré : échec critique → échec → réussite → réussite critique ; plafond critique. Appliquer après le 1/20 naturel et les règles habituelles, MAP conservée. |
| 2 | Faucheur de Réputation | PJ conscient choisi au hasard. Pratchett prend le visage d’un être auquel ce PJ ne peut faire de mal. Perte d’une action et interdiction d’attaquer ou de lui infliger des dégâts durant le prochain tour du PJ, sans sauvegarde. Les autres PJ restent libres. |
| 3 | Noirs Doigts | Tous les PJ sont empoisonnés. État natif Nauséeux (sickened, Malade) : +1 à la valeur actuelle de tous les PJ à chaque activation, sans jet initial ; immunités applicables. Malus de statut égal à la valeur à tous les tests et DD, aucune ingestion volontaire. Une action pour vomir et Vigueur (DD16 provisoire) : réussite −1, critique −2, échec inchangé. Pas de diminution automatique ni de dégâts persistants supplémentaires. Le cumul est maison ; Foundry gère l’état natif. |
| 4 | Maître Gris | Vol divin garanti d’une arme tenue choisie au hasard parmi les armes adverses. Pas de sauvegarde. Proposition : l’arme réapparaît au pied de la statuette, récupérable à portée en Interagissant (1 action). Ne supprimer aucun Item Foundry ; restituer à la défaite. |

Faucheur : groupe confirmé Éos, Sashka, Vaga, Eryn (d4 dans cet ordre, retirer parmi les PJ conscients si nécessaire). Sashka voit sa mère Elira Valeska ; Vaga sa sœur Sali ; Eryn sa grand-mère astrologue. Éos : vieux renard parlant, choix confirmé par le MJ. Les quatre portraits existent dans Foundry. Ne pas révéler le sort réel des proches. La macro native Script [Pratchett — Masque du Faucheur](../../pf2e-val-toolkit/macros/Pratchett-Masque-du-Faucheur.js) est préparée : sélection du jeton de Pratchett, choix des quatre portraits ou chemin local, restauration de sa texture originale. Elle ne modifie ni l’Actor global ni les PJ, et ne gère pas automatiquement les règles du combat. Installation comme macro native MJ et test réel à faire.

Profil de base volontairement modeste, à équilibrer avec le groupe réel. Ancien profil N3 CA19 PV48 attaque +11 pour quatre PJ N2 et deux ombres N0 conservé en référence seulement, pas validé avec ces pouvoirs. Vérifier surtout le bonus d’attaque et le nombre d’ombres, possiblement zéro. Possibilité et difficulté de neutraliser la statuette, durée de confiscation et DD de Vigueur contre Nauséeux à confirmer ; ne pas imposer l’ancien système de neutralisation des quatre sceaux.

La défaite arrête les faveurs, restitue les armes, restaure l’apparence et dissipe les éventuelles ombres ; l’état Nauséeux se soigne normalement. Pas de seconde barre de PV, pas de fuite imposée. La fête finale tient compte des conséquences réellement jouées.


## Pistes envisagées, non imposées à la table

- Les anciennes idées de calomnie plus fantastique (corps ou identité altérés, plusieurs Lavarsus, faux témoignage, souvenirs falsifiés, prédiction) sont en réserve ; le faux ordre de déplacement ordinaire et documentable est la version active. Ne pas ajouter un complot indépendant pour les utiliser.
- La compétition complète des deux cirques initialement prévue en partie 1 est déplacée en partie 2, sauf sélection déjà obtenue par les PJ ; l'aide matérielle à la candidature constitue la première rencontre.
- Des activités annexes (concours de cerfs-volants pour Pen-Pen, ateliers d'alchimie et d'invention, parade et logistique, archives de l'Ascension, foires culinaires, régate, concours liés à Cayden ou enchères) peuvent enrichir les fiches selon les PJ présents. Rien n'oblige à les jouer toutes.
- Piste personnelle Tsuyi : archives liées à l'Ascension, enquête des Tisseurs de Mémoire, noms et morts signalées autour de la Confirmation, Seo Haneul à Absalom, questions concernant Grand-Mère Araignée. Ne pas transformer ces pistes en preuves ou réponses déjà acquises ; se reporter au dossier personnel et à ce que le joueur sait réellement.
- Les propositions de ritualisation simplifiée (DD18 fixe ; modificateurs secondaires maison) et de catastrophe liée directement à la pression sont conservées comme variantes discutées, non règles actives. Le conducteur propose la version PF2 avec DD selon pression.
- La version précédente de P2 avec captive Nalia à sauver est remplacée par Nesret mort ; ne pas mélanger les deux. La prévention antérieure effective reste possible, sans railroading.

Les choix provisoires (identité de Nesret, profils N2, responsabilités de Wakeiwa, DD du rituel et modalités des faveurs) sont ajustables par le MJ. Les conducteurs enregistrés constituent la version jouable, et le présent fichier la mémoire des décisions et des variantes. Ne pas marquer les événements comme joués avant la séance.


### Révision du 28 novembre — table et lisibilité

Les deux préparations SQLite et leurs modèles sont synchronisés (P1 révision 10, P2 révision 8), index des 19 incidents, règles de doublon, six factions, accusation indépendante du fantôme, références finales. Sauvegarde avant modification dans `/home/valou/services/pf2-data/_AI/catalogue-backups/festival-20261128-2d10-102757.json`. Les statuts de préparation et la progression en jeu ne sont pas changés. La Rose 0.44.36 passe les tests de cinq accords, absence de répétition, erreurs, récompense unique et non-divulgation des futures configurations ; le rendu réel à deux comptes reste à vérifier après rechargement.

Révision supplémentaire du 28 novembre : deux variantes de Lavarsus enregistrées en SQLite et modèles (P1 révision 11, P2 révision 9), sauvegarde `festival-lavarsus-variantes-20261128-105512.json`. Choix non tranché ; ne pas cumuler les deux dossiers.

Mise à jour du soir : préparations et modèles synchronisés (P1 révision 12, P2 révision 10). Sauvegarde `festival-pratchett-faveurs-20261128-183608.json` ; ancien combat conservé dans celle-ci. Aucun Actor ni scène Foundry modifié.

Dernière décision du 28 novembre : poison remplacé par Nauséeux (nom vérifié dans pf2-fr) et groupe de quatre confirmé. Partie 2 révision 11 et modèle synchronisé. Macro actualisée avec quatre portraits, renard d’Éos confirmé.

Confirmation MJ : Éos voit le vieux renard ; Eryn sa grand-mère astrologue. Les quatre apparences sont définitives pour cette préparation (partie 2 révision 12).

Révision de relecture du soir : partie 1 et partie 2 révision 13, modèles synchronisés. Sauvegarde `festival-partie1-relecture-20261128-191602.json`. Statuts de checklist inchangés ; tâches restantes actualisées. Les anciennes propositions retirées du conducteur restent en historique Git et sauvegarde, non à jouer.

## Distribution des cirques — 29 novembre 2026

Les deux factions permanentes et la distribution sont documentées dans [Sentence d’Extinction](Campagne-Sentence-d-Extinction.md#référentiel-des-deux-cirques--29-novembre-2026). Les deux scènes de démonstration du Festival comportent les fiches liées des 14 membres actifs des Merveilles Vagabondes et des quatre membres de la Ménagerie Céleste. Myron demeure dans la faction comme membre historique décédé, pas comme participant aux spectacles. Axel présente les numéros, les frères Kiro (tengu) et Doran (orc) Kanbali assurent les acrobaties, Mordaine et Hod gèrent le numéro d’évasion, Ilia et Monsieur Chatouille présentent les serpents, Bardolph peut participer. Le Professeur coordonne ; les artistes du spectacle annexe peuvent être rencontrés dans les coulisses. Modèles et préparations modifiés séparément pour préserver les retouches MJ. Révisions des préparations : 14.

### Distribution resserrée — révision 15

Les deux modules du Festival et leurs modèles comportent désormais sept blocs Merveilles : Professeur, Mordaine, Ilia avec Monsieur Chatouille, Doran et Hiro ensemble, Bardolph, Axel, Barnabé Pompom (clown). Les quatre rivaux sont inchangés. Les artistes secondaires ont été retirés des conducteurs et de la faction active sans supprimer leur historique. Aucun Actor ni portrait importé. Sauvegarde privée `cirque-distribution-20261129-121842.json`.

## Rencontre publique avec le Nouveau Thassilon — décision MJ du 29 novembre

Événement public facultatif, hors table 2d10 : au Hall des Nations, Wynsal Étoilené, primarque par intérim d’Absalom, accueille les deux souveraines du Nouveau Thassilon, Bélimarius (Edasseril, ancienne seigneur des runes de la Jalousie) et Sorshen (Eurythnie, ancienne seigneur des runes de la Luxure). Sorshen privilégie les relations diplomatiques, Bélimarius reste attachée au prestige et aux traditions de l’ancien empire. Le primarque assure la courtoisie de la réception. Les PJ peuvent observer, écouter les discours ou être brièvement présentés aux dignitaires selon leurs initiatives ; aucune quête, aucun jet ni incident obligatoire. La rencontre elle-même est une adaptation MJ, pas un événement canonique attesté du Festival. À insérer dans la réserve d’événements facultatifs et lier les trois fiches PNJ existantes après vérification, sans ajouter un résultat 2d10 ni créer de doublons. Sources : Lost Omens World Guide, Nouveau Thassilon ; Guide des joueurs d’Agents d’Absalom (primarque par intérim). **Intégré en SQLite le 29 novembre : les trois PNJ permanents et leurs portraits existants sont liés aux deux conducteurs et à leurs modèles.**

### Incidents possibles pendant la réception (facultatifs, 1d6 si souhaité)

Choisir au plus un ou deux incidents selon le temps disponible ; aucun incident obligatoire. Le reste de la réception peut se dérouler normalement. Les PJ ne commandent pas les souveraines ni leurs gardes. Ces six situations sont des créations MJ ; pas de menace majeure ou de nouvelle intrigue imposée.

1. **Un drapeau qui fait scandale.** Une ancienne bannière impériale thassilonienne décore l’estrade. Des réfugiés varisiens protestent contre le symbole de l’asservissement de leurs ancêtres. Sorshen souhaiterait une bannière contemporaine ; Bélimarius défend le prestige de l’ancien empire. Les PJ peuvent retrouver le décorateur, proposer un emblème neutre et permettre une protestation pacifique.
2. **Erreur de protocole.** Le maître de cérémonie présente Sorshen comme seule souveraine du Nouveau Thassilon. Bélimarius refuse de prendre place. L’organisateur a perdu la fiche de protocole ; les PJ peuvent lui fournir les titres corrects, transmettre un message à Wynsal ou obtenir une présentation rectificative sans humilier personne.
3. **Une ancienne victime de Thassilon.** Un Varisien interpelle les deux souveraines au sujet des souffrances de sa famille. Il est bouleversé mais non violent. Les gardes souhaitent l’éloigner ; les PJ peuvent l’écouter, calmer la situation et demander une audience ultérieure. Sorshen peut accepter de l’entendre ; Bélimarius considère son intervention comme une offense.
4. **Le cadeau enchanté.** Une miniature animée offerte à Wynsal projette accidentellement des colonnes gigantesques, des runes et des silhouettes illusoires au-dessus de l’estrade. La garde craint une attaque. Retrouver l’artisan et son dispositif de commande, reconnaître l’illusion ou rassurer le public. Aucun effet hostile réel.
5. **Le journaliste provocateur.** Un reporter des Yeux d’Absalom demande publiquement à Bélimarius si elle entend rétablir l’esclavage, en quête d’un titre scandaleux. Les PJ peuvent maintenir le passage libre, organiser un entretien séparé ou laisser les souveraines répondre. Pas de censure imposée.
6. **Le souvenir dérobé.** Un jeune pickpocket dérobe une broche de cérémonie à un membre de la délégation d’Edasseril, ignorant sa valeur symbolique. Les gardes soupçonnent un espion. Des témoins ont vu le jeune partir vers les stands ; retrouver le bijou et éviter que le vol ne devienne une crise diplomatique.

DD indicatif 16 si un jet est utile ; adapter au niveau réel et ne pas faire dépendre la rencontre d’un jet unique. Aucune modification de la table 2d10. À intégrer avec les trois blocs PNJ permanents dans une rubrique distincte des événements du Festival (partie 1, rappel facultatif partie 2 ; ne jouer la réception qu’une fois). Éviter d’imposer un combat, une arrestation ou un résultat politique. SQLite mise à jour et vérifiée : les deux préparations passent en révision 16, avec onze blocs dans la rubrique facultative (introduction, trois fiches PNJ liées, six incidents, conseils MJ). Les modèles ont été modifiés séparément pour préserver les retouches. Sauvegarde privée : `festival-thassilon-20261129-134258.json`.

## Révision du 29 novembre — chefs de faction et deux versions du spectacle

Partie 1 : à la sortie du Ratisseur, les six chefs de faction sont disponibles pour les retrouvailles : Galahen, Eando Kline, Fola Barun, Calisro Benarry, Gorm Granmarteau et Urwal. Fola établit la liaison mentale pendant l’intervention et relaie les indications de Wakeiwa, puis retrouve les PJ à la fin. Partie 2 : reprise à la Grande Loge avec les Chasseurs de l’Étoile, les autres aspirants, Corvan, Ambrus, les six chefs de faction ; retour auprès de Valsombre, Asilia, Lavarsus (visite si encore détenue) et des organisateurs. Distribution des deux cirques conservée, avec les sept blocs des Merveilles et les quatre rivaux.

Le danger d’empoisonnement est connu avant la sélection. Trois temps : aider les troupes et déterminer le vainqueur ; jouer uniquement le spectacle des Merveilles ou celui de la Ménagerie, selon le résultat. Les Merveilles offrent un accès privilégié mais exposent des proches ; Dusklight contrôle davantage les coulisses. Dans chaque variante, inspection, prévention possible, secours en cas d’activation, indice du Palais des rêves. Les personnages actifs de la troupe gagnante sont directement disponibles dans la variante correspondante.

Source vérifiée : volume français 1, tome 3 *Pas de compromis*, chapitre 3 *Jeux mortels*, pp. 170–185 ; Irorium, coulisses pp. 175–176, plan général p. 210. Le texte recommande une carte d’arène distincte à l’échelle de combat. Le fichier `irorium.webp` est déjà présent dans les ressources Foundry du tome 3, mais aucune nouvelle scène n’est créée. Volume français 2, tome 4, chapitre 3, carte du Parc du Tourment p. 54, zone F19 : chapiteau abandonné, autre contexte. Pour le spectacle de cette campagne, préparer une carte jouable comprenant piste, gradins, régie et enclos. Le cristal et les deux variantes du spectacle restent des adaptations MJ.

SQLite vérifiée : préparations P1 et P2 révision 17, modèles modifiés séparément pour préserver les retouches ; sauvegarde privée `festival-factions-spectacles-20261129-140348.json`. Aucune modification des statuts de checklist ni des scènes Foundry.

## Reprise après la première séance jouée — 1er décembre 2026

Préparation P1 révision 34 conservée. P2 révision 18 : sécurité 3/10, confiance de Valsombre 4/10, réputation organisation 6/10, popularité Merveilles 3/10 et Ménagerie 5/10, catastrophe du Ratisseur 1/6 ; hommage Noirs Doigts 0. Portraits temporaires de Valsombre et Wakeiwa reportés dans P2 ; modèle modifié indépendamment sans inscrire les compteurs d’une séance réelle. Démonstration Ménagerie en premier (Danika/lion, Viktor/feu, Jellico/acrobatie), Merveilles ensuite. Les deux variantes du grand spectacle restent inchangées en attente du choix MJ concernant le poison. Piste de Wakeiwa : plans potentiellement consultés durant son hébergement au Palais des rêves (ajout MJ), enquête anticipée possible avant le 21 ; aucun meurtre forcé si les PJ l’empêchent.

Palais raccourci : E1–E3, E24, E28/E29 (pièges simples adaptés), E30 (preuves et escalier), E31 (deux voyous marinés N1), E35 éventuellement un nécrophage N3, E36 (registre et Nesret), E37 (Pratchett). Groupe réel vérifié dans Foundry : Éos N3, Pépin N4, Vaga N3, Eryn N3. Profil proposé N4 CA20 PV65 attaque +12 ; seul par défaut, au plus une ombre N0. DD de Vigueur des Noirs Doigts 18. Faucheur : d4 1 renard d’Éos, 2 Maelorn (père adoptif druide de Pépin), 3 Sali, 4 grand-mère astrologue d’Eryn. Macro source actualisée. Sauvegarde SQLite privée festival-p2-reprise-20261201-145738.json.
