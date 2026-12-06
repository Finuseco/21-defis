import Constants from 'expo-constants';

const ORIGINE = (Constants.expoConfig?.extra?.apiUrl || 'https://cdd.cd').replace(/\/$/, '');
export const BASE = ORIGINE + '/api/mobile/v1';

let jeton = null, surExpiration = () => {};
export const definirJeton = t => { jeton = t; };
export const surSessionExpiree = f => { surExpiration = f; };

export class ErreurApi extends Error {
  constructor(message, statut, attente) { super(message); this.statut = statut; this.attente = attente; }
}

export async function api(chemin, { method = 'GET', corps } = {}) {
  let r;
  try {
    r = await fetch(BASE + chemin, {
      method,
      headers: { Accept: 'application/json', ...(corps ? { 'Content-Type': 'application/json' } : {}), ...(jeton ? { Authorization: 'Bearer ' + jeton } : {}) },
      body: corps ? JSON.stringify(corps) : undefined
    });
  } catch { throw new ErreurApi('Pas de connexion. Vérifiez votre réseau et réessayez.', 0); }
  const donnees = await r.json().catch(() => ({}));
  if (r.status === 401 && jeton && chemin !== '/connexion') surExpiration();
  if (!r.ok) throw new ErreurApi(donnees.error || 'Une erreur est survenue.', r.status, Number(r.headers.get('Retry-After')) || 0);
  return donnees;
}

/* Les images privées exigent le jeton ; il n'est jamais envoyé à un autre site (images d'articles hébergées ailleurs). */
export function image(url) {
  if (!url) return undefined;
  const absolue = /^https?:\/\//.test(url) ? url : ORIGINE + url;
  return { uri: absolue, headers: absolue.startsWith(ORIGINE + '/') && jeton ? { Authorization: 'Bearer ' + jeton } : undefined };
}
export const lienSite = chemin => ORIGINE + '/' + chemin.replace(/^\//, '');
