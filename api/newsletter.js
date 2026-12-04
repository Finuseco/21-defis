const { randomBytes } = require('node:crypto');

module.exports = function createNewsletter({ q, q1, user, send, fail, clean, sha, hmac, same, limited, emailConfigured, sendMail, siteUrl }) {
  const pageLink = values => {
    const url = new URL('/newsletter.html',siteUrl);
    url.hash = new URLSearchParams(values).toString();
    return url.href;
  };
  const unsubscribeToken = id => hmac('newsletter-desabonnement:' + id);

  async function enqueue(id) {
    await q(`INSERT INTO newsletter_envois(article_id,abonne_id)
      SELECT $1,id FROM newsletter_abonnements WHERE etat='confirme' ON CONFLICT DO NOTHING`,[id]);
  }

  async function worker() {
    const item = await q1(`WITH prochain AS (
      SELECT n.article_id,n.abonne_id FROM newsletter_envois n
      JOIN newsletter_abonnements a ON a.id=n.abonne_id AND a.etat='confirme'
      JOIN articles ar ON ar.id=n.article_id AND ar.publie
      WHERE n.statut IN ('attente','envoi') AND n.prochain_essai<=now()
      ORDER BY n.prochain_essai,n.article_id,n.abonne_id LIMIT 1 FOR UPDATE OF n SKIP LOCKED
    )
    UPDATE newsletter_envois n SET statut='envoi',tentatives=tentatives+1,prochain_essai=now()+interval '10 minutes'
    FROM prochain p,newsletter_abonnements a,articles ar
    WHERE n.article_id=p.article_id AND n.abonne_id=p.abonne_id AND a.id=n.abonne_id AND ar.id=n.article_id
    RETURNING n.article_id,n.abonne_id,n.tentatives,a.email,ar.titre,ar.resume`);
    if (!item) return;
    const ids=[item.article_id,item.abonne_id];
    try {
      const active = await q1(`SELECT 1 FROM newsletter_envois n JOIN newsletter_abonnements a ON a.id=n.abonne_id AND a.etat='confirme'
        JOIN articles ar ON ar.id=n.article_id AND ar.publie WHERE n.article_id=$1 AND n.abonne_id=$2 AND n.statut='envoi'`,ids);
      if (!active) return;
      const unsubscribe=pageLink({desabonner:item.abonne_id,code:unsubscribeToken(item.abonne_id)});
      const article=new URL('/article.html',siteUrl);
      article.searchParams.set('id',item.article_id);
      await sendMail(item.email,'CDD ASBL — ' + item.titre,[item.titre,item.resume,'Lire l’article : '+article.href].filter(Boolean).join('\n\n'),
        { unsubscribeLink:unsubscribe, messageId:`<cdd-news-${item.article_id}-${item.abonne_id}@${article.hostname}>` });
      await q("UPDATE newsletter_envois SET statut='accepte',traite_le=now() WHERE article_id=$1 AND abonne_id=$2 AND statut='envoi'",ids);
    } catch (error) {
      if (item.tentatives>=5 || (error.responseCode>=500 && error.responseCode!==535))
        await q("UPDATE newsletter_envois SET statut='echec',traite_le=now() WHERE article_id=$1 AND abonne_id=$2 AND statut='envoi'",ids);
    }
  }

  return { enqueue, worker, routes: {
    'POST /api/newsletter/inscrire': async (req,res,d,url,ip) => {
      const compte = await user(req);
      const email = clean(compte?.email || d.email,160).toLowerCase();
      if (d.consentement!==true || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
        return fail(res,400,'Une adresse e-mail et votre accord sont nécessaires.');
      if (limited('newsletter-ip:'+ip,8) || limited('newsletter-email:'+sha(email),2))
        return fail(res,429,'Réessayez dans quelques minutes.');
      if (!emailConfigured()) return fail(res,503,'La newsletter est momentanément indisponible.');
      const code=randomBytes(32).toString('hex');
      const digest=sha(code);
      const a = await q1(`INSERT INTO newsletter_abonnements(email,confirmation_hash,expire_le)
        VALUES($1,$2,now()+interval '24 hours')
        ON CONFLICT(email) DO UPDATE SET etat='attente',confirmation_hash=excluded.confirmation_hash,expire_le=excluded.expire_le
        WHERE newsletter_abonnements.etat<>'confirme' AND
          (newsletter_abonnements.expire_le IS NULL OR newsletter_abonnements.expire_le<now()+interval '23 hours 58 minutes')
        RETURNING id`,[email,digest]);
      if (a) {
        try {
          await sendMail(email,'Confirmez votre inscription à la newsletter CDD ASBL',
            'Pour recevoir les prochains articles, confirmez votre inscription :\n\n'+pageLink({confirmer:code}),
            {transactionnel:true});
        } catch {
          await q('UPDATE newsletter_abonnements SET confirmation_hash=NULL,expire_le=NULL WHERE id=$1 AND confirmation_hash=$2',[a.id,digest]);
          return fail(res,502,'L’e-mail de confirmation n’a pas pu être envoyé. Réessayez plus tard.');
        }
      }
      send(res,202,{ok:true});
    },
    'POST /api/newsletter/confirmer': async (req,res,d) => {
      if ((typeof d.code!=='string' || !/^[a-f0-9]{64}$/.test(d.code))) return fail(res,400,'Code invalide.');
      const a=await q1(`UPDATE newsletter_abonnements SET etat='confirme',confirme_le=now(),confirmation_hash=NULL,expire_le=NULL
        WHERE confirmation_hash=$1 AND expire_le>now() AND etat='attente' RETURNING id`,[sha(d.code)]);
      if (!a) return fail(res,404,'Lien expiré ou déjà utilisé.');
      send(res,200,{ok:true});
    },
    'POST /api/newsletter/desabonner': async (req,res,d) => {
      const id=String(d.id ?? '');
      if (!/^\d{1,18}$/.test(id) || (typeof d.code!=='string' || !/^[a-f0-9]{64}$/.test(d.code)) || !same(d.code,unsubscribeToken(id)))
        return fail(res,404,'Lien de désabonnement invalide.');
      await q(`WITH modifie AS (
        UPDATE newsletter_abonnements SET etat='desabonne',confirmation_hash=NULL,expire_le=NULL WHERE id=$1 RETURNING id
      ) UPDATE newsletter_envois SET statut='annule',traite_le=now()
        WHERE abonne_id IN (SELECT id FROM modifie) AND statut IN ('attente','envoi')`,[id]);
      send(res,200,{ok:true});
    }
  } };
};
