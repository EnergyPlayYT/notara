/* Notara Service Worker: offline-Start, CDN-Cache, Erinnerungen */
const SHELL = 'notara-shell-v1', CDN = 'sw-cdn', DATA = 'sw-data';
const FILES = ['./', 'index.html', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'];
const CDN_HOSTS = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('notara-shell-') && k !== SHELL).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin === location.origin) {
    // Netz zuerst, damit Updates sofort ankommen; offline aus dem Cache
    e.respondWith(fetch(r).then(res => {
      if (res.ok) { const cp = res.clone(); caches.open(SHELL).then(c => c.put(r.mode === 'navigate' ? 'index.html' : r, cp)); }
      return res;
    }).catch(() => caches.match(r.mode === 'navigate' ? 'index.html' : r, { ignoreSearch: r.mode === 'navigate' })));
    return;
  }
  if (CDN_HOSTS.includes(u.hostname)) {
    e.respondWith(caches.open(CDN).then(c => c.match(r).then(hit => hit || fetch(r).then(res => { if (res.ok || res.type === 'opaque') c.put(r, res.clone()); return res; }))));
  }
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    const c = cs[0];
    if (c) { c.postMessage({ go: 'cal' }); return c.focus(); }
    return self.clients.openWindow('./?v=cal');
  }));
});

// Hintergrund-Erinnerung (nur installierte App in Chrome/Edge)
const dkey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
async function remind() {
  const c = await caches.open(DATA), res = await c.match('due.json');
  if (!res) return;
  const s = await res.json(), now = new Date(), t = dkey(now);
  if (!s.on || now.getHours() < (s.rh ?? 7)) return;
  const done = await c.match('notified.json').then(x => x ? x.json() : {}).catch(() => ({}));
  if (done.d === t) return;
  const due = s.items.filter(i => i.d === t || (i.d < t && i.td));
  if (!due.length) return;
  await c.put('notified.json', new Response(JSON.stringify({ d: t })));
  await self.registration.showNotification(due.length === 1 ? 'Heute fällig: ' + due[0].t : `${due.length} Aufgaben fällig`, {
    body: due.slice(0, 4).map(i => '• ' + i.t).join('\n'), tag: 'due-' + t, icon: 'icon-192.png', badge: 'icon-192.png'
  });
}
self.addEventListener('periodicsync', e => { if (e.tag === 'sw-remind') e.waitUntil(remind()); });
