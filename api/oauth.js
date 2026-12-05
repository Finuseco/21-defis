const { createHash, randomBytes } = require('node:crypto');

const secret = () => randomBytes(32).toString('hex');
const format = /^[a-f0-9]{64}$/;
const providers = {
  google: {
    auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    profile: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid email profile'
  },
  facebook: {
    auth: 'https://www.facebook.com/v23.0/dialog/oauth',
    token: 'https://graph.facebook.com/v23.0/oauth/access_token',
    profile: 'https://graph.facebook.com/v23.0/me?fields=id,first_name,last_name,email',
    scope: 'public_profile,email'
  }
};
const texte = (value, max) => typeof value === 'string' ? value.trim().slice(0,max) : '';

module.exports = function createOAuth({ env, origin, q, q1, sha, cookies, send, fail, user, startSession, fetchProvider = fetch }) {
  const config = new Map();
  for (const [name, endpoints] of Object.entries(providers)) {
    const id = env[name.toUpperCase()+'_CLIENT_ID'];
    const key = env[name.toUpperCase()+'_CLIENT_SECRET'];
    if (id && key) config.set(name, { ...endpoints, id, key });
  }
  const callbackUrl = provider => origin + '/api/social/retour/' + provider;
  const cookie = (name, value, age) => name+'='+value+'; HttpOnly; SameSite=Lax; Path=/api/; Max-Age='+age+
    (origin.startsWith('https:') ? '; Secure' : '');
  const redirect = (res, location, headers = {}) => send(res,303,{}, { Location:location, 'Referrer-Policy':'no-referrer', ...headers });
  const read = async (url, options) => {
    const response = await fetchProvider(url, { ...options, redirect:'error', signal:AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('OAuth provider refused request');
    return response.json();
  };

  async function authentifier(provider, c, code, verifier) {
    const params = new URLSearchParams({
      client_id:c.id, client_secret:c.key, code, redirect_uri:callbackUrl(provider)
    });
    let token;
    if (provider === 'google') {
      params.set('grant_type','authorization_code');
      params.set('code_verifier',verifier);
      token = await read(c.token,{method:'POST',body:params});
    } else {
      token = await read(c.token+'?'+params);
    }
    if (typeof token.access_token !== 'string' || !token.access_token || token.error) throw new Error('OAuth token absent');
    const info = await read(c.profile,{headers:{Authorization:'Bearer '+token.access_token}});
    const subject = provider === 'google' ? info.sub : info.id;
    if (typeof subject !== 'string' || !subject || subject.length>255) throw new Error('OAuth subject absent');
    return {
      subject,
      prenom:texte(provider === 'google' ? info.given_name : info.first_name,80),
      nom:texte(provider === 'google' ? info.family_name : info.last_name,80),
      email:provider === 'google' && info.email_verified !== true ? '' : texte(info.email,160)
    };
  }

  async function options(req,res) {
    const m = await user(req);
    const rows = m ? await q('SELECT fournisseur FROM identites_sociales WHERE membre_id=$1',[m.id]) : [];
    const ticket = cookies(req).cdd_social_adhesion;
    const pending = !m && format.test(ticket ?? '') && await q1(
      "SELECT fournisseur,donnees FROM oauth_temporaires WHERE empreinte=$1 AND usage='adhesion' AND expire>now()",[sha(ticket)]);
    const adhesion = pending ? { fournisseur:pending.fournisseur, prenom:pending.donnees.prenom,
      nom:pending.donnees.nom, email:pending.donnees.email } : null;
    send(res,200,{ fournisseurs:[...config.keys()], lies:rows.map(r=>r.fournisseur), adhesion });
  }

  async function start(req,res,d) {
    const c = config.get(d.fournisseur);
    if (!c) return fail(res,404,'Ce fournisseur de connexion est indisponible.');
    if (!['connexion','adhesion','lier'].includes(d.action)) return fail(res,400,'Action invalide.');
    const m = await user(req);
    if (d.action === 'lier' && !m) return fail(res,401,'Connectez-vous à votre compte membre pour le relier.');
    if (d.action !== 'lier' && m) return fail(res,409,'Déconnectez-vous d’abord ou utilisez la section Comptes associés.');
    const state = secret(), browser = secret(), verifier = secret();
    const retour = new URLSearchParams();
    for (const name of ['amb','r','d']) {
      const value = texte(d.invitation?.[name],32);
      if (value) retour.set(name,value);
    }
    await q(`INSERT INTO oauth_temporaires(empreinte,fournisseur,usage,donnees,expire)
      VALUES($1,$2,'autorisation',$3,now()+interval '10 minutes')`,
    [sha(state),d.fournisseur,{ navigateur:sha(browser), verifier, action:d.action, membre:m?.id ? String(m.id) : null, retour:retour.toString() }]);
    const params = new URLSearchParams({
      client_id:c.id, redirect_uri:callbackUrl(d.fournisseur), response_type:'code', scope:c.scope, state
    });
    if (d.fournisseur === 'google') {
      params.set('code_challenge',createHash('sha256').update(verifier).digest('base64url'));
      params.set('code_challenge_method','S256');
      params.set('prompt','select_account');
    }
    send(res,200,{ url:c.auth+'?'+params },{ 'Set-Cookie':cookie('cdd_social_etat',browser,600) });
  }

  async function retour(req,res,query,provider) {
    const c = config.get(provider), state = query.get('state'), browser = cookies(req).cdd_social_etat;
    if (!c || !format.test(state ?? '') || !format.test(browser ?? ''))
      return redirect(res,'/connexion.html?social=expire');
    const attempt = await q1(`DELETE FROM oauth_temporaires WHERE empreinte=$1 AND fournisseur=$2 AND usage='autorisation'
      AND expire>now() AND donnees->>'navigateur'=$3 RETURNING donnees`,[sha(state),provider,sha(browser)]);
    if (!attempt) return redirect(res,'/connexion.html?social=expire');
    const { action, membre, verifier, retour:invitation } = attempt.donnees;
    const dest = action === 'lier' ? '/espace.html' : action === 'adhesion' ? '/adhesion.html' : '/connexion.html';
    const code = query.get('code');
    if (!code || code.length>2048 || query.has('error')) return redirect(res,dest+'?social=annule');
    const current = await user(req);
    if (action === 'lier' ? String(current?.id) !== membre : !!current)
      return redirect(res,dest+'?social=expire');
    let info;
    try { info = await authentifier(provider,c,code,verifier); }
    catch { return redirect(res,dest+'?social=echec'); }
    const row = await q1(`SELECT m.id,m.statut FROM identites_sociales i JOIN membres m ON m.id=i.membre_id
       WHERE i.fournisseur=$1 AND i.sujet=$2`,[provider,info.subject]);
    if (action === 'lier') {
      if (row && String(row.id) === membre) return redirect(res,dest+'?social=lie');
      if (row) return redirect(res,dest+'?social=conflit');
      const added = await q1(`INSERT INTO identites_sociales(membre_id,fournisseur,sujet)
        SELECT id,$2,$3 FROM membres WHERE id=$1 AND statut NOT IN ('suspendu','bloque','supprime')
        ON CONFLICT DO NOTHING RETURNING membre_id`,[membre,provider,info.subject]);
      return redirect(res,dest+'?social='+(added ? 'lie' : 'conflit'));
    }
    if (row) {
      if (['suspendu','bloque','supprime'].includes(row.statut)) return redirect(res,dest+'?social=indisponible');
      return startSession(req,res,row.id,303,{}, { Location:'/espace.html', 'Referrer-Policy':'no-referrer' });
    }
    const ticket = secret();
    await q(`INSERT INTO oauth_temporaires(empreinte,fournisseur,usage,donnees,expire)
      VALUES($1,$2,'adhesion',$3,now()+interval '30 minutes')`,[sha(ticket),provider,info]);
    const params = new URLSearchParams(invitation);
    params.set('social','adhesion');
    return redirect(res,'/adhesion.html?'+params,{ 'Set-Cookie':cookie('cdd_social_adhesion',ticket,1800) });
  }

  async function consume(req) {
    const ticket = cookies(req).cdd_social_adhesion;
    if (!format.test(ticket ?? '')) return null;
    return q1(`DELETE FROM oauth_temporaires WHERE empreinte=$1 AND usage='adhesion'
      AND expire>now() RETURNING fournisseur,donnees->>'subject' AS sujet`,[sha(ticket)]);
  }

  return { options, start, retour, consume };
};
