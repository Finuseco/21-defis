const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const admin = params.get('mode') === 'admin';
const endpoint = admin ? '/api/admin/relais' : '/api/relais';
const labels = {
  president_national: 'Président national', vice_national: 'Vice-président national',
  president_provincial: 'Président provincial', vice_provincial: 'Vice-président provincial',
  ambassadeur: 'Ambassadeur ou ambassadrice'
};
const statusNode = $('relais-status');
const selection = $('nommer');
let selected;

const format = value => new Intl.NumberFormat('fr-CD').format(value ?? 0);
const date = value => value ? new Date(value).toLocaleDateString('fr-CD') : '—';
const link = (key, value, label) => admin && value
  ? { href: 'relais.html?' + new URLSearchParams({mode:'admin',[key]:value}), label }
  : label;

function tableau(id, headers, rows) {
  const element = typeof id==='string' ? $(id) : id;
  const cell = value => value && typeof value==='object'
    ? value.nodeType === 1 ? '' : `<a href="${esc(value.href)}">${esc(value.label)}</a>`
    : esc(value);
  const line = (values, tag) => '<tr>' + values.map(value => `<${tag}>${cell(value)}</${tag}>`).join('') + '</tr>';
  element.innerHTML = '<thead>' + line(headers,'th') + '</thead><tbody>' +
    (rows.length ? rows.map(values => line(values,'td')).join('') : `<tr><td colspan="${headers.length}">Aucun résultat.</td></tr>`) + '</tbody>';
  rows.forEach((values,i) => values.forEach((value,j) => {
    if (value?.nodeType === 1) element.tBodies[0].rows[i].cells[j].append(value);
  }));
}

function section(parent,title,headers,rows) {
  const panel = document.createElement('section');
  panel.className = 'panel';
  const heading = document.createElement('h3');
  heading.textContent = title;
  const wrapper = document.createElement('div');
  wrapper.className='tablewrap';
  const table = document.createElement('table');
  table.className='t';
  wrapper.append(table);
  panel.append(heading,wrapper);
  parent.append(panel);
  tableau(table,headers,rows);
}

function navigation(p) {
  const bar=document.createElement('div');
  bar.className='relay-actions';
  const home=document.createElement('a');
  home.href='relais.html?mode=admin';
  home.className='btn btn-outline sm';
  home.textContent='Retour aux relais';
  bar.append(home);
  if (p && params.get('numero')) {
    const province=document.createElement('a');
    province.href=link('province',p,p).href;
    province.className='btn btn-outline sm';
    province.textContent=p;
    bar.append(province);
  }
  return bar;
}

