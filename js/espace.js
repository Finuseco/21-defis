const $=id=>document.getElementById(id);
const dep=(d,suivi)=>`<div class="dep"><div class="av" style="${d.photo?`background-image:url('${esc(d.photo)}')`:''}">${d.photo?'':esc((d.prenom[0]||'')+(d.nom[0]||''))}</div><div class="grow"><h3>${esc(d.prenom)} ${esc(d.nom)}</h3><small>${GRADE[d.grade]||''} · ${esc(d.province||'')} · <span data-ab="${d.numero}">${d.abonnes}</span> abonné(s)</small></div><button class="btn ${suivi?'btn-outline':'btn-red'} sm" data-s="${d.numero}" data-on="${suivi?1:0}">${suivi?'Abonné':'Suivre'}</button></div>`;
async function init(){
 let d;try{d=await api('/api/moi')}catch(e){if(e.status===401){location.href='connexion.html';return}$('err').textContent=e.message;return}
 const m=d.membre;
 api('/api/relais/invitation').then(({branche,code_parrain})=>{
  if(branche) $('inviter-membre').href='adhesion.html?'+new URLSearchParams({amb:branche.code,r:code_parrain,assistee:1});
 }).catch(()=>{});
 api('/api/ressources').then(()=>{$('lien-ressources').hidden=false}).catch(()=>{});
 $('ma-nationalite').value=m.nationalite || '';
 $('mon-contact').textContent = m.telephone ? `Téléphone · +${m.telephone}` : '';
 $('espace-couverture').innerHTML=dashboardUI.cover();
 $('mon-nom').textContent=[m.prenom,m.postnom,m.nom].filter(Boolean).join(' ');
 $('mon-grade').textContent=[GRADE[m.grade],m.province].filter(Boolean).join(' · ');
 $('mon-initiales').textContent=[m.prenom,m.nom].map(part=>part?.[0]||'').join('');
 if (m.photo) { $('mon-portrait').src=m.photo; $('mon-portrait').hidden=false; $('mon-initiales').hidden=true; }
 dashboardUI.metrics($('espace-indicateurs'),[['Mes abonnements',d.suivis.length,'people'],
  ['Députés de ma province',d.deputes_province.length,'pin'],
  ['Membres validés dans ma province', d.ma_province?.membres ?? '—','shield'],
  ['Mon numéro',String(m.numero),'file']]);
 $('app').style.display='block';$('consent').checked=!!m.accepte_messages;
 $('c-num').textContent=m.numero;$('c-name').textContent=m.prenom+' '+m.nom;
 $('c-meta').textContent=GRADE[m.grade]+(m.province?' · '+m.province:'');
 const st=$('c-st');st.textContent=m.statut==='valide'?'Membre validé':m.statut==='refuse'?'Adhésion refusée':'En attente de validation';st.className='mc-status'+(m.statut==='valide'?' ok':'');
 $('s-m').textContent=d.stats.membres.toLocaleString('fr-FR');$('s-d').textContent=d.stats.deputes.toLocaleString('fr-FR');
 if(d.ma_province)$('s-prov').innerHTML=`<b>${esc(m.province)}</b> : ${d.ma_province.membres} membre(s), ${d.ma_province.deputes} député(s).`;
 const c=d.candidature;$('cand-t').innerHTML=m.grade!=='membre'?`Vous êtes <b>${GRADE[m.grade]}</b>.`:c?`Candidature (${esc(c.province)}) : <b>${{en_attente:'en cours d’examen',retenue:'retenue',refusee:'non retenue'}[c.statut]}</b>.`:`<a href="devenir-depute.html" style="color:var(--blue);font-weight:700">Déposer ma candidature</a> pour représenter le parti.`;
 if(m.grade!=='membre'){$('prof').style.display='block';$('nb-abo').textContent=d.abonnes;}
 if (m.grade === 'depute' && m.statut === 'valide') {
  const link = document.createElement('a');
  link.className = 'btn btn-outline sm';
  link.href = 'devenir-depute.html';
  link.textContent = 'Demander le grade de gouverneur';
  $('cand').append(link);
 }
 if (c && m.grade !== 'membre') {
  $('cand-t').textContent += ` · Dernière demande (${GRADE[c.fonction] || 'Député'}) : ${{en_attente:'en cours d’examen',retenue:'retenue',refusee:'refusée'}[c.statut]}`;
 }
 const suivis=new Set(d.suivis.map(x=>x.numero));
 $('t-prov').innerHTML=m.province?(d.deputes_province.length?`<div class="grid">${d.deputes_province.map(x=>dep(x,suivis.has(x.numero))).join('')}</div>`:'<p>Aucun député dans votre province pour le moment.</p>'):'<p>Aucune province renseignée sur votre profil.</p>';
 $('t-suivis').innerHTML=d.suivis.length?`<div class="grid">${d.suivis.map(x=>dep(x,true)).join('')}</div>`:'<p>Vous ne suivez encore aucun député. Découvrez-les dans <a href="deputes.html" style="color:var(--blue);font-weight:700">la liste des députés</a>.</p>';
 try {
  const { defis, chemin } = await api('/api/defis');
  const illustrations = {
   2: { file: 'paix', alt: 'Illustration pour la paix au Congo' },
   5: { file: 'enfants', alt: 'Illustration sur l’avenir des enfants congolais' },
   21: { file: 'peuple', alt: 'Illustration sur le peuple congolais' }
  };
  $('t-defis').innerHTML = defis.map(defi => {
   const image = illustrations[defi.n];
   const illustration = image ? `<img class="defi-illustration" src="public/images/${image.file}.svg" alt="${image.alt}" loading="lazy">` : '';
   return `<div class="defi-item"><b>${String(defi.n).padStart(2, '0')}</b><div><h3>${esc(defi.titre)}</h3><p>${esc(defi.texte)}</p>${illustration}</div></div>`;
  }).join('');
  $('t-chemin').innerHTML=chemin.map(p=>`<p style="margin-bottom:14px">${esc(p)}</p>`).join('')}
 catch(e){$('t-defis').innerHTML=`<div class="card lock"><div class="ico"><i class="fa-solid fa-lock"></i></div><h3>Défis réservés aux membres validés</h3><p>${esc(e.message)}</p></div>`}
}
document.addEventListener('click',async e=>{
 const t=e.target.closest('.tabs button');if(t){document.querySelectorAll('.tabs button').forEach(b=>b.classList.toggle('on',b===t));['defis','chemin','prov','suivis'].forEach(k=>$('t-'+k).style.display=k===t.dataset.t?'block':'none');return}
 const s=e.target.closest('button[data-s]');if(s){try{const r=await api('/api/suivre',{numero:+s.dataset.s,suivre:s.dataset.on!=='1'});const on=s.dataset.on!=='1';s.dataset.on=on?1:0;s.textContent=on?'Abonné':'Suivre';s.className='btn '+(on?'btn-outline':'btn-red')+' sm';document.querySelectorAll(`[data-ab="${s.dataset.s}"]`).forEach(x=>x.textContent=r.abonnes)}catch(x){alert(x.message)}}});
