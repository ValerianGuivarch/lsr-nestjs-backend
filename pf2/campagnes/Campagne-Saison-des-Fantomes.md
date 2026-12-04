# La Saison des Fantômes (Season of Ghosts)

[← Index des campagnes](../../CAMPAGNES.md)

## Statut et périmètre

Campagne officielle Pathfinder 2e, en préparation, à jouer. Quatre volumes, niveaux 1 à 13. Aucun événement de partie n'est validé ici. Les sources anglaises privées demeurent la référence canonique ; distinguer la lecture MJ des adaptations et de ce que savent les joueurs. Ne pas modifier les originaux. Les données de catalogue, de séances et de Foundry restent dans leurs systèmes respectifs.

## Choix de préparation

- Conserver Willowshore comme nom de ville et les règles pré-Remaster de la campagne ; terminologie française cohérente entre volumes, distances converties en mètres/kilomètres (5 pieds = 1,50 m).
- Traduction intégrale du contenu éditorial et jouable, pas un résumé : descriptions, dialogues, règles, profils, DD, trésors, tables, encadrés, renvois aux pages originales. Mise en page française simplifiée ; conserver les principales illustrations et cartes originales, y compris les repères de zone. Publicités non reproduites ; licence originale en annexe. Signaler les erreurs du texte source et les décisions de traduction dans le glossaire. Une seconde relecture exhaustive reste nécessaire.
- Guide des joueurs V2 : version adaptée sans révélations, seul calendrier impérial (7223 au départ), aucun dévoilement du cycle de 115 ans, de la malédiction ni du déroulement futur. PJ élevés à Willowshore, liens familiaux et locaux recommandés, aucune obligation de jouer un lanceur de sorts. Conserver aussi le guide original et sa traduction intégrale V1 pour le MJ.
- Pitch joueurs : la fête de la Reconstitution, tradition de la ville, réunit les habitants ; les personnages ont des attaches à Willowshore et doivent pouvoir coopérer au bénéfice de leur communauté. Ne pas dévoiler la nature du paysage mental.

## Sources privées et reprise technique

Racine bibliothèque : `/home/valou/services/pf2-data`. Campagne : `Campagnes/Campagnes longues/Season of Ghosts/`. Originaux anglais dans `Episodes/01 - The Summer That Never Was/Documents/`, `02 - Let the Leaves Fall/Documents/`, `03 - No Breath to Cry/Documents/`, `04 - To Bloom Below the Web/Documents/`. Les noms des fichiers anglais des tomes 1 à 3 comportent un caractère inhabituel ; rechercher le PDF anglais dans le dossier plutôt que reconstruire son nom. Les guides sont dans `Guides joueurs/`.

Les manuscrits complets ou en cours et le glossaire partagés sont dans `_AI/season-of-ghosts-20261125/traduction-fr/` : `tome-1-fr-en-cours.md` à `tome-4-fr-en-cours.md`, `glossaire-fr.md`. Chronique MJ : `Références/Univers/Chroniques MJ/Chronique - La Saison des Fantômes - 4723 AR (info).pdf`, source `_AI/season-of-ghosts-20261125/chronique.md`.

Répertoires de rendu (mini-PC) :
- `/home/valou/services/_travail/PF2/20261125-sog-tome1-fr/`
- `/home/valou/services/_travail/PF2/20261126-sog-tome2-fr/`
- `/home/valou/services/_travail/PF2/20261203-sog-tome3-fr/`
- `/home/valou/services/_travail/PF2/20261204-sog-tome4-fr/` — `render-tome4.py`, `assets/`, `tome4-fr.html`, `tome4-fr.pdf`.

Préserver ces répertoires tant que la traduction et sa validation sont en cours. Les documents privés ne doivent pas être poussés dans Git.

### Point de reprise — 4 décembre 2026

| Volume | Statut |
| --- | --- |
| 1 — L'Été qui n'a jamais existé | Traduction complète publiée ; original conservé. |
| 2 — Que les feuilles tombent | Traduction complète publiée ; original conservé. |
| 3 — Plus de souffle pour pleurer | Traduction complète publiée ; original conservé. |
| 4 — Fleurir sous la toile | En cours : pages sources 1 à 47, 71 pages françaises, 36 061 mots (PDF 4 124 313 octets). Introduction et chapitres 1 et 2 terminés ; chapitre 3 traduit jusqu’à l’arrivée dans l’Emprise de Kugaptee, manoir restauré C1–C8 complet. Reprendre page 48 (page physique PDF 50). |

