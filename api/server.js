/* API CDD ASBL — Node 20+, PostgreSQL.
   Variables d'environnement : voir .env.example */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { AsyncLocalStorage } = require('node:async_hooks');
const createAdministration = require('./administration');
const createRelais = require('./relais');
const createRessources = require('./ressources');
const createMobile = require('./mobile');
const createWebPush = require('./webpush');
const createFiche = require('./fiche');
const createNewsletter = require('./newsletter');
const createOAuth = require('./oauth');
const { createConnexionGuard, identifiantMembre, ipClient, motDePasseValide, formatSession } = require('./connexion');
const { createSms, unSegment } = require('./sms');
const { Pool } = require('pg');

const env = process.env;
const PORT = +env.PORT || 8096;
const SITE_URL = (env.SITE_URL || 'https://cdd.cd').replace(/\/$/, '');
const SITE_ORIGIN = new URL(SITE_URL).origin;
const TRUST_PROXY = env.TRUST_PROXY === 'true';
const CONTACT_EMAIL = env.CONTACT_EMAIL || '';
const DATA_KEY = env.DATA_KEY || '';
const DATA_DIR = env.DATA_DIR || path.join(__dirname, '..', 'data');
const CASHPAY_BASE = (env.CASHPAY_BASE || 'https://api.cashpay-all.com').replace(/\/$/, '');
const CASHPAY_API_KEY = env.CASHPAY_API_KEY || '';
const CASHPAY_API_SECRET = env.CASHPAY_API_SECRET || '';
const SMS_SENDER_ID = env.SMS_SENDER_ID || '';
const SMS_NAMESPACE = crypto.createHash('sha256').update(env.SMS_IDEMPOTENCY_NAMESPACE || SITE_URL).digest('hex').slice(0,24);
const cashpayCalls = [];
async function cashpayFetch(url, options) {
  const now = Date.now();
  while (cashpayCalls.length && cashpayCalls[0] <= now - 60000) cashpayCalls.shift();
  if (cashpayCalls.length >= 60) return new Response(null, { status: 429, headers: { 'Retry-After': '60' } });
  cashpayCalls.push(now);
  return fetch(url, options);
}
const sms = createSms({ base: CASHPAY_BASE, key: CASHPAY_API_KEY, sender: SMS_SENDER_ID, fetch: cashpayFetch });
const SMS_BATCH = Math.min(25, +env.SMS_BATCH || 20);      // SMS envoyés par cycle
const EMAIL_BATCH = Math.min(25, +env.EMAIL_BATCH || 10);  // e-mails envoyés par cycle (envoi progressif, jamais d'un seul coup)
const WORKER_MS = +env.WORKER_MS || 15000;
const MIN_AGE = +env.MIN_AGE || 18;
const SESSION_DAYS = 30;
const PATRICK_NUMERO = /^\d{1,18}$/.test(env.PATRICK_NUMERO || '') ? env.PATRICK_NUMERO : null;
if (DATA_KEY.length < 16) { console.error('DATA_KEY (16 caractères minimum) est obligatoire : il protège les numéros de pièce d’identité.'); process.exit(1); }
if (!env.DATABASE_URL && !env.PGHOST && !env.PGDATABASE) { console.error('DATABASE_URL est obligatoire (ex. postgres://user:mdp@localhost:5432/defis).'); process.exit(1); }

const PROVINCES = ['Kinshasa','Kongo Central','Kwango','Kwilu','Mai-Ndombe','Équateur','Tshuapa','Mongala','Nord-Ubangi','Sud-Ubangi','Haut-Uélé','Bas-Uélé','Ituri','Tshopo','Haut-Lomami','Haut-Katanga','Lualaba','Tanganyika','Maniema','Nord-Kivu','Sud-Kivu','Kasaï','Kasaï Central','Kasaï Oriental','Lomami','Sankuru'];
const GRADES = ['membre', 'depute', 'gouverneur', 'coordinateur', 'candidat'];
const SERMENT_ADHESION = 'Je m’engage à respecter les statuts et la charte du CDD ASBL, à agir pacifiquement, à respecter les personnes et à servir l’intérêt général.';
const SERMENT_MANDAT = 'Je m’engage à servir la population avec intégrité, à respecter les lois et les statuts du mouvement et à rendre compte de mes responsabilités.';
const SERMENT_VERSION = 'adhesion-v2';
const CATEGORIES = ['actualite', 'politique', 'visite', 'evenement', 'annonce', 'communique', 'magazine'];
const PIECES = ['carte_electeur', 'passeport', 'permis', 'carte_identite'];
const SOURCES = ['abonnes', 'province', 'tous', 'contacts'];
const RESEAUX = ['facebook', 'instagram', 'x', 'tiktok', 'youtube', 'whatsapp', 'linkedin', 'telegram', 'site'];
const DEFIS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'private', 'defis.json'), 'utf8'));

const pool = new Pool({ connectionString: env.DATABASE_URL, max: 10 });
const adminTransaction = new AsyncLocalStorage();
const q = async (text, params = []) => (await (adminTransaction.getStore()?.client ?? pool).query(text, params)).rows;
const q1 = async (text, params = []) => (await q(text, params))[0] || null;
for (const d of ['pieces', 'photos']) fs.mkdirSync(path.join(DATA_DIR, d), { recursive: true, mode: 0o700 });

