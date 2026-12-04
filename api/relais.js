const { randomBytes } = require('node:crypto');

const titles = {
  president_national: 'Président national', vice_national: 'Vice-président national',
  president_provincial: 'Président provincial', vice_provincial: 'Vice-président provincial',
  ambassadeur: 'Ambassadeur'
};

module.exports = function createRelais({ q, q1, user, send, fail, clean, provinces }) {
  async function access(req) {
    if (req.admin?.role === 'administrateur') return { admin: req.admin.id, province: '' };
    const membre = await user(req);
    if (membre?.statut !== 'valide') return null;
    return q1('SELECT id,membre_id,fonction,province FROM nominations_relais WHERE membre_id=$1 AND fin_le IS NULL', [membre.id]);
  }

  function allowed(actor) {
    if (!actor) return [];
    if (actor.admin) return Object.keys(titles);
    if (actor.fonction === 'president_national') return ['president_provincial','vice_provincial','ambassadeur'];
    if (actor.fonction === 'president_provincial') return ['ambassadeur'];
    return [];
  }

  async function branch(code, ref = '', lock = false) {
    const nomination = await q1(`SELECT n.id,n.membre_id,n.province,n.territoire,n.commune,n.titre
      FROM nominations_relais n JOIN membres m ON m.id=n.membre_id
      WHERE n.code=$1 AND n.fonction='ambassadeur' AND n.fin_le IS NULL AND m.statut='valide'
      ${lock ? 'FOR SHARE OF n,m' : ''}`, [clean(code,32).toUpperCase()]);
    if (!nomination) return null;
    if (ref) {
      const parrain = await q1(`SELECT m.id FROM membres m LEFT JOIN affiliations_relais f ON f.membre_id=m.id
        WHERE m.code_parrainage=$1 AND m.statut='valide' AND (m.id=$2 OR f.nomination_id=$3)
        ${lock ? 'FOR SHARE OF m' : ''}`, [clean(ref,32),nomination.membre_id,nomination.id]);
      if (!parrain) return null;
      nomination.parrain = parrain.id;
    }
    return nomination;
  }

  async function overview(req,res) {
    const actor = await access(req);
    if (!actor) return fail(res,403,'Accès réservé aux responsables du réseau.');
    const province = actor.province || '';
    const branche = actor.fonction === 'ambassadeur' ? actor.id : null;
    const rows = await q(`SELECT n.id::text,n.fonction,n.titre,n.province,n.territoire,n.commune,n.nomme_le,
      CASE WHEN $2::bigint IS NOT NULL OR $3::boolean THEN n.code END AS code,
      m.numero::text,concat_ws(' ',m.prenom,m.postnom,m.nom) AS nom,m.statut,
      count(f.id)::int AS affilies,
      count(a.membre_id) FILTER (WHERE f.statut='valide')::int AS valides
      FROM nominations_relais n JOIN membres m ON m.id=n.membre_id
      LEFT JOIN affiliations_relais a ON a.nomination_id=n.id LEFT JOIN membres f ON f.id=a.membre_id AND f.statut<>'supprime'
      WHERE n.fin_le IS NULL AND ($1='' OR n.province=$1) AND ($2::bigint IS NULL OR n.id=$2)
      GROUP BY n.id,m.id ORDER BY n.province,n.territoire,n.fonction,n.id`, [province,branche,Boolean(actor.admin)]);
    const membres = branche ? await q(`SELECT m.numero::text,concat_ws(' ',m.prenom,m.postnom,m.nom) AS nom,m.statut,
      p.numero::text AS parrain,a.cree_le FROM affiliations_relais a JOIN membres m ON m.id=a.membre_id
      LEFT JOIN membres p ON p.id=a.parrain_id WHERE a.nomination_id=$1 AND m.statut<>'supprime' ORDER BY a.cree_le DESC`, [branche]) : [];
    const bilan = branche ? [] : await q(`WITH population AS (
        SELECT province,count(*) FILTER (WHERE statut='valide')::int AS membres,
          count(*) FILTER (WHERE statut='en_attente')::int AS en_attente,
          count(*) FILTER (WHERE statut='valide' AND grade='depute')::int AS deputes
        FROM membres WHERE ($2='' OR province=$2) GROUP BY province
      ), reseau AS (
        SELECT n.province,count(DISTINCT n.id)::int AS ambassadeurs,count(m.id)::int AS affilies
        FROM nominations_relais n JOIN membres a ON a.id=n.membre_id AND a.statut='valide'
        LEFT JOIN affiliations_relais f ON f.nomination_id=n.id LEFT JOIN membres m ON m.id=f.membre_id AND m.statut<>'supprime'
        WHERE n.fonction='ambassadeur' AND n.fin_le IS NULL AND ($2='' OR n.province=$2) GROUP BY n.province
      )
      SELECT p.province,coalesce(m.membres,0) AS membres,coalesce(m.en_attente,0) AS en_attente,
        coalesce(m.deputes,0) AS deputes,coalesce(r.ambassadeurs,0) AS ambassadeurs,coalesce(r.affilies,0) AS affilies
      FROM unnest($1::text[]) WITH ORDINALITY AS p(province,ordre)
      LEFT JOIN population m USING(province) LEFT JOIN reseau r USING(province)
      WHERE $2='' OR p.province=$2 ORDER BY p.ordre`, [provinces,province]);
    send(res,200,{ fonctions: allowed(actor), province, provinces, nominations: rows, membres, bilan });
  }

  async function search(req,res,d,url) {
    const actor = await access(req);
    if (!allowed(actor).length) return fail(res,403,'Vous ne pouvez pas nommer de responsable.');
    const query = clean(url.searchParams.get('q'),120);
    if (query.length<2) return send(res,200,[]);
    const province = actor.province || '';
    send(res,200,await q(`SELECT numero::text,concat_ws(' ',prenom,postnom,nom) AS nom,province,region FROM membres
      WHERE statut='valide' AND ($2='' OR province=$2)
      AND (numero::text=$1 OR lower(concat_ws(' ',prenom,postnom,nom,nom,postnom,prenom)) LIKE '%'||lower($1)||'%')
      ORDER BY nom,prenom LIMIT 30`, [query,province]));
  }

  async function nominate(req,res,d) {
    await q('SELECT pg_advisory_xact_lock(210042)');
    const actor = await access(req);
    if (!allowed(actor).includes(d.fonction)) return fail(res,403,'Nomination hors de votre périmètre.');
    const national = d.fonction.endsWith('_national');
    const ambassadeur = d.fonction === 'ambassadeur';
    const province = national ? '' : clean(d.province,80);
    const territoire = ambassadeur ? clean(d.territoire,120) : '';
    const commune = ambassadeur ? clean(d.commune,120) : '';
    if (!national && (!provinces.includes(province) || (actor.province && actor.province !== province)))
      return fail(res,403,'Province hors de votre périmètre.');
    if (!/^\d{1,18}$/.test(String(d.numero)) || (ambassadeur && !territoire)) return fail(res,400,'Numéro de membre et territoire requis.');
    const m = await q1("SELECT id,province FROM membres WHERE numero=$1 AND statut='valide' FOR UPDATE", [d.numero]);
    if (!m || (!national && m.province!==province)) return fail(res,400,'Choisissez un membre validé de la province concernée.');
    const prior = await q1('SELECT id,fonction,province FROM nominations_relais WHERE membre_id=$1 AND fin_le IS NULL', [m.id]);
    if (prior && (!allowed(actor).includes(prior.fonction) || (actor.province && actor.province!==prior.province)))
      return fail(res,403,'Vous ne pouvez pas remplacer la fonction actuelle de ce membre.');
    if (prior && d.remplacer!==true) return fail(res,409,'Ce membre a déjà une fonction. Confirmez son remplacement.');
    if (!ambassadeur) {
      const siege = await q1('SELECT id FROM nominations_relais WHERE fonction=$1 AND province=$2 AND fin_le IS NULL', [d.fonction,province]);
      if (siege && d.remplacer!==true) return fail(res,409,'Cette fonction est déjà occupée. Confirmez le remplacement.');
      if (siege) await q('UPDATE nominations_relais SET fin_le=now() WHERE id=$1', [siege.id]);
    }
    if (prior) await q('UPDATE nominations_relais SET fin_le=now() WHERE id=$1 AND fin_le IS NULL', [prior.id]);
    const titre = ambassadeur && d.titre==='Ambassadrice' ? 'Ambassadrice' : titles[d.fonction];
    const code = ambassadeur ? 'AMB-' + randomBytes(8).toString('hex').toUpperCase() : null;
    const n = await q1(`INSERT INTO nominations_relais(membre_id,fonction,province,territoire,commune,titre,code,nomme_par_admin,nomme_par_membre)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id::text,code`,
      [m.id,d.fonction,province,territoire,commune,titre,code,actor.admin || null,actor.membre_id || null]);
    await q("INSERT INTO notifications_adhesion(membre_id,canal,nomination_id) VALUES($1,'sms',$2),($1,'email',$2)", [m.id,n.id]);
    send(res,201,n);
  }

  async function invitation(req,res) {
    const m = await user(req);
    if (m?.statut !== 'valide') return fail(res,403,'Une adhésion validée est requise.');
    const a = await q1(`SELECT n.code,n.titre,n.province,n.territoire,n.commune
      FROM nominations_relais n JOIN membres b ON b.id=n.membre_id AND b.statut='valide'
      LEFT JOIN affiliations_relais f ON f.nomination_id=n.id AND f.membre_id=$1
      WHERE n.fonction='ambassadeur' AND n.fin_le IS NULL AND (n.membre_id=$1 OR f.membre_id IS NOT NULL)
      ORDER BY (n.membre_id=$1) DESC LIMIT 1`, [m.id]);
    send(res,200,{ branche:a, code_parrain:m.code_parrainage });
  }

  async function affiliate(req,res,d) {
    const m = await user(req);
    if (m?.statut !== 'valide') return fail(res,403,'Une adhésion validée est requise.');
    const a = await branch(d.code,'',true);
    if (!a || a.membre_id===m.id) return fail(res,400,'ID d’ambassadeur invalide.');
    const inserted = await q1('INSERT INTO affiliations_relais(membre_id,nomination_id) VALUES($1,$2) ON CONFLICT (membre_id) DO UPDATE SET nomination_id=excluded.nomination_id,parrain_id=NULL,cree_le=now() WHERE EXISTS (SELECT 1 FROM nominations_relais n WHERE n.id=affiliations_relais.nomination_id AND n.fin_le IS NOT NULL) RETURNING membre_id', [m.id,a.id]);
    if (!inserted) return fail(res,409,'Votre rattachement est déjà enregistré.');
    send(res,200,{ok:true});
  }

  return { branch, routes: {
    'GET /api/admin/relais': overview, 'GET /api/admin/relais/recherche': search,
    'POST /api/admin/relais/nommer': nominate,
    'GET /api/relais': overview, 'GET /api/relais/recherche': search, 'POST /api/relais/nommer': nominate,
    'GET /api/relais/invitation': invitation, 'POST /api/relais/affiliation': affiliate
  } };
};
