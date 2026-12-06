/* Petit client pour l'API (cookie de session HttpOnly). */
window.api = async (path, body) => {
  const r = await fetch(path, body === undefined ? { credentials: 'same-origin' } : { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  let j = {}; try { j = await r.json(); } catch (e) {}
  if (!r.ok) { const e = new Error(j.error || 'Erreur'); e.status = r.status; throw e; }
  return j;
};
window.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
window.GRADE = { membre: 'Membre', depute: 'Député', gouverneur: 'Gouverneur', coordinateur: 'Coordinateur provincial', candidat: 'Candidat à la présidentielle' };
window.CAT = { actualite: 'Actualité', politique: 'Politique', visite: 'Visite', evenement: 'Événement', annonce: 'Annonce', communique: 'Communiqué', magazine: 'Magazine' };

window.ARCHIVE_KINSHASA = {
  image: 'public/images/kinshasa-janvier-2019.webp',
  alt: 'Une foule rassemblée à Kinshasa. Au centre, un homme porte le drapeau de la RDC.',
  credit: 'Kinshasa, janvier 2019 · Photo d’archive publiée par Folha de S.Paulo',
  source: 'https://www1.folha.uol.com.br/mundo/2019/01/sob-desconfianca-opositor-vence-eleicao-na-republica-democratica-do-congo.shtml'
};
