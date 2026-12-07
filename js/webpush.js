/* Bouton « Recevoir les actualités » : abonnement aux notifications du navigateur (Web Push). */
function demarrer() {
  const bouton = document.getElementById('webpush-btn');
  if (!bouton || !('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;
  const cle64 = s => { const p = '='.repeat((4 - s.length % 4) % 4); const b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
  const etat = (texte, actif) => { bouton.textContent = texte; bouton.dataset.actif = actif ? '1' : '0'; bouton.hidden = false; };

  async function abonnement() { const r = await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready; return r.pushManager.getSubscription(); }
  async function activer() {
    const { cle } = await api('/api/webpush/cle');
    if (await Notification.requestPermission() !== 'granted') { etat('Notifications refusées dans le navigateur', false); return; }
    const reg = await navigator.serviceWorker.ready;
    const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cle64(cle) });
    await api('/api/webpush/abonner', s.toJSON());
    etat('🔔 Notifications activées', true);
  }
  async function desactiver(s) {
    await api('/api/webpush/desabonner', { endpoint: s.endpoint }).catch(() => {});
    await s.unsubscribe(); etat('🔔 Recevoir les actualités', false);
  }
  api('/api/webpush/cle').then(async () => {          // 503 : notifications non configurées sur le serveur, le bouton reste caché
    const s = await abonnement();
    etat(s ? '🔔 Notifications activées' : '🔔 Recevoir les actualités', !!s);
    bouton.addEventListener('click', async () => {
      bouton.disabled = true;
      try { const s2 = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); s2 ? await desactiver(s2) : await activer(); }
      catch { etat('Impossible d’activer les notifications', false); }
      bouton.disabled = false;
    });
  }).catch(() => {});
}
window.addEventListener('load', demarrer);
