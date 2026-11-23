// A site that used to run alone as its own exe kept its data right in donnees/, next to the
// exe. In the portal, each site has its folder (donnees/cadeaux/): the old files move there
// on the first start, before the site opens them. Never when the folder already has a base.
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import path from 'node:path';

// `anciensFichiers`: the base first, then the files that go with it (-wal, -shm, backups).
export function rangerAnciennesDonnees(donnees, { chemin, anciensFichiers = [] }) {
  const [base, ...autres] = anciensFichiers;
  if (!base || !existsSync(path.join(donnees, base))) return false;
  const dossier = path.join(donnees, chemin);
  if (existsSync(path.join(dossier, base))) {
    console.warn(`${path.join(donnees, base)} est laissé en place : ${path.join(dossier, base)} existe déjà.`);
    return false;
  }
  mkdirSync(dossier, { recursive: true });
  // The base last: until it has moved, the next start finishes the job, so a -wal never
  // stays behind, cut off from its base.
  for (const f of [...autres, base]) {
    const de = path.join(donnees, f);
    const vers = path.join(dossier, f);
    if (!existsSync(de) || existsSync(vers)) continue;
    try {
      renameSync(de, vers);
    } catch (e) {
      throw new Error(`Impossible de déplacer ${f} dans ${dossier} (${e.code}) : fermez l’ancien site et relancez.`);
    }
  }
  console.log(`Données de ${chemin} rangées dans ${dossier}.`);
  return true;
}
