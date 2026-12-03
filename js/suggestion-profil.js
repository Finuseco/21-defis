window.mountSuggestion = (id, target) => {
  const container = document.getElementById(id);
  container.hidden = false;
  container.innerHTML = `<form class="form">
    <h3>Envoyer une suggestion</h3>
    <div class="field"><label for="${id}-texte">Message à l’administration</label>
      <textarea id="${id}-texte" rows="4" maxlength="1000" required></textarea>
    </div>
    <button type="submit" class="btn btn-outline sm">Envoyer</button>
    <p class="hint" role="status"></p>
  </form>`;
  const form = container.querySelector('form');
  const field = form.querySelector('textarea');
  const message = form.querySelector('[role="status"]');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      await api('/api/profil/suggestion', { ...target, texte: field.value });
      form.reset();
      message.textContent = 'Votre suggestion a été transmise.';
    } catch (error) {
      message.textContent = error.message;
      if (error.status === 403) {
        const link = document.createElement('a');
        link.href = 'connexion.html';
        link.textContent = ' Se connecter';
        message.append(link);
      }
    } finally { button.disabled = false; }
  });
};
