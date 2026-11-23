// The family, owned by the portal and handed to every site: one SQLite database in
// donnees/portail/, a dated backup first, then the migrations up to the current schema.
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

// One entry per version of the schema, applied in order. Never change an entry once
// released: append a new one. AUTOINCREMENT: the id of a removed member is never given
// to someone else, since the sites keep it in what is left of their data.
const MIGRATIONS = [
  `
CREATE TABLE personnes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nom TEXT NOT NULL,
  couleur TEXT NOT NULL,
  naissance TEXT,
  connexion INTEGER NOT NULL DEFAULT 0
);`,
];

export const VERSION = MIGRATIONS.length;
export const SAUVEGARDES_GARDEES = 14;

export class ErreurMetier extends Error {
  constructor(statut, message) {
    super(message);
    this.statut = statut;
  }
}
const invalide = message => new ErreurMetier(400, message);

const deux = n => String(n).padStart(2, '0');
const aujourdhui = () => {
  const d = new Date();
  return `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}`;
};
const dateValide = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
  && new Date(`${s}T12:00Z`).toISOString().slice(0, 10) === s;

// VACUUM INTO writes one self-contained file, including what is still in the WAL.
function sauvegarder(db, dossier, nom) {
  const sauvegardes = path.join(dossier, 'sauvegardes');
  mkdirSync(sauvegardes, { recursive: true });
  const fichier = path.join(sauvegardes, nom);
  if (!existsSync(fichier)) db.prepare('VACUUM INTO ?').run(fichier);
  // Dated names: alphabetical order is chronological order.
  const anciennes = readdirSync(sauvegardes).filter(f => /^portail-.*\.db$/.test(f)).sort().slice(0, -SAUVEGARDES_GARDEES);
  for (const f of anciennes) rmSync(path.join(sauvegardes, f));
}

function ouvrirBase(dossier) {
  mkdirSync(dossier, { recursive: true });
  const db = new DatabaseSync(path.join(dossier, 'portail.db'));
  db.exec('PRAGMA journal_mode = WAL;');
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version > VERSION) {
    db.close();
    throw new Error('Ces données viennent d’une version plus récente de Notre famille : lancez la dernière version.');
  }
  if (version > 0) {
    sauvegarder(db, dossier, `portail-${aujourdhui()}.db`);
    if (version < VERSION) sauvegarder(db, dossier, `portail-${aujourdhui()}-avant-version-${VERSION}.db`);
  }
  for (let v = version; v < VERSION; v++) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  return db;
}

// Same rules as the sites apply in synchroniserFamille, so that a change the portal
// accepts is never refused by one of them halfway through.
function lirePersonne(d) {
  const nom = String(d.nom ?? '').trim().slice(0, 60);
  if (!nom) throw invalide('Le prénom est obligatoire.');
  const couleur = /^#[0-9a-f]{6}$/i.test(d.couleur) ? d.couleur : '#b3362f';
  const naissance = d.naissance ? String(d.naissance) : null;
  if (naissance && !dateValide(naissance)) throw invalide('Date de naissance invalide.');
  return { nom, couleur, naissance, connexion: d.connexion ? 1 : 0 };
}

const enClair = p => p && { ...p, connexion: Boolean(p.connexion) };

// `sites`: the mounted sites, each with synchroniserFamille and listerPersonnes.
export function ouvrirFamille(dossier, sites) {
  const db = ouvrirBase(dossier);
  const q = {
    personnes: db.prepare('SELECT id, nom, couleur, naissance, connexion FROM personnes ORDER BY nom COLLATE NOCASE, id'),
    personne: db.prepare('SELECT id, nom, couleur, naissance, connexion FROM personnes WHERE id = :id'),
    inserer: db.prepare('INSERT INTO personnes (nom, couleur, naissance, connexion) VALUES (:nom, :couleur, :naissance, :connexion)'),
    insererId: db.prepare('INSERT INTO personnes (id, nom, couleur, naissance, connexion) VALUES (:id, :nom, :couleur, :naissance, :connexion)'),
    modifier: db.prepare('UPDATE personnes SET nom = :nom, couleur = :couleur, naissance = :naissance, connexion = :connexion WHERE id = :id'),
    supprimer: db.prepare('DELETE FROM personnes WHERE id = :id'),
  };
  const lister = () => q.personnes.all().map(enClair);
  const personne = id => enClair(q.personne.get({ id: Number(id) })) ?? null;

  function transaction(faire) {
    db.exec('BEGIN');
    try {
      const resultat = faire();
      db.exec('COMMIT');
      return resultat;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  // A change is kept only once every site has taken the new family. If one of them fails
  // (each applies it all or nothing), the change is undone here and the sites already done get
  // the previous family back (a member removed in the meantime comes back without their data in
  // the gifts site, which made a copy before removing it; the tasks and meals sites only hid
  // them, the tasks site keeping their pending tasks for everyone).
  function changer(faire) {
    db.exec('BEGIN');
    let resultat;
    let faits = 0;
    try {
      resultat = faire();
      const liste = lister();
      if (!liste.length) throw invalide('La famille ne peut pas rester vide.');
      for (const site of sites) {
        site.synchroniserFamille(liste);
        faits++;
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      const avant = lister();
      for (const site of sites.slice(0, faits)) {
        try {
          site.synchroniserFamille(avant);
        } catch (e2) {
          console.error(e2);
        }
      }
      throw e;
    }
    return resultat;
  }

  // First start: the family already entered in a site (the first one that has one) is taken
  // over with its ids, so that everything the sites hold stays with its person. Then every
  // site gets the portal's family, at each start, to catch up with a site added since.
  if (!q.personnes.all().length) {
    const source = sites.find(s => s.listerPersonnes().length);
    if (source) {
      const reprise = source.listerPersonnes();
      transaction(() => {
        for (const p of reprise) q.insererId.run({ ...lirePersonne(p), id: Number(p.id) });
      });
      console.log(`Famille reprise : ${reprise.map(p => p.nom).join(', ')}.`);
    }
  }
  const famille = lister();
  if (famille.length) for (const site of sites) site.synchroniserFamille(famille);

  return {
    lister,
    personne,
    creer: d => changer(() => personne(q.inserer.run(lirePersonne(d)).lastInsertRowid)),
    // Only the fields given change: a partial call never drops a birthday or a login.
    modifier(id, d) {
      const avant = personne(id);
      if (!avant) throw new ErreurMetier(404, 'Ce membre n’existe plus.');
      return changer(() => {
        q.modifier.run({ ...lirePersonne({ ...avant, ...d }), id: avant.id });
        return personne(id);
      });
    },
    supprimer(id) {
      const p = personne(id);
      if (!p) throw new ErreurMetier(404, 'Ce membre n’existe plus.');
      sauvegarder(db, dossier, `portail-${aujourdhui()}-avant-retrait-${p.id}.db`);
      changer(() => q.supprimer.run({ id: p.id }));
    },
  };
}
