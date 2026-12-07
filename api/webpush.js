/* Notifications push du site web (Web Push, RFC 8030/8291, VAPID RFC 8292), sans dépendance : tout passe par node:crypto.
   Variables : VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (générées par `node api/webpush.js`), VAPID_SUBJECT (mailto:… ou https://…). */
const crypto = require('node:crypto');

const b64u = b => Buffer.from(b).toString('base64url');
const deB64u = s => Buffer.from(String(s), 'base64url');

function genererCles() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const pub = publicKey.export({ format: 'jwk' }), priv = privateKey.export({ format: 'jwk' });
  return { publique: b64u(Buffer.concat([Buffer.from([4]), deB64u(pub.x), deB64u(pub.y)])), privee: priv.d };
}
function cleVapidPrivee(publique, privee) {
  const p = deB64u(publique);
  return crypto.createPrivateKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(p.subarray(1, 33)), y: b64u(p.subarray(33, 65)), d: privee }, format: 'jwk' });
}
function jwtVapid(endpoint, sujet, publique, privee, maintenant = Date.now()) {
  const tete = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const corps = b64u(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(maintenant / 1000) + 12 * 3600, sub: sujet }));
  const sig = crypto.sign('sha256', Buffer.from(`${tete}.${corps}`), { key: cleVapidPrivee(publique, privee), dsaEncoding: 'ieee-p1363' });
  return `${tete}.${corps}.${b64u(sig)}`;
}

/* Dérivation des clés (RFC 8291 §3.3-3.4) : partagée par l'envoi et par les tests (vecteur de l'annexe A). */
function deriver(secret, secretAuth, ua, asPub, sel) {
  const ikm = Buffer.from(crypto.hkdfSync('sha256', secret, secretAuth, Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPub]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, sel, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, sel, Buffer.from('Content-Encoding: nonce\0'), 12));
  return { ikm, cek, nonce };
}

