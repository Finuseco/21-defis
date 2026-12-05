const sel=document.getElementById('province');PROVINCES.forEach(p=>sel.insertAdjacentHTML('beforeend',`<option>${p}</option>`));
const form=document.getElementById('adhesion-form'),st=document.getElementById('form-status'),fi=document.getElementById('pf'),prev=document.getElementById('pprev');
const ref=new URLSearchParams(location.search).get('d')||'';
if(ref)api('/api/depute?c='+encodeURIComponent(ref)).then(p=>{const b=document.getElementById('parrain');b.style.display='block';b.innerHTML='<i class="fa-solid fa-user-check"></i> Vous rejoignez le mouvement sur l’invitation de <b>'+esc(p.prenom+' '+p.nom)+'</b>, député. Vous le suivrez automatiquement.';}).catch(()=>{});
const invite = new URLSearchParams(location.search);
const codeAmbassadeur = document.getElementById('ambassadeur');
const brancheInfo = document.getElementById('branche-info');
const codeParrain = invite.get('r') || '';
codeAmbassadeur.value = invite.get('amb') || '';
async function showBranch() {
  const code = codeAmbassadeur.value.trim();
  if (!code) return;
  try {
    const branche = await api('/api/adhesion/branche?' + new URLSearchParams({ amb:code, r:codeParrain }));
    if (code === codeAmbassadeur.value.trim()) brancheInfo.textContent =
      [branche.titre,branche.commune,branche.territoire,branche.province].filter(Boolean).join(' · ');
  } catch (error) { if (code === codeAmbassadeur.value.trim()) brancheInfo.textContent = error.message; }
}
codeAmbassadeur.addEventListener('change', showBranch);
showBranch();
const submit = form.querySelector('button[type=submit]');
let options;
submit.disabled = true;
api('/api/adhesion/options').then(data => {
  options = data;
  document.getElementById('serment-texte').textContent = data.serment;
  document.getElementById('motifs-adhesion').replaceChildren(...data.motifs.map(motif => {
    const label = document.createElement('label');
    label.className = 'check';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.name = 'motifs';
    input.value = motif.code;
    const text = document.createElement('span');
    text.textContent = motif.libelle;
    label.append(input, text);
    return label;
  }));
  if (!data.president) {
    st.textContent = 'Les adhésions ouvriront lorsque le profil présidentiel sera configuré.';
    return;
  }
  document.getElementById('suivi-president').textContent = `À mon inscription, je m’abonne au profil présidentiel de ${data.president.nom}.`;
  submit.disabled = false;
}).catch(error => { st.textContent = error.message; });
const toDataUrl=f=>new Promise((ok,ko)=>{const r=new FileReader();r.onload=()=>ok(r.result);r.onerror=ko;r.readAsDataURL(f)});
fi.addEventListener('change',()=>{const f=fi.files[0];prev.style.display='none';if(f&&f.type.startsWith('image/')){prev.src=URL.createObjectURL(f);prev.style.display='block';}});
form.addEventListener('submit',async e=>{
  e.preventDefault();st.style.color='#b3261e';
  if(!form.checkValidity()){st.textContent='Merci de remplir tous les champs obligatoires et de cocher les cases requises.';return;}
  const f=fi.files[0];if(!f){st.textContent='Ajoutez la photo ou le scan de votre pièce d’identité.';return;}
  const portrait = document.getElementById('portrait').files[0];
  if(!portrait || portrait.size>2*1048576){st.textContent='Ajoutez un portrait de 2 Mo maximum.';return;}
  if(f.size>5*1048576){st.textContent='La pièce dépasse 5 Mo.';return;}
  if (!options?.president) return;
  const fields = new FormData(form);
  const d = Object.fromEntries(fields);
  d.parrain = codeParrain;
  d.social = form.dataset.social === 'true';
  d.assistee = invite.get('assistee') === '1';
  d.motifs = fields.getAll('motifs');
  if (!d.motifs.length) { st.textContent = 'Choisissez au moins un motif d’adhésion.'; return; }
  d.serment = fields.has('serment');
  d.suivi_president = fields.has('suivi_president');
  d.serment_version = options.version;delete d.undefined;d.charte=!!d.charte;d.rgpd=!!d.rgpd;d.accepte_messages=!!d.accepte_messages;if(ref)d.d=ref;
  const btn=form.querySelector('button[type=submit]');btn.disabled=true;st.style.color='#1f3a9c';st.textContent='Envoi en cours…';
  try{
    [d.piece_image,d.portrait]=await Promise.all([toDataUrl(f),toDataUrl(portrait)]);
    const j=await api('/api/adhesion',d);
    form.style.display='none';document.getElementById('done').style.display='block';document.getElementById('done-num').textContent=j.numero;
  }catch(err){st.style.color='#b3261e';st.textContent=err.message;btn.disabled=false;}
});
