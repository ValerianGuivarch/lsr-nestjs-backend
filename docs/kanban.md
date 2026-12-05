# Kanban L7R — V1

Application indépendante de Valmi, reconstruite en NestJS/React/Nx. Tableau, tickets, catégories, personnes, urgences, filtres et déplacement entre colonnes. Base SQLite dédiée (volume Docker kanban-data). Le schéma du prototype Mac n'est pas repris : import des anciennes données à étudier séparément.

## Exploitation
- API interne : 3336 ; frontend : 127.0.0.1:4206.
- Stack indépendante : deploy/linux/compose.kanban.yml.
- Déploiement des images par le workflow LSR.
- Avant publication : créer le DNS kanban.l7r.fr vers le serveur, ajouter uniquement le bloc Kanban du Caddyfile versionné au Caddyfile actif (ne pas écraser les autres sites), valider puis recharger Caddy.
- Sans authentification : toute personne ayant accès au site peut lire et modifier le tableau. Ne pas publier de données sensibles. Ne pas activer Ollama sur une URL publique sans contrôle d'accès et limitation d'usage.
- Ollama optionnel : KANBAN_OLLAMA_URL et KANBAN_OLLAMA_MODEL dans le fichier d'environnement de déploiement. Laisser URL vide pour désactiver le chat. Le tableau reste utilisable. Les suppressions sont uniquement manuelles.
- Pas de migration automatique des données Mac, ni de mutualisation IA Valmi.
