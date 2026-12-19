'use strict';
/* gemgem service worker — installable PWA shell.
   HTML/navigations: network-first (new pushes take effect immediately when
   online; cache is only the offline fallback). Same-origin assets:
   stale-while-revalidate. Cross-origin traffic (Firebase, dictionary API…)
   is never intercepted. Bump CACHE_VERSION on breaking shell changes. */
const CACHE_VERSION = 'gemgem-pwa-v27';

const CORE = [
  './',
  './index.html',
  './chat.html',
  './chess.html',
  './xiangqi.html',
  './caro.html',
  './ngua.html',
  './battleship.html',
  './xidach.html',
  './wordchain.html',
  './oanquan.html',
  './phom.html',
  './maybay.html',
  './doan-so.html',
  './doan-chuoi.html',
  './nhanvat.html',
  './doan-tuong.html',
  './goiy.html',
  './xuyen-the-ky.html',
  './poker.html',
  './relay.js',
  './chat.js',
  './favdot.js',
  './wordlist.js',
  './logo.svg',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(CORE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // cross-origin: hands off

  const isHTML = req.mode === 'navigate' ||
    (req.headers.get('accept') || '').indexOf('text/html') !== -1;

  if (isHTML) {
    // Network-first: freshest page wins online, cache only when offline.
    event.respondWith(
      fetch(req).then((res) => {
        const copy = res.clone();
        caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy));
        return res;
      }).catch(() =>
        caches.match(req).then((hit) => hit || caches.match('./index.html'))
      )
    );
    return;
  }

  // Same-origin assets: stale-while-revalidate.
  event.respondWith(
    caches.match(req).then((hit) => {
      const network = fetch(req).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => hit);
      return hit || network;
    })
  );
});

/* ---- Web Push: thông báo tin nhắn mới của phòng chat cộng đồng (Matrix) ---- */
self.addEventListener('push', (event) => {
  let payload = {};
  if (event.data) {
    try { payload = event.data.json(); }
    catch (e) { payload = { body: event.data.text() }; }
  }
  const jobs = [
    self.registration.showNotification(payload.title || 'gemgem Chat', {
      body: payload.body || '',
      icon: './icon-192.png',
      badge: './icon-192.png',
      tag: 'gemgem-matrix-chat',
      data: { url: './chat.html' }
    })
  ];
  if (typeof payload.unread === 'number' && self.navigator && self.navigator.setAppBadge) {
    jobs.push(Promise.resolve().then(() => self.navigator.setAppBadge(payload.unread)).catch(() => {}));
  }
  event.waitUntil(Promise.all(jobs));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const jobs = [];
  if (self.navigator && self.navigator.clearAppBadge) {
    jobs.push(Promise.resolve().then(() => self.navigator.clearAppBadge()).catch(() => {}));
  }
  jobs.push(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (let i = 0; i < windowClients.length; i++) {
        const client = windowClients[i];
        if (client.url && client.url.indexOf('chat.html') !== -1 && 'focus' in client) {
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow('./chat.html');
      return null;
    })
  );
  event.waitUntil(Promise.all(jobs));
});