Contrôle du 4 décembre : l'API des ressources renvoie `present: true` pour les trois volumes français et leurs originaux, ainsi que les trois guides joueurs. Le tome 4 ne possède encore que son original dans le catalogue. Le PDF intermédiaire n'est pas publié. Identifiant catalogue de la campagne : `season-of-ghosts` ; parties `season-of-ghosts-volume-1` à `season-of-ghosts-volume-4`, `season-of-ghosts-player-guide`.

### Procédure de continuation

1. Lire la fin du manuscrit du tome 4 et repérer le marqueur unique `Fin de l'extrait de travail : page N` ; ne jamais écraser une progression existante. Les pages sources imprimées N correspondent aux pages physiques PDF N+2. Extraire par petits blocs via `pdftotext -f ... -l ... -raw`. Traduire fidèlement, remplacer le marqueur par le texte et un nouveau marqueur. Mettre à jour ce point de reprise et le glossaire après chaque étape validée.
2. Pour les illustrations, utiliser `pdfimages -list` puis `pdfimages -png`, associer les masques de transparence aux images et contrôler une planche de contact ; sauvegarder en JPEG dans `assets/`. Pour les cartes, rendre la page originale avec `pdftoppm` et recadrer le plan avec ses repères imprimés ; ne pas se limiter à l'image brute qui peut omettre les légendes.
3. Ajouter les illustrations à `render-tome4.py` par ancres textuelles uniques ; actualiser la mention de pages sources. Exécuter le script puis convertir l'HTML en PDF avec LibreOffice headless (profil isolé dans le répertoire de travail). Contrôler le texte via `pdftotext -layout`, le nombre de pages, l'absence de pages vides et la présence des sections/fiches attendues ; contrôler visuellement plusieurs pages et cartes via `pdftoppm`. Ne pas prétendre avoir effectué une relecture exhaustive si seuls des contrôles ponctuels ont été faits.
4. Restent la fin du chapitre 3 (p. 48–61), Poursuivre la campagne (p. 62–65), Des horreurs parmi nous (p. 66–71), Boîte à outils (p. 72–81), bestiaire et PNJ (p. 82–91), fin éditoriale et licence. Vérifier la pagination réelle de fin dans l'original. Harmoniser les noms des objets et créatures, conserver les références aux pages sources, retirer le marqueur provisoire et la mention de traduction en cours. Vérifier le fichier final avant publication.
5. Publier uniquement la version complète dans le dossier Documents du tome 4, à côté de l'anglais, sous `Campagne - Season of Ghosts - Tome 4 - Fleurir sous la toile (fr trad).pdf`. Utiliser l'API catalogue existante sur `http://127.0.0.1:3333/api/pf2-mj/` : export `data-export/catalogue?id=season-of-ghosts`, ajouter le fichier français et son lien à la partie tome 4 (`variant: traduction`, `completeness: complet`, `translationOf: pdf-local-3772d5f136cf2434`), tester `data-import/catalogue?dryRun=true` puis importer. Ne pas modifier directement SQLite. Vérifier `scenarios/season-of-ghosts-volume-4/resources` et l'ouverture HTTP du PDF via la bibliothèque publique de l'administration. Conserver originaux et manuscrits.

## Repères MJ — révélations interdites aux joueurs

Willowshore, dans le Shenmen (Tian Xia), est prisonnière d'une boucle annuelle durant 115 ans après le rituel raté du gouverneur Heh Shan-Bao en 4608 AR / 7108 impérial. Début réel de campagne : 4723 AR / 7223 impérial. La ville restaure sa cohésion, découvre la vérité, accomplit la transmigration et retrouve le monde des vivants. Le dernier tome traite du retour de la ville, de l'accord avec Ren Mei Li, des Cinq Saisons, des meurtres et du conflit final contre Kugaptee. Voir les sources originales et la chronique MJ, et non ce bref rappel, pour les détails canoniques.
