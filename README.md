# Tableau de bord – Blitz Varennes

Tableau de bord statique des statistiques d'équipes de hockey mineur suivies sur le site de l'AHM Varennes (saison 2026-27).
L'équipe affichée par défaut est M13 A – Blitz 2 ; le titre de la page est une liste déroulante
pour changer d'équipe, et `?equipe=<slug>` dans l'adresse présélectionne une équipe
(ex. `?equipe=m11-b-blitz-1`). Le filtre Type affiche les matchs de saison par défaut ; `?type=tous` ou `?type=tournoi` présélectionne un autre choix.

## Utilisation

Ouvrir `index.html` dans un navigateur. Aucun serveur ni dépendance n'est requis.

## Structure

- `index.html` / `styles.css` / `app.js` : la page (Aperçu, Joueurs, Stats avancées, Matchs, Classement).
- `data/teams.js` : liste des équipes (`window.TEAMS`) ; la première est l'équipe par défaut.
- `data/teams/<slug>.js` : instantané des données d'une équipe (`window.TEAM_DATA`).
- `data/opponents/<id>.js` : rapport sur chaque adversaire d'un match à venir, chargé à la demande
  (bouton « Rapport sur l'adversaire » dans l'Aperçu et l'onglet Matchs).
- `scripts/build_data.py` : régénère ces fichiers depuis l'API publique Spordle
  (`pub-api.play.spordle.com`), celle qu'utilise le site de l'AHMV.
- `.github/workflows/pages.yml` : mise à jour quotidienne des données et publication sur GitHub Pages.

## Confidentialité

Les joueurs sont mineurs et le site est public. Le script publie donc seulement le prénom et
l'initiale du nom (ex. « Alec L. »), pour les joueurs des deux équipes et le personnel, et remplace
les identifiants Spordle (qui mènent à des profils publics nominatifs) par des identifiants opaques.
La page demande aussi aux moteurs de recherche de ne pas l'indexer (`noindex`).

## Ajouter une équipe

Ajouter son numéro Spordle (celui de l'adresse `https://www.ahmv.net/fr/teams/<numéro>`) à la liste
`TEAMS` de `scripts/build_data.py`, puis relancer le script. L'ordre de la liste est celui de la
liste déroulante ; la première équipe est affichée par défaut.

## Mettre à jour les données

Automatiquement : le workflow GitHub Actions lance le script à chaque push sur `main` et deux fois
par jour, vers 5 h 30 et 12 h 30 (heure de Montréal ; une heure plus tard à l'heure d'été), puis publie le site. Les données sont enregistrées
à chaque exécution, même sans nouveau match : l'heure affichée au bas de la page indique donc la
dernière vérification. Le workflow peut aussi être lancé à la main (onglet Actions → « Run workflow »).
La clé doit être enregistrée dans le secret de dépôt `SPORDLE_API_KEY`.

Manuellement :

```sh
SPORDLE_API_KEY=<clé> python3 scripts/build_data.py
```

La clé est la clé publique envoyée par le site de l'AHMV dans l'en-tête `authorization`
(visible dans les outils de développement du navigateur). Elle n'est pas versionnée.

Les feuilles de match et alignements des matchs terminés sont gardés en cache dans `.cache/spordle/`
(non versionné, puisqu'il contient les noms complets ; conservé entre les exécutions par le cache
GitHub Actions). Seuls les nouveaux matchs sont demandés à l'API : une exécution sans nouveau match
fait environ 11 appels pour les 3 équipes. La fiche de chaque équipe (nom, catégorie, logo,
organisation) est aussi gardée en cache, puisqu'elle ne change pratiquement pas. Une feuille n'est mise en cache qu'une fois le match approuvé
par la ligue (feuille finale). Pour tout retélécharger, supprimer `.cache/spordle/`
(ou les caches « spordle-… » dans l'onglet Actions → Caches).

Les rapports sur les adversaires sont compilés à partir des feuilles de match des matchs de
saison (ligue) de l'adversaire seulement ; un adversaire sans match de saison (souvent en
tournoi) n'a pas de rapport. Les joueurs adverses sont aussi mineurs : seuls le prénom,
l'initiale du nom et le numéro de chandail sont publiés. Chaque adversaire à venir ajoute un appel
par exécution (sa liste de matchs) ; ses feuilles de match passent par le même cache.

Les statistiques individuelles (buts, passes, MP, etc.) sont calculées dans la page à partir des
feuilles de match (`/games/{id}/boxScore`) et des alignements (`/games/{id}/lineups`), ce qui
permet de les filtrer par type de match (Tous, Saison, Tournoi). Les matchs hors concours sont exclus.
