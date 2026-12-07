/* Service worker CDD ASBL : affiche les notifications push (logo, bannière, lien vers l'article). */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', event => {
  let m = {};
  try { m = event.data ? event.data.json() : {}; } catch { m = { titre: 'CDD ASBL', corps: event.data ? event.data.text() : '' }; }
  const options = {
    body: m.corps || '', icon: m.icone || '/public/images/logo-cdd-asbl.png', badge: '/public/images/logo-cdd-asbl.png',
    tag: m.tag || 'cdd', renotify: false, data: { url: m.url || '/actualites.html' }
  };
  if (m.image) options.image = m.image;
  event.waitUntil(self.registration.showNotification(m.titre || 'CDD ASBL', options));
});

/* Un clic ouvre l'article (jamais un autre site) et réutilise un onglet déjà ouvert. */
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const cible = new URL((event.notification.data && event.notification.data.url) || '/actualites.html', self.location.origin);
  if (cible.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const fenetres = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const f of fenetres) if (f.url === cible.href && 'focus' in f) return f.focus();
    return self.clients.openWindow(cible.href);
  })());
});
