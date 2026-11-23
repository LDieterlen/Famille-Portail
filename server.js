// The family portal: one process serving every site of the family, on one port.
import http from 'node:http';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { isSea } from 'node:sea';
import { creerPortail } from './portail.js';
import { SITES } from './sites.js';

const PORT = Number(process.env.PORT) || 3000;
// Built as a Windows executable (scripts/construire-exe.mjs).
const EXE = isSea();
// Next to the exe once built (import.meta.dirname is then the exe's folder).
const DONNEES = process.env.DONNEES || path.join(import.meta.dirname, 'donnees');

// Launch the browser itself: `start <url>` relies on the http association, which fails with
// « Classe non enregistrée » when that association is broken.
const NAVIGATEURS = {
  ChromeHTML: 'Google\\Chrome\\Application\\chrome.exe',
  FirefoxURL: 'Mozilla Firefox\\firefox.exe',
  BraveHTML: 'BraveSoftware\\Brave-Browser\\Application\\brave.exe',
  MSEdgeHTM: 'Microsoft\\Edge\\Application\\msedge.exe',
};

function navigateurWindows() {
  let progId = '';
  try {
    const cle = 'HKCU\\Software\\Microsoft\\Windows\\Shell\\Associations\\UrlAssociations\\http\\UserChoice';
    progId = /ProgId\s+REG_SZ\s+(\S+)/.exec(execFileSync('reg', ['query', cle, '/v', 'ProgId'], { encoding: 'utf8' }))?.[1] ?? '';
  } catch {
    // No default browser recorded: fall back to the first one installed.
  }
  const ordre = Object.keys(NAVIGATEURS).sort((a, b) => progId.startsWith(b) - progId.startsWith(a));
  const dossiers = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean);
  for (const id of ordre) {
    for (const d of dossiers) {
      const chemin = path.join(d, NAVIGATEURS[id]);
      if (existsSync(chemin)) return chemin;
    }
  }
  return null;
}

function ouvrirNavigateur() {
  if (!EXE || process.platform !== 'win32') return;
  const adresse = `http://localhost:${PORT}`;
  const navigateur = navigateurWindows();
  const [commande, args] = navigateur ? [navigateur, [adresse]] : ['rundll32', ['url.dll,FileProtocolHandler', adresse]];
  spawn(commande, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}

// Leave the console window open long enough to be read.
const arreter = () => setTimeout(() => process.exit(1), EXE ? 8000 : 0);

let portail = null;
const serveur = http.createServer((req, res) => portail.traiter(req, res));

serveur.on('error', e => {
  if (e.code === 'EADDRINUSE') {
    console.error(`Le port ${PORT} est déjà utilisé : Notre famille (ou l’ancien Nos cadeaux) est sans doute déjà lancé.`);
    ouvrirNavigateur();
  } else {
    console.error(e.message);
  }
  arreter();
});

// The data is opened once the port is ours: an old exe still running would hold it.
serveur.listen(PORT, '0.0.0.0', () => {
  try {
    portail = creerPortail({ donnees: DONNEES, sites: SITES });
  } catch (e) {
    console.error(e.message);
    serveur.close();
    return arreter();
  }
  const adresses = Object.values(networkInterfaces()).flat()
    .filter(i => i?.family === 'IPv4' && !i.internal).map(i => `http://${i.address}:${PORT}`);
  console.log(`Notre famille : http://localhost:${PORT}`);
  if (adresses.length) console.log(`Depuis un téléphone de la maison : ${adresses.join('  ou  ')}`);
  if (EXE) console.log('\nGardez cette fenêtre ouverte : la fermer arrête le portail et tous les sites.');
  ouvrirNavigateur();
});
