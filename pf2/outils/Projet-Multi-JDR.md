# Projet Multi-JDR — tables de jeu PF2
[← Outils](../../OUTILS.md)

Cadrage validé le 3 décembre 2026 à partir des échanges MJ. Non implémenté à cette date, sauf fonctionnalités préexistantes explicitement indiquées. Ce document est le suivi durable du chantier ; le code et les données runtime restent les sources de vérité de l'existant.

## Décisions validées
- Deux tables de JDR (et non deux systèmes de règles ou deux infrastructures) : Société des Éclaireurs, table ouverte existante ; La Saison des Fantômes, table fermée en présentiel de cinq joueurs. Quatre joueurs communs, un nouveau joueur. Les identités Discord sont globales, les appartenances et personnages sont propres aux tables. Les identifiants réels des joueurs restent hors du dépôt public.
- Une table peut regrouper plusieurs campagnes/scénarios. La campagne Saison des Fantômes est affectée à sa table ; les autres affectations de jeu existantes relèvent des Éclaireurs. Catalogue, bibliothèque, informations du monde, préparation et administration MJ communs.
- Liste des deux tables en dur dans une configuration TypeScript centralisée, avec identifiants stables et indicateurs de fonctionnalités ; pas de CRUD de tables. Nom technique proposé : JdrTable / jdrTableId. Persister le rattachement dans les données métier concernées.
- Deux serveurs Discord distincts, même application/bot, même backend. Résoudre explicitement la table via guildId (serveur), pas via channelId (salon). Les salons, forums et publications sont configurés ou résolus à l'intérieur du bon serveur. Les interactions différées, boutons, liens web et tâches de synchronisation doivent préserver et vérifier la table. Refuser les serveurs non configurés.
- Foundry activé pour les Éclaireurs, désactivé pour la Saison des Fantômes en V1. Un personnage peut exister sans Actor Foundry ; ne pas créer d'Actor factice. La table sans Foundry ne déclenche ni lecture/cache nécessaire à ses PJ, ni activation de séance, ni synchronisation, ni versement Foundry. La désactivation volontaire est distincte d'une panne.
- Planification, début/fin de séance, participants, résumés, historique, XP et niveau calculé pour les deux tables. Quêtes/choix de quêtes, contacts et réputations non requis pour la Saison des Fantômes en V1. Les automatismes spécifiques aux Éclaireurs doivent conserver leur comportement. Butin non synchronisé via Foundry pour la table fermée ; éventuel suivi manuel à arbitrer.
- Wiki unique, deux blocs de navigation et historiques de séances distincts. **Mes personnages est maintenu pour les deux tables**, avec identification de la table et fiche allégée si nécessaire. Afficher XP cumulée et niveau calculé depuis les données métier, même sans Actor. Ne pas maintenir une seconde valeur d'XP indépendante dans le Wiki. Pour les Éclaireurs conserver la distinction entre niveau réellement appliqué dans Foundry et niveau acquis ; Foundry consomme la progression lorsque activé.
- Calendriers en jeu indépendants, époque et lieu distincts ; numérotation et états de séance indépendants. Date exacte et calendrier de la nouvelle table à confirmer.
- Progression (décision MJ du 4 décembre 2026) : conserver le barème XPC historique des Éclaireurs ; utiliser pour la Saison des Fantômes le barème standard PF2 de 1 000 XP par niveau. Conserver le cumul des XP attribués, reporter le surplus au niveau suivant et afficher le niveau calculé ainsi que la progression sur 1 000 XP dans le Wiki. Le mode de progression dépend de la configuration de la table, indépendamment de Foundry. Les éventuelles récompenses de résumés propres à cette table restent à préciser.
- Migration : toutes les anciennes données propres à une table rattachées aux Éclaireurs sans renumérotation ni perte ; aucune duplication des référentiels communs. Affecter la campagne Saison des Fantômes à sa table sans déplacer des séances historiques. Nouvelle table avec historique vierge.

## Constats techniques (lecture de origin/main le 3 décembre)
- DiscordService.config utilise DISCORD_GUILD_ID et des noms de salons ; DiscordCommandsService transporte déjà guildId dans plusieurs interactions. Auditer enregistrement des commandes, recherches de salons, listeners et publications asynchrones.
- DiscordCommandsService active Foundry au début de séance, consulte le cache Actors/niveaux, prépare XP, pièces et réputations et resynchronise Foundry en fin de séance. La clôture tolère déjà l'indisponibilité Foundry ; il faut distinguer désactivation et indisponibilité.
- Pf2CareerXp.ts contient un barème historique XPC, les récompenses de résumés, et un cumul indexé au moins dans certains calculs par actorId. Auditer les clés de progression et introduire une identité PJ stable indépendante des UUID Foundry, sans perdre les anciennes attributions.
- Pf2PersistenceService contient notamment pf2_session, pf2_session_discord_context, pf2_session_preparation, pf2_session_finish_report, pf2_player_identity et pf2_player_character_owner. Auditer les contraintes, requêtes, numérotation et états actifs.
- Le helper possède déjà le filtre Saison des Fantômes (commits 484c1b8, 025e310) ; ce filtre ne constitue pas un cloisonnement des tables.

## Configuration et raccordement Discord
Liste métier et capacités définies dans le code ; conserver les secrets en configuration de déploiement. Garder la compatibilité avec DISCORD_GUILD_ID existant ; le nouvel ID serveur et les éventuels IDs salons seront renseignés lors du raccordement. Le MJ invite l'application existante sur le second serveur via Discord Developer Portal / Installation (bot et applications.commands), avec les permissions nécessaires aux seules fonctionnalités retenues. Pas de nouveau token nécessaire. Activer le mode développeur pour copier l'ID du serveur et les IDs de salons utiles. Identifier le nouveau joueur après accès effectif au serveur ; ne pas inventer son ID.

## Travaux ouverts (ordre proposé)
- [ ] Audit exhaustif des appels Discord, Foundry, SQLite, wiki, routes admin, tâches différées et tests ; préciser les frontières des données communes.
- [ ] Définir configuration et identifiants stables, capacités et résolution stricte de table ; valider le calendrier et implémenter les deux barèmes XP validés.
- [ ] Migration additive et idempotente ; sauvegarde, test sur copie, conservation des identités et références anciennes.
- [ ] PJ sans Actor, calcul XP par identité PJ et table ; affichage Wiki des XP et niveaux ; tests de parité des Éclaireurs.
- [ ] Bot multiserveur : commandes autorisées par table, planification, début/fin et notifications ; aucun appel Foundry pour la nouvelle table ; isolation des boutons et états différés.
- [ ] Historiques, calendrier, numérotation, préparations affectées et résumés ; navigation Wiki et Mes personnages ; admin commun avec filtre/table visible.
- [ ] Raccordement du deuxième serveur et identification des membres ; tests croisés (deux séances n°1, deux séances actives, joueur commun, absence d'Actor, aucune publication ni XP croisée).
- [ ] Déploiement contrôlé après CI et validation ; mettre à jour les documents de fonctionnement et fermer les tâches effectivement livrées.

## Arbitrages restant ouverts
Identifiants Discord réels et salons, date/calendrier initial, éventuelles récompenses XP de résumés pour la table fermée, détail des champs de fin de séance et du suivi manuel du butin, modalités exactes de publication Wiki et appartenance des préparations. Les options non validées ne sont pas des décisions.
