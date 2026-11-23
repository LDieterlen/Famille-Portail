// The sites of the family, one tile each on the home page, mounted under /<chemin>/.
// Each comes from its own repository (dependency in package.json) and exports creerSite and
// PUBLIC, the folder of its pages (embedded in the exe). The first one with a family gives it
// to the portal on its first start.
import { creerSite as creerCadeaux, PUBLIC as PUBLIC_CADEAUX } from 'nos-cadeaux';
import { creerSite as creerTaches, PUBLIC as PUBLIC_TACHES } from 'nos-taches';
import { creerSite as creerRepas, PUBLIC as PUBLIC_REPAS } from 'nos-repas';

export const SITES = [
  {
    chemin: 'cadeaux',
    nom: 'Nos cadeaux',
    description: 'Les cadeaux de Noël et d’anniversaire : souhaits, surprises et qui s’en occupe.',
    creer: creerCadeaux,
    public: PUBLIC_CADEAUX,
    // Data of NosCadeaux.exe, which kept its base right in donnees/ (see reprise.js).
    anciensFichiers: ['cadeaux.db', 'cadeaux.db-wal', 'cadeaux.db-shm', 'sauvegardes'],
  },
  {
    chemin: 'taches',
    nom: 'Nos tâches',
    description: 'Les tâches de la maison : ce qui presse, ce qui peut attendre et qui s’en occupe.',
    creer: creerTaches,
    public: PUBLIC_TACHES,
  },
  {
    chemin: 'repas',
    nom: 'Nos repas',
    description: 'Les recettes, le panier de deux semaines et la liste de courses.',
    creer: creerRepas,
    public: PUBLIC_REPAS,
  },
];
