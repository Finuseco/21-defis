(() => {
  const $ = id => document.getElementById(id);
  const verification = $('verification-resultat');
  if (verification) {
    const params = new URLSearchParams(location.hash.slice(1));
    const numero = params.get('numero');
    const code = params.get('code');
    if (!numero || !code) { verification.textContent='Scannez le QR code de la fiche pour vérifier son statut.'; return; }
    api('/api/fiche/verifier',{numero,code}).then(f=>{
      verification.textContent=[`Membre n° ${f.numero}`,f.etat,f.grade,f.fonction].filter(Boolean).join(' · ');
    }).catch(error=>{ verification.textContent=error.message; });
    return;
  }
  const imprimer=$('imprimer-fiche');
  imprimer.addEventListener('click',()=>window.print());
  api('/api/moi/fiche').then(f=>{
    $('fiche-contact').textContent=[f.domaine,f.contact].filter(Boolean).join(' · ');
    for(const [label,value] of f.champs) {
      const row=document.createElement('div'), term=document.createElement('dt'), description=document.createElement('dd');
      term.textContent=label; description.textContent=value;
      row.append(term,description); $('fiche-champs').append(row);
    }
    $('fiche-qr').src=f.qr;
    $('fiche-barcode').src=f.barcode;
    $('fiche-numero').textContent=f.numero;
    $('fiche-document').hidden=false;
    $('telecharger-fiche').hidden=false;
    imprimer.hidden=false;
    $('fiche-erreur').hidden=true;
  }).catch(error=>{
    $('fiche-erreur').textContent=error.message;
    if(error.status===401) {
      const link=document.createElement('a');
      link.href='connexion.html'; link.textContent=' Se connecter';
      $('fiche-erreur').append(link);
    }
  });
})();
