const socialPanel = document.querySelector('[data-social-action]');
if (socialPanel) {
  const action = socialPanel.dataset.socialAction;
  const buttons = socialPanel.querySelector('.social-auth-buttons');
  const status = socialPanel.querySelector('.social-auth-message');
  const params = new URLSearchParams(location.search);
  const names = { google:'Google', facebook:'Facebook' };
  const messages = {
    lie:'Le compte est maintenant associé.',
    conflit:'Ce compte social ou un compte de ce fournisseur est déjà associé.',
    expire:'Cette demande a expiré. Relancez la connexion.',
    annule:'Connexion annulée.',
    echec:'Le fournisseur n’a pas pu confirmer votre connexion. Réessayez.',
    indisponible:'Ce compte membre est indisponible.'
  };

  function socialMessage(text) {
    status.textContent = text;
    status.hidden = false;
    socialPanel.hidden = false;
  }

  if (messages[params.get('social')]) socialMessage(messages[params.get('social')]);
  api('/api/social/options').then(({fournisseurs,lies,adhesion}) => {
    if (action === 'adhesion' && params.get('social') === 'adhesion') {
      if (adhesion) {
        const form = document.getElementById('adhesion-form');
        form.dataset.social = 'true';
        for (const field of ['prenom','nom','email']) {
          if (adhesion[field] && !form.elements.namedItem(field).value)
            form.elements.namedItem(field).value = adhesion[field];
        }
        socialMessage(`${names[adhesion.fournisseur]} a confirmé votre connexion. Complétez votre adhésion ci-dessous. Si vous avez déjà un numéro de membre, connectez-vous avec ce numéro pour associer votre compte.`);
        return;
      }
      socialMessage('La connexion sociale a expiré. Recommencez ou remplissez le formulaire manuellement.');
    }
    for (const fournisseur of fournisseurs) {
      if (!names[fournisseur]) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-outline sm';
      const linked = action === 'lier' && lies.includes(fournisseur);
      button.textContent = linked ? `${names[fournisseur]} associé` :
        `${action === 'lier' ? 'Associer' : 'Continuer avec'} ${names[fournisseur]}`;
      button.disabled = linked;
      button.onclick = async () => {
        button.disabled = true;
        try {
          const invitation = Object.fromEntries(['amb','r','d'].map(key => [key,params.get(key)]));
          const response = await api('/api/social/demarrer',{fournisseur,action,invitation});
          location.assign(response.url);
        } catch (error) {
          socialMessage(error.message);
          button.disabled = false;
        }
      };
      buttons.append(button);
    }
    if (buttons.childElementCount) {
      buttons.hidden = false;
      socialPanel.hidden = false;
    }
  }).catch(() => {});
}
