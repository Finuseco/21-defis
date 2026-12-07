/* Chiffrement et envoi Web Push. Les tests de base de données exigent PSQL (voir test/mobile.test.js). */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const test = require('node:test');
const createWebPush = require('../api/webpush');
const { chiffrer, deriver, jwtVapid, genererCles } = createWebPush;

const b = s => Buffer.from(s, 'base64url');

test('chiffrement : valeurs intermédiaires identiques à l’annexe A de la RFC 8291', () => {
  const ua = b('BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4');
  const auth = b('BTBZMqHH6r4Tts7J_aSIgg'), sel = b('DGv6ra1nlYgDCS1FRnbzlw');
  const as = crypto.createECDH('prime256v1'); as.setPrivateKey(b('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'));
  assert.equal(as.getPublicKey().toString('base64url'), 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
  const secret = as.computeSecret(ua);
  assert.equal(secret.toString('base64url'), 'kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs');
  const { ikm, cek, nonce } = deriver(secret, auth, ua, as.getPublicKey(), sel);
  assert.equal(ikm.toString('base64url'), 'S4lYMb_L0FxCeq0WhDx813KgSYqU26kOyzWUdsXYyrg');
  assert.equal(cek.toString('base64url'), 'oIhVW04MRdy2XN9CiKLxTg');
  assert.equal(nonce.toString('base64url'), '4h_95klXJ5E_qnoN');
  /* Le navigateur (récepteur) retrouve le texte avec sa clé privée. */
  const texte = 'When I grow up, I want to be a watermelon';
  const corps = chiffrer(texte, ua.toString('base64url'), auth.toString('base64url'), { sel, cleEphemere: as });
  assert.deepEqual(corps.subarray(0, 16), sel);
  assert.equal(corps.readUInt32BE(16), 4096); assert.equal(corps[20], 65);
  const recu = crypto.createECDH('prime256v1'); recu.setPrivateKey(b('q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94'));
  const d = deriver(recu.computeSecret(corps.subarray(21, 86)), auth, ua, corps.subarray(21, 86), corps.subarray(0, 16));
  const dec = crypto.createDecipheriv('aes-128-gcm', d.cek, d.nonce); dec.setAuthTag(corps.subarray(corps.length - 16));
  const clair = Buffer.concat([dec.update(corps.subarray(86, corps.length - 16)), dec.final()]);
  assert.equal(clair.subarray(0, clair.length - 1).toString(), texte);
  assert.equal(clair[clair.length - 1], 2, 'délimiteur de remplissage du dernier enregistrement');
});

test('un message chiffré est différent à chaque envoi et refuse des clés invalides', () => {
  const r = crypto.createECDH('prime256v1'); r.generateKeys();
  const p = r.getPublicKey().toString('base64url'), a = crypto.randomBytes(16).toString('base64url');
  assert.notDeepEqual(chiffrer('x', p, a), chiffrer('x', p, a));
  assert.throws(() => chiffrer('x', 'abc', a));
  assert.throws(() => chiffrer('x', p, 'abc'));
});

test('jeton VAPID : signature ES256 vérifiable avec la clé publique, audience et expiration', () => {
  const k = genererCles();
  const jwt = jwtVapid('https://fcm.googleapis.com/fcm/send/abc', 'mailto:contact@cdd.cd', k.publique, k.privee, 1_800_000_000_000);
  const [h, c, sig] = jwt.split('.');
  assert.deepEqual(JSON.parse(b(h)), { typ: 'JWT', alg: 'ES256' });
  assert.deepEqual(JSON.parse(b(c)), { aud: 'https://fcm.googleapis.com', exp: 1_800_000_000 + 43200, sub: 'mailto:contact@cdd.cd' });
  const pub = b(k.publique);
  const cle = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33, 65).toString('base64url') }, format: 'jwk' });
  assert.equal(crypto.verify('sha256', Buffer.from(`${h}.${c}`), { key: cle, dsaEncoding: 'ieee-p1363' }, b(sig)), true);
  assert.equal(b(sig).length, 64);
});

test('sans clés VAPID : routes en 503, aucune diffusion', async () => {
  const wp = createWebPush({ q: async () => { throw new Error('ne doit pas être appelé'); }, q1: async () => null, user: async () => null,
    send: (r, c, o) => { r.code = c; r.json = o; }, fail: (r, c, e) => { r.code = c; r.json = { error: e }; }, clean: x => x, siteUrl: 'https://cdd.cd', env: {} });
  const res = {}; await wp.routes['GET /api/webpush/cle']({}, res); assert.equal(res.code, 503);
  assert.equal(await wp.diffusion(1), false); assert.deepEqual(await wp.traiter(), { envoyes: 0 });
});

