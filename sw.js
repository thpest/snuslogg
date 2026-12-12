// Gjør at appen åpner uten nett. Nett først, så siste lagrede kopi.
const CACHE = 'snuslogg-2';
const FILER = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILER)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    // no-cache: spør alltid tjeneren om fila er endret, så en ny versjon ikke blir liggende bak nettleserens mellomlager.
    fetch(e.request, { cache: 'no-cache' }).then(svar => {
      if (svar.ok) { const kopi = svar.clone(); caches.open(CACHE).then(c => c.put(e.request, kopi)); }
      return svar;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