/* ---------------- Utilitaires ---------------- */
const clean = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const K_ENC = crypto.createHash('sha256').update('enc:' + DATA_KEY).digest();
const K_MAC = crypto.createHash('sha256').update('mac:' + DATA_KEY).digest();
const hmac = s => crypto.createHmac('sha256', K_MAC).update(s).digest('hex');
function encrypt(txt) { const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', K_ENC, iv); const ct = Buffer.concat([c.update(txt, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64'); }
function decrypt(b64) { const b = Buffer.from(b64, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', K_ENC, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); }
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const scrypt = (pw, salt) => new Promise((ok, ko) => crypto.scrypt(pw, salt, 64, (e, k) => e ? ko(e) : ok(k)));
async function hashPw(pw) { const s = crypto.randomBytes(16); return s.toString('hex') + ':' + (await scrypt(pw, s)).toString('hex'); }
async function checkPw(pw, stored) { const [s, h] = stored.split(':'); return same((await scrypt(pw, Buffer.from(s, 'hex'))).toString('hex'), h); }
const connexion = createConnexionGuard({ query:(text,params)=>pool.query(text,params),hmac,checkPw });
const okUrl = u => !u || /^https:\/\/[^\s<>"']+$/.test(u);
const okImage = u => !u || okUrl(u) || /^public\/images\/[\w\-./]+$/.test(u);

function normPhone(p) {
  let d = String(p || '').replace(/[^\d]/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0') && d.length === 10) d = '243' + d.slice(1); // numéro congolais local
  else if (d.length === 9) d = '243' + d;
  return /^\d{9,15}$/.test(d) ? d : '';
}
const normPiece = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const ageOf = iso => { const b = new Date(iso), n = new Date(); let a = n.getFullYear() - b.getFullYear(); if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--; return a; };

function sniff(buf) {
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { ext: 'jpg', mime: 'image/jpeg' };
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: 'png', mime: 'image/png' };
  if (buf.length > 12 && buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  if (buf.length > 5 && buf.subarray(0, 5).toString() === '%PDF-') return { ext: 'pdf', mime: 'application/pdf' };
  return null;
}
function decodeFile(dataUrl, maxBytes, allowPdf) {
  const m = /^data:[\w/+.-]+;base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
  if (!m) return { error: 'Fichier invalide.' };
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length > maxBytes) return { error: `Fichier trop lourd (${Math.round(maxBytes / 1048576)} Mo maximum).` };
  const t = sniff(buf);
  if (!t || (!allowPdf && t.ext === 'pdf')) return { error: allowPdf ? 'Format accepté : JPG, PNG, WEBP ou PDF.' : 'Format accepté : JPG, PNG ou WEBP.' };
  return { buf, ...t };
}

const hits = new Map();
let minute = -1;
function limited(key,max) {
  const now = Math.floor(Date.now()/60000);
  if (now !== minute) { minute=now; hits.clear(); }
  const count=hits.get(key);
  if (count===undefined && hits.size>=8000) return true;
  if (count>=max) return true;
  hits.set(key,(count ?? 0)+1);
  return false;
}

function send(res, code, obj, extra = {}) {
  const transaction = adminTransaction.getStore();
  if (transaction?.response === res) { transaction.reply = [code, obj, extra]; return; }
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra }); res.end(JSON.stringify(obj)); }
function readBody(req, limit) {
  return new Promise((ok, ko) => {
    let bytes=0;
    const chunks=[];
    req.on('data', chunk => {
      if (bytes>limit) return;
      const data=Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes+=data.length;
      if (bytes>limit) {
        chunks.length=0;
        ko(Object.assign(new Error('Requête trop volumineuse.'),{status:413}));
      } else chunks.push(data);
    });
    req.on('end',()=>{ if (bytes<=limit) ok(Buffer.concat(chunks).toString('utf8')); });
    req.on('error',ko);
  });
}
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(c => c[0]));
const cookieHdr = (req, token, maxAge) => ({ 'Set-Cookie': `defis_sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${SITE_ORIGIN.startsWith('https:') ? '; Secure' : ''}` });
async function startSession(req, res, membreId, code, payload, headers = {}) {
  const token = crypto.randomBytes(32).toString('hex');
  if (req.mobile) {
    await q("INSERT INTO sessions(token,membre_id,expire,mobile) VALUES($1,$2,now()+interval '30 days',true)", [sha(token),membreId]);
    return send(res, code, { ...payload, token, token_type:'Bearer', expires_in:SESSION_DAYS * 86400 });
  }
  const previous = cookies(req).defis_sid;
  await q(`WITH revoquee AS (DELETE FROM sessions WHERE token=$3)
    INSERT INTO sessions(token,membre_id,expire) VALUES($1,$2,now()+interval '30 days')`,
    [sha(token), membreId, formatSession.test(previous ?? '') ? sha(previous) : null]);
  send(res, code, payload, { ...headers, ...cookieHdr(req, token, SESSION_DAYS * 86400) });
}
async function user(req) {
  const t = req.mobile ? mobileToken(req) : cookies(req).defis_sid;
  if (!formatSession.test(t ?? '')) return null;
  return q1(`SELECT m.* FROM sessions s JOIN membres m ON m.id=s.membre_id WHERE s.token=$1 AND s.mobile=$2 AND s.expire>now() AND m.statut NOT IN ('suspendu','bloque','supprime')`, [sha(t), Boolean(req.mobile)]);
}
const mobileToken = req => /^Bearer ([a-f0-9]{64})$/i.exec(req.headers.authorization || '')?.[1];
const isDepute = m => m && m.statut === 'valide' && m.grade !== 'membre';
const fail = (res, code, error, extra = {}) => send(res, code, { error, ...extra });
const oauth = createOAuth({ env, origin:SITE_ORIGIN, q, q1, sha, cookies, send, fail, user, startSession });
const administration = createAdministration({ q, q1, send, fail, clean, sha, connexion, cookies, provinces: PROVINCES, siteUrl: SITE_URL });
const relais = createRelais({ q, q1, user, send, fail, clean, provinces: PROVINCES });
const ressources = createRessources({ access: relais.access, send, fail });
const webpush = createWebPush({ q, q1, user, send, fail, clean, limited, siteUrl: SITE_URL });
const mobile = createMobile({ q, q1, user, send, fail, clean, decodeFile, dataDir: DATA_DIR, siteUrl: SITE_URL });
function photoPrivee(res, name) {
  if (!name || !/^[a-f0-9]+\.(jpg|png|webp)$/.test(name)) return fail(res,404,'Photo introuvable.');
  const file = path.join(DATA_DIR,'photos',name);
  const ext = path.extname(file);
  const stream = fs.createReadStream(file);
  stream.once('error', () => {
    if (!res.headersSent) fail(res,404,'Photo introuvable.');
    else res.destroy();
  });
  stream.once('open', () => {
    res.writeHead(200, {'Content-Type':{'.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp'}[ext],
      'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});
    stream.pipe(res);
  });
}
const editorialRoutes = new Set(['GET /api/admin/articles', 'POST /api/admin/article', 'POST /api/admin/article/supprimer']);
const adminSessionRoutes = new Set(['GET /api/admin/session', 'POST /api/admin/deconnexion']);
const adminActions = {
  'membre': 'Adhésion', 'compte': 'État du compte', 'grade': 'Grade', 'candidature': 'Candidature',
  'relais/nommer': 'Nomination d’un responsable', 'relais/delegation': 'Délégation de promotion',
  'portefeuille/ajuster': 'Ajustement de portefeuille', 'communications/sms/lancer': 'Campagne SMS provinciale', 'article': 'Enregistrement d’article',
  'article/supprimer': 'Suppression d’article', 'suggestion': 'Traitement de suggestion'
};

async function transactionWrite(handler, req, res, data, url, ip, raw) {
  const client = await pool.connect();
  const context = { client, response: res };
  try {
    await client.query('BEGIN');
    await adminTransaction.run(context, async () => {
      await handler(req, res, data, url, ip, raw);
      const action = adminActions[url.pathname.slice('/api/admin/'.length)];
      if (context.reply?.[0] < 400 && action && req.admin) {
        const target = clean(data.numero ?? data.id ?? context.reply[1].id ?? '', 32);
        const detail = clean(data.action ?? data.statut ?? data.grade ?? context.reply[1].action ?? '', 32);
        await q('INSERT INTO journal_admin(compte_id,acteur,action,cible) VALUES ($1,$2,$3,$4)', [
          req.admin.id, req.admin.nom, detail ? `${action} · ${detail}` : action, target
        ]);
      }
    });
    if (!context.reply) throw new Error('Réponse administrative manquante');
    await client.query(context.reply[0] < 400 ? 'COMMIT' : 'ROLLBACK');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally { client.release(); }
  send(res, ...context.reply);
}


/* ---------------- Requêtes partagées ---------------- */
const FOLLOWERS = `(SELECT count(*)::int FROM abonnements a JOIN membres s ON s.id=a.membre_id WHERE a.depute_id=m.id AND s.statut='valide')`;
const PUBLIC_DEPUTE = `m.numero::text AS numero, m.prenom, m.nom, m.postnom, m.grade, m.code_parrainage AS code, d.province, d.type_mandat, d.secteur, d.profession, d.bio, d.slogan, d.couleur, d.couverture, d.reseaux,
  CASE WHEN COALESCE(d.photo_fichier,m.portrait_fichier) IS NOT NULL THEN '/api/photo?n=' || m.numero ELSE '' END AS photo, ${FOLLOWERS} AS abonnes,
  EXISTS (SELECT 1 FROM candidatures c WHERE c.membre_id=m.id AND c.fonction=m.grade AND c.statut='retenue' AND c.verifie AND c.revoque_le IS NULL) AS certifie`;
const deputeRow = r => r && { ...r, numero: +r.numero };
async function stats(province) {
  const rows = await q(`SELECT province, count(*)::int membres, (count(*) FILTER (WHERE grade<>'membre'))::int deputes FROM membres WHERE statut='valide' GROUP BY province`);
  const by = Object.fromEntries(rows.map(r => [r.province, r]));
  const provinces = PROVINCES.map(p => ({ province: p, membres: by[p]?.membres || 0, deputes: by[p]?.deputes || 0 }));
  const total = rows.reduce((a, r) => ({ membres: a.membres + r.membres, deputes: a.deputes + r.deputes }), { membres: 0, deputes: 0 });
  return province ? provinces.find(p => p.province === province) : { ...total, provinces };
}
const moiOut = m => ({ nationalite: m.nationalite, numero: +m.numero, prenom: m.prenom, nom: m.nom, postnom: m.postnom, email: m.email, telephone: m.telephone, type: m.type, province: m.province, region: m.region, statut: m.statut, grade: m.grade,
  age: ageOf(m.date_naissance), accepte_messages: m.accepte_messages, code: m.code_parrainage, cree_le: m.cree_le, valide_le: m.valide_le });

/* ---------------- Audiences de campagne ---------------- */
function audience(canal, sources, deputeId, limite) {
  const parts = [];
  const key = canal === 'sms' ? 'telephone' : 'lower(email)';
  const has = canal === 'sms' ? `telephone <> ''` : `email <> ''`;
  const S = {
    abonnes: `SELECT m.nom || ' ' || m.prenom AS nom, m.telephone, m.email FROM abonnements a JOIN membres m ON m.id=a.membre_id WHERE a.depute_id=$1 AND m.statut='valide' AND m.accepte_messages AND m.id<>$1`,
    province: `SELECT m.nom || ' ' || m.prenom, m.telephone, m.email FROM membres m WHERE m.statut='valide' AND m.accepte_messages AND m.id<>$1 AND m.province=(SELECT province FROM deputes WHERE membre_id=$1)`,
    tous: `SELECT m.nom || ' ' || m.prenom, m.telephone, m.email FROM membres m WHERE m.statut='valide' AND m.accepte_messages AND m.id<>$1`,
    contacts: `SELECT c.nom, COALESCE(c.telephone,''), COALESCE(c.email,'') FROM contacts c WHERE c.depute_id=$1 AND NOT c.desabonne
      AND NOT EXISTS (SELECT 1 FROM membres x WHERE NOT x.accepte_messages AND (x.telephone=c.telephone OR lower(x.email)=lower(c.email)))`
  };
  const chosen = sources.filter(s => SOURCES.includes(s));
  for (const s of chosen) parts.push(S[s]);
  if (!parts.length) return null;
  const union = parts.map(p => `(${p})`).join(' UNION ALL ');
  const base = `SELECT DISTINCT ON (${key}) nom, telephone, email FROM (SELECT nom, telephone, email FROM (${union}) u(nom, telephone, email) WHERE ${has}) w ORDER BY ${key}`;
  return { sql: limite ? `SELECT * FROM (${base}) z LIMIT ${Math.max(0, +limite | 0)}` : base, params: [deputeId] };
}
async function devis(canal, sources, deputeId, limite) {
  const w = await q1('SELECT credits_sms, credits_email, solde_usd::float8 AS solde FROM portefeuilles WHERE membre_id=$1', [deputeId]) || { credits_sms: 0, credits_email: 0, solde: 0 };
  const credits = canal === 'sms' ? w.credits_sms : w.credits_email;
  const par_source = {};
  for (const s of SOURCES.filter(x => sources.includes(x))) {
    const a = audience(canal, [s], deputeId);
    par_source[s] = (await q1(`SELECT count(*)::int n FROM (${a.sql}) t`, a.params)).n;
  }
  const a = audience(canal, sources, deputeId, limite);
  const disponibles = a ? (await q1(`SELECT count(*)::int n FROM (${a.sql}) t`, a.params)).n : 0;
  const prix = +(await q1(`SELECT valeur FROM parametres WHERE cle=$1`, ['prix_' + canal + '_usd'])).valeur;
  return { canal, par_source, disponibles, credits, envoyables: Math.min(credits, disponibles), manque: Math.max(0, disponibles - credits), cout_manque_usd: +(Math.max(0, disponibles - credits) * prix).toFixed(2), solde_usd: w.solde };
}

/* ---------------- Fournisseurs d'envoi ---------------- */
const smsConfigured = () => !!CASHPAY_API_KEY;
const emailConfigured = () => !!(env.SMTP_HOST && env.MAIL_FROM && env.SMTP_USER && env.SMTP_PASS);
const campaignSms = (message, signature) => `${message}\n- ${signature}`;
let mailer = null;
async function sendMail(to, subject, text, { transactionnel = false, messageId, unsubscribeLink } = {}) {
  if (!mailer) {
    const nm = require('nodemailer');
    const port = +env.SMTP_PORT || 587;
    const secure = env.SMTP_SECURE === 'true' || (env.SMTP_SECURE == null && port === 465);
    mailer = nm.createTransport({ host: env.SMTP_HOST, port, secure, requireTLS: !secure,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 });
  }
  const tok = hmac('unsub:' + to.toLowerCase()), link = unsubscribeLink || `${SITE_URL}/api/desabonner?e=${encodeURIComponent(to)}&t=${tok}`;
  const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;border:1px solid #dde2f2;border-radius:14px;overflow:hidden">
<div style="background:#0b1a52;color:#fff;padding:18px 22px;font-weight:800;font-size:18px">CDD ASBL — pour un Congo futur et prospère</div>
<div style="height:5px;background:linear-gradient(90deg,#1f3a9c 33%,#f7d618 33% 66%,#ce1126 66%)"></div>
<div style="padding:24px 22px;color:#1c2547;font-size:16px;line-height:1.6">${esc(text).replace(/\n/g, '<br>')}</div>
${transactionnel ? '' : `<div style="padding:14px 22px;background:#f4f6fc;color:#4f5b86;font-size:12px">${unsubscribeLink ? 'Vous recevez la newsletter du CDD ASBL.' : 'Vous recevez ce message car vous êtes membre ou contact du CDD ASBL.'} <a href="${esc(link)}" style="color:#1f3a9c">Se désabonner</a></div>`}</div>`;
  const info = await mailer.sendMail({ from: env.MAIL_FROM, to, subject, messageId, html,
    text: transactionnel ? text : text + `\n\nSe désabonner : ${link}`,
    ...(transactionnel ? {} : { headers: { 'List-Unsubscribe': `<${link}>` } }) });
  return info.messageId;
}
async function cashpayCheckout(p) {
  const r = await cashpayFetch(`${CASHPAY_BASE}/api/v1/b2b/payments/checkout`, { method: 'POST', signal: AbortSignal.timeout(20000),
    headers: { Authorization: `Bearer ${CASHPAY_API_KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(p) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.success || !j.redirectUrl) throw new Error(j.error || 'Paiement indisponible (' + r.status + ')');
  return j;
}

const newsletter = createNewsletter({ q,q1,user,send,fail,clean,sha,hmac,same,limited,emailConfigured,sendMail,siteUrl:SITE_URL });
const fiches = createFiche({ q1,user,send,fail,hmac,same,limited,siteUrl:SITE_URL,contact:CONTACT_EMAIL });

/* ---------------- Worker d'envoi progressif ---------------- */
async function sendWelcome(channel) {
  const item = await q1(`WITH prochain AS (
    SELECT n.id FROM notifications_adhesion n JOIN membres m ON m.id=n.membre_id
    WHERE n.canal=$1 AND n.statut IN ('attente','envoi') AND n.nouvel_essai<=now()
      AND m.statut IN ('en_attente','valide')
    ORDER BY n.nouvel_essai,n.id LIMIT 1 FOR UPDATE OF n SKIP LOCKED
  )
  UPDATE notifications_adhesion n SET statut='envoi', nouvel_essai=now()+interval '5 minutes'
  FROM prochain p,membres m WHERE n.id=p.id AND m.id=n.membre_id
  RETURNING n.*, m.numero::text, m.prenom,m.nom,m.telephone,m.email`, [channel]);
  if (!item) return;
  const nom = `${item.prenom} ${item.nom}`;
  const nomination = item.nomination_id ? await q1('SELECT titre,province,territoire,commune,code,fin_le FROM nominations_relais WHERE id=$1', [item.nomination_id]) : null;
  if (nomination?.fin_le && !item.requete) {
    await q("UPDATE notifications_adhesion SET statut='echec', traite_le=now(), erreur='Nomination clôturée avant envoi' WHERE id=$1",[item.id]);
    return;
  }
  const sujet = nomination ? 'Votre nomination au CDD ASBL' : 'Bienvenue au CDD ASBL';
  const lieu = nomination && [nomination.commune,nomination.territoire,nomination.province].filter(Boolean).join(', ');
  const message = nomination
    ? `Bonjour ${nom}, vous êtes nommé au poste suivant : ${nomination.titre}${lieu ? ' · ' + lieu : ''}.${nomination.code ? ' Votre ID d’affiliation : ' + nomination.code + '.' : ''} — CDD ASBL`
    : `Bonjour ${nom}, votre demande d’adhésion au CDD ASBL a été reçue. Votre numéro de membre est ${item.numero}.`;
  const key = `cdd-${SMS_NAMESPACE}-welcome-${item.id}`;
  try {
    let operation;
    if (channel === 'sms') {
      const requete = item.requete || { key, body: sms.payload(item.telephone, message) };
      if (!item.requete) await q('UPDATE notifications_adhesion SET requete=$1 WHERE id=$2', [requete,item.id]);
      operation = await sms.send(requete.body,requete.key);
    } else {
      operation = await sendMail(item.email, sujet, message,
        { transactionnel: true, messageId: `<${key}@${new URL(SITE_URL).hostname}>` });
    }
    await q("UPDATE notifications_adhesion SET statut='acceptee', operation=$1, traite_le=now(), erreur=NULL WHERE id=$2", [operation,item.id]);
  } catch (error) {
    if (channel === 'sms' && error.retryable) {
      await q("UPDATE notifications_adhesion SET nouvel_essai=now()+$1*interval '1 second', erreur=$2 WHERE id=$3",
        [error.seconds,error.message,item.id]);
    } else if (channel === 'email' && (!error.responseCode || error.responseCode < 500 || error.responseCode === 535)) {
      await q("UPDATE notifications_adhesion SET erreur='Échec SMTP temporaire' WHERE id=$1", [item.id]);
    } else {
      await q("UPDATE notifications_adhesion SET statut='echec', traite_le=now(), erreur=$1 WHERE id=$2",
        [channel === 'email' ? 'Rejet SMTP définitif' : error.message,item.id]);
    }
  }
}

let busy = false;
async function worker() {
  if (busy) return; busy = true;
  try {
    for (const [canal, batch, ok] of [['sms', SMS_BATCH, smsConfigured()], ['email', EMAIL_BATCH, emailConfigured()]]) {
      if (!ok) continue;
      await sendWelcome(canal);
      if (canal==='email') await newsletter.worker();
      const rows = await q(`UPDATE campagne_envois SET statut='envoi', nouvel_essai=now()+interval '20 minutes' WHERE id IN (
        SELECT e.id FROM campagne_envois e JOIN campagnes c ON c.id=e.campagne_id JOIN membres m ON m.id=c.depute_id
        WHERE c.canal=$1 AND e.nouvel_essai<=now() AND (
          (c.statut='en_cours' AND (e.statut='attente' OR (e.statut='envoi' AND e.sms_requete IS NULL)) AND m.statut='valide' AND (m.grade<>'membre' OR c.ciblage_sms IS NOT NULL))
          OR ($1='sms' AND e.statut='envoi' AND e.sms_requete IS NOT NULL)
        )
        ORDER BY e.nouvel_essai,e.id LIMIT $2 FOR UPDATE OF e SKIP LOCKED)
        RETURNING id, campagne_id, nom, telephone, email,sms_requete`, [canal, batch]);
      for (const e of rows) {
        const c = await q1(`SELECT c.*, m.prenom, m.nom AS mnom, m.statut AS compte, m.grade FROM campagnes c
          JOIN membres m ON m.id=c.depute_id WHERE c.id=$1`, [e.campagne_id]);
        if (!c) continue;
        if (!e.sms_requete && (c.statut!=='en_cours' || c.compte!=='valide' || (c.grade==='membre' && !c.ciblage_sms))) {
          if (c.statut==='annulee') await q('SELECT fn_rembourser_envoi($1,$2)', [e.id, 'Campagne annulée avant envoi']);
          else await q("UPDATE campagne_envois SET statut='attente' WHERE id=$1 AND statut='envoi'", [e.id]);
          continue;
        }
        if (c.ciblage_sms && !e.sms_requete && !await q1(
          "SELECT id FROM membres WHERE telephone=$1 AND statut='valide' AND accepte_messages",[e.telephone])) {
          await q('SELECT fn_rembourser_envoi($1,$2)',[e.id,'Destinataire devenu indisponible']);
          continue;
        }
        const sig = c.signature === 'depute' ? `${c.prenom} ${c.mnom}, CDD ASBL` : 'CDD ASBL';
        let operation = null;
        try {
          if (canal === 'sms') {
            const requete = e.sms_requete || { key: `cdd-${SMS_NAMESPACE}-campaign-${e.id}`,
              body: sms.payload(e.telephone, c.ciblage_sms ? texteCommunication(c.message,e.nom) : campaignSms(c.message,sig)) };
            if (!e.sms_requete) await q('UPDATE campagne_envois SET sms_requete=$1 WHERE id=$2', [requete,e.id]);
            operation = await sms.send(requete.body,requete.key);
          } else await sendMail(e.email, c.sujet || 'Message du CDD ASBL', `${c.message}\n\n— ${sig}`);
        } catch (err) {
          if (canal === 'sms' && err.retryable) await q("UPDATE campagne_envois SET nouvel_essai=now()+$1*interval '1 second', erreur=$2 WHERE id=$3",
            [err.seconds,err.message,e.id]);
          else await q('SELECT fn_rembourser_envoi($1,$2)', [e.id,canal === 'sms' ? err.message : 'Échec SMTP']);
          continue;
        }
        await q(`WITH accepte AS (
          UPDATE campagne_envois SET statut='envoye', envoye_le=now(), sms_operation=$1, erreur=NULL
          WHERE id=$2 AND statut='envoi' RETURNING campagne_id
        ) UPDATE campagnes c SET envoyes=c.envoyes+1 FROM accepte a WHERE a.campagne_id=c.id`, [operation,e.id]);
      }
    }
    await q(`UPDATE campagnes SET statut='terminee', fini_le=now() WHERE statut='en_cours' AND NOT EXISTS (SELECT 1 FROM campagne_envois e WHERE e.campagne_id=campagnes.id AND e.statut IN ('attente','envoi')) RETURNING id`);
  } catch (e) { console.error('worker:', e.message); } finally { busy = false; }
}

/* ---------------- Routes ---------------- */
const duplicateMsg = { membres_email_uniq: 'Cette adresse e-mail est déjà utilisée par un autre membre.', membres_telephone_uniq: 'Ce numéro de téléphone est déjà utilisé par un autre membre.', membres_piece_uniq: 'Ce numéro de pièce d’identité est déjà enregistré : une personne ne peut adhérer qu’une seule fois.' };

async function photoRelais(req,res,d,url) {
    const numero = url.searchParams.get('numero') || '';
    if (!/^\d{1,18}$/.test(numero)) return fail(res,400,'Numéro invalide.');
    if (!await relais.lectureProfil(req,numero)) return fail(res,403,'Profil hors de votre périmètre.');
    const m = await q1(`SELECT COALESCE(d.photo_fichier,m.portrait_fichier) AS photo
      FROM membres m LEFT JOIN deputes d ON d.membre_id=m.id WHERE m.numero=$1 AND m.statut<>'supprime'`,[numero]);
    photoPrivee(res,m?.photo);
}

const routes = {
  ...administration.routes,
  ...relais.routes,
  ...ressources.routes,
  ...fiches,
  ...newsletter.routes,
  'GET /api/relais/national': async (req,res) => {
    const actor = await relais.access(req);
    if (!['president_national','vice_national'].includes(actor?.fonction)) return fail(res,403,'Vue réservée à la présidence nationale.');
    await administration.dashboard(req,res,{journalVisible:false});
  },
  'GET /api/admin/relais/photo': photoRelais,
  'GET /api/relais/photo': photoRelais,
  'POST /api/moi/nationalite': async (req,res,d) => {
    const m = await user(req);
    if (!m) return fail(res,401,'Connexion requise.');
    const nationalite = clean(d.nationalite,80);
    if (!nationalite) return fail(res,400,'Renseignez votre nationalité.');
    await q("UPDATE membres SET nationalite=$1 WHERE id=$2 AND statut NOT IN ('suspendu','bloque','supprime')",[nationalite,m.id]);
    send(res,200,{nationalite});
  },
  'GET /api/moi/portrait': async (req,res) => {
    const m = await user(req);
    if (!m) return fail(res,401,'Connexion requise.');
    photoPrivee(res,m.portrait_fichier);
  },
  'POST /api/moi/portrait': async (req,res,d) => {
    const m = await user(req);
    if (!m) return fail(res,401,'Connexion requise.');
    const photo = decodeFile(d.photo,2*1048576,false);
    if (photo.error) return fail(res,400,photo.error);
    const nom = crypto.randomBytes(20).toString('hex') + '.' + photo.ext;
    const fichier = path.join(DATA_DIR,'photos',nom);
    fs.writeFileSync(fichier,photo.buf,{mode:0o600});
    try {
      await transactionWrite(async () => {
        const old = await q1('SELECT portrait_fichier FROM membres WHERE id=$1 FOR UPDATE',[m.id]);
        await q('UPDATE membres SET portrait_fichier=$1 WHERE id=$2',[nom,m.id]);
        send(res,200,{photo:'/api/moi/portrait'});
        m.anciennePhoto = old?.portrait_fichier;
      },req,res,d,new URL('/api/moi/portrait','http://localhost'));
    } catch (error) { fs.rmSync(fichier,{force:true}); throw error; }
    if (/^[a-f0-9]+\.(jpg|png|webp)$/.test(m.anciennePhoto ?? ''))
      fs.promises.rm(path.join(DATA_DIR,'photos',m.anciennePhoto),{force:true}).catch(() => {});
  },
  'GET /api/adhesion/branche': async (req,res,d,url) => {
    const a = await relais.branch(url.searchParams.get('amb'), url.searchParams.get('r') || '');
    if (!a) return fail(res,404,'ID d’ambassadeur ou lien de parrainage invalide.');
    send(res,200,{titre:a.titre,province:a.province,territoire:a.territoire,commune:a.commune});
  },
  /* ---------- Public ---------- */
  'GET /api/stats': async (req, res) => send(res, 200, await stats()),
  'GET /api/parametres': async (req, res) => { const r = await q('SELECT cle, valeur FROM parametres'); send(res, 200, Object.fromEntries(r.map(x => [x.cle, +x.valeur]))); },
  'GET /api/chemin': async (req, res) => send(res, 200, DEFIS.chemin),
  'GET /api/deputes': async (req, res, d, url) => {
    const p = url.searchParams.get('province');
    const rows = await q(`SELECT ${PUBLIC_DEPUTE} FROM membres m JOIN deputes d ON d.membre_id=m.id WHERE m.statut='valide' AND m.grade<>'membre' ${p ? 'AND d.province=$1' : ''}
      ORDER BY CASE m.grade WHEN 'candidat' THEN 0 WHEN 'coordinateur' THEN 1 ELSE 2 END, d.province, m.nom`, p ? [p] : []);
    send(res, 200, rows.map(deputeRow));
  },
  'GET /api/depute': async (req, res, d, url) => {
    const r = await q1(`SELECT ${PUBLIC_DEPUTE}, m.id AS _id FROM membres m JOIN deputes d ON d.membre_id=m.id WHERE m.statut='valide' AND m.grade<>'membre' AND m.code_parrainage=$1`, [clean(url.searchParams.get('c'), 20)]);
    if (!r) return fail(res, 404, 'Profil introuvable.');
    const me = await user(req); const suivi = me ? !!(await q1('SELECT 1 FROM abonnements WHERE membre_id=$1 AND depute_id=$2', [me.id, r._id])) : false;
    delete r._id; send(res, 200, { ...deputeRow(r), suivi, connecte: !!me });
  },
  'GET /api/photo': async (req, res, d, url) => {
    const r = await q1(`SELECT COALESCE(d.photo_fichier,m.portrait_fichier) AS photo_fichier FROM deputes d JOIN membres m ON m.id=d.membre_id WHERE m.numero=$1 AND m.statut='valide' AND m.grade<>'membre' AND COALESCE(d.photo_fichier,m.portrait_fichier) IS NOT NULL`, [+url.searchParams.get('n') || 0]);
    if (!r || !/^[\w.-]+$/.test(r.photo_fichier)) { res.writeHead(404); return res.end(); }
    const f = path.join(DATA_DIR, 'photos', r.photo_fichier), ext = path.extname(f).slice(1);
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[ext] || 'application/octet-stream', 'Cache-Control': 'public, max-age=300', 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(f).pipe(res);
  },
  'GET /api/articles': async (req, res, d, url) => {
    const c = url.searchParams.get('cat'), lim = Math.min(+url.searchParams.get('limit') || 30, 100), ok = CATEGORIES.includes(c);
    send(res, 200, await q(`SELECT id::int, titre, categorie, resume, image, publie_le FROM articles WHERE publie ${ok ? 'AND categorie=$2' : ''} ORDER BY publie_le DESC LIMIT $1`, ok ? [lim, c] : [lim]));
  },
  'GET /api/article': async (req, res, d, url) => {
    const a = await q1('SELECT id::int, titre, categorie, resume, contenu, image, auteur, publie_le FROM articles WHERE id=$1 AND publie', [+url.searchParams.get('id') || 0]);
    a ? send(res, 200, a) : fail(res, 404, 'Article introuvable');
  },
  'GET /api/desabonner': async (req, res, d, url) => {
    const e = clean(url.searchParams.get('e'), 160).toLowerCase(), t = clean(url.searchParams.get('t'), 100);
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    if (!e || !same(t, hmac('unsub:' + e))) return res.end('<p style="font-family:sans-serif;padding:30px">Lien invalide.</p>');
    await q('UPDATE membres SET accepte_messages=FALSE WHERE lower(email)=$1 RETURNING id', [e]);
    await q('UPDATE contacts SET desabonne=TRUE WHERE lower(email)=$1 RETURNING id', [e]);
    res.end('<p style="font-family:sans-serif;padding:30px;font-size:18px">Vous êtes désabonné : vous ne recevrez plus de messages du CDD ASBL.</p>');
  },

  /* ---------- Adhésion & compte ---------- */
  'GET /api/social/options': oauth.options,
  'POST /api/social/demarrer': oauth.start,
  'GET /api/social/retour/google': (req,res,d,url)=>oauth.retour(req,res,url.searchParams,'google'),
  'GET /api/social/retour/facebook': (req,res,d,url)=>oauth.retour(req,res,url.searchParams,'facebook'),
  'GET /api/adhesion/options': async (req, res) => {
    const president = PATRICK_NUMERO && await q1(`SELECT concat_ws(' ',m.prenom,m.nom) AS nom, m.code_parrainage AS code
      FROM membres m JOIN deputes p ON p.membre_id=m.id WHERE m.numero=$1 AND m.grade='candidat' AND m.statut='valide'`, [PATRICK_NUMERO]);
    send(res, 200, { president: president || null, motifs: await q('SELECT code,libelle FROM motifs_adhesion ORDER BY ordre'),
      serment: SERMENT_ADHESION, version: SERMENT_VERSION });
  },
  'GET /api/candidature/engagement': (req, res) => send(res, 200, { serment: SERMENT_MANDAT }),
  'POST /api/adhesion': async (req, res, d, url, ip) => {
    if (limited('adh:' + ip, 10)) return fail(res, 429, 'Trop de tentatives, réessayez dans une minute.');
    const m = { prenom: clean(d.prenom, 80), nom: clean(d.nom, 80), postnom: clean(d.postnom, 80), email: clean(d.email, 160).toLowerCase(), telephone: normPhone(d.telephone),
      pays: clean(d.pays, 80) || 'RD Congo', province: PROVINCES.includes(d.province) ? d.province : '', region: clean(d.region, 120), ville: clean(d.ville, 80),
      type: 'membre', message: clean(d.message, 1500), piece_type: d.piece_type, piece: normPiece(d.piece_numero) };
    const dn = /^\d{4}-\d{2}-\d{2}$/.test(d.date_naissance || '') ? d.date_naissance : '';
    if (!m.prenom || !m.nom) return fail(res, 400, 'Prénom et nom sont obligatoires.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m.email)) return fail(res, 400, 'Adresse e-mail invalide.');
    if (!m.telephone) return fail(res, 400, 'Numéro de téléphone invalide (avec indicatif, ex. +243…).');
    if (!dn || isNaN(new Date(dn))) return fail(res, 400, 'Date de naissance invalide.');
    const age = ageOf(dn); if (age < MIN_AGE) return fail(res, 400, `L’adhésion est réservée aux personnes de ${MIN_AGE} ans et plus.`); if (age > 120) return fail(res, 400, 'Date de naissance invalide.');
    const nationalite = clean(d.nationalite,80);
    if (!nationalite) return fail(res,400,'Renseignez votre nationalité.');
    if (!m.province || !m.region) return fail(res, 400, 'Province et région sont obligatoires.');
    if (!PIECES.includes(m.piece_type)) return fail(res, 400, 'Type de pièce d’identité invalide.');
    if (m.piece.length < 4 || m.piece.length > 30) return fail(res, 400, 'Numéro de pièce d’identité invalide.');
    if (!motDePasseValide(d.mot_de_passe) || [...d.mot_de_passe].length < 7)
      return fail(res,400,'Le mot de passe doit contenir entre 7 et 128 caractères.');
    if (!d.charte || !d.rgpd) return fail(res, 400, 'Vous devez accepter la charte et le traitement de vos données.');
    if (d.serment !== true || d.serment_version !== SERMENT_VERSION || d.suivi_president !== true)
      return fail(res, 400, 'Acceptez le serment et l’abonnement au profil présidentiel.');
    if (!Array.isArray(d.motifs) || !d.motifs.length || d.motifs.length > 6 ||
        d.motifs.some(code => typeof code !== 'string') || new Set(d.motifs).size !== d.motifs.length)
      return fail(res, 400, 'Choisissez au moins un motif d’adhésion.');
    const motifs = await q('SELECT code FROM motifs_adhesion WHERE code=ANY($1::text[])', [d.motifs]);
    if (motifs.length !== d.motifs.length) return fail(res, 400, 'Motif d’adhésion invalide.');
    if (!clean(d.ambassadeur,32)) return fail(res,400,'L’ID d’un ambassadeur est obligatoire.');
    if (!d.portrait) return fail(res,400,'La photo de profil est requise.');
    const portrait = decodeFile(d.portrait,2*1048576,false);
    if (portrait.error) return fail(res,400,'Portrait : ' + portrait.error);
    const portraitName = crypto.randomBytes(20).toString('hex') + '.' + portrait.ext;
    const file = decodeFile(d.piece_image, 5 * 1048576, true); if (file.error) return fail(res, 400, 'Capture de la pièce d’identité : ' + file.error);
    const pieceHash = hmac('piece:' + m.piece);
    const dup = await q1(`SELECT (lower(email)=$1) AS e, (telephone=$2) AS t, (piece_hash=$3) AS p FROM membres WHERE lower(email)=$1 OR telephone=$2 OR piece_hash=$3 LIMIT 1`, [m.email, m.telephone, pieceHash]);
    if (dup) return fail(res, 409, dup.p ? duplicateMsg.membres_piece_uniq : dup.e ? duplicateMsg.membres_email_uniq : duplicateMsg.membres_telephone_uniq, { champ: dup.p ? 'piece' : dup.e ? 'email' : 'telephone' });
    const fname = crypto.randomBytes(20).toString('hex') + '.' + file.ext, fpath = path.join(DATA_DIR, 'pieces', fname);
    const motDePasse = await hashPw(d.mot_de_passe);
    try {
      await transactionWrite(async () => {
        const branche = await relais.branch(d.ambassadeur, d.parrain, true);
        if (!branche) return fail(res,400,'ID d’ambassadeur ou lien de parrainage invalide.');
        const president = PATRICK_NUMERO && await q1(`SELECT m.id FROM membres m JOIN deputes p ON p.membre_id=m.id
          WHERE m.numero=$1 AND m.grade='candidat' AND m.statut='valide' FOR SHARE OF m`, [PATRICK_NUMERO]);
        if (!president) return fail(res, 503, 'Le profil présidentiel doit être configuré avant l’ouverture des adhésions.');
        const social = !req.mobile && d.social === true ? await oauth.consume(req) : null;
        if (d.social === true && !social) return fail(res,400,'Connexion sociale expirée. Reconnectez-vous au fournisseur.');
        fs.writeFileSync(fpath, file.buf, { mode: 0o600 });
        fs.writeFileSync(path.join(DATA_DIR,'photos',portraitName),portrait.buf,{mode:0o600});
        const r = await q1(`INSERT INTO membres(prenom,nom,postnom,date_naissance,email,telephone,pays,province,region,ville,piece_type,piece_hash,piece_chiffre,piece_masque,piece_fichier,type,message,mot_de_passe,accepte_messages,portrait_fichier,nationalite)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21) RETURNING id, numero::text AS numero`,
          [m.prenom, m.nom, m.postnom, dn, m.email, m.telephone, m.pays, m.province, m.region, m.ville, m.piece_type, pieceHash, encrypt(m.piece), '••••' + m.piece.slice(-4), fname, m.type, m.message, motDePasse, !!d.accepte_messages,portraitName,nationalite]);
        if (social) await q('INSERT INTO identites_sociales(membre_id,fournisseur,sujet) VALUES($1,$2,$3)',
          [r.id,social.fournisseur,social.sujet]);
        await q('INSERT INTO affiliations_relais(membre_id,nomination_id,parrain_id) VALUES($1,$2,$3)', [r.id,branche.id,branche.parrain || null]);
        await q('INSERT INTO engagements_adhesion(membre_id,profil_president_id,version,texte) VALUES($1,$2,$3,$4)', [r.id,president.id,SERMENT_VERSION,SERMENT_ADHESION]);
        await q('INSERT INTO reponses_adhesion(membre_id,motif_code) SELECT $1,unnest($2::text[])', [r.id,d.motifs]);
        await q("INSERT INTO abonnements(membre_id,depute_id,source) VALUES($1,$2,'adhesion_president')", [r.id,president.id]);
        const code = clean(d.d, 20);
        if (code) { // lien d'invitation d'un député : parrainage + abonnement automatique
          const p = await q1(`SELECT m.id FROM membres m JOIN deputes dd ON dd.membre_id=m.id WHERE m.code_parrainage=$1 AND m.grade<>'membre' AND m.statut='valide'`, [code]);
          if (p) { await q('UPDATE membres SET parrain_id=$1 WHERE id=$2 RETURNING id', [p.id, r.id]); await q(`INSERT INTO abonnements(membre_id,depute_id,source) VALUES($1,$2,'lien') ON CONFLICT DO NOTHING RETURNING membre_id`, [r.id, p.id]); }
        }
        await q("INSERT INTO notifications_adhesion(membre_id,canal) VALUES($1,'sms'),($1,'email')", [r.id]);
        const inscription = { numero:r.numero, statut:'en_attente' };
        if (!req.mobile && d.assistee === true && await user(req))
          return send(res,201,{...inscription,assistee:true});
        await startSession(req,res,r.id,201,inscription);
      }, req, res, d, url, ip);
    } catch (e) {
      fs.rmSync(fpath, { force: true });
      fs.rmSync(path.join(DATA_DIR,'photos',portraitName),{force:true});
      if (e.code === '23505') { const k = Object.keys(duplicateMsg).find(x => String(e.constraint || e.detail || e.message).includes(x)); return fail(res, 409, duplicateMsg[k] || 'Une adhésion existe déjà avec ces informations.'); }
      throw e;
    }
  },
  'POST /api/login': async (req,res,d,url,ip) => {
    const numero = identifiantMembre(d.numero ?? d.identifiant);
    const delai = await connexion.delai('membre',ip,numero);
    if (delai) return send(res,429,{error:'Trop de tentatives. Réessayez dans quelques minutes.'},{'Retry-After':String(delai)});
    const m = numero ? await q1('SELECT id,statut,mot_de_passe FROM membres WHERE numero=$1',[numero]) : null;
    const correct = await connexion.verifie(d.mot_de_passe,m?.mot_de_passe);
    if (!correct || !m || ['suspendu','bloque','supprime'].includes(m.statut))
      return fail(res,401,'Numéro de membre ou mot de passe incorrect.');
    await startSession(req,res,m.id,200,{ok:true});
  },
  'POST /api/logout': async (req, res) => { const t = cookies(req).defis_sid; if (formatSession.test(t ?? '')) await q('DELETE FROM sessions WHERE token=$1 RETURNING token', [sha(t)]); send(res, 200, { ok: true }, cookieHdr(req, '', 0)); },

  /* ---------- Espace membre ---------- */
  'GET /api/moi': async (req, res) => {
    const m = await user(req); if (!m) return fail(res, 401, 'Non connecté');
    const suivis = (await q(`SELECT ${PUBLIC_DEPUTE} FROM abonnements a JOIN membres m ON m.id=a.depute_id JOIN deputes d ON d.membre_id=m.id WHERE a.membre_id=$1 AND m.statut='valide'`, [m.id])).map(deputeRow);
    const candidature = await q1('SELECT province, secteur, type_mandat, fonction, statut, verifie, cree_le FROM candidatures WHERE membre_id=$1 ORDER BY id DESC LIMIT 1', [m.id]);
    const dp = m.province ? (await q(`SELECT ${PUBLIC_DEPUTE} FROM membres m JOIN deputes d ON d.membre_id=m.id WHERE m.statut='valide' AND m.grade<>'membre' AND d.province=$1`, [m.province])).map(deputeRow) : [];
    send(res, 200, { membre: { ...moiOut(m), photo: m.portrait_fichier ? '/api/moi/portrait' : '' }, suivis, candidature, stats: await stats(), ma_province: m.province ? await stats(m.province) : null, deputes_province: dp,
      abonnes: m.grade !== 'membre' ? (await q1(`SELECT count(*)::int n FROM abonnements a JOIN membres s ON s.id=a.membre_id WHERE a.depute_id=$1 AND s.statut='valide'`, [m.id])).n : null });
  },
  'GET /api/defis': async (req, res) => {
    const m = await user(req); if (!m) return fail(res, 401, 'Connexion requise');
    if (m.statut !== 'valide') return fail(res, 403, 'Les défis du CDD ASBL sont réservés aux membres dont l’adhésion est validée.');
    send(res, 200, DEFIS);
  },
  'POST /api/suivre': async (req, res, d) => {
    const m = await user(req); if (!m) return fail(res, 401, 'Connexion requise');
    if (m.statut !== 'valide') return fail(res, 403, 'Adhésion non encore validée.');
    const dep = await q1(`SELECT id FROM membres WHERE numero=$1 AND statut='valide' AND grade<>'membre'`, [+d.numero || 0]);
    if (!dep) return fail(res, 404, 'Député introuvable.');
    if (dep.id === m.id) return fail(res, 400, 'Vous ne pouvez pas vous suivre vous-même.');
    if (d.suivre === false) await q('DELETE FROM abonnements WHERE membre_id=$1 AND depute_id=$2 RETURNING 1', [m.id, dep.id]);
    else if ((await q('INSERT INTO abonnements(membre_id,depute_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING 1', [m.id, dep.id])).length) await mobile.nouvelAbonne(dep.id, m).catch(() => {});
    send(res, 200, { abonnes: (await q1(`SELECT count(*)::int n FROM abonnements a JOIN membres s ON s.id=a.membre_id WHERE a.depute_id=$1 AND s.statut='valide'`, [dep.id])).n });
  },
  'POST /api/moi/consentement': async (req, res, d) => {
    const m = await user(req); if (!m) return fail(res, 401, 'Non connecté');
    await q('UPDATE membres SET accepte_messages=$1 WHERE id=$2 RETURNING id', [!!d.accepte_messages, m.id]); send(res, 200, { ok: true });
  },
  'POST /api/candidature': async (req, res, d) => {
    const m = await user(req); if (!m) return fail(res, 401, 'Non connecté');
    if (m.statut !== 'valide') return fail(res, 403, 'Votre adhésion doit d’abord être validée pour déposer une candidature.');
    const fonction = d.fonction ?? 'depute';
    if (!['depute','gouverneur'].includes(fonction)) return fail(res, 400, 'Fonction invalide.');
    const current = await q1('SELECT grade,statut FROM membres WHERE id=$1 FOR UPDATE', [m.id]);
    if (!current || current.statut !== 'valide' || current.grade !== (fonction === 'depute' ? 'membre' : 'depute'))
      return fail(res, 403, fonction === 'depute' ? 'Réservé aux membres validés.' : 'Réservé aux députés validés.');
    if (d.serment !== true) return fail(res, 400, 'L’engagement de candidature est obligatoire.');
    const c = { type_mandat: fonction === 'gouverneur' ? 'provincial' : ['national', 'provincial'].includes(d.type_mandat) ? d.type_mandat : '',
      province: PROVINCES.includes(d.province) ? d.province : '', secteur: clean(d.secteur, 120), profession: clean(d.profession, 120), motivation: clean(d.motivation, 3000) };
    if (!c.type_mandat || !c.province || !c.secteur || c.motivation.length < 30)
      return fail(res, 400, 'Mandat, province, secteur et motivation (30 caractères minimum) requis.');
    const candidature = await q1(`INSERT INTO candidatures(membre_id,type_mandat,province,secteur,profession,motivation,fonction,engagement_texte,engagement_le)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,now()) ON CONFLICT DO NOTHING RETURNING id`,
      [m.id,c.type_mandat,c.province,c.secteur,c.profession,c.motivation,fonction,SERMENT_MANDAT]);
    if (!candidature) return fail(res, 409, 'Vous avez déjà une candidature en cours.');
    send(res, 201, { ok: true });
  },

  /* ---------- Tableau de bord député ---------- */
  'GET /api/depute/tableau': async (req, res) => {
    const m = await user(req); if (!isDepute(m)) return fail(res, 403, 'Réservé aux députés validés.');
    const [profil, wallet, evo, total, reseau, contacts, camps, mvts, pays, prix, activiteCampagnes] = await Promise.all([
      q1(`SELECT d.type_mandat, d.province, d.secteur, d.profession, d.bio, d.slogan, d.couleur, d.couverture, d.reseaux, (d.photo_fichier IS NOT NULL) AS a_photo FROM deputes d WHERE d.membre_id=$1`, [m.id]),
      q1(`SELECT solde_usd::float8 AS solde_usd, credits_sms, credits_email FROM portefeuilles WHERE membre_id=$1`, [m.id]),
      q(`SELECT to_char(g::date,'YYYY-MM-DD') AS jour, count(a.membre_id)::int AS n FROM generate_series(current_date-29, current_date, '1 day') g
         LEFT JOIN abonnements a ON a.depute_id=$1 AND a.cree_le::date=g::date GROUP BY g ORDER BY g`, [m.id]),
      q1(`SELECT count(*)::int n, (count(*) FILTER (WHERE s.statut='valide'))::int valides FROM abonnements a JOIN membres s ON s.id=a.membre_id WHERE a.depute_id=$1`, [m.id]),
      q1(`SELECT count(*)::int n, (count(*) FILTER (WHERE statut='valide'))::int valides FROM membres WHERE parrain_id=$1`, [m.id]),
      q1(`SELECT count(*)::int n, (count(telephone))::int tel, (count(email))::int mails FROM contacts WHERE depute_id=$1 AND NOT desabonne`, [m.id]),
      q(`SELECT id::int, canal, nom, statut, total, envoyes, echecs, cree_le FROM campagnes WHERE depute_id=$1 ORDER BY id DESC LIMIT 30`, [m.id]),
      q(`SELECT type, montant_usd::float8 AS montant_usd, credits_sms, credits_email, description, cree_le FROM mouvements WHERE membre_id=$1 ORDER BY id DESC LIMIT 25`, [m.id]),
      q(`SELECT reference, montant_usd::float8 AS montant_usd, statut, cree_le FROM paiements WHERE membre_id=$1 ORDER BY id DESC LIMIT 10`, [m.id]),
      q('SELECT cle, valeur FROM parametres'),
      q1(`SELECT count(*)::int AS total,count(*) FILTER(WHERE statut='en_cours')::int AS en_cours,
        coalesce(sum(envoyes),0)::int AS acceptes,coalesce(sum(echecs),0)::int AS echecs FROM campagnes WHERE depute_id=$1`,[m.id])
    ]);
    send(res, 200, { membre: { ...moiOut(m), photo: m.portrait_fichier ? '/api/moi/portrait' : '' }, profil, portefeuille: wallet || { solde_usd: 0, credits_sms: 0, credits_email: 0 }, evolution: evo, abonnes: total, reseau, contacts, campagnes: camps, activite_campagnes: activiteCampagnes, mouvements: mvts, paiements: pays,
      prix: Object.fromEntries(prix.map(x => [x.cle, +x.valeur])), lien_adhesion: `${SITE_URL}/adhesion.html?d=${m.code_parrainage}`, lien_profil: `${SITE_URL}/depute.html?c=${m.code_parrainage}`,
      envoi: { sms: smsConfigured(), email: emailConfigured(), paiement: !!CASHPAY_API_KEY } });
  },
  'POST /api/depute/profil': async (req, res, d) => {
    const m = await user(req); if (!isDepute(m)) return fail(res, 403, 'Réservé aux députés validés.');
    const reseaux = {};
    for (const k of RESEAUX) { const v = clean(d.reseaux?.[k], 300); if (!v) continue; if (!okUrl(v)) return fail(res, 400, `Lien « ${k} » : une adresse https:// est requise.`); reseaux[k] = v; }
    const couverture = clean(d.couverture, 300); if (!okImage(couverture)) return fail(res, 400, 'Couverture : lien https:// requis.');
    await q('UPDATE deputes SET bio=$1, slogan=$2, couleur=$3, couverture=$4, reseaux=$5::jsonb, profession=$6 WHERE membre_id=$7 RETURNING membre_id',
      [clean(d.bio, 1500), clean(d.slogan, 160), ['bleu', 'jaune', 'rouge', 'tricolore'].includes(d.couleur) ? d.couleur : 'bleu', couverture, JSON.stringify(reseaux), clean(d.profession, 120), m.id]);
    send(res, 200, { ok: true });
  },
  'POST /api/depute/photo': async (req, res, d) => {
    const m = await user(req); if (!isDepute(m)) return fail(res, 403, 'Réservé aux députés validés.');
    const f = decodeFile(d.image, 2 * 1048576, false); if (f.error) return fail(res, 400, f.error);
    const name = `${m.numero}-${crypto.randomBytes(4).toString('hex')}.${f.ext}`;
    fs.writeFileSync(path.join(DATA_DIR, 'photos', name), f.buf, { mode: 0o600 });
    const old = await q1('SELECT photo_fichier FROM deputes WHERE membre_id=$1', [m.id]);
    await q('UPDATE deputes SET photo_fichier=$1 WHERE membre_id=$2 RETURNING membre_id', [name, m.id]);
    if (old?.photo_fichier && /^[\w.-]+$/.test(old.photo_fichier)) fs.rmSync(path.join(DATA_DIR, 'photos', old.photo_fichier), { force: true });
    send(res, 200, { ok: true, photo: '/api/photo?n=' + m.numero });
  },
  'GET /api/depute/contacts': async (req, res) => {
    const m = await user(req); if (!isDepute(m)) return fail(res, 403, 'Réservé aux députés validés.');
    send(res, 200, await q(`SELECT id::int, nom, telephone, email, cree_le FROM contacts WHERE depute_id=$1 AND NOT desabonne ORDER BY id DESC LIMIT 5000`, [m.id]));
  },
  'POST /api/depute/contacts/importer': async (req, res, d) => {
    const m = await user(req); if (!isDepute(m)) return fail(res, 403, 'Réservé aux députés validés.');
    if (!d.consentement) return fail(res, 400, 'Vous devez attester que ces personnes ont accepté de recevoir vos messages.');
    const list = Array.isArray(d.contacts) ? d.contacts.slice(0, 2000) : []; let ajoutes = 0, doublons = 0, invalides = 0;
    for (const c of list) {
      const tel = c.telephone ? normPhone(c.telephone) : null, email = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(c.email || '').trim()) ? String(c.email).trim().toLowerCase() : null;
      if (!tel && !email) { invalides++; continue; }
      const r = await q(`INSERT INTO contacts(depute_id,nom,telephone,email) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id`, [m.id, clean(c.nom, 120), tel, email]);
      r.length ? ajoutes++ : doublons++;
    }
    send(res, 200, { ajoutes, doublons, invalides });
  },
  'POST /api/depute/contacts/supprimer': async (req, res, d) => {
    const m = await user(req); if (!isDepute(m)) return fail(res, 403, 'Réservé aux députés validés.');
    await q('DELETE FROM contacts WHERE id=$1 AND depute_id=$2 RETURNING id', [+d.id, m.id]); send(res, 200, { ok: true });
  },
  'POST /api/depute/campagne/devis': async (req, res, d) => {
    const m = await user(req); if (!isDepute(m)) return fail(res, 403, 'Réservé aux députés validés.');
    if (!['sms', 'email'].includes(d.canal)) return fail(res, 400, 'Canal invalide.');
    send(res, 200, await devis(d.canal, Array.isArray(d.sources) ? d.sources : [], m.id, d.limite));
  },
  'POST /api/depute/campagne/lancer': async (req, res, d) => {
    const m = await user(req); if (!isDepute(m)) return fail(res, 403, 'Réservé aux députés validés.');
    const canal = d.canal, sources = (Array.isArray(d.sources) ? d.sources : []).filter(s => SOURCES.includes(s));
    if (!['sms', 'email'].includes(canal)) return fail(res, 400, 'Canal invalide.');
    const nom = clean(d.nom, 100), message = clean(d.message, canal === 'sms' ? 320 : 5000), sujet = clean(d.sujet, 150);
    if (!nom || message.length < 5) return fail(res, 400, 'Nom de campagne et message requis.');
    const signature = d.signature === 'cdd' ? 'CDD ASBL' : `${m.prenom} ${m.nom}, CDD ASBL`;
    if (canal === 'sms' && (!unSegment(campaignSms(message,signature)) || d.message?.length > 320))
      return fail(res, 400, 'Raccourcissez le SMS, signature comprise. Un crédit couvre un segment (160 caractères GSM ou 70 en Unicode).');
    if (canal === 'email' && !sujet) return fail(res, 400, 'Objet du mail requis.');
    if (!sources.length) return fail(res, 400, 'Choisissez au moins un groupe de destinataires.');
    if (canal === 'sms' ? !smsConfigured() : !emailConfigured()) return fail(res, 503, `L’envoi de ${canal === 'sms' ? 'SMS' : 'e-mails'} n’est pas encore activé sur le serveur.`);
    const a = audience(canal, sources, m.id, d.limite);
    const c = await q1(`INSERT INTO campagnes(depute_id,canal,nom,sujet,message,signature,sources) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id::int AS id`, [m.id, canal, nom, sujet, message, d.signature === 'cdd' ? 'cdd' : 'depute', sources]);
    await q(`INSERT INTO campagne_envois(campagne_id,nom,telephone,email) SELECT ${c.id}, nom, NULLIF(telephone,''), NULLIF(email,'') FROM (${a.sql}) t RETURNING id`, a.params).catch(async e => { await q('DELETE FROM campagnes WHERE id=$1 RETURNING id', [c.id]); throw e; });
    const r = (await q1('SELECT fn_lancer_campagne($1) AS r', [c.id])).r;
    if (!r.ok) { await q('DELETE FROM campagnes WHERE id=$1 RETURNING id', [c.id]); return fail(res, r.erreur === 'Crédits insuffisants' ? 402 : 400, r.erreur, { besoin: r.besoin, credits: r.credits }); }
    send(res, 201, { ok: true, id: c.id, total: r.total });
  },
  'POST /api/depute/campagne/annuler': async (req, res, d) => {
    const m = await user(req); if (!isDepute(m)) return fail(res, 403, 'Réservé aux députés validés.');
    const r = (await q1('SELECT fn_annuler_campagne($1,$2) AS r', [+d.id, m.id])).r; send(res, r.ok ? 200 : 400, r.ok ? r : { error: r.erreur });
  },

  /* ---------- Portefeuille & paiements CashPay All ---------- */
  'POST /api/portefeuille/recharger': async (req, res, d) => {
    const m = await user(req); if (!isDepute(m)) return fail(res, 403, 'Réservé aux députés validés.');
    if (!CASHPAY_API_KEY) return fail(res, 503, 'Le paiement en ligne n’est pas encore activé sur le serveur.');
    const min = +(await q1(`SELECT valeur FROM parametres WHERE cle='recharge_min_usd'`)).valeur, montant = Math.round((+d.montant || 0) * 100) / 100;
    if (!(montant >= min) || montant > 2000) return fail(res, 400, `Montant invalide : de ${min} $ à 2000 $.`);
    const reference = `CDD-${m.numero}-${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
    await q('INSERT INTO paiements(reference,membre_id,montant_usd) VALUES($1,$2,$3) RETURNING id', [reference, m.id, montant]);
    try {
      const s = await cashpayCheckout({ amount: montant, currency: 'USD', reference, description: 'Recharge du portefeuille — CDD ASBL',
        customer: { name: `${m.prenom} ${m.nom}`, email: m.email }, redirectUrl: `${SITE_URL}/espace.html?paiement=${encodeURIComponent(reference)}`, webhookUrl: `${SITE_URL}/api/webhooks/cashpay`, paymentMethods: 'Card,MobileMoney' });
      await q('UPDATE paiements SET cashpay_session=$1, url_paiement=$2 WHERE reference=$3 RETURNING id', [s.sessionId || '', s.redirectUrl, reference]);
      send(res, 200, { redirectUrl: s.redirectUrl, reference });
    } catch (e) { await q(`UPDATE paiements SET statut='echoue', maj_le=now() WHERE reference=$1 RETURNING id`, [reference]); fail(res, 502, e.message); }
  },
  'POST /api/portefeuille/acheter': async (req, res, d) => {
    const m = await user(req); if (!isDepute(m)) return fail(res, 403, 'Réservé aux députés validés.');
    if (d.canal === 'sms') return fail(res,403,'Les crédits SMS sont attribués par l’administration générale.');
    const r = (await q1('SELECT fn_acheter_credits($1,$2,$3) AS r', [m.id, d.canal, Math.floor(+d.quantite || 0)])).r; send(res, r.ok ? 200 : 402, r.ok ? r : { error: r.erreur, cout: r.cout });
  },
  'POST /api/webhooks/cashpay': async (req, res, d, url, ip, raw) => {
    if (!CASHPAY_API_SECRET) return fail(res, 503, 'Webhook non configuré');
    const sig = String(req.headers['x-cashpay-signature'] || ''), expected = crypto.createHmac('sha256', CASHPAY_API_SECRET).update(raw).digest('hex');
    if (!sig || !same(sig, expected)) return fail(res, 401, 'Signature invalide');
    const ev = d.event, x = d.data || {};
    const p = await q1('SELECT reference, montant_usd::float8 AS montant FROM paiements WHERE reference=$1', [clean(x.reference, 80)]);
    if (!p) return send(res, 200, { ok: true, ignore: 'référence inconnue' });
    if (ev === 'payment.succeeded') {
      if (x.currency && x.currency !== 'USD') return send(res, 200, { ok: true, ignore: 'devise' });
      if (Math.abs((+x.amount || 0) - p.montant) > 0.009) { console.error('Webhook : montant différent pour', p.reference); return send(res, 200, { ok: true, ignore: 'montant' }); }
      await q('SELECT fn_confirmer_paiement($1,$2)', [p.reference, clean(x.cashpay_transaction_id, 80)]);
    } else if (ev === 'payment.failed') await q(`UPDATE paiements SET statut='echoue', maj_le=now() WHERE reference=$1 AND statut='en_attente' RETURNING id`, [p.reference]);
    send(res, 200, { ok: true });
  },

  'GET /api/profil/candidat': async (req, res) => {
    if (!PATRICK_NUMERO) return fail(res, 404, 'Profil indisponible.');
    const profil = await q1(`SELECT m.numero::text, m.code_parrainage AS code, ${FOLLOWERS} AS abonnes
      FROM membres m JOIN deputes d ON d.membre_id=m.id
      WHERE m.numero=$1 AND m.grade='candidat' AND m.statut='valide'`, [PATRICK_NUMERO]);
    profil ? send(res, 200, profil) : fail(res, 404, 'Profil indisponible.');
  },
  'POST /api/profil/suggestion': async (req, res, d, url, ip) => {
    const m = await user(req);
    if (!m || m.statut !== 'valide') return fail(res, 403, 'Connectez-vous avec une adhésion validée.');
    if (limited('suggestion:' + m.id, 5)) return fail(res, 429, 'Réessayez dans une minute.');
    const numero = d.profil === 'patrick' ? PATRICK_NUMERO : d.numero;
    if (d.profil === 'patrick' && !numero) return fail(res, 404, 'Profil indisponible.');
    if (!/^\d{1,18}$/.test(String(numero)) || typeof d.texte !== 'string' || !d.texte.trim() || d.texte.length > 1000)
      return fail(res, 400, 'Saisissez une suggestion de 1 à 1 000 caractères.');
    const id = await q1(`INSERT INTO suggestions_profils (membre_id,profil_id,texte)
      SELECT $1,m.id,$3 FROM membres m JOIN deputes p ON p.membre_id=m.id
      WHERE m.numero=$2 AND m.grade<>'membre' AND m.statut='valide' AND (NOT $4::boolean OR m.grade='candidat') RETURNING id`, [m.id,numero,d.texte.trim(),d.profil === 'patrick']);
    if (!id) return fail(res, 404, 'Profil introuvable.');
    send(res, 201, { ok: true });
  },

  /* ---------- Administration ---------- */
  'POST /api/admin/recherche-piece': async (req, res, d) => {
    const piece = normPiece(d.piece);
    if (piece.length < 4 || piece.length > 30) return fail(res, 400, 'Numéro de pièce invalide.');
    const membre = await q1('SELECT numero::text FROM membres WHERE piece_hash=$1', [hmac('piece:' + piece)]);
    membre ? send(res, 200, membre) : fail(res, 404, 'Aucun membre pour ce numéro de pièce.');
  },
  'GET /api/admin/membres': async (req, res, data, url) => {
    const search = clean(url.searchParams.get('q'), 160);
    const page = Math.max(1, Math.min(1000000, Math.trunc(Number(url.searchParams.get('page')) || 1)));
    const where = `WHERE $1='' OR strpos(lower(concat_ws(' ',numero::text,prenom,postnom,nom,email,province,statut)),lower($1))>0`;
    const columns = 'numero::text, prenom, nom, postnom, email, telephone, pays, province, region, ville, date_naissance, piece_type, piece_masque, type, grade, statut, cree_le';
    if (url.searchParams.get('export') === '1') {
      return send(res, 200, await q(`SELECT ${columns} FROM membres ${where} ORDER BY id DESC LIMIT 5000`, [search]));
    }
    const [{ total }, rows] = await Promise.all([
      q1(`SELECT count(*)::int AS total FROM membres ${where}`, [search]),
      q(`SELECT ${columns} FROM membres ${where} ORDER BY id DESC LIMIT 50 OFFSET $2`, [search, (page - 1) * 50])
    ]);
    send(res, 200, { rows, total, page, pageSize: 50 });
  },
  'GET /api/admin/adhesion': async (req, res, d, url) => {
    const numero = url.searchParams.get('numero') || '';
    if (!/^\d{1,18}$/.test(numero)) return fail(res, 400, 'Numéro de membre invalide.');
    const membre = await q1(`SELECT m.numero::text, m.prenom, m.nom, m.statut, e.version,e.texte,e.accepte_le,
      concat_ws(' ',p.prenom,p.nom) AS president,
      ARRAY(SELECT mo.libelle FROM reponses_adhesion r JOIN motifs_adhesion mo ON mo.code=r.motif_code
        WHERE r.membre_id=m.id ORDER BY mo.ordre) AS motifs,
      (SELECT jsonb_object_agg(n.canal,n.statut) FROM notifications_adhesion n WHERE n.membre_id=m.id AND n.nomination_id IS NULL) AS notifications,
      (SELECT jsonb_build_object('code',n.code,'titre',n.titre,'territoire',n.territoire,'commune',n.commune,'province',n.province,
         'ambassadeur',b.numero::text,'parrain',r.numero::text,'active',n.fin_le IS NULL)
       FROM affiliations_relais f JOIN nominations_relais n ON n.id=f.nomination_id JOIN membres b ON b.id=n.membre_id
       LEFT JOIN membres r ON r.id=f.parrain_id WHERE f.membre_id=m.id) AS affiliation
      FROM membres m LEFT JOIN engagements_adhesion e ON e.membre_id=m.id
      LEFT JOIN membres p ON p.id=e.profil_president_id WHERE m.numero=$1`, [numero]);
    if (!membre) return fail(res, 404, 'Membre introuvable.');
    send(res, 200, membre);
  },
  'GET /api/admin/membre-detail': async (req, res, d, url) => {
    const m = await q1('SELECT * FROM membres WHERE numero=$1', [+url.searchParams.get('numero') || 0]); if (!m) return fail(res, 404, 'Introuvable');
    const { mot_de_passe, piece_hash, piece_chiffre, ...rest } = m; send(res, 200, { ...rest, piece_numero: decrypt(piece_chiffre), age: ageOf(m.date_naissance) });
  },
  'GET /api/admin/piece': async (req, res, d, url) => {
    const m = await q1('SELECT piece_fichier FROM membres WHERE numero=$1', [+url.searchParams.get('numero') || 0]);
    if (!m || !/^[\w-]+\.(?:jpg|png|webp|pdf)$/.test(m.piece_fichier)) { res.writeHead(404); return res.end(); }
    const f = path.join(DATA_DIR, 'pieces', m.piece_fichier), ext = path.extname(f).slice(1);
    if (!fs.existsSync(f)) return fail(res, 404, 'Pièce introuvable.');
    res.writeHead(200, { 'Content-Type': { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' }[ext], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(f).pipe(res);
  },
  'GET /api/admin/candidatures': async (req, res) => send(res, 200, await q(`SELECT c.id::text, m.numero::text AS numero, c.type_mandat, c.fonction, c.engagement_le, c.verifie, c.province, c.secteur, c.profession, c.motivation, c.statut, c.cree_le, m.prenom, m.nom, m.email, m.telephone FROM candidatures c JOIN membres m ON m.id=c.membre_id WHERE m.statut<>'supprime' ORDER BY c.id DESC LIMIT 2000`)),
  'POST /api/admin/membre': async (req, res, d) => {
    if (!['valide', 'refuse', 'en_attente'].includes(d.statut)) return fail(res, 400, 'Statut invalide');
    const m = await q1(`UPDATE membres SET statut=$1, valide_le=CASE WHEN $1='valide' THEN COALESCE(valide_le,now()) ELSE NULL END
      WHERE numero=$2 AND statut IN ('valide','refuse','en_attente') RETURNING id`, [d.statut, +d.numero || 0]);
    if (!m) return fail(res, 409, 'Compte introuvable ou restreint. Rétablissez-le avant de modifier l’adhésion.');
    send(res, 200, { ok: true });
  },
  'POST /api/admin/compte': async (req, res, d) => {
    if (!/^\d{1,18}$/.test(String(d.numero)) || !['suspendu','bloque','supprime','retablir'].includes(d.action))
      return fail(res, 400, 'Action invalide.');
    const m = await q1('SELECT id,statut,statut_avant_restriction FROM membres WHERE numero=$1 FOR UPDATE', [d.numero]);
    if (!m || m.statut === 'supprime') return fail(res, 404, 'Compte introuvable ou déjà supprimé.');
    const prior = m.statut_avant_restriction || m.statut;
    if (d.action === 'retablir' && !m.statut_avant_restriction) return fail(res, 409, 'Ce compte n’est pas restreint.');
    await q('UPDATE membres SET statut=$1,statut_avant_restriction=$2 WHERE id=$3',
      [d.action === 'retablir' ? prior : d.action, d.action === 'retablir' ? null : prior, m.id]);
    await q('DELETE FROM sessions WHERE membre_id=$1', [m.id]);
    if (d.action === 'supprime') {
      await q(`SELECT fn_annuler_campagne(id,$1) FROM campagnes WHERE depute_id=$1 AND statut='en_cours'`, [m.id]);
      await q('DELETE FROM abonnements WHERE membre_id=$1 OR depute_id=$1', [m.id]);
      await q('UPDATE membres SET accepte_messages=false WHERE id=$1', [m.id]);
    }
    send(res, 200, { ok: true });
  },
  'POST /api/admin/grade': async (req, res, d) => {
    if (!GRADES.includes(d.grade)) return fail(res, 400, 'Grade invalide');
    if (['depute','gouverneur'].includes(d.grade)) return fail(res, 403, 'Validez une candidature vérifiée pour attribuer ce grade.');
    const m = await q1(`SELECT id, province FROM membres WHERE numero=$1 AND statut<>'supprime' FOR UPDATE`, [+d.numero]); if (!m) return fail(res, 404, 'Introuvable');
    await q('UPDATE candidatures SET revoque_le=now() WHERE membre_id=$1 AND verifie AND revoque_le IS NULL', [m.id]);
    if (d.grade === 'membre') await q(`UPDATE membres SET grade='membre' WHERE id=$1 RETURNING id`, [m.id]);
    else await q('SELECT fn_promouvoir($1,$2,$3,$4,$5,$6)', [m.id, d.grade, d.type_mandat === 'national' ? 'national' : 'provincial', PROVINCES.includes(d.province) ? d.province : (m.province || ''), clean(d.secteur, 120), '']);
    send(res, 200, { ok: true });
  },
  'POST /api/admin/candidature': async (req, res, d) => {
    if (!['retenue','refusee'].includes(d.statut) || !/^\d{1,18}$/.test(String(d.id))) return fail(res, 400, 'Décision invalide.');
    const c = await q1(`SELECT c.*, m.statut AS adhesion, m.grade FROM candidatures c JOIN membres m ON m.id=c.membre_id
      WHERE c.id=$1 AND m.statut<>'supprime' FOR UPDATE OF m,c`, [d.id]);
    if (!c) return fail(res, 404, 'Candidature introuvable.');
    if (c.statut !== 'en_attente') return fail(res, 409, 'Cette candidature a déjà été traitée.');
    const retenue = d.statut === 'retenue';
    if (retenue && (d.verifie !== true || !c.engagement_le || c.adhesion !== 'valide' ||
        c.grade !== (c.fonction === 'gouverneur' ? 'depute' : 'membre')))
      return fail(res, 409, 'Adhésion, grade, engagement et vérification du dossier requis. Demandez une nouvelle candidature si l’engagement manque.');
    if (retenue) await q('SELECT fn_promouvoir($1,$2,$3,$4,$5,$6)', [c.membre_id,c.fonction,c.type_mandat,c.province,c.secteur,c.profession]);
    await q('UPDATE candidatures SET statut=$1,verifie=$2,examine_par=$3,examine_le=now() WHERE id=$4',
      [d.statut,retenue,req.admin.id,c.id]);
    send(res, 200, { ok: true });
  },
  'POST /api/admin/portefeuille/ajuster': async (req, res, d) => {
    const numero = identifiantMembre(d.numero);
    const m = numero && await q1("SELECT id FROM membres WHERE numero=$1 AND statut='valide'", [numero]);
    if (!m) return fail(res,404,'Membre validé introuvable.');
    await q('INSERT INTO portefeuilles(membre_id) VALUES($1) ON CONFLICT DO NOTHING',[m.id]);
    const usd = Math.round((+d.usd || 0) * 100) / 100, sms = Math.trunc(+d.sms || 0), mail = Math.trunc(+d.email || 0);
    if (!Number.isFinite(usd) || Math.abs(usd)>1000000 || Math.abs(sms)>1000000 || Math.abs(mail)>1000000)
      return fail(res,400,'Montant ou quantité hors limites.');
    const r = await q1(`UPDATE portefeuilles SET solde_usd=solde_usd+$1, credits_sms=credits_sms+$2, credits_email=credits_email+$3, maj_le=now() WHERE membre_id=$4 AND solde_usd+$1>=0 AND credits_sms+$2>=0 AND credits_email+$3>=0 RETURNING *`, [usd, sms, mail, m.id]);
    if (!r) return fail(res, 400, 'Ajustement impossible (portefeuille inexistant ou solde négatif).');
    await q(`INSERT INTO mouvements(membre_id,type,montant_usd,credits_sms,credits_email,description) VALUES($1,'ajustement',$2,$3,$4,'Ajustement administration') RETURNING id`, [m.id, usd, sms, mail]); send(res, 200, { ok: true });
  },
  'GET /api/admin/articles': async (req, res) => send(res, 200, await q(`SELECT id::int, titre, categorie, resume, contenu, image, document, auteur, publie, publie_le
    FROM articles WHERE $1::boolean OR auteur_id=$2 ORDER BY id DESC LIMIT 500`, [req.admin.role === 'administrateur', req.admin.id])),
  'POST /api/admin/article': async (req, res, d) => {
    const a = { titre: clean(d.titre, 200), categorie: CATEGORIES.includes(d.categorie) ? d.categorie : 'actualite', resume: clean(d.resume, 400), contenu: clean(d.contenu, 40000), image: clean(d.image, 300), document: clean(d.document, 300), publie: !!d.publie };
    if (req.admin.role !== 'administrateur') {
      if (a.publie) return fail(res,403,'Seul l’administrateur général peut publier.');
      if (d.id && await q1('SELECT 1 FROM articles WHERE id=$1 AND publie',[+d.id]))
        return fail(res,403,'Seul l’administrateur général peut modifier un article publié.');
    }
    if (!a.titre || !a.contenu) return fail(res, 400, 'Titre et contenu requis.');
    if (!okImage(a.image)) return fail(res, 400, 'Image : lien https:// ou public/images/…');
    if (a.document && !okUrl(a.document)) return fail(res, 400, 'Document : lien https:// vers le PDF.');
    let id = d.id;
    const dejaDate = id ? (await q1('SELECT publie_le FROM articles WHERE id=$1 FOR UPDATE',[+id]))?.publie_le : null;
    if (id) { if (!await q1(`UPDATE articles SET titre=$1,categorie=$2,resume=$3,contenu=$4,image=$5,publie=$6,document=$10,publie_le=CASE WHEN $6 THEN COALESCE(publie_le, now()) ELSE publie_le END WHERE id=$7 AND ($8::boolean OR (auteur_id=$9 AND NOT publie)) RETURNING id`, [a.titre, a.categorie, a.resume, a.contenu, a.image, a.publie, +d.id, req.admin.role === 'administrateur', req.admin.id, a.document])) return fail(res, 404, 'Introuvable'); }
    else id = (await q1(`INSERT INTO articles(titre,categorie,resume,contenu,image,publie,publie_le,auteur,auteur_id,document)
      VALUES($1,$2,$3,$4,$5,$6,CASE WHEN $6 THEN now() ELSE NULL END,$7,$8,$9) RETURNING id`,
      [a.titre, a.categorie, a.resume, a.contenu, a.image, a.publie, req.admin.nom, req.admin.id, a.document])).id;
    if (a.publie && !dejaDate) { await newsletter.enqueue(id); await mobile.articlePublie(id).catch(e => console.error('Notifications :', e.code || e.name)); await webpush.diffusion(id).catch(e => console.error('Push web :', e.code || e.name)); }
    send(res, 200, { ok: true, id });
  },
  'POST /api/admin/article/supprimer': async (req, res, d) => {
    if (!await q1('DELETE FROM articles WHERE id=$1 AND ($2::boolean OR (auteur_id=$3 AND NOT publie)) RETURNING id',
      [+d.id, req.admin.role === 'administrateur', req.admin.id])) return fail(res, 404, 'Article introuvable.');
    send(res, 200, { ok: true });
  }
};

function texteCommunication(message, nom) {
  return campaignSms(message.replaceAll('{nom}', () => nom), 'CDD ASBL');
}

async function communicationSms(req,res,d, lancer) {
  const admin = req.admin?.role === 'administrateur';
  const numero = admin ? identifiantMembre(d.numero) : null;
  if (admin && !numero) return fail(res,400,'Indiquez le numéro du portefeuille à débiter.');
  const m = admin ? await q1('SELECT * FROM membres WHERE numero=$1',[numero]) : await user(req);
  if (m?.statut !== 'valide') return fail(res,403,'Compte validé requis.');
  if (lancer) {
    const compte = await q1('SELECT statut,grade FROM membres WHERE id=$1 FOR UPDATE',[m.id]);
    if (compte?.statut !== 'valide') return fail(res,403,'Compte validé requis.');
    m.grade = compte.grade;
  }
  const n = admin ? null : await q1(`SELECT id,fonction,province FROM nominations_relais
    WHERE membre_id=$1 AND fin_le IS NULL ${lancer ? 'FOR SHARE' : ''}`,[m.id]);
  const national = admin || n?.fonction === 'president_national';
  const provincial = n?.fonction === 'president_provincial';
  const ambassadeur = n?.fonction === 'ambassadeur';
  if (!national && !provincial && !ambassadeur && m.grade !== 'depute')
    return fail(res,403,'Votre fonction ne permet pas de lancer des communications SMS.');
  const province = clean(d.province,80) || n?.province || (!national ? m.province : '');
  if (!PROVINCES.includes(province) || (!national && province !== (n?.province || m.province)))
    return fail(res,403,'Province hors de votre périmètre.');
  const secteur = clean(d.secteur,120);
  const role = clean(d.role,32) || 'tous';
  if (!['tous','membre','depute','ambassadeur'].includes(role)) return fail(res,400,'Rôle destinataire invalide.');
  const nom = clean(d.nom,150), message = clean(d.message,320), cle = clean(d.cle,36);
  if (!nom || message.length < 5 || typeof d.message !== 'string' || d.message.length > 320)
    return fail(res,400,'Nom de campagne et message requis.');
  if (lancer && !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(cle))
    return fail(res,400,'Clé UUID de lancement requise.');
  const ciblage = {province,secteur,role};
  if (lancer) {
    const prior = await q1('SELECT id::text,total,nom,message,ciblage_sms FROM campagnes WHERE depute_id=$1 AND cle_lancement=$2',[m.id,cle]);
    if (prior) {
      if (prior.nom !== nom || prior.message !== message || Object.keys(ciblage).some(k=>prior.ciblage_sms[k]!==ciblage[k]))
        return fail(res,409,'Cette clé est déjà utilisée par une autre campagne.');
      return send(res,200,{id:prior.id,total:prior.total});
    }
  }
  const audience = await q(`SELECT DISTINCT ON (r.telephone) r.telephone,concat_ws(' ',r.prenom,r.nom) AS nom
    FROM membres r
    LEFT JOIN nominations_relais poste ON poste.membre_id=r.id AND poste.fin_le IS NULL AND poste.fonction='ambassadeur'
    LEFT JOIN affiliations_relais f ON f.membre_id=r.id
    LEFT JOIN nominations_relais branche ON branche.id=f.nomination_id AND branche.fin_le IS NULL
    WHERE r.statut='valide' AND r.accepte_messages AND r.telephone<>'' AND r.province=$1
      AND ($2='' OR lower($2) IN (lower(r.region),lower(r.ville),lower(branche.territoire),lower(branche.commune),lower(poste.territoire),lower(poste.commune)))
      AND ($3::bigint IS NULL OR branche.id=$3)
      AND ($4::bigint IS NULL OR EXISTS(SELECT 1 FROM abonnements WHERE membre_id=r.id AND depute_id=$4))
      AND ($5='tous' OR ($5='ambassadeur' AND poste.id IS NOT NULL) OR ($5=r.grade AND poste.id IS NULL))
    ORDER BY r.telephone,r.id LIMIT 10001`,[province,secteur,ambassadeur ? n.id : null,
    national || provincial || ambassadeur ? null : m.id,role]);
  if (audience.length > 10000) return fail(res,400,'Ciblez un secteur plus précis, la limite est de 10 000 destinataires par campagne.');
  if (!unSegment(texteCommunication(message,'Membre')) || audience.some(r=>!unSegment(texteCommunication(message,r.nom))))
    return fail(res,400,'Raccourcissez le message pour que chaque envoi personnalisé tienne dans un seul SMS.');
  const wallet = await q1('SELECT credits_sms FROM portefeuilles WHERE membre_id=$1',[m.id]);
  const credits = wallet?.credits_sms ?? 0;
  const devis = { destinataires:audience.length, credits_sms:credits, manque:Math.max(0,audience.length-credits), ciblage };
  if (!lancer) return send(res,200,devis);
  if (!audience.length) return fail(res,400,'Aucun destinataire.');
  if (devis.manque) return fail(res,402,'Crédits SMS insuffisants.',devis);
  const c = await q1(`INSERT INTO campagnes(depute_id,canal,nom,message,signature,sources,ciblage_sms,cle_lancement)
     VALUES($1,'sms',$2,$3,'cdd',ARRAY[]::text[],$4,$5) RETURNING id::text`,[m.id,nom,message,ciblage,cle]);
  await q(`INSERT INTO campagne_envois(campagne_id,nom,telephone)
    SELECT $1,x.nom,x.telephone FROM jsonb_to_recordset($2::jsonb) AS x(nom text,telephone text)`,[c.id,JSON.stringify(audience)]);
  const { r } = await q1('SELECT fn_lancer_campagne($1) AS r',[c.id]);
  if (!r.ok) return fail(res,402,r.erreur,{besoin:r.besoin,credits:r.credits});
  send(res,201,{id:c.id,total:r.total});
}

for (const base of ['/api/communications','/api/admin/communications']) {
  routes['POST '+base+'/sms/devis'] = (req,res,d)=>communicationSms(req,res,d,false);
  routes['POST '+base+'/sms/lancer'] = (req,res,d)=>communicationSms(req,res,d,true);
}

const mobileRoutes = {
  'POST /api/mobile/v1/connexion': 'POST /api/login',
  'POST /api/mobile/v1/deconnexion': 'POST /api/mobile/deconnexion',
  'GET /api/mobile/v1/adhesion/options': 'GET /api/adhesion/options',
  'GET /api/mobile/v1/adhesion/branche': 'GET /api/adhesion/branche',
  'POST /api/mobile/v1/adhesion': 'POST /api/adhesion',
  'GET /api/mobile/v1/parrainage': 'GET /api/relais/invitation',
  'GET /api/mobile/v1/profil': 'GET /api/mobile/profil',
  'GET /api/mobile/v1/profil/photo': 'GET /api/moi/portrait',
  'GET /api/mobile/v1/activites': 'GET /api/mobile/activites',
  'GET /api/mobile/v1/reseau': 'GET /api/relais',
  'POST /api/mobile/v1/campagnes/sms/devis': 'POST /api/communications/sms/devis',
  'POST /api/mobile/v1/campagnes/sms/lancer': 'POST /api/communications/sms/lancer',
  'POST /api/mobile/v1/campagnes/annuler': 'POST /api/mobile/campagnes/annuler',
  'POST /api/mobile/v1/profil/photo': 'POST /api/moi/portrait',
  'POST /api/mobile/v1/suivre': 'POST /api/suivre',
  'GET /api/mobile/v1/depute': 'GET /api/depute',
  'GET /api/mobile/v1/deputes': 'GET /api/deputes'
};
Object.assign(routes, mobile.routes, webpush.routes);

routes['POST /api/mobile/deconnexion'] = async (req,res) => {
  const t = req.mobile && mobileToken(req);
  if (t) await q('DELETE FROM sessions WHERE token=$1 AND mobile', [sha(t)]);
  send(res,200,{ok:true});
};

routes['GET /api/mobile/profil'] = async (req,res) => {
  if (!req.mobile) return fail(res,404,'Introuvable.');
  const m = await user(req);
  if (!m) return fail(res,401,'Connexion requise.');
  const fonction = await q1(`SELECT fonction,titre,province,territoire,commune FROM nominations_relais
     WHERE membre_id=$1 AND fin_le IS NULL`,[m.id]);
  send(res,200,{ membre:{ ...moiOut(m), numero:String(m.numero), photo:m.portrait_fichier ? '/api/mobile/v1/profil/photo' : null }, nomination:fonction });
};

routes['GET /api/mobile/activites'] = async (req,res) => {
  if (!req.mobile) return fail(res,404,'Introuvable.');
  const m = await user(req);
  if (!m) return fail(res,401,'Connexion requise.');
  const [credits, campagnes, reseau] = await Promise.all([
    q1('SELECT credits_sms FROM portefeuilles WHERE membre_id=$1',[m.id]),
    q(`SELECT id::text,nom,canal,statut,total,envoyes,echecs,cree_le,ciblage_sms
       FROM campagnes WHERE depute_id=$1 ORDER BY id DESC LIMIT 50`,[m.id]),
    q1(`SELECT
      (SELECT count(*)::int FROM affiliations_relais WHERE parrain_id=$1) AS parrainages,
      (SELECT count(*)::int FROM abonnements WHERE depute_id=$1) AS abonnes,
      (SELECT count(*)::int FROM affiliations_relais f JOIN nominations_relais n ON n.id=f.nomination_id
        WHERE n.membre_id=$1 AND n.fin_le IS NULL) AS affilies`,[m.id])
  ]);
  send(res,200,{credits_sms:credits?.credits_sms ?? 0,campagnes,reseau});
};

routes['POST /api/mobile/campagnes/annuler'] = async (req,res,d) => {
  if (!req.mobile) return fail(res,404,'Introuvable.');
  const m = await user(req);
  if (m?.statut !== 'valide') return fail(res,403,'Adhésion validée requise.');
  const id = identifiantMembre(d.id);
  if (!id) return fail(res,400,'Identifiant de campagne invalide.');
  const { r } = await q1('SELECT fn_annuler_campagne($1,$2) AS r',[id,m.id]);
  send(res,r.ok ? 200 : 400,r.ok ? r : {error:r.erreur});
};

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x'), key = req.method + ' ' + url.pathname, ip = ipClient(req,TRUST_PROXY);
    req.mobile = url.pathname.startsWith('/api/mobile/v1/');
    const route = req.mobile ? (mobileRoutes[key] || (mobile.routes[key] ? key : null)) : key;
    const h = route && routes[route];
    if (!h) return fail(res, 404, 'Introuvable');
    const adminRequest = url.pathname.startsWith('/api/admin/');
    if (req.method === 'POST' && key !== 'POST /api/webhooks/cashpay' &&
        (req.headers['sec-fetch-site'] === 'cross-site' ||
         (req.headers.origin && req.headers.origin !== SITE_ORIGIN)))
      return fail(res,403,'Origine non autorisée.');
    if (adminRequest && key !== 'POST /api/admin/connexion') {
      req.admin = await administration.account(req);
      if (!req.admin) return fail(res, 401, 'Connexion requise.');
      if (req.admin.role !== 'administrateur' && !editorialRoutes.has(key) && !adminSessionRoutes.has(key))
        return fail(res, 403, 'Accès réservé à l’administration.');
    }
    let data = null, raw = '';
    if (req.method === 'POST') {
      if (!/^application\/json(?:[ \t]*;|$)/i.test(req.headers['content-type'] || '')) return fail(res, 415, 'JSON requis');
      if (limited('post:' + ip, 120)) return fail(res, 429, 'Trop de requêtes, réessayez dans une minute.');
      const login = ['POST /api/login','POST /api/admin/connexion'].includes(route);
      raw = await readBody(req, login ? 4096 : route === 'POST /api/adhesion' ? 11 * 1048576 : ['POST /api/depute/photo','POST /api/moi/portrait'].includes(route) ? 3 * 1048576 : route === 'POST /api/mobile/v1/messages' ? 1200000 : 400000);
      try { data = JSON.parse(raw || '{}'); if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error(); } catch { return fail(res, 400, 'JSON invalide'); }
    }
    if (key === 'POST /api/social/demarrer' && limited('social:'+ip,12))
      return fail(res,429,'Trop de demandes. Réessayez dans une minute.');
    if (key === 'POST /api/admin/connexion') {
      const email = typeof data.email==='string' ? clean(data.email,180).toLowerCase() : '';
      const delai = await connexion.delai('administration',ip,email);
      if (delai) return send(res,429,{error:'Trop de tentatives. Réessayez dans quelques minutes.'},{'Retry-After':String(delai)});
    }
    if (route === 'POST /api/communications/sms/lancer' || (adminRequest && req.method === 'POST') || ['POST /api/candidature','POST /api/relais/nommer','POST /api/relais/affiliation','POST /api/relais/promouvoir'].includes(key)) await transactionWrite(h, req, res, data, url, ip, raw);
    else await h(req, res, data, url, ip, raw);
  } catch (e) {
    if (e.status===413) { if (!res.headersSent) fail(res,413,e.message); return; }
    console.error(e.code ? 'Erreur API : '+e.code : 'Erreur API : '+e.name);
    if (!res.headersSent) fail(res,500,'Erreur serveur');
  }
}).listen(PORT, '127.0.0.1', async () => {
  console.log('CDD ASBL API sur 127.0.0.1:' + PORT);
  await q(`UPDATE campagne_envois SET statut='attente' WHERE statut='envoi' AND sms_requete IS NULL AND nouvel_essai<=now() RETURNING id`).catch(e => console.error('Base de données :', e.message));
  const purgeConnexion = () => q(`WITH membres_expires AS (DELETE FROM sessions WHERE expire<=now()),
    admin_expires AS (DELETE FROM sessions_admin WHERE expire<=now()),
    oauth_expires AS (DELETE FROM oauth_temporaires WHERE expire<=now())
    DELETE FROM limites_connexion WHERE fenetre<now()-interval '1 day'`)
    .catch(error=>console.error('Nettoyage des sessions :', error.message));
  await purgeConnexion();
  setInterval(purgeConnexion,3600000).unref();
  setInterval(worker, WORKER_MS);
  let pushEnCours = false;
  setInterval(async () => {
    if (pushEnCours) return; pushEnCours = true;
    try { const r = await mobile.envoyerPush(); if (r.erreur) console.error('Push :', r.erreur); await webpush.traiter(); }
    catch (e) { console.error('Push :', e.code || e.name); } finally { pushEnCours = false; }
  }, 5000).unref();
  const purgeMobile = () => mobile.purger().catch(e => console.error('Purge mobile :', e.code || e.name));
  purgeMobile(); setInterval(purgeMobile, 3600000).unref();
});
