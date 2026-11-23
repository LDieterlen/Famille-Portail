// Builds dist/NotreFamille.exe, a Windows executable of the portal and every site it mounts
// (Node.js single executable application).
// Usage: npm run exe [-- <destination folder>]  — the folder also receives the existing data on first copy.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { PUBLIC } from '../portail.js';
import { SITES } from '../sites.js';

const racine = path.join(import.meta.dirname, '..');
const dist = path.join(racine, 'dist');
const version = process.versions.node; // the blob must be made by the same Node version as the executable
const nodeWindows = path.join(dist, `node-${version}-win-x64.exe`);
const exe = path.join(dist, 'NotreFamille.exe');
mkdirSync(dist, { recursive: true });

console.log('1/4 Assemblage du code…');
await build({
  entryPoints: [path.join(racine, 'server.js')],
  outfile: path.join(dist, 'notre-famille.cjs'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  // Next to the executable: that is where the data folder goes.
  banner: { js: 'var __racine = require("node:path").dirname(process.execPath);' },
  define: { 'import.meta.dirname': '__racine' },
  logLevel: 'warning',
});

console.log('2/4 Préparation des sites intégrés…');
// Keys as portail.js reads them: portail/<file> for the portal, <chemin>/<file> for each site.
const fichiers = (dossier, prefixe) => readdirSync(dossier, { recursive: true })
  .filter(f => statSync(path.join(dossier, f)).isFile())
  .map(f => [`${prefixe}/${f.split(path.sep).join('/')}`, path.join(dossier, f)]);
const assets = Object.fromEntries([
  ...fichiers(PUBLIC, 'portail'),
  ...SITES.flatMap(s => fichiers(s.public, s.chemin)),
]);
writeFileSync(path.join(dist, 'sea-config.json'), JSON.stringify({
  main: path.join(dist, 'notre-famille.cjs'),
  output: path.join(dist, 'sea-prep.blob'),
  disableExperimentalSEAWarning: true,
  useCodeCache: false,
  useSnapshot: false,
  assets,
}, null, 2));
execFileSync(process.execPath, ['--experimental-sea-config', path.join(dist, 'sea-config.json')], { stdio: 'inherit' });

if (!existsSync(nodeWindows)) {
  console.log(`3/4 Téléchargement de Node.js ${version} pour Windows…`);
  const rep = await fetch(`https://nodejs.org/dist/v${version}/win-x64/node.exe`);
  if (!rep.ok) throw new Error(`Téléchargement impossible (${rep.status}).`);
  await writeFile(nodeWindows, Buffer.from(await rep.arrayBuffer()));
} else {
  console.log(`3/4 Node.js ${version} pour Windows déjà téléchargé.`);
}

console.log('4/4 Fabrication de NotreFamille.exe…');
copyFileSync(nodeWindows, exe);
execFileSync(path.join(racine, 'node_modules', '.bin', 'postject'), [
  exe, 'NODE_SEA_BLOB', path.join(dist, 'sea-prep.blob'),
  '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2',
], { stdio: 'inherit' });
console.log(`Prêt : ${exe}`);

const destination = process.argv[2];
if (destination) {
  mkdirSync(destination, { recursive: true });
  try {
    copyFileSync(exe, path.join(destination, 'NotreFamille.exe'));
  } catch (e) {
    if (!['EACCES', 'EBUSY', 'EPERM'].includes(e.code)) throw e;
    console.error('Impossible de remplacer NotreFamille.exe : il est sans doute lancé. Fermez sa fenêtre et recommencez.');
    process.exit(1);
  }
  // Never overwrite data already living next to the executable (the portal itself moves the
  // data of the old NosCadeaux.exe into donnees/cadeaux/ on its first start).
  const donnees = path.join(destination, 'donnees');
  if (!existsSync(donnees) && existsSync(path.join(racine, 'donnees'))) cpSync(path.join(racine, 'donnees'), donnees, { recursive: true });
  console.log(`Copié dans ${destination}`);
}
