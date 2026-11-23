import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ouvrirFamille } from '../famille.js';
import { rangerAnciennesDonnees } from '../reprise.js';

// A site as the portal sees it: it keeps the last family received, and can be made to fail.
function fauxSite(depart = []) {
  return {
    famille: depart,
    recus: 0,
    panne: false,
    listerPersonnes() { return this.famille; },
    synchroniserFamille(liste) {
      if (this.panne) throw new Error('panne');
      this.famille = liste.map(p => ({ ...p }));
      this.recus++;
    },
  };
}
const dossier = () => mkdtempSync(path.join(tmpdir(), 'portail-famille-'));
const noms = liste => liste.map(p => [p.id, p.nom]);

const CADEAUX = [
  { id: 4, nom: 'Alice', couleur: '#b3362f', naissance: null, connexion: 1 },
  { id: 7, nom: 'Bob', couleur: '#2f7fa8', naissance: '1990-06-15', connexion: 1 },
  { id: 9, nom: 'Léa', couleur: '#4a9b77', naissance: '2018-03-02', connexion: 0 },
];

test('on its first start, the portal takes over the family of the first site that has one, ids kept', () => {
  const vide = fauxSite();
  const cadeaux = fauxSite(CADEAUX);
  const autre = fauxSite([{ id: 1, nom: 'Zoé', couleur: '#000000', connexion: 1 }]);
  const famille = ouvrirFamille(dossier(), [vide, cadeaux, autre]);
  assert.deepEqual(noms(famille.lister()), [[4, 'Alice'], [7, 'Bob'], [9, 'Léa']]);
  assert.equal(famille.personne(7).naissance, '1990-06-15');
  assert.equal(famille.personne(9).connexion, false);
  // Every site then gets that family, the one taken over included.
  for (const s of [vide, cadeaux, autre]) assert.deepEqual(noms(s.famille), noms(famille.lister()));
});

test('once it has a family, the portal keeps it and hands it to the sites at each start', () => {
  const d = dossier();
  ouvrirFamille(d, [fauxSite(CADEAUX)]);
  const change = fauxSite([{ id: 1, nom: 'Zoé', couleur: '#000000', connexion: 1 }]);
  const famille = ouvrirFamille(d, [change]);
  assert.deepEqual(noms(famille.lister()), [[4, 'Alice'], [7, 'Bob'], [9, 'Léa']]);
  assert.deepEqual(noms(change.famille), [[4, 'Alice'], [7, 'Bob'], [9, 'Léa']]);
});

test('with no family anywhere, nothing is sent: the sites refuse an empty family', () => {
  const site = fauxSite();
  const famille = ouvrirFamille(dossier(), [site]);
  assert.equal(site.recus, 0);
  const alice = famille.creer({ nom: ' Alice ', couleur: '#b3362f', connexion: true });
  assert.equal(alice.nom, 'Alice');
  assert.deepEqual(noms(site.famille), [[alice.id, 'Alice']]);
});

test('every change reaches every site, and a removed id is never given again', () => {
  const sites = [fauxSite(CADEAUX), fauxSite()];
  const famille = ouvrirFamille(dossier(), sites);
  famille.modifier(7, { nom: 'Robert', couleur: '#2f7fa8', naissance: '1990-09-20', connexion: true });
  famille.supprimer(9);
  const tom = famille.creer({ nom: 'Tom', couleur: '#d9822b' });
  assert.ok(tom.id > 9);
  for (const s of sites) assert.deepEqual(noms(s.famille), [[4, 'Alice'], [7, 'Robert'], [tom.id, 'Tom']]);
  assert.equal(sites[1].famille.find(p => p.id === 7).naissance, '1990-09-20');
});

test('a partial change keeps the other fields', () => {
  const famille = ouvrirFamille(dossier(), [fauxSite(CADEAUX)]);
  famille.modifier(7, { nom: 'Robert' });
  assert.deepEqual(famille.personne(7), { id: 7, nom: 'Robert', couleur: '#2f7fa8', naissance: '1990-06-15', connexion: true });
});

test('a change a site refuses is undone everywhere', () => {
  const ok = fauxSite(CADEAUX);
  const casse = fauxSite();
  const famille = ouvrirFamille(dossier(), [ok, casse]);
  casse.panne = true;
  assert.throws(() => famille.modifier(4, { nom: 'Alicia', couleur: '#b3362f', connexion: true }), /panne/);
  casse.panne = false;
  assert.equal(famille.personne(4).nom, 'Alice');
  assert.equal(ok.famille.find(p => p.id === 4).nom, 'Alice');
});

test('a removal keeps a copy first, and the last member cannot go', () => {
  const d = dossier();
  const famille = ouvrirFamille(d, [fauxSite(CADEAUX.slice(0, 2))]);
  famille.supprimer(7);
  assert.ok(readdirSync(path.join(d, 'sauvegardes')).some(f => f.endsWith('-avant-retrait-7.db')));
  assert.throws(() => famille.supprimer(4), { statut: 400 });
  assert.deepEqual(noms(famille.lister()), [[4, 'Alice']]);
  assert.throws(() => famille.supprimer(7), { statut: 404 });
});

test('a member without a name or with a wrong date is refused before reaching the sites', () => {
  const site = fauxSite(CADEAUX);
  const famille = ouvrirFamille(dossier(), [site]);
  const avant = site.recus;
  assert.throws(() => famille.creer({ nom: '  ' }), { statut: 400 });
  assert.throws(() => famille.modifier(4, { nom: 'Alice', naissance: '2020-02-30' }), { statut: 400 });
  assert.equal(site.recus, avant);
});

test('the old data of a site moves into its folder, the base last, and an interrupted move is finished later', () => {
  const d = dossier();
  const site = { chemin: 'cadeaux', anciensFichiers: ['cadeaux.db', 'cadeaux.db-wal', 'cadeaux.db-shm', 'sauvegardes'] };
  writeFileSync(path.join(d, 'cadeaux.db'), 'base');
  mkdirSync(path.join(d, 'sauvegardes'));
  // A first move stopped after the -wal.
  mkdirSync(path.join(d, 'cadeaux'));
  writeFileSync(path.join(d, 'cadeaux', 'cadeaux.db-wal'), 'wal');
  assert.equal(rangerAnciennesDonnees(d, site), true);
  for (const f of ['cadeaux.db', 'cadeaux.db-wal', 'sauvegardes']) assert.ok(existsSync(path.join(d, 'cadeaux', f)), f);
  assert.ok(!existsSync(path.join(d, 'cadeaux.db')));
  assert.equal(rangerAnciennesDonnees(d, site), false);
});
