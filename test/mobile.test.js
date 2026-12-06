/* Teste api/mobile.js contre un vrai PostgreSQL (via psql, sans pilote Node).
   Lancer : PSQL="psql -h /socket -p 5444 -U postgres -d defis" node --test test/mobile.test.js
   Sans PSQL, ces tests sont ignorés. La base doit avoir reçu db/schema.sql. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { PassThrough } = require('node:stream');
const test = require('node:test');
const createMobile = require('../api/mobile');

const PSQL = (process.env.PSQL || '').split(' ').filter(Boolean);
const skip = PSQL.length ? false : 'PSQL non défini (base PostgreSQL de test requise)';

const lit = v => v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : typeof v === 'boolean' ? String(v)
  : Array.isArray(v) ? `ARRAY[${v.map(lit).join(',')}]::${v.every(x => typeof x === 'number') ? 'bigint' : 'text'}[]` : `'${String(v).replaceAll("'", "''")}'`;
function sql(text, params = []) {
  const rempli = text.replace(/\$(\d+)(?!\d)/g, (_, i) => lit(params[i - 1]));
  const lecture = /^\s*(SELECT|WITH)/i.test(rempli) || /RETURNING/i.test(rempli);
  const requete = lecture ? `WITH r AS (${rempli.replace(/;\s*$/, '')}) SELECT coalesce(json_agg(r),'[]') FROM r` : rempli;
  const out = spawnSync(PSQL[0], [...PSQL.slice(1), '-v', 'ON_ERROR_STOP=1', '-qAt'], { input: requete, encoding: 'utf8' });
  if (out.status !== 0) throw new Error(out.stderr.trim() + '\n' + rempli);
  return lecture ? JSON.parse(out.stdout.trim() || '[]') : [];
}
const q = async (t, p) => sql(t, p);
const q1 = async (t, p) => (await q(t, p))[0] || null;

const reponse = () => { const r = new PassThrough(); r.chunks = []; r.on('data', c => r.chunks.push(c)); r.writeHead = (c, h) => { r.code = c; r.headers = h; }; return r; };
const send = (res, code, obj) => { res.code = code; res.json = obj; };
const fail = (res, code, error) => { res.code = code; res.json = { error }; };
const clean = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const decodeFile = (data, max) => {
  const m = /^data:image\/png;base64,(.+)$/.exec(data || '');
  if (!m) return { error: 'Fichier invalide.' };
  const buf = Buffer.from(m[1], 'base64');
  return buf.length > max ? { error: 'Fichier trop lourd.' } : { buf, ext: 'png' };
};
const url = (p = '') => new URL('http://x/api/mobile/v1/x?' + p);

let m, dossier, membres = {}, courant = null, pushes = [];
function creer(extra = {}) {
  dossier = fs.mkdtempSync(path.join(os.tmpdir(), 'cddm-'));
  return createMobile({ q, q1, user: async () => (courant ? q1('SELECT * FROM membres WHERE id=$1', [courant]) : null), send, fail, clean, decodeFile,
    dataDir: dossier, siteUrl: 'https://cdd.cd', ...extra });
}
function membre(prefixe, { statut = 'valide', grade = 'membre' } = {}) {
  const n = Math.floor(Math.random() * 1e9);
  return q1(`INSERT INTO membres(prenom,nom,date_naissance,email,telephone,piece_type,piece_hash,piece_chiffre,piece_masque,piece_fichier,mot_de_passe,statut,grade,province)
    VALUES($1,'Test','1990-01-01',$2,$3,'passeport',$4,'x','••••1','p.jpg','${'a'.repeat(32)}:${'b'.repeat(128)}',$5,$6,'Kinshasa') RETURNING id::bigint AS id, numero::text`,
    [prefixe, `${prefixe}${n}@t.cd`, String(n), `h${n}`, statut, grade]);
}
const appeler = async (route, { as, data, query } = {}) => {
  courant = as ?? null; const res = reponse();
  await m.routes[route](reponse.req ?? {}, res, data, url(query));
  return res;
};
const G = p => 'GET /api/mobile/v1' + p, P = p => 'POST /api/mobile/v1' + p;
const image = 'data:image/png;base64,' + png.toString('base64');

test('préparation', { skip }, async () => {
  sql('TRUNCATE messages, conversations, notifications, appareils_push, abonnements, nominations_relais, articles, membres RESTART IDENTITY CASCADE');
  m = creer();
  membres.depute = await membre('Depute', { grade: 'depute' });
  membres.alice = await membre('Alice');
  membres.bob = await membre('Bob');
  membres.attente = await membre('Attente', { statut: 'en_attente' });
  membres.amb = await membre('Amb');
  sql(`INSERT INTO nominations_relais(membre_id,fonction,titre,province,territoire,code,nomme_par_membre) VALUES(${membres.amb.id},'ambassadeur','Ambassadeur','Kinshasa','Gombe','AMB001',${membres.depute.id})`);
});

test('accueil : compteurs, rôle et derniers articles', { skip }, async () => {
  sql(`INSERT INTO articles(titre,categorie,resume,contenu,image,publie,publie_le) VALUES('Annonce','annonce','Résumé','Texte','public/images/a.jpg',true,now())`);
  const r = await appeler(G('/accueil'), { as: membres.depute.id });
  assert.equal(r.code, 200);
  assert.equal(r.json.membre.role, 'depute');
  assert.equal(r.json.peut_ecrire_a_tous, true);
  assert.equal(r.json.articles[0].image, 'https://cdd.cd/public/images/a.jpg');
  assert.equal((await appeler(G('/accueil'), { as: null })).code, 401);
  assert.equal((await appeler(G('/accueil'), { as: membres.amb.id })).json.membre.role, 'ambassadeur');
});

test('recherche par numéro : membre validé uniquement, droit d’écrire indiqué', { skip }, async () => {
  const dep = await appeler(G('/membres/recherche'), { as: membres.alice.id, query: 'numero=' + membres.depute.numero });
  assert.equal(dep.code, 200);
  assert.equal(dep.json.peut_ecrire, true);
  assert.equal(dep.json.membre.role, 'depute');
  const bob = await appeler(G('/membres/recherche'), { as: membres.alice.id, query: 'numero=' + membres.bob.numero });
  assert.equal(bob.json.peut_ecrire, false);
  assert.equal((await appeler(G('/membres/recherche'), { as: membres.alice.id, query: 'numero=' + membres.attente.numero })).code, 404);
  assert.equal((await appeler(G('/membres/recherche'), { as: membres.alice.id, query: 'numero=abc' })).code, 400);
  assert.equal((await appeler(G('/membres/recherche'), { as: membres.alice.id, query: 'numero=' + membres.alice.numero })).code, 404);
  assert.equal((await appeler(G('/membres/recherche'), { as: membres.attente.id, query: 'numero=' + membres.bob.numero })).code, 403);
});

test('discussion : un membre écrit à un député, pas à un autre membre', { skip }, async () => {
  const refus = await appeler(P('/conversations'), { as: membres.alice.id, data: { numero: membres.bob.numero } });
  assert.equal(refus.code, 403);
  const ok = await appeler(P('/conversations'), { as: membres.alice.id, data: { numero: membres.depute.numero } });
  assert.equal(ok.code, 200);
  const encore = await appeler(P('/conversations'), { as: membres.depute.id, data: { numero: membres.alice.numero } });
  assert.equal(encore.json.id, ok.json.id, 'une seule discussion par paire, dans les deux sens');
  membres.conv = ok.json.id;
  const amb = await appeler(P('/conversations'), { as: membres.bob.id, data: { numero: membres.amb.numero } });
  assert.equal(amb.code, 200, 'on peut écrire à un ambassadeur');
});

test('messages : texte, renvoi sans doublon, photo, lecture et notification unique', { skip }, async () => {
  const cle = '3f1c7a52-8d1e-4a55-9a52-0c8a3c2d6b11';
  const a = await appeler(P('/messages'), { as: membres.alice.id, data: { conversation: membres.conv, texte: 'Bonjour député', cle } });
  assert.equal(a.code, 201);
  const b = await appeler(P('/messages'), { as: membres.alice.id, data: { conversation: membres.conv, texte: 'Bonjour député', cle } });
  assert.equal(b.json.doublon, true);
  assert.equal(b.json.id, a.json.id);
  const photo = await appeler(P('/messages'), { as: membres.alice.id, data: { conversation: membres.conv, texte: '', image } });
  assert.equal(photo.code, 201);
  assert.equal((await appeler(P('/messages'), { as: membres.alice.id, data: { conversation: membres.conv, texte: '' } })).code, 400);
  assert.equal((await appeler(P('/messages'), { as: membres.alice.id, data: { conversation: membres.conv, texte: 'x', cle: 'pas-un-uuid' } })).code, 400);
  assert.equal((await appeler(P('/messages'), { as: membres.alice.id, data: { conversation: membres.conv, texte: 'y'.repeat(2001) } })).code, 400);
  assert.equal(sql('SELECT count(*) AS n FROM messages')[0].n, 2);
  const notes = sql(`SELECT * FROM notifications WHERE membre_id=${membres.depute.id} AND type='message'`);
  assert.equal(notes.length, 1, 'une seule notification non lue par discussion');
  assert.equal(notes[0].donnees.conversation, String(membres.conv));

  const liste = await appeler(G('/conversations'), { as: membres.depute.id });
  assert.equal(liste.json.conversations[0].non_lus, 2);
  assert.equal(liste.json.conversations[0].avec.numero, membres.alice.numero);
  const lus = await appeler(G('/conversations/messages'), { as: membres.depute.id, query: 'id=' + membres.conv });
  assert.equal(lus.json.messages.length, 2);
  assert.match(lus.json.messages[1].image, /\/messages\/image\?id=\d+$/);
  assert.equal((await appeler(G('/conversations'), { as: membres.depute.id })).json.conversations[0].non_lus, 0);

  const img = reponse(); courant = membres.depute.id;
  await m.routes[G('/messages/image')]({}, img, null, url('id=' + lus.json.messages[1].id));
  await new Promise(r => img.on('end', r));
  assert.equal(img.headers['Content-Type'], 'image/png');
  assert.deepEqual(Buffer.concat(img.chunks), png);
});

test('un tiers ne lit ni la discussion ni la photo des autres', { skip }, async () => {
  assert.equal((await appeler(G('/conversations/messages'), { as: membres.bob.id, query: 'id=' + membres.conv })).code, 404);
  assert.equal((await appeler(P('/messages'), { as: membres.bob.id, data: { conversation: membres.conv, texte: 'intrus' } })).code, 404);
  const idImage = sql('SELECT id FROM messages WHERE image_fichier IS NOT NULL')[0].id;
  const r = reponse(); courant = membres.bob.id;
  await m.routes[G('/messages/image')]({}, r, null, url('id=' + idImage));
  assert.equal(r.code, 404);
  assert.equal((await appeler(P('/messages'), { as: membres.attente.id, data: { conversation: membres.conv, texte: 'x' } })).code, 403);
});

test('limite d’envoi : 30 messages par minute', { skip }, async () => {
  let dernier;
  for (let i = 0; i < 40; i++) dernier = await appeler(P('/messages'), { as: membres.bob.id, data: { conversation: sql(`SELECT id FROM conversations WHERE membre_a=LEAST(${membres.bob.id},${membres.amb.id}) AND membre_b=GREATEST(${membres.bob.id},${membres.amb.id})`)[0].id, texte: 'm' + i } });
  assert.equal(dernier.code, 429);
});

test('article publié : une notification par membre validé, sans doublon, avec ouverture directe', { skip }, async () => {
  const id = sql(`INSERT INTO articles(titre,categorie,resume,contenu,image,publie,publie_le) VALUES('Magazine de décembre','magazine','À lire','Texte','https://cdd.cd/i.jpg',true,now()) RETURNING id`)[0].id;
  const n = await m.articlePublie(id);
  assert.equal(n, 4, 'députe, alice, bob, amb (pas le membre en attente)');
  assert.equal(await m.articlePublie(id), 0, 'rejouer ne duplique pas');
  const note = sql(`SELECT * FROM notifications WHERE membre_id=${membres.alice.id} AND type='article'`)[0];
  assert.deepEqual(note.donnees, { type: 'article', id });
  assert.equal(note.image, 'https://cdd.cd/i.jpg');
  const brouillon = sql(`INSERT INTO articles(titre,categorie,contenu) VALUES('Brouillon','actualite','x') RETURNING id`)[0].id;
  assert.equal(await m.articlePublie(brouillon), 0, 'un brouillon n’est jamais notifié');
});

test('abonnement à un député : le député reçoit une notification', { skip }, async () => {
  await m.nouvelAbonne(membres.depute.id, await q1('SELECT * FROM membres WHERE id=$1', [membres.alice.id]));
  const note = sql(`SELECT * FROM notifications WHERE membre_id=${membres.depute.id} AND type='abonne'`)[0];
  assert.match(note.corps, /Alice Test/);
  assert.equal(note.donnees.numero, membres.alice.numero);
});

test('appareils : enregistrement, changement de compte, jeton invalide', { skip }, async () => {
  const jeton = 'ExponentPushToken[abcdefghijklmnopqrstuv]';
  assert.equal((await appeler(P('/appareils'), { as: membres.alice.id, data: { jeton: 'nimporte', plateforme: 'ios' } })).code, 400);
  assert.equal((await appeler(P('/appareils'), { as: membres.alice.id, data: { jeton, plateforme: 'windows' } })).code, 400);
  assert.equal((await appeler(P('/appareils'), { as: membres.alice.id, data: { jeton, plateforme: 'android' } })).code, 200);
  await appeler(P('/appareils'), { as: membres.bob.id, data: { jeton, plateforme: 'android' } });
  const lignes = sql('SELECT membre_id FROM appareils_push');
  assert.equal(lignes.length, 1);
  assert.equal(lignes[0].membre_id, Number(membres.bob.id), 'l’appareil suit le dernier compte connecté');
  assert.equal((await appeler(P('/appareils'), { as: null, data: { jeton, plateforme: 'ios' } })).code, 401);
});

test('envoi push : charge Expo conforme, badge, nettoyage des appareils morts, pas de double envoi', { skip }, async () => {
  sql('DELETE FROM appareils_push');
  sql(`INSERT INTO appareils_push(membre_id,jeton,plateforme) VALUES(${membres.alice.id},'ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]','ios'),(${membres.bob.id},'ExponentPushToken[bbbbbbbbbbbbbbbbbbbbbb]','android')`);
  pushes = [];
  m = creer({ fetch: async (u, o) => { pushes.push({ u, body: JSON.parse(o.body) });
    return { ok: true, status: 200, json: async () => ({ data: JSON.parse(o.body).map(x => x.to.includes('bbbb') ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok', id: 'x' }) }) }; } });
  const r = await m.envoyerPush();
  assert.equal(pushes[0].u, 'https://exp.host/--/api/v2/push/send');
  const alice = pushes[0].body.find(x => x.to.includes('aaaa') && x.data.type === 'article');
  assert.equal(alice.title, 'Magazine de décembre');
  assert.deepEqual({ type: alice.data.type, id: alice.data.id }, { type: 'article', id: alice.data.id });
  assert.ok(alice.badge >= 1);
  assert.equal(alice.richContent.image, 'https://cdd.cd/i.jpg');
  assert.equal(r.nettoyes, 1);
  assert.equal(sql('SELECT count(*) AS n FROM appareils_push')[0].n, 1, 'l’appareil non enregistré est supprimé');
  assert.equal(sql(`SELECT count(*) AS n FROM notifications WHERE push_etat='attente'`)[0].n, 0);
  const encore = await m.envoyerPush();
  assert.equal(encore.envoyes, 0);
});

test('envoi push : service indisponible = notifications conservées pour le cycle suivant', { skip }, async () => {
  sql(`INSERT INTO notifications(membre_id,type,titre) VALUES(${membres.alice.id},'message','En attente')`);
  sql(`INSERT INTO appareils_push(membre_id,jeton,plateforme) VALUES(${membres.alice.id},'ExponentPushToken[cccccccccccccccccccccc]','ios')`);
  m = creer({ fetch: async () => ({ ok: false, status: 503, json: async () => ({}) }) });
  const r = await m.envoyerPush();
  assert.match(r.erreur, /503/);
  assert.equal(sql(`SELECT count(*) AS n FROM notifications WHERE push_etat='attente'`)[0].n, 1);
});

test('boîte de notifications : liste paginée et marquage lu', { skip }, async () => {
  m = creer();
  const l = await appeler(G('/notifications'), { as: membres.alice.id });
  assert.ok(l.json.notifications.length >= 2);
  await appeler(P('/notifications/lues'), { as: membres.alice.id, data: {} });
  assert.equal(sql(`SELECT count(*) AS n FROM notifications WHERE membre_id=${membres.alice.id} AND NOT lue`)[0].n, 0);
  assert.equal(sql(`SELECT count(*) AS n FROM notifications WHERE membre_id=${membres.depute.id} AND NOT lue`)[0].n > 0, true, 'les notifications des autres ne sont pas touchées');
});

test('articles : filtre par catégorie, pagination et lien du magazine', { skip }, async () => {
  sql(`INSERT INTO articles(titre,categorie,contenu,publie,publie_le,document) VALUES('Mag','magazine','x',true,now(),'https://cdd.cd/mag.pdf')`);
  const l = await appeler(G('/articles'), { as: membres.alice.id, query: 'cat=magazine&limit=1' });
  assert.equal(l.json.articles.length, 1);
  assert.equal(l.json.articles[0].document, 'https://cdd.cd/mag.pdf');
  assert.ok(l.json.suivant);
  const un = await appeler(G('/article'), { as: membres.alice.id, query: 'id=' + l.json.articles[0].id });
  assert.equal(un.json.titre, 'Mag');
  assert.equal((await appeler(G('/article'), { as: membres.alice.id, query: 'id=99999' })).code, 404);
});

test('purge : photos de plus de 90 jours supprimées, texte conservé', { skip }, async () => {
  const dir = path.join(dossier, 'chat');
  const nom = 'a'.repeat(40) + '.png';
  fs.writeFileSync(path.join(dir, nom), png);
  const vieux = Date.now() - 2 * 3600000; fs.utimesSync(path.join(dir, nom), vieux / 1000, vieux / 1000);
  sql(`INSERT INTO messages(conversation_id,expediteur_id,texte,image_fichier,cree_le) VALUES(${membres.conv},${membres.alice.id},'ancienne photo','${nom}',now()-interval '100 days')`);
  const r = await m.purger();
  assert.ok(r.messages >= 1);
  assert.ok(!fs.existsSync(path.join(dir, nom)));
  assert.equal(sql(`SELECT texte FROM messages WHERE texte='ancienne photo' AND image_fichier IS NULL`).length, 1);
});
