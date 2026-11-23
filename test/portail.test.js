import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { creerPortail } from '../portail.js';
import { SITES } from '../sites.js';

// The data of the old NosCadeaux.exe, right in donnees/, made by the gifts site running alone
// (in its own process, as the exe was): three members, a surprise for Léa.
const DONNEES = mkdtempSync(path.join(tmpdir(), 'portail-'));
const REMPLIR = `
import http from 'node:http';
import { creerSite } from 'nos-cadeaux';
const site = creerSite({ donnees: process.env.DONNEES });
const serveur = http.createServer((req, res) => site.traiter(req, res, new URL(req.url, 'http://local').pathname));
await new Promise(r => serveur.listen(0, '127.0.0.1', r));
let cookie = '';
async function appel(methode, url, corps) {
  const rep = await fetch('http://127.0.0.1:' + serveur.address().port + url, {
    method: methode, headers: { 'Content-Type': 'application/json', cookie }, body: corps && JSON.stringify(corps),
  });
  cookie = rep.headers.get('set-cookie')?.split(';')[0] ?? cookie;
  return rep.json();
}
const alice = await appel('POST', '/api/personnes', { nom: 'Alice', couleur: '#b3362f', connexion: true });
const bob = await appel('POST', '/api/personnes', { nom: 'Bob', couleur: '#2f7fa8', naissance: '1990-06-15', connexion: true });
const lea = await appel('POST', '/api/personnes', { nom: 'Léa', couleur: '#4a9b77', naissance: '2018-03-02' });
await appel('POST', '/api/session', { id: alice.id });
const noel = (await appel('GET', '/api/tableau')).avenir.find(o => o.type === 'noel');
await appel('POST', '/api/cadeaux', { beneficiaire_id: lea.id, occasion_id: noel.id, titre: 'Puzzle', type: 'surprise' });
console.log(JSON.stringify({ alice: alice.id, bob: bob.id, lea: lea.id }));
process.exit(0);
`;
const ids = JSON.parse(execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', REMPLIR], {
  cwd: path.join(import.meta.dirname, '..'),
  env: { ...process.env, DONNEES },
  encoding: 'utf8',
}));

const portail = creerPortail({ donnees: DONNEES, sites: SITES });
const serveur = http.createServer((req, res) => portail.traiter(req, res));
await new Promise(r => serveur.listen(0, '127.0.0.1', r));
after(() => serveur.close());

