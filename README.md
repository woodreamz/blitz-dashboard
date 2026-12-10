# Tableau de bord – Blitz 2 Varennes (M13 A)

Tableau de bord statique des statistiques de l'équipe BLITZ 2 (AHM Varennes, saison 2026-27).

## Utilisation

Ouvrir `index.html` dans un navigateur. Aucun serveur ni dépendance n'est requis.

## Structure

- `index.html` / `styles.css` / `app.js` : la page (Aperçu, Joueurs, Stats avancées, Matchs, Classement).
- `data/team-data.js` : instantané des données (`window.TEAM_DATA`).
- `scripts/build_data.py` : régénère `data/team-data.js` depuis l'API publique Spordle
  (`pub-api.play.spordle.com`), celle qu'utilise le site de l'AHMV.
- `.github/workflows/pages.yml` : mise à jour quotidienne des données et publication sur GitHub Pages.

## Confidentialité

Les joueurs sont mineurs et le site est public. Le script publie donc seulement le prénom et
l'initiale du nom (ex. « Alec L. »), pour les joueurs des deux équipes et le personnel, et remplace
les identifiants Spordle (qui mènent à des profils publics nominatifs) par des identifiants opaques.
La page demande aussi aux moteurs de recherche de ne pas l'indexer (`noindex`).

## Mettre à jour les données

Automatiquement : le workflow GitHub Actions lance le script chaque jour vers 5 h (heure de l'Est)
et publie le site. Il peut aussi être lancé à la main (onglet Actions → « Run workflow »).
La clé doit être enregistrée dans le secret de dépôt `SPORDLE_API_KEY`.

Manuellement :

```sh
SPORDLE_API_KEY=<clé> python3 scripts/build_data.py
```

La clé est la clé publique envoyée par le site de l'AHMV dans l'en-tête `authorization`
(visible dans les outils de développement du navigateur). Elle n'est pas versionnée.

Les statistiques individuelles (buts, passes, MP, etc.) sont calculées dans la page à partir des
feuilles de match (`/games/{id}/boxScore`) et des alignements (`/games/{id}/lineups`), ce qui
permet de les filtrer par type de match (Tous, Saison, Tournoi). Les matchs hors concours sont exclus.
