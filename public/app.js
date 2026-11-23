const page = document.getElementById('page');
const fenetre = document.getElementById('fenetre');
const entete = document.querySelector('.entete');

const COULEURS = ['#b3362f', '#d9822b', '#c99a2e', '#4a9b77', '#1f5f4a', '#2f7fa8', '#4a5bb5', '#7a4fa8', '#b04a86', '#6b5d52'];

let moi = null;

// ---------- HTML templates (everything interpolated is escaped unless wrapped in brut) ----------

class Brut {
  constructor(s) { this.s = s; }
}
const brut = s => new Brut(s);
const echapper = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function rendre(v) {
  if (v instanceof Brut) return v.s;
  if (Array.isArray(v)) return v.map(rendre).join('');
  if (v == null || v === false) return '';
  return echapper(v);
}
const h = (chaines, ...valeurs) => brut(chaines.reduce((t, s, i) => t + s + (i < valeurs.length ? rendre(valeurs[i]) : ''), ''));
const afficher = contenu => { page.innerHTML = rendre(contenu); };

// ---------- formatting ----------

const fmtJour = iso => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long' }).format(new Date(`${iso}T12:00`));
const pluriel = (n, mot, mots = `${mot}s`) => `${n} ${n > 1 ? mots : mot}`;
const initiales = nom => nom.trim().split(/\s+/).map(m => m[0]).join('').slice(0, 2).toUpperCase();
const avatar = (p, taille = '') => h`<span class="avatar ${taille}" style="--c:${p.couleur}" aria-hidden="true">${initiales(p.nom)}</span>`;

function age(naissance) {
  const n = new Date(`${naissance}T12:00`);
  const a = new Date();
  return a.getFullYear() - n.getFullYear() - (a < new Date(a.getFullYear(), n.getMonth(), n.getDate()) ? 1 : 0);
}

// ---------- server ----------

class Deconnecte extends Error {}

async function api(methode, url, corps) {
  const rep = await fetch(url, {
    method: methode,
    headers: corps ? { 'Content-Type': 'application/json' } : {},
    body: corps ? JSON.stringify(corps) : undefined,
  });
  const donnees = await rep.json().catch(() => ({}));
  if (rep.status === 401) {
    moi = null;
    route();
    throw new Deconnecte();
  }
  if (!rep.ok) throw Object.assign(new Error(donnees.erreur || 'Une erreur est survenue.'), { statut: rep.status });
  return donnees;
}

let minuterie;
function annoncer(texte, duree = 2600) {
  const zone = document.getElementById('message');
  zone.textContent = texte;
  zone.classList.add('visible');
  clearTimeout(minuterie);
  minuterie = setTimeout(() => zone.classList.remove('visible'), duree);
}

// ---------- navigation ----------

async function route() {
  const [, section = ''] = (location.hash.slice(1) || '/').split('/');
  try {
    // The profile is shared with the sites, where it may have been dropped: ask each time.
    ({ moi } = await api('GET', 'api/session'));
    if (!moi) return await pageConnexion();
    majEntete(section);
    if (section === '') return await pageAccueil();
    if (section === 'famille') return await pageFamille();
    location.hash = '#/';
  } catch (e) {
    if (!(e instanceof Deconnecte)) afficher(h`<p class="vide">${e.message}</p>`);
  }
}

function majEntete(section) {
  entete.hidden = false;
  const onglet = section === '' ? 'accueil' : section;
  for (const a of entete.querySelectorAll('[data-onglet]')) a.classList.toggle('actif', a.dataset.onglet === onglet);
  entete.querySelector('.profil').innerHTML = rendre(h`${avatar(moi, 'petit')} ${moi.nom}`);
}

entete.querySelector('.profil').addEventListener('click', async () => {
  await api('DELETE', 'api/session');
  moi = null;
  location.hash = '#/';
  route();
});

// Clicks inside pages are dispatched by data-action.
const actions = {};
page.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  e.preventDefault();
  actions[el.dataset.action](el.dataset, el);
});

// ---------- dialog ----------

function ouvrirFenetre(contenu, { envoyer, supprimer }) {
  fenetre.innerHTML = rendre(contenu);
  const form = fenetre.querySelector('form');
  const erreur = form.querySelector('.erreur');
  const executer = async faire => {
    try {
      await faire();
      fenetre.close();
    } catch (e) {
      if (e instanceof Deconnecte) return;
      erreur.textContent = e.message;
      if (e.statut === 404) route();
    }
  };
  form.addEventListener('submit', e => {
    e.preventDefault();
    executer(() => envoyer(Object.fromEntries(new FormData(form))));
  });
  form.querySelector('[data-fermer]').addEventListener('click', () => fenetre.close());
  form.querySelector('[data-supprimer]')?.addEventListener('click', () => {
    if (confirm(supprimer.question)) executer(supprimer.faire);
  });
  fenetre.showModal();
  form.querySelector('input[type=text]')?.focus();
}
fenetre.addEventListener('click', e => {
  if (e.target === fenetre) fenetre.close();
});

const piedFenetre = (texteSupprimer, texteEnvoyer = 'Enregistrer') => h`
  <p class="erreur"></p>
  <div class="actions">
    ${texteSupprimer ? h`<button type="button" class="bouton danger" data-supprimer>${texteSupprimer}</button>` : ''}
    <button type="button" class="bouton second" data-fermer>Annuler</button>
    <button class="bouton">${texteEnvoyer}</button>
  </div>`;

// ---------- login ----------

