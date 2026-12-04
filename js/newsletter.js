(() => {
  const $=id=>document.getElementById(id);
  const form=$('newsletter-form');
  const message=$('newsletter-message');
  const params=new URLSearchParams(location.hash.slice(1));
  async function submit(button,path,data,success) {
    button.disabled=true;
    message.textContent='';
    try { await api('/api/newsletter/'+path,data); message.textContent=success; return true; }
    catch(error) { message.textContent=error.message; return false; }
    finally { button.disabled=false; }
  }
  if(params.has('confirmer') || params.has('desabonner')) {
    const confirmation=params.has('confirmer');
    form.hidden=true;
    const panel=$('newsletter-action');
    panel.hidden=false;
    $('newsletter-action-title').textContent=confirmation?'Confirmer votre inscription':'Se désabonner de la newsletter';
    const button=$('newsletter-action-button');
    button.textContent=confirmation?'Confirmer':'Me désabonner';
    button.addEventListener('click',async()=>{
      const data=confirmation?{code:params.get('confirmer')}:{id:params.get('desabonner'),code:params.get('code')};
      if(await submit(button,confirmation?'confirmer':'desabonner',data,confirmation?'Votre inscription est confirmée.':'Votre désabonnement est enregistré.')) {
        panel.hidden=true;
        history.replaceState(null,'',location.pathname);
      }
    });
    return;
  }
  api('/api/moi').then(d=>{if(d.membre?.email){$('newsletter-email').value=d.membre.email;$('newsletter-email').readOnly=true;}}).catch(()=>{});
  form.addEventListener('submit',event=>{
    event.preventDefault();
    submit(event.submitter,'inscrire',{email:$('newsletter-email').value,consentement:$('newsletter-consentement').checked},
      'Si une confirmation est nécessaire, vérifiez votre boîte de réception.');
  });
})();
