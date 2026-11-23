# Notre famille

Le portail de la famille : une seule adresse pour tous les sites de la maison (cadeaux, puis courses, calendrier…), servis par un seul programme sur le PC de la maison.

- **Accueil** : une tuile par site. On choisit son profil une fois, sans mot de passe ; il vaut pour tous les sites et reste mémorisé un an sur l'appareil.
- **La famille** (onglet Famille) : les membres, leur couleur, leur date de naissance et s'ils peuvent se connecter. C'est la même famille dans tous les sites : un changement ici arrive aussitôt dans chacun.
- **Les sites** : chacun est servi sous son propre chemin. Aujourd'hui : [Nos cadeaux](https://github.com/LDieterlen/Famille-ListeDeNoel) (`/cadeaux/`), [Nos tâches](https://github.com/LDieterlen/Famille-Todo) (`/taches/`) et [Nos repas](https://github.com/LDieterlen/Famille-Recettes) (`/repas/`).

## Lancer le portail

Il faut Node.js 22.13 ou plus récent.

```sh
npm install          # récupère les sites (une fois, puis après chaque changement de version d'un site)
npm start            # écoute sur le port 3000 (PORT=8080 npm start pour changer)
npm test             # reprise de la famille, profil, montage des sites
```

## Les données

Tout est dans le dossier `donnees` (la variable `DONNEES` permet d'en choisir un autre) :

```
donnees/
  portail/    la famille (portail.db) et ses sauvegardes
  cadeaux/    la base du site Nos cadeaux et ses sauvegardes
  taches/     la base du site Nos tâches et ses sauvegardes
  repas/      la base du site Nos repas et ses sauvegardes
```

- **Sauvegarde automatique** : à chaque lancement, le portail et chaque site copient leur base dans leur dossier `sauvegardes/` (une par jour, les 14 dernières sont gardées), et encore avant de retirer un membre de la famille.
- **Sauvegarde à la main** : fermer d'abord le portail, puis copier **tout** le dossier `donnees`. Pendant qu'il tourne, les derniers changements sont encore dans les fichiers `-wal` : copier les `.db` seuls peut les perdre.
- **Restaurer** : fermer le portail, puis dans le dossier concerné (`portail`, `cadeaux`, `taches` ou `repas`), supprimer la base et ses fichiers `-wal` et `-shm`, et copier la sauvegarde voulue à sa place sous le nom de la base (`portail.db`, `cadeaux.db`, `taches.db`, `repas.db`). Au lancement suivant, chaque site reçoit la famille du portail : un membre absent de la famille restaurée est retiré de Nos cadeaux, après une copie ; Nos tâches et Nos repas le masquent seulement et le retrouvent s'il revient.

### Premier lancement : reprise de Nos cadeaux

Au tout premier lancement, le portail reprend la famille déjà saisie dans Nos cadeaux, avec ses identifiants : chaque cadeau reste à sa personne. Si les données de l'ancien `NosCadeaux.exe` sont encore directement dans `donnees/` (`cadeaux.db`, `sauvegardes/`), le portail les range d'abord dans `donnees/cadeaux/`. Il suffit donc de poser `NotreFamille.exe` dans le dossier de `NosCadeaux.exe`, après avoir fermé ce dernier.

## Version Windows (NotreFamille.exe)

```sh
npm install                                  # sites et outils de fabrication (une fois)
npm run exe -- /workspaces/Pro/NosCadeaux    # fabrique dist/NotreFamille.exe et le copie dans ce dossier
```

L'exécutable contient Node.js, le portail et tous les sites : rien à installer sous Windows. Un double-clic lance le portail et ouvre le navigateur ; la fenêtre noire doit rester ouverte, la fermer arrête tous les sites. Les données sont dans le dossier `donnees` à côté de l'exécutable ; une recopie ne les écrase jamais.

- **Passer de NosCadeaux.exe à NotreFamille.exe** : fermer la fenêtre de Nos cadeaux, lancer `NotreFamille.exe` depuis le même dossier, puis remplacer dans `shell:startup` le raccourci de `NosCadeaux.exe` par un raccourci de `NotreFamille.exe`. Le port reste le 3000 : la commande `tailscale serve --bg 3000` n'a pas à changer. L'adresse habituelle ouvre maintenant l'accueil du portail ; les cadeaux sont sur sa tuile (`…/cadeaux/`).
- Au premier lancement, Windows peut afficher « Windows a protégé votre ordinateur » (programme non signé) : *Informations complémentaires* → *Exécuter quand même*. Le pare-feu demande ensuite d'autoriser l'accès : cocher **Réseaux privés**.
- L'accès depuis les téléphones et depuis l'extérieur (Tailscale) se fait comme pour Nos cadeaux : voir son README. Ne jamais utiliser **Funnel** : le portail n'a pas de mot de passe.

## Les sites

Chaque site garde son propre dépôt et tourne aussi seul pour le développement. Le portail le tire comme dépendance git, à une version précise (`package.json`), et le déclare dans `sites.js` (chemin, nom et description de sa tuile).

- **Passer à une nouvelle version d'un site** : remplacer l'identifiant du commit à la fin de son adresse dans `package.json`, puis `npm install`, `npm test`, et refabriquer l'exe.
- **Ajouter un site** : il doit exporter `creerSite` et `PUBLIC` (le dossier de ses pages), comme Nos cadeaux, avec le même contrat (voir la section « Dans le portail de la famille » de son README) : `traiter(req, res, chemin, idDuProfil)`, `synchroniserFamille(personnes)`, `listerPersonnes()`, et des pages qui n'utilisent que des adresses relatives. Ajouter sa dépendance dans `package.json` et une entrée dans `sites.js`.
