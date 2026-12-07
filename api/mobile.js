/* API de l'application mobile (React Native) : accueil, actualités, notifications push, discussions.
   Toutes les routes vivent sous /api/mobile/v1 et exigent un jeton Bearer (voir ANDROID.md). */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const BASE = '/api/mobile/v1';
const EXPO_PUSH = 'https://exp.host/--/api/v2/push/send';
const JETON_EXPO = /^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]{10,60}\]$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IMAGE_MAX = 700 * 1024;          // photo de discussion : l'application la réduit à ~1280 px avant l'envoi
const CONSERVATION_JOURS = 90;         // les photos de discussion sont supprimées après 90 jours (le texte reste)
const NOM_IMAGE = /^[a-f0-9]{40}\.(jpg|png|webp)$/;
const TYPES = { '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

module.exports = function createMobile({ q, q1, user, send, fail, clean, decodeFile, dataDir, siteUrl, fetch: fetcher = globalThis.fetch, now = () => Date.now() }) {
  const dossierChat = path.join(dataDir, 'chat');
  fs.mkdirSync(dossierChat, { recursive: true, mode: 0o700 });

  const essais = new Map();
  function limite(cle, max, fenetreMs = 60000) {
    const t = now();
    const l = (essais.get(cle) || []).filter(x => x > t - fenetreMs);
    if (l.length >= max) { essais.set(cle, l); return true; }
    l.push(t); essais.set(cle, l);
    if (essais.size > 20000) for (const [k, v] of essais) if (!v.some(x => x > t - fenetreMs)) essais.delete(k);
    return false;
  }

  const abs = u => !u ? '' : /^https?:\/\//.test(u) ? u : `${siteUrl}/${u.replace(/^\//, '')}`;
  const nomComplet = m => [m.prenom, m.nom].filter(Boolean).join(' ');
  const photoDe = numero => `${BASE}/membres/photo?numero=${numero}`;

  async function connecte(req, res) {
    const m = await user(req);
    if (!m) { fail(res, 401, 'Connexion requise.'); return null; }
    return m;
  }
  async function valide(req, res) {
    const m = await connecte(req, res);
    if (!m) return null;
    if (m.statut !== 'valide') { fail(res, 403, 'Votre adhésion doit d’abord être validée.'); return null; }
    return m;
  }
  /* Rôle affiché : député, président/vice… (nomination active), ambassadeur, sinon membre. */
  async function roleDe(id, grade) {
    const n = await q1('SELECT fonction FROM nominations_relais WHERE membre_id=$1 AND fin_le IS NULL ORDER BY id DESC LIMIT 1', [id]);
    return n ? n.fonction : grade && grade !== 'membre' ? 'depute' : 'membre';
  }
  const peutRecevoir = role => role !== 'membre';

  /* ---------------- Accueil (tableau de bord) ---------------- */
  async function accueil(req, res) {
    const m = await connecte(req, res); if (!m) return;
    const [role, c, articles] = await Promise.all([
      roleDe(m.id, m.grade),
      q1(`SELECT
        (SELECT count(*)::int FROM notifications WHERE membre_id=$1 AND NOT lue) AS notifications,
        (SELECT count(*)::int FROM messages x JOIN conversations c ON c.id=x.conversation_id
           WHERE (c.membre_a=$1 OR c.membre_b=$1) AND x.expediteur_id<>$1 AND x.lu_le IS NULL) AS messages,
        (SELECT count(*)::int FROM abonnements a JOIN membres s ON s.id=a.membre_id WHERE a.depute_id=$1 AND s.statut='valide') AS abonnes,
        (SELECT count(*)::int FROM abonnements WHERE membre_id=$1) AS abonnements,
        (SELECT count(*)::int FROM affiliations_relais WHERE parrain_id=$1) AS parrainages`, [m.id]),
      q(`SELECT id::int, titre, categorie, resume, image, document, publie_le FROM articles WHERE publie ORDER BY publie_le DESC LIMIT 5`)
    ]);
    send(res, 200, {
      membre: { numero: String(m.numero), prenom: m.prenom, nom: m.nom, statut: m.statut, province: m.province, role,
        photo: m.portrait_fichier ? photoDe(m.numero) : null },
      compteurs: c,
      peut_ecrire_a_tous: peutRecevoir(role),
      articles: articles.map(a => ({ ...a, image: abs(a.image) }))
    });
  }

  /* ---------------- Actualités, annonces, communiqués, magazines ---------------- */
  async function articles(req, res, d, url) {
    const m = await connecte(req, res); if (!m) return;
    const cat = url.searchParams.get('cat') || '';
    const avant = Math.max(0, parseInt(url.searchParams.get('avant'), 10) || 0);
    const limit = Math.min(parseInt(url.searchParams.get('limit'), 10) || 20, 50);
    const rows = await q(`SELECT id::int, titre, categorie, resume, image, document, publie_le FROM articles
      WHERE publie AND ($1='' OR categorie=$1) AND ($2=0 OR id<$2) ORDER BY id DESC LIMIT $3`, [cat, avant, limit]);
    send(res, 200, { articles: rows.map(a => ({ ...a, image: abs(a.image) })), suivant: rows.length === limit ? rows[rows.length - 1].id : null });
  }
  async function article(req, res, d, url) {
    const m = await connecte(req, res); if (!m) return;
    const a = await q1('SELECT id::int, titre, categorie, resume, contenu, image, document, auteur, publie_le FROM articles WHERE id=$1 AND publie', [parseInt(url.searchParams.get('id'), 10) || 0]);
    if (!a) return fail(res, 404, 'Article introuvable.');
    send(res, 200, { ...a, image: abs(a.image) });
  }

  /* ---------------- Notifications ---------------- */
  async function enregistrerAppareil(req, res, d) {
    const m = await connecte(req, res); if (!m) return;
    const jeton = clean(d.jeton, 100), plateforme = d.plateforme;
    if (!JETON_EXPO.test(jeton) || !['ios', 'android'].includes(plateforme)) return fail(res, 400, 'Jeton de notification invalide.');
    if (limite('appareil:' + m.id, 20, 3600000)) return fail(res, 429, 'Trop de demandes.');
    /* Un jeton appartient à un seul compte : si l'appareil change de compte, il suit le dernier connecté. */
    await q(`INSERT INTO appareils_push(membre_id,jeton,plateforme) VALUES($1,$2,$3)
      ON CONFLICT (jeton) DO UPDATE SET membre_id=EXCLUDED.membre_id, plateforme=EXCLUDED.plateforme, vu_le=now()`, [m.id, jeton, plateforme]);
    send(res, 200, { ok: true });
  }
  async function retirerAppareil(req, res, d) {
    const m = await connecte(req, res); if (!m) return;
    await q('DELETE FROM appareils_push WHERE membre_id=$1 AND jeton=$2', [m.id, clean(d.jeton, 100)]);
    send(res, 200, { ok: true });
  }
  async function notifications(req, res, d, url) {
    const m = await connecte(req, res); if (!m) return;
    const avant = Math.max(0, parseInt(url.searchParams.get('avant'), 10) || 0);
    const rows = await q(`SELECT id::int, type, titre, corps, image, donnees, lue, cree_le FROM notifications
      WHERE membre_id=$1 AND ($2=0 OR id<$2) ORDER BY id DESC LIMIT 30`, [m.id, avant]);
    send(res, 200, { notifications: rows.map(n => ({ ...n, image: abs(n.image) })), suivant: rows.length === 30 ? rows[29].id : null });
  }
  async function notificationsLues(req, res, d) {
    const m = await connecte(req, res); if (!m) return;
    const id = parseInt(d.id, 10) || 0;
    await q('UPDATE notifications SET lue=true WHERE membre_id=$1 AND ($2=0 OR id=$2)', [m.id, id]);
    send(res, 200, { ok: true });
  }

  /* Créer une notification (historique + file d'envoi push). */
  async function notifier(membreId, { type, titre, corps = '', image = '', donnees = {} }) {
    await q('INSERT INTO notifications(membre_id,type,titre,corps,image,donnees) VALUES($1,$2,$3,$4,$5,$6)',
      [membreId, type, clean(titre, 120), clean(corps, 240), image, JSON.stringify(donnees)]);
  }
  /* Article publié : une notification par membre validé (unique par article, donc rejouable sans doublon). */
  async function articlePublie(id) {
    const a = await q1('SELECT id::int, titre, resume, image, categorie FROM articles WHERE id=$1 AND publie', [id]);
    if (!a) return 0;
    const rows = await q(`INSERT INTO notifications(membre_id,type,titre,corps,image,donnees)
      SELECT id,'article',$1,$2,$3,$4::jsonb FROM membres WHERE statut='valide'
      ON CONFLICT DO NOTHING RETURNING id`, [clean(a.titre, 120), clean(a.resume, 240), abs(a.image), JSON.stringify({ type: 'article', id: a.id })]);
    return rows.length;
  }
  /* Quelqu'un s'abonne à la page d'un député. */
  async function nouvelAbonne(deputeId, abonne) {
    await notifier(deputeId, { type: 'abonne', titre: 'Nouvel abonné', corps: `${nomComplet(abonne)} s’est abonné(e) à votre page.`,
      donnees: { type: 'abonne', numero: String(abonne.numero) } });
  }

  /* Envoi des push en attente, par lots, vers le service Expo. */
  async function envoyerPush(taille = 100) {
    const lot = await q(`SELECT n.id, n.titre, n.corps, n.image, n.donnees, n.type,
        (SELECT count(*)::int FROM notifications z WHERE z.membre_id=n.membre_id AND NOT z.lue) AS badge,
        COALESCE((SELECT json_agg(json_build_object('jeton',a.jeton,'plateforme',a.plateforme)) FROM appareils_push a WHERE a.membre_id=n.membre_id),'[]') AS appareils
      FROM notifications n WHERE n.push_etat='attente' ORDER BY n.id LIMIT $1`, [taille]);
    if (!lot.length) return { envoyes: 0 };
    const messages = [], proprietaire = [];
    for (const n of lot) for (const a of n.appareils) {
      messages.push({ to: a.jeton, title: n.titre, body: n.corps, sound: 'default', channelId: 'cdd', badge: n.badge, priority: 'high', ttl: 86400, mutableContent: true,
        data: { ...n.donnees, notification: n.id, ...(n.image ? { image: n.image } : {}) }, ...(n.image ? { richContent: { image: n.image } } : {}) });
      proprietaire.push(n.id);
    }
    let invalides = [];
    if (messages.length) {
      let r;
      try { r = await fetcher(EXPO_PUSH, { method: 'POST', signal: AbortSignal.timeout(20000), headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(messages) }); }
      catch { return { envoyes: 0, erreur: 'Service de notifications indisponible, nouvel essai au prochain cycle.' }; }
      if (r.status === 429 || r.status >= 500) return { envoyes: 0, erreur: `Service de notifications en attente (HTTP ${r.status}).` };
      if (!r.ok) return { envoyes: 0, erreur: `Notifications refusées (HTTP ${r.status}).` };
      const { data } = await r.json().catch(() => ({}));
      (data || []).forEach((t, i) => { if (t?.status === 'error' && t.details?.error === 'DeviceNotRegistered') invalides.push(messages[i].to); });
    }
    if (invalides.length) await q('DELETE FROM appareils_push WHERE jeton=ANY($1)', [invalides]);
    await q(`UPDATE notifications SET push_etat='envoye' WHERE id=ANY($1)`, [lot.map(n => n.id)]);
    return { envoyes: messages.length, nettoyes: invalides.length };
  }

  /* ---------------- Membres : recherche par numéro, photo des autres membres ---------------- */
  async function carte(id) {
    const x = await q1(`SELECT id, numero, prenom, nom, province, grade, portrait_fichier FROM membres WHERE id=$1`, [id]);
    return x && ({ numero: String(x.numero), nom: nomComplet(x), province: x.province, photo: x.portrait_fichier ? photoDe(x.numero) : null });
  }
  async function rechercher(req, res, d, url) {
    const m = await valide(req, res); if (!m) return;
    if (limite('recherche:' + m.id, 30)) return fail(res, 429, 'Trop de recherches, réessayez dans une minute.');
    const numero = clean(url.searchParams.get('numero'), 18);
    if (!/^\d{1,18}$/.test(numero)) return fail(res, 400, 'Saisissez un numéro de membre (chiffres uniquement).');
    const x = await q1(`SELECT id, numero, prenom, nom, province, grade, portrait_fichier FROM membres WHERE numero=$1 AND statut='valide'`, [numero]);
    if (!x || x.id === m.id) return fail(res, 404, 'Aucun membre validé avec ce numéro.');
    const [role, moi] = await Promise.all([roleDe(x.id, x.grade), roleDe(m.id, m.grade)]);
    const existante = await q1('SELECT id FROM conversations WHERE membre_a=LEAST($1::bigint,$2::bigint) AND membre_b=GREATEST($1::bigint,$2::bigint)', [m.id, x.id]);
    send(res, 200, { membre: { numero: String(x.numero), nom: nomComplet(x), province: x.province, role, photo: x.portrait_fichier ? photoDe(x.numero) : null },
      peut_ecrire: Boolean(existante) || peutRecevoir(role) || peutRecevoir(moi), conversation: existante ? existante.id : null });
  }
  async function photoMembre(req, res, d, url) {
    const m = await connecte(req, res); if (!m) return;
    const x = await q1(`SELECT portrait_fichier FROM membres WHERE numero=$1 AND statut='valide'`, [/^\d{1,18}$/.test(url.searchParams.get('numero') || '') ? url.searchParams.get('numero') : '0']);
    fichierPrive(res, path.join(dataDir, 'photos'), x?.portrait_fichier, 'private, max-age=300');
  }
  function fichierPrive(res, dossier, nom, cache = 'private, no-store') {
    if (!NOM_IMAGE.test(nom || '') && !/^[a-f0-9]+\.(jpg|png|webp)$/.test(nom || '')) return fail(res, 404, 'Image introuvable.');
    const flux = fs.createReadStream(path.join(dossier, nom));
    flux.once('error', () => { if (!res.headersSent) fail(res, 404, 'Image introuvable.'); else res.destroy(); });
    flux.once('open', () => {
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(nom)], 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' });
      flux.pipe(res);
    });
  }

  /* ---------------- Discussions ---------------- */
  const paire = (a, b) => [Math.min(a, b), Math.max(a, b)];
  async function conversationDe(id, membreId) {
    return q1('SELECT * FROM conversations WHERE id=$1 AND (membre_a=$2 OR membre_b=$2)', [id, membreId]);
  }
  async function conversations(req, res) {
    const m = await valide(req, res); if (!m) return;
    const rows = await q(`SELECT c.id::int, c.dernier_le,
        CASE WHEN c.membre_a=$1 THEN c.membre_b ELSE c.membre_a END AS autre,
        (SELECT json_build_object('texte',x.texte,'image',x.image_fichier IS NOT NULL,'moi',x.expediteur_id=$1,'cree_le',x.cree_le)
           FROM messages x WHERE x.conversation_id=c.id ORDER BY x.id DESC LIMIT 1) AS dernier,
        (SELECT count(*)::int FROM messages x WHERE x.conversation_id=c.id AND x.expediteur_id<>$1 AND x.lu_le IS NULL) AS non_lus
      FROM conversations c WHERE (c.membre_a=$1 OR c.membre_b=$1) AND EXISTS (SELECT 1 FROM messages x WHERE x.conversation_id=c.id)
      ORDER BY c.dernier_le DESC LIMIT 100`, [m.id]);
    const out = [];
    for (const r of rows) out.push({ id: r.id, dernier_le: r.dernier_le, dernier: r.dernier, non_lus: r.non_lus, avec: await carte(r.autre) });
    send(res, 200, { conversations: out });
  }
  async function ouvrir(req, res, d) {
    const m = await valide(req, res); if (!m) return;
    const x = await q1(`SELECT id, grade FROM membres WHERE numero=$1 AND statut='valide'`, [/^\d{1,18}$/.test(String(d.numero)) ? String(d.numero) : '0']);
    if (!x || x.id === m.id) return fail(res, 404, 'Aucun membre validé avec ce numéro.');
    const [a, b] = paire(m.id, x.id);
    let c = await q1('SELECT id::int FROM conversations WHERE membre_a=$1 AND membre_b=$2', [a, b]);
    if (!c) {
      const [roleX, roleMoi] = await Promise.all([roleDe(x.id, x.grade), roleDe(m.id, m.grade)]);
      if (!peutRecevoir(roleX) && !peutRecevoir(roleMoi))
        return fail(res, 403, 'Vous pouvez écrire aux députés et aux ambassadeurs. Les autres membres peuvent vous écrire en premier.');
      if (limite('ouvrir:' + m.id, 20, 3600000)) return fail(res, 429, 'Trop de nouvelles discussions, réessayez plus tard.');
      c = await q1(`INSERT INTO conversations(membre_a,membre_b,initiateur) VALUES($1,$2,$3)
        ON CONFLICT (membre_a,membre_b) DO UPDATE SET membre_a=EXCLUDED.membre_a RETURNING id::int`, [a, b, m.id]);
    }
    send(res, 200, { id: c.id, avec: await carte(x.id) });
  }
  async function messages(req, res, d, url) {
    const m = await valide(req, res); if (!m) return;
    const id = parseInt(url.searchParams.get('id'), 10) || 0;
    const c = await conversationDe(id, m.id);
    if (!c) return fail(res, 404, 'Discussion introuvable.');
    const avant = Math.max(0, parseInt(url.searchParams.get('avant'), 10) || 0);
    const apres = Math.max(0, parseInt(url.searchParams.get('apres'), 10) || 0);
    const rows = await q(`SELECT id::int, expediteur_id=$2 AS moi, texte, image_fichier IS NOT NULL AS image, cree_le, lu_le FROM messages
      WHERE conversation_id=$1 AND ($3=0 OR id<$3) AND id>$4 ORDER BY id DESC LIMIT 40`, [id, m.id, avant, apres]);
    await q('UPDATE messages SET lu_le=now() WHERE conversation_id=$1 AND expediteur_id<>$2 AND lu_le IS NULL', [id, m.id]);
    const autre = c.membre_a === m.id ? c.membre_b : c.membre_a;
    send(res, 200, { avec: await carte(autre), messages: rows.reverse().map(r => ({ ...r, image: r.image ? `${BASE}/messages/image?id=${r.id}` : null })), suivant: rows.length === 40 ? rows[0].id : null });
  }
  async function ecrire(req, res, d) {
    const m = await valide(req, res); if (!m) return;
    const c = await conversationDe(parseInt(d.conversation, 10) || 0, m.id);
    if (!c) return fail(res, 404, 'Discussion introuvable.');
    const texte = String(d.texte ?? '').trim();
    if (texte.length > 2000) return fail(res, 400, 'Message trop long (2 000 caractères maximum).');
    const cle = d.cle === undefined ? null : String(d.cle);
    if (cle !== null && !UUID.test(cle)) return fail(res, 400, 'Clé de message invalide.');
    let image = null;
    if (d.image) {
      image = decodeFile(d.image, IMAGE_MAX, false);
      if (image.error) return fail(res, 400, image.error);
    }
    if (!texte && !image) return fail(res, 400, 'Message vide.');
    if (limite('message:' + m.id, 30)) return fail(res, 429, 'Vous écrivez trop vite, patientez un instant.', {});
    if (cle) {
      const deja = await q1('SELECT id::int, cree_le FROM messages WHERE expediteur_id=$1 AND cle=$2', [m.id, cle]);
      if (deja) return send(res, 200, { id: deja.id, cree_le: deja.cree_le, doublon: true });
    }
    let nom = null;
    if (image) { nom = crypto.randomBytes(20).toString('hex') + '.' + image.ext; fs.writeFileSync(path.join(dossierChat, nom), image.buf, { mode: 0o600 }); }
    let msg;
    try {
      msg = await q1(`INSERT INTO messages(conversation_id,expediteur_id,texte,image_fichier,cle) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT (expediteur_id,cle) WHERE cle IS NOT NULL DO NOTHING RETURNING id::int, cree_le`, [c.id, m.id, texte, nom, cle]);
    } catch (e) { if (nom) fs.rmSync(path.join(dossierChat, nom), { force: true }); throw e; }
    if (!msg) { if (nom) fs.rmSync(path.join(dossierChat, nom), { force: true }); return fail(res, 409, 'Message déjà reçu.'); }
    await q('UPDATE conversations SET dernier_le=now() WHERE id=$1', [c.id]);
    const destinataire = c.membre_a === m.id ? c.membre_b : c.membre_a;
    /* Un seul push non lu par discussion : pas de rafale de notifications pour une conversation animée. */
    const dejaNotifie = await q1(`SELECT 1 FROM notifications WHERE membre_id=$1 AND type='message' AND NOT lue AND donnees->>'conversation'=$2`, [destinataire, String(c.id)]);
    if (!dejaNotifie) await notifier(destinataire, { type: 'message', titre: nomComplet(m), corps: texte ? texte.slice(0, 120) : 'Photo', donnees: { type: 'message', conversation: String(c.id) } });
    send(res, 201, { id: msg.id, cree_le: msg.cree_le });
  }
  async function imageMessage(req, res, d, url) {
    const m = await valide(req, res); if (!m) return;
    const x = await q1(`SELECT x.image_fichier FROM messages x JOIN conversations c ON c.id=x.conversation_id
      WHERE x.id=$1 AND (c.membre_a=$2 OR c.membre_b=$2)`, [parseInt(url.searchParams.get('id'), 10) || 0, m.id]);
    fichierPrive(res, dossierChat, x?.image_fichier, 'private, max-age=3600');
  }
  /* Purge périodique : photos de discussion de plus de 90 jours (le texte reste), appareils muets depuis 120 jours. */
  async function purger() {
    const vieux = await q(`UPDATE messages SET image_fichier=NULL WHERE image_fichier IS NOT NULL AND cree_le < now() - ($1 || ' days')::interval RETURNING id`, [CONSERVATION_JOURS]);
    const orphelins = new Set((await q('SELECT image_fichier FROM messages WHERE image_fichier IS NOT NULL')).map(r => r.image_fichier));
    let supprimes = 0;
    for (const f of fs.readdirSync(dossierChat)) {
      if (!NOM_IMAGE.test(f) || orphelins.has(f)) continue;
      if (now() - fs.statSync(path.join(dossierChat, f)).mtimeMs < 3600000) continue;   // en cours d'écriture
      fs.rmSync(path.join(dossierChat, f), { force: true }); supprimes++;
    }
    await q(`DELETE FROM appareils_push WHERE vu_le < now() - interval '120 days'`);
    await q(`DELETE FROM notifications WHERE cree_le < now() - interval '180 days' AND lue`);
    return { messages: vieux.length, fichiers: supprimes };
  }

  const routes = {
    ['GET ' + BASE + '/accueil']: accueil,
    ['GET ' + BASE + '/articles']: articles,
    ['GET ' + BASE + '/article']: article,
    ['POST ' + BASE + '/appareils']: enregistrerAppareil,
    ['POST ' + BASE + '/appareils/supprimer']: retirerAppareil,
    ['GET ' + BASE + '/notifications']: notifications,
    ['POST ' + BASE + '/notifications/lues']: notificationsLues,
    ['GET ' + BASE + '/membres/recherche']: rechercher,
    ['GET ' + BASE + '/membres/photo']: photoMembre,
    ['GET ' + BASE + '/conversations']: conversations,
    ['POST ' + BASE + '/conversations']: ouvrir,
    ['GET ' + BASE + '/conversations/messages']: messages,
    ['POST ' + BASE + '/messages']: ecrire,
    ['GET ' + BASE + '/messages/image']: imageMessage
  };
  return { routes, articlePublie, nouvelAbonne, envoyerPush, purger, notifier };
};
module.exports.BASE = BASE;
