const crypto = require('node:crypto');

module.exports = function administration({ q, q1, send, fail, clean, sha, checkPw, limited, cookies, provinces, siteUrl }) {
  const cookieName = 'defis_admin_sid';
  const sessionSeconds = 8 * 3600;
  const cookie = (token, age) => ({
    'Set-Cookie': `${cookieName}=${token}; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=${age}${siteUrl.startsWith('https:') ? '; Secure' : ''}`
  });

  async function account(req) {
    const token = cookies(req)[cookieName];
    if (!/^[a-f0-9]{64}$/.test(token ?? '')) return null;
    return q1(`SELECT a.id, a.nom, a.email, a.role FROM sessions_admin s JOIN comptes_admin a ON a.id=s.compte_id
      WHERE s.token=$1 AND s.expire>now() AND a.actif`, [sha(token)]);
  }

  async function dashboard(req, res, { journalVisible = true } = {}) {
    const [total, repartition, profils, evolution, journal, activites, motifs] = await Promise.all([
      q1(`SELECT count(*) FILTER (WHERE statut='valide')::int AS membres,
        count(*) FILTER (WHERE statut='valide' AND grade='depute')::int AS deputes,
        count(*) FILTER (WHERE statut='en_attente')::int AS en_attente,
        count(*) FILTER (WHERE statut IN ('suspendu','bloque'))::int AS restreints,
        (SELECT count(*)::int FROM abonnements a JOIN membres s ON s.id=a.membre_id AND s.statut='valide'
          JOIN membres p ON p.id=a.depute_id AND p.statut='valide' AND p.grade<>'membre') AS abonnes,
        (SELECT count(*)::int FROM articles WHERE publie) AS articles
        FROM membres`),
      q(`WITH membres_par_province AS (
          SELECT province, count(*)::int AS membres FROM membres WHERE statut='valide' GROUP BY province
        ), deputes_par_province AS (
          SELECT d.province, count(*)::int AS deputes FROM deputes d JOIN membres m ON m.id=d.membre_id
          WHERE m.statut='valide' AND m.grade='depute' GROUP BY d.province
        ), abonnements_par_province AS (
          SELECT d.province, count(*)::int AS abonnes FROM deputes d JOIN membres p ON p.id=d.membre_id
          JOIN abonnements a ON a.depute_id=p.id JOIN membres s ON s.id=a.membre_id
          WHERE p.statut='valide' AND p.grade<>'membre' AND s.statut='valide' GROUP BY d.province
        )
        SELECT pr.province, COALESCE(m.membres,0) AS membres, COALESCE(d.deputes,0) AS deputes, COALESCE(a.abonnes,0) AS abonnes,
          (SELECT concat_ws(' ',r.prenom,r.postnom,r.nom) FROM nominations_relais n
            JOIN membres r ON r.id=n.membre_id AND r.statut='valide'
            WHERE n.province=pr.province AND n.fonction='president_provincial' AND n.fin_le IS NULL) AS president,
          (SELECT count(*)::int FROM nominations_relais n JOIN membres r ON r.id=n.membre_id AND r.statut='valide'
            WHERE n.province=pr.province AND n.fonction='ambassadeur' AND n.fin_le IS NULL) AS ambassadeurs
        FROM unnest($1::text[]) WITH ORDINALITY pr(province,ordre)
        LEFT JOIN membres_par_province m USING(province)
        LEFT JOIN deputes_par_province d USING(province)
        LEFT JOIN abonnements_par_province a USING(province) ORDER BY pr.ordre`, [provinces]),
      q(`SELECT p.numero::text, p.prenom, p.nom, p.grade, p.statut, d.province,
          count(s.id)::int AS abonnes, count(s.id) FILTER (WHERE a.cree_le>=now()-interval '30 days')::int AS abonnes_30j
        FROM membres p LEFT JOIN deputes d ON d.membre_id=p.id
        LEFT JOIN abonnements a ON a.depute_id=p.id LEFT JOIN membres s ON s.id=a.membre_id AND s.statut='valide'
        WHERE p.grade<>'membre' AND p.statut<>'supprime' GROUP BY p.id,d.province ORDER BY abonnes DESC,p.id LIMIT 500`),
      q(`WITH mois AS (
          SELECT generate_series(date_trunc('month',now())-interval '5 months',date_trunc('month',now()),interval '1 month') AS debut
        )
        SELECT to_char(debut,'YYYY-MM') AS mois,
          (SELECT count(*)::int FROM membres WHERE statut<>'supprime' AND cree_le>=debut AND cree_le<debut+interval '1 month') AS inscriptions,
          (SELECT count(*)::int FROM abonnements WHERE cree_le>=debut AND cree_le<debut+interval '1 month') AS abonnements,
          (SELECT count(*)::int FROM articles WHERE publie AND publie_le>=debut AND publie_le<debut+interval '1 month') AS publications
        FROM mois ORDER BY debut`),
      journalVisible ? q(`SELECT acteur,action,cible,cree_le FROM journal_admin ORDER BY id DESC LIMIT 100`) : [],
      q(`SELECT 'Candidatures' AS type, statut, count(*)::int AS total FROM candidatures GROUP BY statut
        UNION ALL SELECT 'Campagnes',statut,count(*)::int FROM campagnes GROUP BY statut
        UNION ALL SELECT 'Paiements',statut,count(*)::int FROM paiements GROUP BY statut
        UNION ALL SELECT 'Suggestions', CASE WHEN traitee THEN 'traitée' ELSE 'en attente' END,count(*)::int
          FROM suggestions_profils GROUP BY traitee ORDER BY 1,2`),
      q(`SELECT m.libelle, count(r.membre_id)::int AS total FROM motifs_adhesion m
        LEFT JOIN reponses_adhesion r ON r.motif_code=m.code GROUP BY m.code ORDER BY m.ordre`)
    ]);
    send(res, 200, { total: { ...total, provinces: provinces.length }, provinces: repartition, profils, evolution, journal, activites, motifs });
  }

  return {
    account, dashboard,
    routes: {
      'POST /api/admin/connexion': async (req, res, d, url, ip) => {
        const email = clean(d.email, 180).toLowerCase();
        if (limited('admin-ip:' + ip, 12) || limited('admin-email:' + email, 8)) return fail(res, 429, 'Réessayez dans une minute.');
        const a = await q1('SELECT * FROM comptes_admin WHERE lower(email)=$1 AND actif', [email]);
        if (typeof d.mot_de_passe !== 'string' || d.mot_de_passe.length > 128) return fail(res, 401, 'Identifiants incorrects.');
        const valid = await checkPw(d.mot_de_passe, a?.mot_de_passe ?? '0'.repeat(32) + ':' + '0'.repeat(128));
        if (!a || !valid) return fail(res, 401, 'Identifiants incorrects.');
        const token = crypto.randomBytes(32).toString('hex');
        const previous = cookies(req)[cookieName];
        if (previous) await q('DELETE FROM sessions_admin WHERE token=$1', [sha(previous)]);
        await q('DELETE FROM sessions_admin WHERE expire<=now()');
        await q("INSERT INTO sessions_admin (token,compte_id,expire) VALUES ($1,$2,now()+interval '8 hours')", [sha(token), a.id]);
        await q("INSERT INTO journal_admin (compte_id,acteur,action) VALUES ($1,$2,'Connexion')", [a.id, a.nom]);
        send(res, 200, { nom: a.nom, role: a.role }, cookie(token, sessionSeconds));
      },
      'POST /api/admin/deconnexion': async (req, res) => {
        const token = cookies(req)[cookieName];
        if (token) await q('DELETE FROM sessions_admin WHERE token=$1', [sha(token)]);
        send(res, 200, { ok: true }, cookie('', 0));
      },
      'GET /api/admin/session': async (req, res) => send(res, 200, { nom: req.admin.nom, role: req.admin.role }),
      'GET /api/admin/tableau': (req,res) => dashboard(req,res),
      'GET /api/admin/suggestions': async (req, res) => send(res, 200, await q(`
        SELECT s.id::text, s.texte, s.traitee, s.cree_le, concat_ws(' ',m.prenom,m.nom) AS auteur,
          concat_ws(' ',p.prenom,p.nom) AS profil, p.numero::text AS numero
        FROM suggestions_profils s JOIN membres m ON m.id=s.membre_id JOIN membres p ON p.id=s.profil_id
        ORDER BY s.traitee,s.id DESC LIMIT 500`)),
      'POST /api/admin/suggestion': async (req, res, d) => {
        if (!/^\d{1,18}$/.test(String(d.id)) || typeof d.traitee !== 'boolean') return fail(res, 400, 'Suggestion invalide.');
        if (!await q1('UPDATE suggestions_profils SET traitee=$1 WHERE id=$2 RETURNING id', [d.traitee,d.id])) return fail(res, 404, 'Suggestion introuvable.');
        send(res, 200, { ok: true });
      }
    }
  };
};
