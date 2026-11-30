// Ghost Operator service worker (task 6.5). It only does two things: show the
// call alert the server pushes, and open the signed review link when the owner
// taps it. It caches nothing and makes no network requests of its own.

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = {};
  }
  const title = typeof data.title === 'string' ? data.title : 'A caller is on hold';
  const body = typeof data.body === 'string' ? data.body : 'Open the review card to decide.';
  const url = typeof data.url === 'string' ? data.url : '/owner.html';
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      data: { url },
      tag: 'ghost-operator-call',
      renotify: true,
      requireInteraction: true,
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const raw = event.notification.data && event.notification.data.url;
  let target = new URL('/owner.html', self.location.origin);
  try {
    const candidate = new URL(raw, self.location.origin);
    // Only this site's own pages open from a notification.
    if (candidate.origin === self.location.origin) target = candidate;
  } catch (e) {
    // keep the owner page
  }
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const w of windows) {
        if (new URL(w.url).origin === self.location.origin && 'navigate' in w) {
          return w.navigate(target.href).then((c) => (c ? c.focus() : undefined));
        }
      }
      return self.clients.openWindow(target.href);
    }),
  );
});