$('out').onclick=async()=>{await api('/api/logout',{});location.href='index.html'};
$('consent').onchange=async()=>{try{await api('/api/moi/consentement',{accepte_messages:$('consent').checked})}catch(e){alert(e.message)}};
init();


$('modifier-portrait').addEventListener('submit', async event => {
 event.preventDefault();
 const file = $('nouveau-portrait').files[0];
 const status = $('portrait-status');
 if (!file || file.size>2*1048576) { status.textContent='Choisissez une photo de 2 Mo maximum.'; return; }
 const button = event.submitter;
 button.disabled = true;
 try {
  const photo = await new Promise((resolve,reject) => {
   const reader = new FileReader();
   reader.onload = () => resolve(reader.result);
   reader.onerror = reject;
   reader.readAsDataURL(file);
  });
  const result = await api('/api/moi/portrait',{photo});
  $('mon-portrait').src = result.photo + '?v=' + Date.now();
  $('mon-portrait').hidden = false;
  $('mon-initiales').hidden = true;
  $('nouveau-portrait').value = '';
  status.textContent = 'Photo enregistrée.';
 } catch(error) { status.textContent = error.message || 'La photo ne peut pas être lue.'; }
 finally { button.disabled = false; }
});


$('modifier-nationalite').addEventListener('submit',async event=>{
 event.preventDefault();
 const button=event.submitter;
 button.disabled=true;
 try {
  const result=await api('/api/moi/nationalite',{nationalite:$('ma-nationalite').value});
  $('ma-nationalite').value=result.nationalite;
  $('nationalite-status').textContent='Nationalité enregistrée sur votre fiche.';
 } catch(error) { $('nationalite-status').textContent=error.message; }
 finally { button.disabled=false; }
});