/* ---- Base de données (PSQL) ---- */
const PSQL = (process.env.PSQL || '').split(' ').filter(Boolean);
const skip = PSQL.length ? false : 'PSQL non défini';
const lit = v => v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : Array.isArray(v) ? `ARRAY[${v.map(lit).join(',')}]::bigint[]` : `'${String(v).replaceAll("'", "''")}'`;
function sql(text, params = []) {
  const t = text.replace(/\$(\d+)(?!\d)/g, (_, i) => lit(params[i - 1]));
  const lecture = /^\s*(SELECT|WITH)/i.test(t) || /RETURNING/i.test(t);
  const o = spawnSync(PSQL[0], [...PSQL.slice(1), '-v', 'ON_ERROR_STOP=1', '-qAt'], { input: lecture ? `WITH r AS (${t.replace(/;\s*$/, '')}) SELECT coalesce(json_agg(r),'[]') FROM r` : t, encoding: 'utf8' });
  if (o.status !== 0) throw new Error(o.stderr + '\n' + t);
  return lecture ? JSON.parse(o.stdout.trim() || '[]') : [];
}
const q = async (t, p) => sql(t, p), q1 = async (t, p) => (await q(t, p))[0] || null;

test('diffusion web : envoi chiffré à chaque abonné, abonnés expirés retirés, jamais deux fois', { skip }, async () => {
  sql('TRUNCATE diffusions_web, abonnements_web, articles RESTART IDENTITY CASCADE');
  const k = genererCles(), appels = [];
  const abonnes = [];
  for (let i = 0; i < 3; i++) { const r = crypto.createECDH('prime256v1'); r.generateKeys(); abonnes.push({ r, auth: crypto.randomBytes(16), endpoint: `https://push.example/${i}` }); }
  const reponses = { 'https://push.example/2': 410 };
  const wp = createWebPush({ q, q1, user: async () => null, send: (r, c, o) => { r.code = c; r.json = o; }, fail: (r, c, e) => { r.code = c; r.json = { error: e }; }, clean: x => String(x).slice(0, 300),
    siteUrl: 'https://cdd.cd', env: { VAPID_PUBLIC_KEY: k.publique, VAPID_PRIVATE_KEY: k.privee },
    fetch: async (u, o) => { appels.push({ u, o }); return { status: reponses[u] || 201 }; } });
  for (const a of abonnes) { const res = {}; await wp.routes['POST /api/webpush/abonner']({}, res, { endpoint: a.endpoint, keys: { p256dh: a.r.getPublicKey().toString('base64url'), auth: a.auth.toString('base64url') } }, null, '1.2.3.4'); assert.equal(res.code, 200); }
  const mauvais = {}; await wp.routes['POST /api/webpush/abonner']({}, mauvais, { endpoint: 'http://non-https', keys: {} }, null, '1.2.3.4'); assert.equal(mauvais.code, 400);
  const id = sql(`INSERT INTO articles(titre,categorie,resume,contenu,image,publie,publie_le) VALUES('Réunion en ligne samedi','annonce','Première réunion du Bureau exécutif','x','public/images/a.jpg',true,now()) RETURNING id`)[0].id;
  assert.equal(await wp.diffusion(id), true); assert.equal(await wp.diffusion(id), false, 'republier ne diffuse pas deux fois');
  const r = await wp.traiter();
  assert.deepEqual(r, { envoyes: 2, retires: 1 });
  assert.equal(appels.length, 3);
  const premier = appels.find(x => x.u.endsWith('/0'));
  assert.equal(premier.o.headers['Content-Encoding'], 'aes128gcm');
  assert.match(premier.o.headers.Authorization, new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${k.publique}$`));
  /* l'abonné déchiffre : titre, image et lien de l'article */
  const corps = premier.o.body, cle = abonnes[0].r;
  const ua = cle.getPublicKey(), d = deriver(cle.computeSecret(corps.subarray(21, 86)), abonnes[0].auth, ua, corps.subarray(21, 86), corps.subarray(0, 16));
  const dec = crypto.createDecipheriv('aes-128-gcm', d.cek, d.nonce); dec.setAuthTag(corps.subarray(corps.length - 16));
  const clair = Buffer.concat([dec.update(corps.subarray(86, corps.length - 16)), dec.final()]); const msg = JSON.parse(clair.subarray(0, clair.length - 1));
  assert.equal(msg.titre, 'Réunion en ligne samedi'); assert.equal(msg.image, 'https://cdd.cd/public/images/a.jpg');
  assert.equal(msg.url, `/article.html?id=${id}`); assert.equal(msg.icone, 'https://cdd.cd/public/images/logo-cdd-asbl.png');
  assert.equal(sql('SELECT count(*) AS n FROM abonnements_web')[0].n, 2, 'l’abonnement expiré (410) est supprimé');
  assert.equal(sql(`SELECT etat FROM diffusions_web`)[0].etat, 'envoye');
  assert.deepEqual(await wp.traiter(), { envoyes: 0 });
});
