const $ = id => document.getElementById(id);
const admin = new URLSearchParams(location.search).get('mode') === 'admin';
const endpoint = admin ? '/api/admin/relais' : '/api/relais';
const labels = {
  president_national: 'Président national', vice_national: 'Vice-président national',
  president_provincial: 'Président provincial', vice_provincial: 'Vice-président provincial',
  ambassadeur: 'Ambassadeur ou ambassadrice'
};
const statusNode = $('relais-status');
const selection = $('nommer');
let selected;

function tableau(id, headers, rows) {
  const line = (values, tag) => '<tr>' + values.map(value => `<${tag}>${esc(value)}</${tag}>`).join('') + '</tr>';
  $(id).innerHTML = '<thead>' + line(headers,'th') + '</thead><tbody>' +
    (rows.length ? rows.map(values => line(values,'td')).join('') : `<tr><td colspan="${headers.length}">Aucun résultat.</td></tr>`) + '</tbody>';
}

async function invitation() {
  const data = await api('/api/relais/invitation');
  const b = data.branche;
  $('relais-invitation').hidden = false;
  $('ancien-membre').hidden = !!b;
  $('inviter').hidden = !b;
  $('branche-details').textContent = b ? [b.code,b.commune,b.territoire,b.province].filter(Boolean).join(' · ')
    : 'Votre compte peut être rattaché à une branche avec l’ID d’un ambassadeur.';
  if (!b) return;
  const url = new URL('adhesion.html', location.href);
  url.search = new URLSearchParams({amb:b.code,r:data.code_parrain});
  $('invitation-link').value = url.href;
  $('assist-invite').href = url.href;
}

async function responsables() {
  const d = await api(endpoint);
  $('responsables').hidden = false;
  $('bilan-relais').hidden = !d.bilan.length;
  tableau('bilan-list',['Province','Membres validés','Adhésions en attente','Députés','Ambassadeurs','Affiliés'],
    d.bilan.map(p => [p.province,p.membres,p.en_attente,p.deputes,p.ambassadeurs,p.affilies]));
  const ambassadeurs = d.nominations.filter(n => n.fonction === 'ambassadeur');
  $('relais-kpis').textContent = `${ambassadeurs.length} ambassadeur(s) et ambassadrice(s) · ${ambassadeurs.reduce((total,n) => total+n.affilies,0)} affilié(s) dans ce périmètre`;
  tableau('relais-list',['Responsable','Fonction','État du compte','Province','Territoire / commune','Affiliés','Validés','ID'],
    d.nominations.map(n => [n.nom,n.titre,n.statut,n.province,[n.territoire,n.commune].filter(Boolean).join(' / '),n.affilies,n.valides,n.code || '—']));
  $('affilies').hidden = !d.membres.length;
  tableau('affilies-list',['N° membre','Nom','État','N° du parrain'],
    d.membres.map(m => [m.numero,m.nom,m.statut,m.parrain || '—']));
  $('nomination').hidden = !d.fonctions.length;
  $('fonction').replaceChildren(...d.fonctions.map(f => new Option(labels[f],f)));
  $('relais-province').replaceChildren(...(d.province ? [d.province] : d.provinces).map(p => new Option(p,p)));
  paint();
}

function paint() {
  const fonction = $('fonction').value;
  $('province-wrap').hidden = fonction.endsWith('_national');
  $('ambassade-info').hidden = fonction !== 'ambassadeur';
  $('relais-territoire').required = fonction === 'ambassadeur';
}

function action(form, handler) {
  $(form).addEventListener('submit', async event => {
    event.preventDefault();
    const button = event.submitter;
    if (button) button.disabled = true;
    statusNode.textContent = '';
    try { await handler(new FormData(event.currentTarget)); }
    catch (error) { statusNode.textContent = error.message; }
    finally { if (button) button.disabled = false; }
  });
}

$('fonction').addEventListener('change',paint);
action('cherche-membre', async () => {
  const members = await api(endpoint + '/recherche?' + new URLSearchParams({q:$('recherche').value}));
  selection.hidden = true;
  $('resultats-membres').replaceChildren(...members.map(m => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn btn-outline sm';
    button.textContent = `${m.nom} · ${m.numero} · ${m.province}`;
    button.addEventListener('click', () => {
      selected = m;
      $('membre-choisi').textContent = button.textContent;
      $('relais-province').value = m.province;
      selection.hidden = false;
      $('fonction').focus();
    });
    return button;
  }));
  if (!members.length) statusNode.textContent = 'Aucun membre validé trouvé.';
});
action('nommer', async fields => {
  const data = await api(endpoint + '/nommer', {...Object.fromEntries(fields), numero:selected.numero, remplacer:fields.has('remplacer')});
  selection.reset();
  selection.hidden = true;
  $('resultats-membres').replaceChildren();
  await responsables();
  statusNode.textContent = data.code ? `Nomination enregistrée. ID : ${data.code}.` : 'Nomination enregistrée.';
});
action('ancien-membre', async () => {
  await api('/api/relais/affiliation',{code:$('code-branche').value});
  await invitation();
  statusNode.textContent = 'Votre branche a été enregistrée.';
});
$('copy-invite').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('invitation-link').value); statusNode.textContent = 'Lien copié.'; }
  catch { $('invitation-link').select(); statusNode.textContent = 'Sélectionnez et copiez le lien.'; }
});

(async () => {
  try {
    if (!admin) await invitation();
    try { await responsables(); }
    catch (error) { if (admin || error.status !== 403) throw error; }
  } catch (error) {
    statusNode.textContent = error.message;
    $('relais-connect').hidden = false;
  }
})();
