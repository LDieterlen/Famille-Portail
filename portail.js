// The portal as a request handler: its own pages and API at the root (home, profile choice,
// family), and each site mounted under /<chemin>/ with the profile chosen here.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { isSea, getAsset } from 'node:sea';
import { ErreurMetier, ouvrirFamille } from './famille.js';
import { rangerAnciennesDonnees } from './reprise.js';

export const PUBLIC = path.join(import.meta.dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
};
const UN_AN = 60 * 60 * 24 * 365;
// The cookie keeps the name the gifts site used alone: phones already on a profile stay on it.
export const COOKIE = 'profil';

// Built as a Windows executable (scripts/construire-exe.mjs): every page is embedded in it,
// under portail/ for the portal's and <chemin>/ for each site's.
const lireEmbarque = prefixe => async f => Buffer.from(getAsset(`${prefixe}/${f}`));
const lireDossier = dossier => async f => {
  const cible = path.resolve(dossier, f);
  if (!cible.startsWith(dossier + path.sep)) throw new Error('Hors de public.');
  return readFile(cible);
};

const idDuCookie = req => new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d+)`).exec(req.headers.cookie ?? '')?.[1];

async function lireCorps(req) {
  const morceaux = [];
  let taille = 0;
  for await (const morceau of req) {
    taille += morceau.length;
    if (taille > 100_000) throw new ErreurMetier(413, 'Requête trop volumineuse.');
    morceaux.push(morceau);
  }
  if (!taille) return {};
  // JSON only: a page of another site can send text/plain without asking, never JSON.
  if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new ErreurMetier(415, 'JSON attendu.');
  let corps;
  try {
    corps = JSON.parse(Buffer.concat(morceaux).toString('utf8'));
  } catch {
    throw new ErreurMetier(400, 'JSON invalide.');
  }
  if (corps === null || typeof corps !== 'object' || Array.isArray(corps)) throw new ErreurMetier(400, 'JSON invalide.');
  return corps;
}

function envoyerJson(res, statut, donnees) {
  res.writeHead(statut, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(donnees ?? {}));
}

// Options:
// - donnees: data folder; the portal's base goes in donnees/portail/, each site's in donnees/<chemin>/;
// - sites: the sites to mount (sites.js);
// - embarque: read the pages from the exe rather than from the folders (default: when built as one).
export function creerPortail({ donnees, sites, embarque = isSea() }) {
  const montes = sites.map(s => {
    rangerAnciennesDonnees(donnees, s);
    const site = s.creer({
      donnees: path.join(donnees, s.chemin),
      portail: { accueil: '../', famille: '../#/famille' },
      ...(embarque ? { lireActif: lireEmbarque(s.chemin) } : {}),
    });
    return { ...s, site };
  });
  const famille = ouvrirFamille(path.join(donnees, 'portail'), montes.map(s => s.site));
  const lireActif = embarque ? lireEmbarque('portail') : lireDossier(PUBLIC);

  const profilConnecte = id => {
    const p = id && famille.personne(id);
    return p?.connexion ? p : null;
  };

  // [method, path pattern, handler, needs a chosen profile]
  const routes = [
    ['GET', /^\/api\/session$/, ({ moi }) => ({ moi })],
    ['POST', /^\/api\/session$/, ({ corps, res }) => {
      const p = profilConnecte(Number(corps.id));
      if (!p) throw new ErreurMetier(400, 'Ce profil ne peut pas se connecter.');
      res.setHeader('Set-Cookie', `${COOKIE}=${p.id}; Path=/; Max-Age=${UN_AN}; HttpOnly; SameSite=Lax`);
      return { moi: p };
    }],
    ['DELETE', /^\/api\/session$/, ({ res }) => {
      res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
      return {};
    }],
    ['GET', /^\/api\/sites$/, () => montes.map(({ chemin, nom, description }) => ({ chemin, nom, description }))],
    ['GET', /^\/api\/personnes$/, () => famille.lister()],
    // Open without a profile so the very first one can be created from the login screen.
    ['POST', /^\/api\/personnes$/, ({ corps }) => famille.creer(corps)],
    ['PATCH', /^\/api\/personnes\/(\d+)$/, ({ params, corps }) => famille.modifier(params[0], corps), true],
    ['DELETE', /^\/api\/personnes\/(\d+)$/, ({ params }) => famille.supprimer(params[0]), true],
  ];

  async function api(req, res, chemin, moi) {
    for (const [methode, motif, traiter, profilRequis] of routes) {
      const trouve = motif.exec(chemin);
      if (!trouve || req.method !== methode) continue;
      if (profilRequis && !moi) return envoyerJson(res, 401, { erreur: 'Choisissez d’abord votre profil.' });
      const corps = methode === 'GET' ? {} : await lireCorps(req);
      return envoyerJson(res, 200, traiter({ params: trouve.slice(1), corps, moi, res }));
    }
    envoyerJson(res, 404, { erreur: 'Adresse inconnue.' });
  }

  async function fichier(res, chemin) {
    const relatif = path.posix.normalize(chemin === '/' ? 'index.html' : chemin.slice(1));
    // Backslashes and drive letters too: Windows reads them as separators and roots.
    if (/[\\:\0]/.test(relatif) || relatif.startsWith('..') || path.posix.isAbsolute(relatif)) {
      return envoyerJson(res, 404, { erreur: 'Introuvable.' });
    }
    try {
      const contenu = await lireActif(relatif);
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(relatif)] ?? 'application/octet-stream' });
      res.end(contenu);
    } catch {
      envoyerJson(res, 404, { erreur: 'Introuvable.' });
    }
  }

  return {
    async traiter(req, res) {
      try {
        const url = new URL(req.url, 'http://local');
        let chemin;
        try {
          chemin = decodeURIComponent(url.pathname);
        } catch {
          return envoyerJson(res, 400, { erreur: 'Adresse invalide.' });
        }
        const moi = profilConnecte(Number(idDuCookie(req)));
        const [, premier] = chemin.split('/');
        const monte = montes.find(s => s.chemin === premier);
        if (monte) {
          // The sites only use relative addresses: /cadeaux must become /cadeaux/. Relative
          // Location too, so that it still holds if the portal is itself served below a path.
          if (chemin === `/${monte.chemin}`) {
            res.writeHead(301, { Location: `${monte.chemin}/${url.search}` });
            return res.end();
          }
          return await monte.site.traiter(req, res, chemin.slice(monte.chemin.length + 1), moi?.id ?? null);
        }
        if (chemin.startsWith('/api/')) await api(req, res, chemin, moi);
        else await fichier(res, chemin);
      } catch (e) {
        if (e instanceof ErreurMetier || Number.isInteger(e.statut)) return envoyerJson(res, e.statut, { erreur: e.message });
        console.error(e);
        envoyerJson(res, 500, { erreur: 'Erreur du serveur.' });
      }
    },
    famille,
  };
}