async function details() {
  const zone = params.get('province');
  const numero = params.get('numero');
  const panel = $('relais-detail');
  panel.replaceChildren();
  $('relais-overview').hidden=true;
  panel.hidden=false;
  if (!numero) {
    const d = await api(endpoint + '/province?' + new URLSearchParams({province:zone}));
    panel.append(navigation(d.province));
    const heading = document.createElement('h2');
    heading.id='relais-detail-title';
    heading.textContent=d.province;
    panel.append(heading);
    section(panel,'Présidence et relais provinciaux',['Responsable','Fonction','Territoire / commune','Affiliés'],
      d.responsables.map(r=>[link('numero',r.numero,r.nom),r.titre,[r.territoire,r.commune].filter(Boolean).join(' / '),format(r.affilies)]));
    section(panel,'Évolution des inscriptions · 6 mois',['Mois','Inscriptions','Inscrits affiliés'],
      d.evolution.map(r=>[r.mois,format(r.inscriptions),format(r.affilies)]));
    return;
  }
  const d = await api(endpoint + '/profil?' + new URLSearchParams({numero}));
  const p = d.profil;
  panel.append(navigation(p.province_relais || p.province));
  const hero = document.createElement('section');
  hero.className='panel';
  const photo = p.photo ? `<img src="/api/admin/relais/photo?numero=${encodeURIComponent(p.numero)}" alt="Portrait de ${esc(p.nom)}">` : '';
  hero.innerHTML=`<div class="relay-profile">${photo}<div><p class="eyebrow">Membre n° ${esc(p.numero)}</p>
    <h2 id="relais-detail-title">${esc(p.nom)}</h2><p>${esc(p.titre || GRADE[p.grade] || p.grade)}</p></div></div>`;
  const fields={
    Téléphone:p.telephone? '+'+p.telephone:null, 'E-mail':p.email, Province:p.province_relais||p.province,
    'Territoire / région':p.territoire||p.region, 'Commune / ville':p.commune||p.ville,
    Grade:GRADE[p.grade]||p.grade, 'État du compte':p.statut, 'Inscription':date(p.cree_le)
  };
  hero.insertAdjacentHTML('beforeend','<dl class="relay-profile-meta">'+Object.entries(fields).filter(([,value])=>value)
    .map(([title,value])=>`<div><dt>${esc(title)}</dt><dd>${esc(value)}</dd></div>`).join('')+'</dl>');
  panel.append(hero);
  if (d.affiliation) section(panel,'Affiliation',['Ambassadeur','ID de branche','Parrain'],
    [[link('numero',d.affiliation.numero,d.affiliation.nom),d.affiliation.code,d.affiliation.parrain || '—']]);
  if (d.counts) {
    const summary=document.createElement('p');
    summary.textContent=`${format(d.counts.total)} affiliés · ${format(d.counts.valides)} validés · ${format(d.counts.en_attente)} en attente`;
    hero.append(summary);
    const button=document.createElement('button');
    button.className='btn btn-outline sm';
    button.textContent=p.delegation_depute?'Retirer la délégation de promotion':'Autoriser les promotions de députés';
    button.addEventListener('click',async()=>{
      button.disabled=true;
      try {
        await api(endpoint+'/delegation',{id:p.nomination,autorise:!p.delegation_depute});
        await details();
        statusNode.textContent='Délégation mise à jour.';
      } catch(error) { statusNode.textContent=error.message; button.disabled=false; }
    });
    hero.append(button);
    section(panel,'Membres affiliés · 100 plus récents',['Nom','Province','Grade','État','Parrain'],
      d.membres.map(m=>[link('numero',m.numero,m.nom),m.province,GRADE[m.grade],m.statut,m.parrain||'—']));
  }
  if (p.fonction && !d.counts) section(panel,`Ambassadeurs et ambassadrices (${format(d.responsables.length)})`,['Nom','Province','Territoire','Affiliés'],
    d.responsables.map(r=>[link('numero',r.numero,r.nom),r.province,[r.territoire,r.commune].filter(Boolean).join(' / '),format(r.affilies)]));
  if(d.evolution.length) section(panel,'Évolution des affiliations · 6 mois',['Mois','Affiliations','Membres actuellement validés'],
    d.evolution.map(r=>[r.mois,format(r.total),format(r.valides)]));
}

function promotion(m) {
  const button=document.createElement('button');
  button.className='btn btn-outline sm';
  button.textContent='Valider comme député';
  button.addEventListener('click',async()=>{
    if (!confirm('Confirmez-vous avoir vérifié l’identité et la candidature signée de ce membre ?')) return;
    button.disabled=true;
    try {
      await api('/api/relais/promouvoir',{numero:m.numero,verifie:true});
      await responsables();
      statusNode.textContent='Le membre est maintenant député de sa province.';
    } catch(error) { statusNode.textContent=error.message; button.disabled=false; }
  });
  return button;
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
    d.bilan.map(p => [link('province',p.province,p.province),p.membres,p.en_attente,p.deputes,p.ambassadeurs,p.affilies]));
  const ambassadeurs = d.nominations.filter(n => n.fonction === 'ambassadeur');
  $('relais-kpis').textContent = `${ambassadeurs.length} ambassadeur(s) et ambassadrice(s) · ${ambassadeurs.reduce((total,n) => total+n.affilies,0)} affilié(s) dans ce périmètre`;
  tableau('relais-list',['Responsable','Fonction','État du compte','Province','Territoire / commune','Affiliés','Validés','ID'],
    d.nominations.map(n => [link('numero',n.numero,n.nom),n.titre,n.statut,n.province,[n.territoire,n.commune].filter(Boolean).join(' / '),n.affilies,n.valides,n.code || '—']));
  $('affilies').hidden = !d.membres.length;
  tableau('affilies-list',['N° membre','Nom','Grade','État','N° du parrain','Promotion'],
    d.membres.map(m => [m.numero,m.nom,GRADE[m.grade],m.statut,m.parrain || '—',
      d.peut_promouvoir && m.grade==='membre' && m.statut==='valide' && m.candidature ? promotion(m) : '—']));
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
    if (admin && (params.has('numero') || params.has('province'))) { await details(); return; }
    if (!admin) await invitation();
    try { await responsables(); }
    catch (error) { if (admin || error.status !== 403) throw error; }
  } catch (error) {
    statusNode.textContent = error.message;
    $('relais-connect').hidden = false;
  }
})();
