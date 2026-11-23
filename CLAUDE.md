# Notre famille

The family portal (Node ≥ 22.13, no runtime dependency besides the family's own sites, SQLite via `node:sqlite`): one
Node process on the home PC, reached over Tailscale Serve, serving every family site under a path (`/cadeaux/`…) and
built into a single Windows exe. User-facing text (UI, README, commits) is in French.

- `portail.js` routes: portal pages and API at the root, each site of `sites.js` under `/<chemin>/` (`/<chemin>` is
  redirected with a relative 301). The portal owns the family (`famille.js`, `donnees/portail/portail.db`) and the
  profile choice (cookie `profil=<id>`, same name as the gifts site alone, so phones keep their profile).
- Each site lives in its own repository, pinned by commit in `package.json` (git+https URL), and follows the contract
  of the gifts site (README of `nos-cadeaux`, section « Dans le portail de la famille »): `creerSite`, `PUBLIC`,
  `traiter(req, res, chemin, idDuProfil)`, `synchroniserFamille`, `listerPersonnes`. Never edit a site here: change
  it in its repository, then bump the commit.
- Family invariants (covered by `test/famille.test.js`): on first start the family is taken over from the first site
  that has one, ids kept, before any `synchroniserFamille`; a change is committed only once every site accepted it;
  the family never becomes empty; ids are never reused (AUTOINCREMENT).
- `reprise.js` moves the old `NosCadeaux.exe` data (`donnees/cadeaux.db`…) into `donnees/cadeaux/` on first start;
  data is opened only once the port is free (an old exe still running holds it).
- The exe (`npm run exe`) embeds `public/` as `portail/<file>` and each site's `PUBLIC` as `<chemin>/<file>`; any new
  file there is picked up automatically.
- `npm test` must stay green.
