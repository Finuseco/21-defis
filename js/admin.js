const $ = id => document.getElementById(id);
const date = value => value ? new Date(value).toLocaleString('fr-CD', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const number = value => Number(value || 0).toLocaleString('fr-CD');
const labels = {
  administrateur: 'Administrateur', redacteur: 'Rédacteur', valide: 'Validé', refuse: 'Refusé',
  en_attente: 'En attente', suspendu: 'Suspendu', bloque: 'Bloqué', supprime: 'Supprimé',
  retenue: 'Retenue', refusee: 'Refusée', brouillon: 'Brouillon', en_cours: 'En cours',
  terminee: 'Terminée', annulee: 'Annulée', reussi: 'Réussi', echoue: 'Échoué'
};
const pieces = { carte_electeur: 'Carte d’électeur', carte_identite: 'Carte d’identité', passeport: 'Passeport', permis: 'Permis' };
const sections = [...document.querySelectorAll('.admin-section')];
const nav = [...document.querySelectorAll('[data-section]')];
let members = [];
let memberPage = 1;
let memberSearchTimer;
let articles = [];
let active;
let loadId = 0;
let account;
let pieceUrl;

function hidePiece() {
  if (pieceUrl) URL.revokeObjectURL(pieceUrl);
  pieceUrl = null;
  $('pv-i').replaceChildren();
  $('pv').style.display = 'none';
}

function showLogin() {
  loadId++;
  account = null;
  members = [];
  memberPage = 1;
  clearTimeout(memberSearchTimer);
  articles = [];
  hidePiece();
  hideAdhesion();
  $('af').reset();
  $('aid').value = '';
  document.querySelectorAll('.admin-section table, #admin-totals').forEach(node => node.replaceChildren());
  $('admin-account').textContent = '';
  $('cnt').textContent = '';
  $('member-filter').value = '';
  $('numero-piece').value = '';
  document.querySelectorAll('[data-table-filter]').forEach(input => { input.value = ''; });
  $('admin-space').hidden = true;
  $('admin-login').hidden = false;
}

function error(problem) {
  if (problem.status === 401 && account) showLogin();
  $('err').textContent = problem.message;
}

function filterTable(input) {
  const query = input.value.trim().toLocaleLowerCase('fr-CD');
  $(input.dataset.tableFilter).querySelectorAll('tbody tr').forEach(line => {
    line.hidden = !line.textContent.toLocaleLowerCase('fr-CD').includes(query);
  });
}

document.querySelectorAll('[data-table-filter]').forEach(input => {
  input.addEventListener('input', () => filterTable(input));
});

function table(id, headers, rows) {
  $(id).innerHTML = '<thead><tr>' + headers.map(value => `<th scope="col">${esc(value)}</th>`).join('') +
    '</tr></thead><tbody>' + (rows.length ? rows.join('') : `<tr><td colspan="${headers.length}">Aucun résultat.</td></tr>`) + '</tbody>';
  const input = document.querySelector(`[data-table-filter="${id}"]`);
  if (input) filterTable(input);
}

const row = values => '<tr>' + values.map(value => `<td>${esc(value)}</td>`).join('') + '</tr>';
const button = (label, data) => '<button type="button" class="btn btn-outline sm" ' +
  Object.entries(data).map(([key, value]) => `data-${key}="${esc(value)}"`).join(' ') + `>${esc(label)}</button>`;

function dashboard(d) {
  const tiles = {
    membres: 'Membres validés', deputes: 'Députés', provinces: 'Provinces', abonnes: 'Abonnements actifs',
    en_attente: 'Adhésions en attente', restreints: 'Comptes restreints', articles: 'Articles publiés'
  };
  const icons = ['people','shield','pin','people','activity','shield','file'];
  dashboardUI.metrics($('admin-totals'),Object.entries(tiles).map(([key,text],i)=>[text,d.total[key],icons[i]]));
  table('admin-provinces', ['Province', 'Présidence', 'Ambassadeurs', 'Membres', 'Députés', 'Abonnements'],
    d.provinces.map(p => `<tr><td><a href="relais.html?mode=admin&amp;province=${encodeURIComponent(p.province)}">${esc(p.province)}</a></td>
      <td><span class="dash-state ${p.president ? '' : 'vacant'}">${esc(p.president || dashboardUI.provinceState(p))}</span></td>
      <td>${p.ambassadeurs ? number(p.ambassadeurs) : 'Aucun'}</td><td>${number(p.membres)}</td><td>${number(p.deputes)}</td><td>${number(p.abonnes)}</td></tr>`));
  table('admin-evolution', ['Mois', 'Inscriptions', 'Abonnements', 'Publications'],
    d.evolution.map(p => row([p.mois, number(p.inscriptions), number(p.abonnements), number(p.publications)])));
  table('admin-profiles', ['Profil', 'Grade', 'Province', 'État', 'Abonnés', 'Nouveaux sur 30 j'],
    d.profils.map(p => row([`${p.prenom} ${p.nom} · ${p.numero}`, GRADE[p.grade], p.province || '—', labels[p.statut], number(p.abonnes), number(p.abonnes_30j)])));
  table('admin-motifs', ['Motif', 'Réponses'], (d.motifs || []).map(m => row([m.libelle,number(m.total)])));
  table('admin-journal', ['Date', 'Compte', 'Action', 'Cible'],
    d.journal.map(a => row([date(a.cree_le), a.acteur, a.action, a.cible || '—'])));
  table('admin-activity', ['Activité', 'État', 'Total'],
    d.activites.map(a => row([a.type, labels[a.statut] || a.statut, number(a.total)])));
}

function renderMembers(data) {
  members = data.rows;
  memberPage = data.page;
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  $('cnt').textContent = `(${number(data.total)})`;
  $('member-page').textContent = `Page ${number(memberPage)} sur ${number(pages)}`;
  $('member-prev').disabled = memberPage <= 1;
  $('member-next').disabled = memberPage >= pages;
  table('tm', ['N°', 'Identité', 'Contact', 'Province', 'Pièce', 'Grade', 'État', 'Actions'], members.map(m => {
    const removed = m.statut === 'supprime';
    const restricted = ['suspendu', 'bloque'].includes(m.statut);
    const grade = removed ? esc(GRADE[m.grade]) : `<select aria-label="Grade du membre ${esc(m.numero)}" data-grade="${esc(m.numero)}">` +
      Object.entries(GRADE).filter(([key]) => key === m.grade || !['depute','gouverneur'].includes(key)).map(([key, text]) => `<option value="${key}"${m.grade === key ? ' selected' : ''}>${text}</option>`).join('') + '</select>';
    let actions = button('Voir l’adhésion', { adhesion: m.numero });
    if (!removed) {
      if (restricted) actions += button('Rétablir', { member: m.numero, action: 'retablir' });
      else actions += button('Valider', { member: m.numero, status: 'valide' }) + button('Refuser', { member: m.numero, status: 'refuse' });
      if (m.statut !== 'suspendu') actions += button('Suspendre', { member: m.numero, action: 'suspendu' });
      if (m.statut !== 'bloque') actions += button('Bloquer', { member: m.numero, action: 'bloque' });
      actions += button('Supprimer le compte', { member: m.numero, action: 'supprime' });
      if (m.statut === 'valide') actions += button('Portefeuille', { wallet: m.numero });
    }
    return `<tr><td>${esc(m.numero)}</td><td>${esc([m.prenom,m.postnom,m.nom].filter(Boolean).join(' '))}</td>
      <td>${esc(m.email)}<br>${esc(m.telephone)}</td><td>${esc(m.province)}<br>${esc(m.region || m.ville)}</td>
      <td>${esc(pieces[m.piece_type])}<br>${esc(m.piece_masque)}<br>${removed ? '' : button('Voir la pièce', { piece: m.numero })}</td>
      <td>${grade}</td><td>${esc(labels[m.statut] || m.statut)}</td><td><div class="admin-table-actions">${removed ? '' : `<a class="btn btn-outline sm" href="relais.html?mode=admin&amp;numero=${encodeURIComponent(m.numero)}">Mini-profil</a>`}${actions || '—'}</div></td></tr>`;
  }));
}

const loaders = {
  overview: ['/api/admin/tableau', dashboard],
  members: ['/api/admin/membres', renderMembers],
  applications: ['/api/admin/candidatures', data => table('tc', ['Membre', 'Fonction / province', 'Profession', 'Motivation', 'Engagement', 'État', 'Actions'],
    data.map(c => `<tr><td>${esc(c.numero)}<br>${esc(c.prenom)} ${esc(c.nom)}</td><td>${esc(GRADE[c.fonction])} · ${esc(c.type_mandat)} · ${esc(c.province)}<br>${esc(c.secteur)}</td>
      <td>${esc(c.profession)}</td><td>${esc(c.motivation)}</td><td>${c.engagement_le ? esc(date(c.engagement_le)) : 'À renouveler'}</td><td>${esc(labels[c.statut] || c.statut)}</td>
      <td><div class="admin-table-actions">${button('Voir le membre', { dossier: c.numero })}${c.statut === 'en_attente' ?
        (c.engagement_le ? button('Valider et certifier', { candidature: c.id, status: 'retenue' }) : '') + button('Refuser', { candidature: c.id, status: 'refusee' }) : ''}</div></td></tr>`))],
  suggestions: ['/api/admin/suggestions', data => table('admin-suggestion-list', ['Date', 'Profil', 'Auteur', 'Suggestion', 'État', 'Action'],
    data.map(s => `<tr><td>${esc(date(s.cree_le))}</td><td>${esc(s.profil)} · ${esc(s.numero)}</td><td>${esc(s.auteur)}</td>
      <td class="admin-suggestion-text">${esc(s.texte)}</td><td>${s.traitee ? 'Traitée' : 'À traiter'}</td>
      <td>${button(s.traitee ? 'Rouvrir' : 'Marquer comme traitée', { suggestion: s.id, done: !s.traitee })}</td></tr>`))],
  articles: ['/api/admin/articles', data => {
    articles = data;
    table('ta', ['Titre', 'Catégorie', 'Auteur', 'État', 'Actions'], data.map(a => `<tr><td>${esc(a.titre)}</td>
      <td>${esc(CAT[a.categorie])}</td><td>${esc(a.auteur || 'La rédaction')}</td><td>${a.publie ? 'Publié' : 'Brouillon'}</td>
      <td><div class="admin-table-actions">${account?.role === 'administrateur' || !a.publie ? button('Modifier', { edit: a.id }) + button('Supprimer', { article: a.id }) : '—'}</div></td></tr>`));
  }]
};

async function load(section) {
  const serial = ++loadId;
  active = section;
  $('err').textContent = '';
  for (const panel of sections) panel.hidden = panel.id !== `admin-${section}`;
  for (const tab of nav) {
    const selected = tab.dataset.section === section;
    tab.classList.toggle('on', selected);
    tab.setAttribute('aria-pressed', String(selected));
  }
  const [route, render] = loaders[section];
  const params = new URLSearchParams({ q: $('member-filter').value.trim(), page: memberPage });
  const endpoint = section === 'members' ? `${route}?${params}` : route;
  if (section === 'members') $('member-prev').disabled = $('member-next').disabled = true;
  try {
    const data = await api(endpoint);
    if (serial === loadId) render(data);
  } catch (problem) { if (serial === loadId) error(problem); }
}

async function openWorkspace(user) {
  account = user;
  $('admin-login').hidden = true;
  $('admin-space').hidden = false;
  $('admin-account').textContent = `${user.nom} · ${labels[user.role]}`;
  $('admin-nav').hidden = user.role !== 'administrateur';
  $('ap').closest('label').hidden = user.role !== 'administrateur';
  await load(user.role === 'administrateur' ? 'overview' : 'articles');
}

$('admin-login').addEventListener('submit', async event => {
  event.preventDefault();
  const submit = event.submitter;
  if (submit) submit.disabled = true;
  $('err').textContent = '';
  try {
    const user = await api('/api/admin/connexion', { email: $('admin-email').value, mot_de_passe: $('admin-password').value });
    $('admin-login').reset();
    await openWorkspace(user);
  } catch (problem) { error(problem); }
  finally { if (submit) submit.disabled = false; }
});

$('admin-logout').addEventListener('click', async () => {
  try { await api('/api/admin/deconnexion', {}); showLogin(); $('err').textContent = ''; }
  catch (problem) { error(problem); }
});

$('member-filter').addEventListener('input', () => {
  memberPage = 1;
  clearTimeout(memberSearchTimer);
  memberSearchTimer = setTimeout(() => { if (active === 'members' && account) load('members'); }, 250);
});
$('member-prev').addEventListener('click', () => { memberPage--; load('members'); });
$('member-next').addEventListener('click', () => { memberPage++; load('members'); });
$('close-piece').addEventListener('click', hidePiece);
$('article-photo-peuple').addEventListener('click', () => { $('ai').value = ARCHIVE_KINSHASA.image; });
$('anew').addEventListener('click', () => { $('af').reset(); $('aid').value = ''; });
$('af').addEventListener('submit', async event => {
  event.preventDefault();
  const submit = event.submitter;
  if (submit) submit.disabled = true;
  try {
    await api('/api/admin/article', {
      id: +$('aid').value || undefined, titre: $('at').value, categorie: $('ac').value,
      image: $('ai').value, document: $('ad').value, resume: $('ar').value, contenu: $('ax').value, publie: $('ap').checked
    });
    $('anew').click();
    await load('articles');
  } catch (problem) { error(problem); }
  finally { if (submit) submit.disabled = false; }
});

$('tm').addEventListener('change', async event => {
  const select = event.target.closest('[data-grade]');
  if (!select) return;
  const member = members.find(m => m.numero === select.dataset.grade);
  select.disabled = true;
  try {
    await api('/api/admin/grade', { numero: member.numero, grade: select.value, province: member.province });
    await load('members');
  } catch (problem) { select.value = member.grade; error(problem); }
  finally { select.disabled = false; }
});

function hideAdhesion() {
  $('adhesion-dossier').hidden = true;
  $('adhesion-details').replaceChildren();
}

async function viewAdhesion(numero) {
  const d = await api('/api/admin/adhesion?numero=' + encodeURIComponent(numero));
  if (!account || active !== 'members') return;
  $('adhesion-details').innerHTML = `<p><b>${esc(d.prenom)} ${esc(d.nom)}</b> · n° ${esc(d.numero)} · ${esc(labels[d.statut])}</p>` +
    (d.accepte_le ? `<p><b>Serment accepté</b> · ${esc(date(d.accepte_le))} · ${esc(d.version)}</p>
      <blockquote>${esc(d.texte)}</blockquote><p>Profil suivi à l’adhésion : ${esc(d.president)}</p>
      <p><b>Motivations</b></p><ul>${d.motifs.map(m => `<li>${esc(m)}</li>`).join('')}</ul>` :
      '<p>Adhésion enregistrée avant la mise en place du serment et du questionnaire.</p>');
  if (d.affiliation) {
    const a = d.affiliation;
    const branche = document.createElement('p');
    branche.textContent = `Branche ${a.code} · ${[a.commune,a.territoire,a.province].filter(Boolean).join(', ')} · Ambassadeur n° ${a.ambassadeur}` +
      (a.parrain ? ` · Parrain n° ${a.parrain}` : '') + (a.active ? '' : ' · Branche clôturée');
    $('adhesion-details').append(branche);
  }
  if (d.notifications) {
    const etats = { attente: 'en attente', envoi: 'en cours', acceptee: 'acceptée par le fournisseur', echec: 'en échec' };
    const notifications = document.createElement('p');
    notifications.textContent = 'Bienvenue · ' + Object.entries(d.notifications)
      .map(([canal, statut]) => `${canal === 'sms' ? 'SMS' : 'E-mail'} : ${etats[statut] || statut}`).join(' · ');
    $('adhesion-details').append(notifications);
  }
  $('adhesion-dossier').hidden = false;
  $('adhesion-dossier').scrollIntoView({ block: 'center' });
}

async function findMember(numero) {
  $('member-filter').value = numero;
  memberPage = 1;
  await load('members');
  await viewAdhesion(numero);
}
$('close-adhesion').addEventListener('click', hideAdhesion);
$('recherche-piece').addEventListener('submit', async event => {
  event.preventDefault();
  try {
    const membre = await api('/api/admin/recherche-piece', { piece: $('numero-piece').value });
    $('numero-piece').value = '';
    await findMember(membre.numero);
  } catch (problem) { error(problem); }
});

async function viewPiece(numero) {
  const query = `?numero=${encodeURIComponent(numero)}`;
  const [detail, response] = await Promise.all([api('/api/admin/membre-detail' + query), fetch('/api/admin/piece' + query)]);
  if (!response.ok) throw Object.assign(new Error('Pièce introuvable ou session expirée.'), { status: response.status });
  const blob = await response.blob();
  if (!account || active !== 'members') return;
  hidePiece();
  pieceUrl = URL.createObjectURL(blob);
  $('pv-i').innerHTML = `<p><b>${esc(detail.prenom)} ${esc(detail.nom)}</b> · ${esc(detail.age)} ans · N° ${esc(detail.piece_numero)}</p>`;
  const view = document.createElement(blob.type === 'application/pdf' ? 'iframe' : 'img');
  view.src = pieceUrl;
  if (view.tagName === 'IFRAME') { view.title = 'Pièce d’identité'; view.style.cssText = 'width:100%;height:520px;border:0'; }
  else view.alt = 'Pièce d’identité';
  $('pv-i').append(view);
  $('pv').style.display = 'block';
  $('pv').scrollIntoView({ block: 'center' });
}

$('admin-space').addEventListener('click', async event => {
  const control = event.target.closest('button');
  if (!control || !account) return;
  const d = control.dataset;
  if (d.section) { hidePiece(); hideAdhesion(); await load(d.section); return; }
  if (!Object.keys(d).length) return;
  control.disabled = true;
  try {
    if (d.piece) return await viewPiece(d.piece);
    if (d.adhesion) return await viewAdhesion(d.adhesion);
    if (d.dossier) return await findMember(d.dossier);
    if (d.edit) {
      const article = articles.find(a => String(a.id) === d.edit);
      if (!article) return;
      for (const [id,key] of Object.entries({ aid:'id', at:'titre', ac:'categorie', ai:'image', ad:'document', ar:'resume', ax:'contenu' })) $(id).value = article[key] || '';
      $('ap').checked = article.publie;
      $('at').focus();
      return;
    }
    if (d.member) {
      if (d.action === 'supprime' && !confirm('Supprimer l’accès à ce compte et retirer son profil public ? Cette décision est définitive depuis le tableau de bord.')) return;
      if (d.action) await api('/api/admin/compte', { numero: d.member, action: d.action });
      else await api('/api/admin/membre', { numero: d.member, statut: d.status });
    }
    if (d.candidature) {
      const verifie = d.status === 'retenue';
      if (verifie && !confirm('Confirmez-vous avoir vérifié manuellement l’identité, la pièce et le dossier de cette personne ?')) return;
      await api('/api/admin/candidature', { id: d.candidature, statut: d.status, verifie });
    }
    if (d.suggestion) await api('/api/admin/suggestion', { id: d.suggestion, traitee: d.done === 'true' });
    if (d.article) {
      if (!confirm('Supprimer cet article ?')) return;
      await api('/api/admin/article/supprimer', { id: d.article });
    }
    if (d.wallet) {
      const values = [];
      for (const label of ['Solde USD à ajuster', 'Crédits SMS à ajuster', 'Crédits e-mail à ajuster']) {
        const value = prompt(label, '0');
        if (value === null) return;
        if (!value.trim() || !Number.isFinite(Number(value))) throw new Error('Montant invalide.');
        values.push(Number(value));
      }
      await api('/api/admin/portefeuille/ajuster', { numero: d.wallet, usd: values[0], sms: values[1], email: values[2] });
    }
    await load(active);
  } catch (problem) { error(problem); }
  finally { control.disabled = false; }
});

$('csv').addEventListener('click', async () => {
  $('csv').disabled = true;
  let results;
  try {
    const params = new URLSearchParams({ q: $('member-filter').value.trim(), export: '1' });
    results = await api('/api/admin/membres?' + params);
  } catch (problem) { error(problem); return; }
  finally { $('csv').disabled = false; }
  if (!account) return;
  const headers = ['numero','prenom','postnom','nom','date_naissance','email','telephone','pays','province','region','ville','piece_type','piece_masque','grade','statut','cree_le'];
  const cell = value => {
    const text = String(value ?? '');
    return '"' + (/^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? "'" : '') + text.replace(/"/g, '""') + '"';
  };
  const csv = [headers.join(','), ...results.map(m => headers.map(key => cell(m[key])).join(','))].join('\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv' }));
  link.download = 'membres-cdd.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

api('/api/admin/session').then(openWorkspace).catch(problem => {
  showLogin();
  if (problem.status !== 401) error(problem);
});

const smsForm = $('admin-sms');
const smsLaunch = smsForm.querySelector('[value=lancer]');
const smsEstimate = smsForm.querySelector('[value=devis]');
let smsKey;
for (const province of PROVINCES) $('sms-province').add(new Option(province,province));
smsForm.addEventListener('input', () => {
  smsKey = null;
  smsLaunch.disabled = true;
  $('admin-sms-etat').textContent = '';
});
smsForm.addEventListener('submit', async event => {
  event.preventDefault();
  const lancer = event.submitter === smsLaunch;
  if (lancer && smsLaunch.disabled) return;
  smsEstimate.disabled = smsLaunch.disabled = true;
  const d = Object.fromEntries(new FormData(smsForm));
  try {
    if (lancer) {
      const r = await api('/api/admin/communications/sms/lancer',{...d,cle:smsKey});
      $('admin-sms-etat').textContent = `Campagne ${r.id} enregistrée pour ${r.total} destinataire(s).`;
      smsKey = null;
    } else {
      const r = await api('/api/admin/communications/sms/devis',d);
      if (JSON.stringify(d)!==JSON.stringify(Object.fromEntries(new FormData(smsForm)))) return;
      $('admin-sms-etat').textContent = `${r.destinataires} destinataire(s) · ${r.credits_sms} crédit(s) · ${r.manque} crédit(s) manquant(s)`;
      if (r.destinataires && !r.manque) {
        smsKey ||= crypto.randomUUID();
        smsLaunch.disabled = false;
      }
    }
  } catch (e) {
    $('admin-sms-etat').textContent = e.message;
  } finally {
    smsEstimate.disabled = false;
  }
});