async function pageConnexion() {
  entete.hidden = true;
  const profils = (await api('GET', 'api/personnes')).filter(p => p.connexion);
  afficher(h`
    <div class="connexion">
      <img class="logo" src="icone.svg" alt="">
      <h1>${profils.length ? 'Qui êtes-vous ?' : 'Bienvenue !'}</h1>
      <p>${profils.length
        ? 'Choisissez votre profil : il vaut pour tous les sites de la famille.'
        : 'Créez d’abord votre profil, puis ajoutez le reste de la famille.'}</p>
      <div class="profils">
        ${profils.map(p => h`<button type="button" data-action="se-connecter" data-id="${p.id}">${avatar(p, 'grand')}${p.nom}</button>`)}
        <button type="button" class="nouveau" data-action="nouveau-profil">
          <span class="avatar grand" aria-hidden="true">+</span>${profils.length ? 'Nouveau profil' : 'Créer mon profil'}
        </button>
      </div>
    </div>`);
}

actions['se-connecter'] = async ({ id }) => {
  moi = (await api('POST', 'api/session', { id: Number(id) })).moi;
  route();
};

actions['nouveau-profil'] = async () => {
  formPersonne(null, { connexion: true, apres: p => (p.connexion ? actions['se-connecter']({ id: p.id }) : pageConnexion()) });
};

// ---------- home ----------

async function pageAccueil() {
  const sites = await api('GET', 'api/sites');
  afficher(h`
    <div class="bonjour">
      <h1>Bonjour ${moi.nom} !</h1>
      <p>Les sites de la famille, avec votre profil.</p>
    </div>
    <div class="tuiles">${sites.map(s => h`
      <a class="carte tuile" href="${s.chemin}/">
        <img src="${s.chemin}/icone.svg" alt="">
        <h2>${s.nom}</h2>
        <p>${s.description}</p>
      </a>`)}</div>`);
}

// ---------- family ----------

let familleAffichee = [];

async function pageFamille() {
  familleAffichee = await api('GET', 'api/personnes');
  afficher(h`
    <div class="titre-page">
      <div><h1>La famille</h1>
        <p>${pluriel(familleAffichee.length, 'membre')}, les mêmes dans tous les sites. Seuls les profils qui se connectent apparaissent sur l’écran d’accueil.</p></div>
      <button class="bouton" data-action="ajouter-personne">+ Ajouter</button>
    </div>
    <div class="grille">${familleAffichee.map(p => h`
      <div class="carte membre">
        ${avatar(p)}
        <div><strong>${p.nom}</strong>
          <div class="details">${p.naissance ? `🎂 ${fmtJour(p.naissance)} · ${pluriel(age(p.naissance), 'an')}` : 'Pas de date de naissance'}${p.connexion ? ' · 🔑 se connecte' : ''}</div></div>
        <button class="icone-bouton" data-action="modifier-personne" data-id="${p.id}" title="Modifier" aria-label="Modifier">✏️</button>
      </div>`)}</div>`);
}

actions['ajouter-personne'] = () => formPersonne(null, { apres: route });
actions['modifier-personne'] = ({ id }) => formPersonne(familleAffichee.find(p => p.id === Number(id)), { apres: route });

async function formPersonne(p, { connexion = false, apres }) {
  const prises = new Set((await api('GET', 'api/personnes')).map(x => x.couleur));
  const couleur = p?.couleur ?? COULEURS.find(c => !prises.has(c)) ?? COULEURS[0];
  ouvrirFenetre(h`
    <form>
      <h2>${p ? `Modifier ${p.nom}` : 'Nouveau membre'}</h2>
      <div class="champ"><label for="f-nom">Prénom</label>
        <input type="text" id="f-nom" name="nom" required maxlength="60" value="${p?.nom ?? ''}"></div>
      <div class="champ"><label for="f-naissance">Date de naissance <span class="aide">(pour créer son anniversaire automatiquement)</span></label>
        <input type="date" id="f-naissance" name="naissance" value="${p?.naissance ?? ''}"></div>
      <div class="champ"><label>Couleur</label>
        <div class="couleurs">${COULEURS.map(c => h`<label><input type="radio" name="couleur" value="${c}" ${c === couleur ? 'checked' : ''}><span style="background:${c}"></span></label>`)}</div></div>
      <div class="champ"><label class="case"><input type="checkbox" name="connexion" value="1" ${(p ? p.connexion : connexion) ? 'checked' : ''}>
        <span>Peut se connecter<br><span class="aide">Son profil apparaît sur l’écran d’accueil. Inutile pour les enfants.</span></span></label></div>
      ${piedFenetre(p ? 'Supprimer' : null, p ? 'Enregistrer' : 'Ajouter')}
    </form>`, {
    envoyer: async d => {
      const corps = { ...d, connexion: Boolean(d.connexion) };
      const enregistre = p ? await api('PATCH', `api/personnes/${p.id}`, corps) : await api('POST', 'api/personnes', corps);
      if (p?.id === moi?.id) moi = enregistre.connexion ? enregistre : null;
      annoncer(p ? 'Fiche mise à jour.' : `${enregistre.nom} fait partie de la famille.`);
      await apres(enregistre);
    },
    supprimer: {
      question: `Retirer ${p?.nom} de la famille ? Tout ce qui concerne cette personne dans les sites (les cadeaux qui lui sont destinés…) sera supprimé. Une copie des données est gardée avant.`,
      faire: async () => {
        await api('DELETE', `api/personnes/${p.id}`);
        if (p.id === moi.id) moi = null;
        annoncer(`${p.nom} ne fait plus partie de la famille.`);
        await apres();
      },
    },
  });
}

window.addEventListener('hashchange', route);
route();