async function appel(methode, url, { corps, profil } = {}) {
  const rep = await fetch(`http://127.0.0.1:${serveur.address().port}/${url}`, {
    method: methode,
    redirect: 'manual',
    headers: {
      ...(corps ? { 'Content-Type': 'application/json' } : {}),
      ...(profil ? { cookie: `autre=1; profil=${profil}` } : {}),
    },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  const texte = await rep.text();
  let json = null;
  try {
    json = JSON.parse(texte);
  } catch {
    // A page, not JSON.
  }
  return { statut: rep.status, entetes: rep.headers, corps: json, texte };
}

test('the data of NosCadeaux.exe moves into donnees/cadeaux/ and its family is taken over, ids kept', async () => {
  assert.ok(existsSync(path.join(DONNEES, 'cadeaux', 'cadeaux.db')));
  assert.ok(existsSync(path.join(DONNEES, 'cadeaux', 'sauvegardes')));
  assert.ok(!existsSync(path.join(DONNEES, 'cadeaux.db')));
  assert.ok(existsSync(path.join(DONNEES, 'portail', 'portail.db')));
  const famille = (await appel('GET', 'api/personnes')).corps;
  assert.deepEqual(famille.map(p => [p.id, p.nom, p.connexion]),
    [[ids.alice, 'Alice', true], [ids.bob, 'Bob', true], [ids.lea, 'Léa', false]]);
  assert.equal(famille[1].naissance, '1990-06-15');
});

test('nothing is lost: the surprise for Léa is still there, with its birthday', async () => {
  const { corps } = await appel('GET', `cadeaux/api/personnes/${ids.lea}/cadeaux`, { profil: ids.bob });
  const titres = corps.occasions.flatMap(o => o.cadeaux.map(c => c.titre));
  assert.deepEqual(titres, ['Puzzle']);
  assert.ok(corps.occasions.some(o => o.type === 'anniversaire'));
});

test('the profile is chosen once in the portal, kept a year by a cookie, and goes for every site', async () => {
  const choix = await appel('POST', 'api/session', { corps: { id: ids.alice } });
  assert.equal(choix.corps.moi.nom, 'Alice');
  assert.equal(choix.entetes.get('set-cookie'), `profil=${ids.alice}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`);
  assert.equal((await appel('GET', 'api/session', { profil: ids.alice })).corps.moi.nom, 'Alice');
  const cadeaux = (await appel('GET', 'cadeaux/api/session', { profil: ids.alice })).corps;
  assert.deepEqual(cadeaux, { moi: { ...cadeaux.moi, nom: 'Alice' }, portail: { accueil: '../', famille: '../#/famille' } });
  assert.equal((await appel('GET', 'cadeaux/api/tableau', { profil: ids.alice })).statut, 200);
  const sortie = await appel('DELETE', 'api/session', { profil: ids.alice });
  assert.equal(sortie.entetes.get('set-cookie'), 'profil=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax');
});

test('no cookie, or a profile that cannot log in, gives no profile anywhere', async () => {
  assert.equal((await appel('POST', 'api/session', { corps: { id: ids.lea } })).statut, 400);
  assert.equal((await appel('POST', 'api/session', { corps: { id: 999 } })).statut, 400);
  for (const profil of [undefined, ids.lea, 999]) {
    assert.equal((await appel('GET', 'api/session', { profil })).corps.moi, null);
    assert.equal((await appel('GET', 'cadeaux/api/session', { profil })).corps.moi, null);
    assert.equal((await appel('GET', 'cadeaux/api/tableau', { profil })).statut, 401);
  }
  assert.equal((await appel('PATCH', `api/personnes/${ids.bob}`, { corps: { nom: 'Robert' } })).statut, 401);
});

test('/cadeaux is sent to /cadeaux/, its query kept', async () => {
  const rep = await appel('GET', 'cadeaux?depuis=tuile');
  assert.equal(rep.statut, 301);
  assert.equal(new URL(rep.entetes.get('location'), 'http://local/cadeaux').href, 'http://local/cadeaux/?depuis=tuile');
});

test('the gifts site is mounted under /cadeaux/, its family managed from the portal only', async () => {
  const page = await appel('GET', 'cadeaux/');
  assert.equal(page.statut, 200);
  assert.match(page.texte, /<title>Nos cadeaux<\/title>/);
  assert.equal((await appel('GET', 'cadeaux/icone.svg')).statut, 200);
  assert.equal((await appel('POST', 'cadeaux/api/personnes', { profil: ids.alice, corps: { nom: 'Intrus' } })).statut, 403);
  assert.equal((await appel('POST', 'cadeaux/api/session', { corps: { id: ids.bob } })).statut, 403);
  for (const evasion of ['cadeaux/..%2Fsite.js', 'cadeaux/a%5C..%5C..%5Csite.js']) {
    assert.equal((await appel('GET', evasion)).statut, 404, evasion);
  }
});

test('a change of the family in the portal reaches every site', async () => {
  const bob = { nom: 'Robert', couleur: '#2f7fa8', naissance: '1990-06-15', connexion: true };
  assert.equal((await appel('PATCH', `api/personnes/${ids.bob}`, { profil: ids.alice, corps: bob })).corps.nom, 'Robert');
  const tom = (await appel('POST', 'api/personnes', { corps: { nom: 'Tom', couleur: '#d9822b' } })).corps;
  assert.equal((await appel('DELETE', `api/personnes/${ids.lea}`, { profil: ids.alice })).statut, 200);
  const dansCadeaux = (await appel('GET', 'cadeaux/api/personnes', { profil: ids.alice })).corps;
  assert.deepEqual(dansCadeaux.map(p => [p.id, p.nom]), [[ids.alice, 'Alice'], [ids.bob, 'Robert'], [tom.id, 'Tom']]);
  assert.equal((await appel('GET', `cadeaux/api/personnes/${ids.lea}/cadeaux`, { profil: ids.alice })).statut, 404);
  const dansTaches = (await appel('GET', 'taches/api/personnes', { profil: ids.alice })).corps;
  assert.deepEqual(dansTaches.map(p => [p.id, p.nom]), [[ids.alice, 'Alice'], [ids.bob, 'Robert'], [tom.id, 'Tom']]);
  const dansRepas = (await appel('GET', 'repas/api/personnes', { profil: ids.alice })).corps;
  assert.deepEqual(dansRepas.map(p => [p.id, p.nom]), [[ids.alice, 'Alice'], [ids.bob, 'Robert'], [tom.id, 'Tom']]);
});

test('the tasks site is mounted under /taches/, with the family of the portal', async () => {
  const page = await appel('GET', 'taches/');
  assert.equal(page.statut, 200);
  assert.match(page.texte, /<title>Nos tâches<\/title>/);
  assert.equal((await appel('GET', 'taches')).statut, 301);
  const session = (await appel('GET', 'taches/api/session', { profil: ids.alice })).corps;
  assert.equal(session.moi.nom, 'Alice');
  assert.deepEqual(session.portail, { accueil: '../', famille: '../#/famille' });
  assert.deepEqual(
    (await appel('GET', 'taches/api/personnes', { profil: ids.alice })).corps.map(p => p.id),
    (await appel('GET', 'api/personnes')).corps.map(p => p.id),
  );
  assert.equal((await appel('POST', 'taches/api/personnes', { profil: ids.alice, corps: { nom: 'Intrus' } })).statut, 403);
  assert.equal((await appel('GET', 'taches/api/accueil')).statut, 401);
  assert.equal((await appel('GET', 'taches/api/accueil', { profil: ids.alice })).statut, 200);
});

test('the meals site is mounted under /repas/, with the family of the portal', async () => {
  const page = await appel('GET', 'repas/');
  assert.equal(page.statut, 200);
  assert.match(page.texte, /<title>Nos repas<\/title>/);
  assert.equal((await appel('GET', 'repas')).statut, 301);
  const session = (await appel('GET', 'repas/api/session', { profil: ids.alice })).corps;
  assert.equal(session.moi.nom, 'Alice');
  assert.deepEqual(session.portail, { accueil: '../', famille: '../#/famille' });
  assert.equal((await appel('POST', 'repas/api/personnes', { profil: ids.alice, corps: { nom: 'Intrus' } })).statut, 403);
  assert.equal((await appel('GET', 'repas/api/recettes')).statut, 401);
  assert.equal((await appel('GET', 'repas/api/recettes', { profil: ids.alice })).statut, 200);
});

test('a body that is not a JSON object, or not sent as JSON, is refused', async () => {
  const url = `http://127.0.0.1:${serveur.address().port}/api/personnes`;
  for (const [type, corps] of [['application/json', 'null'], ['application/json', '[1]'], ['text/plain', '{"nom":"Intrus"}']]) {
    const rep = await fetch(url, { method: 'POST', headers: { 'Content-Type': type }, body: corps });
    assert.ok([400, 415].includes(rep.status), `${type} ${corps}`);
  }
  assert.ok(!(await appel('GET', 'api/personnes')).corps.some(p => p.nom === 'Intrus'));
});

test('the portal serves its home page and its sites, nothing outside public/', async () => {
  const accueil = await appel('GET', '');
  assert.equal(accueil.statut, 200);
  assert.match(accueil.texte, /<title>Notre famille<\/title>/);
  assert.deepEqual((await appel('GET', 'api/sites')).corps.map(s => s.chemin), ['cadeaux', 'taches', 'repas']);
  assert.equal((await appel('GET', 'api/inconnue')).statut, 404);
  for (const evasion of ['..%2Fportail.js', 'a%5C..%5C..%5Cportail.js', 'C:%5Cportail.js', '%E0%A4%A']) {
    assert.ok([400, 404].includes((await appel('GET', evasion)).statut), evasion);
  }
});
