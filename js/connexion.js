(() => {
  const form=document.getElementById('f');
  const status=document.getElementById('st');
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const button=event.submitter;
    button.disabled=true;
    status.textContent='';
    try {
      await api('/api/login',{
        numero:document.getElementById('id').value.trim(),
        mot_de_passe:document.getElementById('pw').value
      });
      location.assign('espace.html');
    } catch (error) { status.textContent=error.message; button.disabled=false; }
  });
})();
