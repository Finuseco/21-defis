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
let browseProfiles = admin || params.has('province') || params.has('numero');
const link = (key, value, label) => (browseProfiles || key==='province') && value
  ? { href: 'relais.html?' + new URLSearchParams({...(admin ? {mode:'admin'} : {}),[key]:value}), label }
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
  home.href=admin ? 'relais.html?mode=admin' : 'relais.html';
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
    const state = document.createElement('div');
    const president = d.responsables.find(r=>r.fonction==='president_provincial');
    const ambassadeurs = d.responsables.filter(r=>r.fonction==='ambassadeur');
    dashboardUI.metrics(state,[['Présidence',president?.nom || 'Non renseignée','shield'],['Ambassadeurs',ambassadeurs.length,'people']]);
    panel.append(state);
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
  const photo = p.photo ? `<img src="${endpoint}/photo?numero=${encodeURIComponent(p.numero)}" alt="Portrait de ${esc(p.nom)}">`
    : esc(p.nom.split(/\s+/).slice(0,2).map(part=>part[0]).join(''));
  hero.innerHTML=dashboardUI.cover()+`<div class="profile-identity"><div class="profile-avatar">${photo}</div>
    <div><p class="eyebrow">Membre n° ${esc(p.numero)}</p><h2 id="relais-detail-title">${esc(p.nom)}</h2>
    <p>${esc(p.titre || GRADE[p.grade] || p.grade)}</p></div></div>`;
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
    const summary=document.createElement('div');
    dashboardUI.metrics(summary,[['Affiliés',d.counts.total,'people'],['Validés',d.counts.valides,'shield'],
      ['En attente',d.counts.en_attente,'activity']]);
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
    if (admin) hero.append(button);
    if (admin) section(panel,'Membres affiliés · 100 plus récents',['Nom','Province','Grade','État','Parrain'],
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

function provinceCards(provinces) {
  const target=$('bilan-list');
  const input=$('province-filter');
  const draw=()=>{
    const query=input.value.trim().toLocaleLowerCase('fr-CD');
    const rows=provinces.filter(p=>p.province.toLocaleLowerCase('fr-CD').includes(query));
    target.innerHTML=rows.map(p=>`<a class="province-card" href="${esc(link('province',p.province,p.province).href)}">
      <h3>${esc(p.province)}</h3><span class="dash-state ${p.president ? '' : 'vacant'}">${esc(dashboardUI.provinceState(p))}</span>
      <p class="hint">${esc(p.president || 'Aucun président provincial actif')}</p>
      <dl><div><dd>${format(p.membres)}</dd><dt>Membres</dt></div><div><dd>${format(p.deputes)}</dd><dt>Députés</dt></div>
      <div><dd>${format(p.ambassadeurs)}</dd><dt>Ambassadeurs</dt></div></dl>
      <p class="hint">${p.ambassadeurs ? format(p.affilies)+' affiliés dans les branches' : 'Aucun ambassadeur actif'}</p></a>`).join('');
    if(!rows.length) target.textContent='Aucune province trouvée.';
  };
  input.oninput=draw;
  draw();
}

async function nationalReport() {
  const d=await api('/api/relais/national');
  $('relais-national').hidden=false;
  dashboardUI.metrics($('relais-national-kpis'),[['Membres validés',d.total.membres,'people'],['Provinces',d.total.provinces,'pin'],
    ['Députés',d.total.deputes,'shield'],['Abonnements',d.total.abonnes,'people'],['Articles publiés',d.total.articles,'file']]);
  tableau('relais-national-evolution',['Mois','Inscriptions','Abonnements','Publications'],
    d.evolution.map(e=>[e.mois,e.inscriptions,e.abonnements,e.publications]));
  tableau('relais-national-activite',['Activité','État','Total'],d.activites.map(a=>[a.type,a.statut,a.total]));
}

async function responsables() {
  const d = await api(endpoint);
  browseProfiles = admin || ['president_national','vice_national','president_provincial','vice_provincial'].includes(d.fonction);
  $('responsables').hidden = false;
  $('bilan-relais').hidden = !d.bilan.length;
  provinceCards(d.bilan);
  const ambassadeurs = d.nominations.filter(n => n.fonction === 'ambassadeur' && n.statut === 'valide');
  const ambassade = d.fonction==='ambassadeur';
  const totalAffilies=ambassadeurs.reduce((total,n)=>total+n.affilies,0);
  const titre = d.fonction === 'administrateur' ? 'Direction générale · Relais' :
    ambassade ? (ambassadeurs[0]?.titre || 'Ambassadeur') : labels[d.fonction] || 'Relais du CDD ASBL';
  $('relais-title').textContent=titre;
  $('relais-lead').textContent=ambassade ? [ambassadeurs[0]?.province,ambassadeurs[0]?.territoire,ambassadeurs[0]?.commune].filter(Boolean).join(' · ') :
    (d.province || 'Vue nationale des provinces et des relais');
  $('relais-indicateurs').hidden=false;
  dashboardUI.metrics($('relais-kpis'), ambassade ? [
    ['Membres affiliés',totalAffilies,'people'],['Adhésions en attente',d.activite?.en_attente,'activity'],
    ['Abonnés au profil',d.activite?.abonnes,'people'],['Promotions validées',d.activite?.promotions,'shield'],
    ['Campagnes',d.activite?.campagnes,'mail'],['Campagnes actives',d.activite?.campagnes_actives,'activity']
  ] : [
    ['Provinces affichées',d.bilan.length,'pin'],['Présidences non renseignées',d.bilan.filter(p=>!p.president).length,'shield'],
    ['Provinces sans ambassadeur',d.bilan.filter(p=>!p.ambassadeurs).length,'activity'],
    ['Ambassadeurs actifs',d.bilan.reduce((total,p)=>total+p.ambassadeurs,0),'people'],
    ['Affiliés',totalAffilies,'people']
  ]);
  $('relais-evolution').hidden=!d.evolution?.length;
  if (d.evolution?.length) tableau('relais-evolution-list',['Mois','Nouveaux affiliés','Actuellement validés'],
    d.evolution.map(e=>[e.mois,e.total,e.valides]));
  if (['president_national','vice_national'].includes(d.fonction)) await nationalReport();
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
    if (params.has('province') || params.has('numero')) { await details(); return; }
    if (!admin) await invitation();
    try { await responsables(); }
    catch (error) { if (admin || error.status !== 403) throw error; }
  } catch (error) {
    statusNode.textContent = error.message;
    $('relais-connect').hidden = false;
  }
})();
