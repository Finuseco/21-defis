const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { PassThrough } = require('node:stream');
const createRessources = require('../api/ressources');
const { RESSOURCES, CATEGORIES } = createRessources;

const dossier = path.join(__dirname, '..', 'private', 'ressources');

function reponse() {
  const res = new PassThrough();
  res.chunks = [];
  res.on('data', c => res.chunks.push(c));
  res.writeHead = (code, headers) => { res.code = code; res.headers = headers; res.headersSent = true; };
  return res;
}
const send = (res, code, obj) => { res.code = code; res.json = obj; };
const fail = (res, code, error) => { res.code = code; res.json = { error }; };
const url = (query = '') => new URL('http://x/api/ressources/fichier' + query);
const attendre = res => new Promise(resolve => res.on('end', resolve));

function creer(actor, extra = {}) {
  return createRessources({ access: async () => actor, send, fail, ...extra }).routes;
}

test('chaque ressource du catalogue existe, a un identifiant unique et une catégorie connue', () => {
  const ids = new Set();
  for (const r of RESSOURCES) {
    assert.ok(!ids.has(r.id), `identifiant en double : ${r.id}`);
    ids.add(r.id);
    assert.ok(CATEGORIES.some(c => c.id === r.categorie), `catégorie inconnue : ${r.id}`);
    assert.match(r.fichier, /^[a-z0-9-]+\.(pdf|jpg|png)$/, `nom de fichier non sûr : ${r.fichier}`);
    assert.match(r.nom, /^[A-Za-z0-9 .-]+$/, `nom de téléchargement non ASCII : ${r.nom}`);
    assert.ok(fs.existsSync(path.join(dossier, r.fichier)), `fichier absent : ${r.fichier}`);
    assert.ok(r.description.length > 40, `description trop courte : ${r.id}`);
  }
});

test('un visiteur sans rôle ne voit ni la liste ni les fichiers', async () => {
  const routes = creer(null);
  const liste = reponse();
  await routes['GET /api/ressources']({}, liste);
  assert.equal(liste.code, 403);
  assert.equal(liste.json.categories, undefined);
  const fichier = reponse();
  await routes['GET /api/ressources/fichier']({}, fichier, null, url('?id=manuel'));
  assert.equal(fichier.code, 403);
  assert.equal(fichier.chunks.length, 0);
});

test('un ambassadeur reçoit toutes les catégories avec description et liens', async () => {
  const routes = creer({ id: 1, fonction: 'ambassadeur', province: 'Kasaï Oriental' });
  const res = reponse();
  await routes['GET /api/ressources']({}, res);
  assert.equal(res.code, 200);
  assert.equal(res.json.role, 'ambassadeur');
  const items = res.json.categories.flatMap(c => c.ressources);
  assert.equal(items.length, RESSOURCES.length);
  for (const r of items) {
    assert.ok(r.description && r.taille && r.format);
    assert.match(r.telechargement, /^\/api\/ressources\/fichier\?id=[a-z-]+$/);
    assert.equal(r.fichier, undefined, 'le nom interne du fichier ne doit pas sortir');
  }
});

test('l’administration utilise les routes /api/admin et reçoit le rôle administration', async () => {
  const routes = creer({ admin: 7, province: '' });
  const res = reponse();
  await routes['GET /api/admin/ressources']({ admin: { id: 7 } }, res);
  assert.equal(res.json.role, 'administration');
  assert.match(res.json.categories[0].ressources[0].telechargement, /^\/api\/admin\/ressources\/fichier\?id=/);
});

test('le téléchargement renvoie le PDF en pièce jointe, l’aperçu en ligne', async () => {
  const routes = creer({ id: 1, fonction: 'ambassadeur' });
  const dl = reponse();
  await routes['GET /api/ressources/fichier']({}, dl, null, url('?id=fiche-adhesion'));
  await attendre(dl);
  assert.equal(dl.code, 200);
  assert.equal(dl.headers['Content-Type'], 'application/pdf');
  assert.match(dl.headers['Content-Disposition'], /^attachment; filename="Fiche adhesion CDD ASBL\.pdf"/);
  assert.equal(dl.headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(Buffer.concat(dl.chunks).subarray(0, 5).toString(), '%PDF-');
  const vue = reponse();
  await routes['GET /api/ressources/fichier']({}, vue, null, url('?id=fiche-adhesion&mode=ouvrir'));
  await attendre(vue);
  assert.match(vue.headers['Content-Disposition'], /^inline;/);
  const image = reponse();
  await routes['GET /api/ressources/fichier']({}, image, null, url('?id=banniere-logo'));
  await attendre(image);
  assert.equal(image.headers['Content-Type'], 'image/jpeg');
});

test('un identifiant inconnu ou piégé ne sort jamais du catalogue', async () => {
  const routes = creer({ id: 1, fonction: 'ambassadeur' });
  for (const id of ['', 'inconnu', '../../.env', '..%2F..%2Fapi%2Fserver.js', 'manuel/../../x', 'manuel-cdd-asbl.pdf']) {
    const res = reponse();
    await routes['GET /api/ressources/fichier']({}, res, null, url('?id=' + id));
    assert.equal(res.code, 404, id);
  }
});

test('un fichier manquant n’est pas listé', async () => {
  const routes = creer({ id: 1, fonction: 'ambassadeur' }, { dossier: path.join(__dirname) });
  const res = reponse();
  const muet = console.error; console.error = () => {};
  try { await routes['GET /api/ressources']({}, res); } finally { console.error = muet; }
  assert.deepEqual(res.json.categories, []);
});
