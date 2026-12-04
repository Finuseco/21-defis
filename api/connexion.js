const { isIP } = require('node:net');

const FENETRE = 15 * 60;
const LIMITES = { membre: [30, 8], administration: [24, 8] };
const ZERO_HASH = '0'.repeat(32) + ':' + '0'.repeat(128);
const formatHash = /^[a-f0-9]{32}:[a-f0-9]{128}$/;
const formatSession = /^[a-f0-9]{64}$/;

function identifiantMembre(input) {
  if (typeof input !== 'string') return null;
  const value = input.trim();
  if (!/^\d{1,19}$/.test(value)) return null;
  const number = BigInt(value);
  return number > 0n && number <= 9223372036854775807n ? number.toString() : null;
}

function ipClient(req, trustProxy) {
  const direct = req.socket.remoteAddress;
  if (trustProxy && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(direct)) {
    const forwarded = req.headers['x-forwarded-for'];
    if (typeof forwarded === 'string' && isIP(forwarded.trim())) return forwarded.trim();
  }
  return direct || 'inconnue';
}

function motDePasseValide(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 256 && [...value].length <= 128;
}

function createConnexionGuard({ query, hmac, checkPw }) {
  async function consume(cle, fenetre, maximum) {
    const result = await query(`INSERT INTO limites_connexion(cle,fenetre) VALUES($1,to_timestamp($2))
      ON CONFLICT(cle,fenetre) DO UPDATE SET tentatives=limites_connexion.tentatives+1
      WHERE limites_connexion.tentatives<$3 RETURNING tentatives`,[hmac(cle),fenetre,maximum]);
    return result.rowCount === 1;
  }

  return {
    async delai(portail,ip,identifiant) {
      const maintenant = Math.floor(Date.now()/1000);
      const fenetre = maintenant - maintenant % FENETRE;
      const [ipMax,idMax] = LIMITES[portail];
      const ipOk = await consume(`connexion:${portail}:ip:${ip}`,fenetre,ipMax);
      const idOk = ipOk && (!identifiant || await consume(`connexion:${portail}:id:${identifiant}`,fenetre,idMax));
      return idOk ? 0 : fenetre + FENETRE - maintenant;
    },
    async verifie(value, stored) {
      if (!motDePasseValide(value)) return false;
      const hashValide = formatHash.test(stored ?? '');
      const result = await checkPw(value, hashValide ? stored : ZERO_HASH);
      return hashValide && result;
    }
  };
}

module.exports = { createConnexionGuard, identifiantMembre, ipClient, motDePasseValide, formatSession };
