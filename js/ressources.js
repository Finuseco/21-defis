const $ = id => document.getElementById(id);
const ROLE = { ambassadeur: 'Ambassadeur', president_national: 'Président national', vice_national: 'Vice-président national', president_provincial: 'Président provincial', vice_provincial: 'Vice-président provincial', administration: 'Administration' };

async function charger() {
  let erreur = null;
  for (const url of ['/api/ressources', '/api/admin/ressources']) {
    try { return await api(url); } catch (e) { erreur ||= e; }
  }
  throw erreur;
}

const carte = r => {
  const pdf = r.type === 'pdf';
  const meta = [r.format, r.pages ? `${r.pages} page${r.pages > 1 ? 's' : ''}` : '', pdf ? 'PDF' : 'Image JPG', r.taille].filter(Boolean);
  return `<article class="res-card"><div class="res-head"><div class="res-ico"><i class="fa-solid fa-${esc(r.icone || 'file')}"></i></div><h3>${esc(r.titre)}</h3></div>
<div class="res-meta">${meta.map(m => `<span>${esc(m)}</span>`).join('')}</div>
<p>${esc(r.description)}</p>
<p class="res-tip"><i class="fa-solid fa-print"></i>${esc(r.impression)}</p>
<div class="res-actions"><a class="btn btn-primary sm" href="${esc(r.telechargement)}" download><i class="fa-solid fa-download"></i> Télécharger</a>
<a class="btn btn-outline sm" href="${esc(r.apercu)}" target="_blank" rel="noopener"><i class="fa-solid ${pdf ? 'fa-print' : 'fa-eye'}"></i> ${pdf ? 'Imprimer' : 'Voir'}</a></div></article>`;
};

(async () => {
  try {
    const d = await charger();
    $('res-liste').innerHTML = d.categories.map(c => `<section class="res-cat"><h2>${esc(c.titre)}</h2><p>${esc(c.description)}</p><div class="res-grid">${c.ressources.map(carte).join('')}</div></section>`).join('');
    $('res-app').hidden = false;
    document.querySelector('.hero .lead').textContent += ` Accès : ${ROLE[d.role] || 'Responsable'}.`;
  } catch (e) {
    $('res-status').textContent = e.message || 'Impossible de charger les ressources.';
    $('res-connect').hidden = false;
  }
})();