/* Chiffrement aes128gcm du message pour un abonné (RFC 8291). */
function chiffrer(texte, p256dh, auth, { sel = crypto.randomBytes(16), cleEphemere } = {}) {
  const ua = deB64u(p256dh), secretAuth = deB64u(auth);
  if (ua.length !== 65 || ua[0] !== 4 || secretAuth.length !== 16) throw new Error('Clés d’abonnement invalides');
  const as = cleEphemere || crypto.createECDH('prime256v1'); if (!cleEphemere) as.generateKeys();
  const asPub = as.getPublicKey();
  const { cek, nonce } = deriver(as.computeSecret(ua), secretAuth, ua, asPub, sel);
  const c = crypto.createCipheriv('aes-128-gcm', cek, nonce);
  const chiffre = Buffer.concat([c.update(Buffer.concat([Buffer.from(texte), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([sel, rs, Buffer.from([65]), asPub, chiffre]);
}

module.exports = function createWebPush({ q, q1, user, send, fail, clean, limited, siteUrl, env = process.env, fetch: fetcher = globalThis.fetch }) {
  const publique = env.VAPID_PUBLIC_KEY || '', privee = env.VAPID_PRIVATE_KEY || '';
  const sujet = env.VAPID_SUBJECT || `mailto:${env.CONTACT_EMAIL || 'contact@cdd.cd'}`;
  const actif = Boolean(publique && privee);
  if (actif) { try { cleVapidPrivee(publique, privee); } catch { throw new Error('VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY invalides : relancez `node api/webpush.js`.'); } }
  const abs = u => !u ? '' : /^https?:\/\//.test(u) ? u : `${siteUrl}/${u.replace(/^\//, '')}`;

  async function envoyerA(abonne, message) {
    const corps = chiffrer(message, abonne.p256dh, abonne.auth);
    const r = await fetcher(abonne.endpoint, { method: 'POST', signal: AbortSignal.timeout(15000), body: corps, headers: {
      'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: String(24 * 3600), Urgency: 'normal',
      Authorization: `vapid t=${jwtVapid(abonne.endpoint, sujet, publique, privee)}, k=${publique}` } });
    return r.status;
  }

  const routes = {
    'GET /api/webpush/cle': async (req, res) => actif ? send(res, 200, { cle: publique }) : fail(res, 503, 'Notifications web non configurées.'),
    'POST /api/webpush/abonner': async (req, res, d, url, ip) => {
      if (!actif) return fail(res, 503, 'Notifications web non configurées.');
      if (limited && limited('webpush:' + ip, 20)) return fail(res, 429, 'Trop de demandes.');
      const endpoint = String(d.endpoint || ''), p256dh = String(d.keys?.p256dh || ''), auth = String(d.keys?.auth || '');
      let ok = false; try { ok = new URL(endpoint).protocol === 'https:' && endpoint.length <= 1000; } catch {}
      if (!ok || deB64u(p256dh).length !== 65 || deB64u(auth).length !== 16) return fail(res, 400, 'Abonnement invalide.');
      const m = await user(req).catch(() => null);
      await q(`INSERT INTO abonnements_web(endpoint,p256dh,auth,membre_id) VALUES($1,$2,$3,$4)
        ON CONFLICT (endpoint) DO UPDATE SET p256dh=EXCLUDED.p256dh, auth=EXCLUDED.auth, membre_id=COALESCE(EXCLUDED.membre_id, abonnements_web.membre_id), vu_le=now()`, [endpoint, p256dh, auth, m?.id || null]);
      send(res, 200, { ok: true });
    },
    'POST /api/webpush/desabonner': async (req, res, d) => {
      await q('DELETE FROM abonnements_web WHERE endpoint=$1', [String(d.endpoint || '')]);
      send(res, 200, { ok: true });
    }
  };

  /* À la publication d'un article : une diffusion unique (republier ne renvoie rien). */
  async function diffusion(articleId) {
    if (!actif) return false;
    return (await q('INSERT INTO diffusions_web(article_id) VALUES($1) ON CONFLICT DO NOTHING RETURNING article_id', [articleId])).length > 0;
  }

  /* Appelée toutes les quelques secondes : envoie la prochaine diffusion en attente à tous les abonnés, par paquets. */
  async function traiter() {
    if (!actif) return { envoyes: 0 };
    await q(`UPDATE diffusions_web SET etat='attente' WHERE etat='encours' AND debut_le < now() - interval '15 minutes'`);
    const d = await q1(`UPDATE diffusions_web SET etat='encours', debut_le=now() WHERE article_id=(
      SELECT article_id FROM diffusions_web WHERE etat='attente' ORDER BY cree_le LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING article_id`);
    if (!d) return { envoyes: 0 };
    const a = await q1('SELECT id::int, titre, resume, image FROM articles WHERE id=$1 AND publie', [d.article_id]);
    if (!a) { await q(`UPDATE diffusions_web SET etat='abandonne' WHERE article_id=$1`, [d.article_id]); return { envoyes: 0 }; }
    const message = JSON.stringify({ titre: clean(a.titre, 120), corps: clean(a.resume, 200), image: abs(a.image), icone: abs('public/images/logo-cdd-asbl.png'), url: `/article.html?id=${a.id}`, tag: 'article-' + a.id });
    let envoyes = 0, retires = [], apres = 0;
    for (;;) {
      const lot = await q('SELECT id::bigint AS id, endpoint, p256dh, auth FROM abonnements_web WHERE id>$1 ORDER BY id LIMIT 200', [apres]);
      if (!lot.length) break;
      apres = lot[lot.length - 1].id;
      for (let i = 0; i < lot.length; i += 10) await Promise.all(lot.slice(i, i + 10).map(async s => {
        try {
          const st = await envoyerA(s, message);
          if (st === 404 || st === 410) retires.push(s.id); else if (st >= 200 && st < 300) envoyes++;
        } catch { /* abonné injoignable : réessayé à la prochaine diffusion */ }
      }));
    }
    if (retires.length) await q('DELETE FROM abonnements_web WHERE id=ANY($1)', [retires]);
    await q(`UPDATE diffusions_web SET etat='envoye', envoyes=$2 WHERE article_id=$1`, [d.article_id, envoyes]);
    return { envoyes, retires: retires.length };
  }
  return { routes, diffusion, traiter, actif };
};
module.exports.chiffrer = chiffrer;
module.exports.deriver = deriver;
module.exports.jwtVapid = jwtVapid;
module.exports.genererCles = genererCles;

if (require.main === module) {
  const k = genererCles();
  console.log(`VAPID_PUBLIC_KEY=${k.publique}\nVAPID_PRIVATE_KEY=${k.privee}\nVAPID_SUBJECT=mailto:contact@cdd.cd`);
}
