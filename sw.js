// Service worker: app funciona offline. A versão (version.js) renova o cache.
importScripts('version.js');
const CACHE = 'compras-' + APP_VERSION;
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'version.js', 'products.js', 'categories.js', 'firebase.js', 'compras.js', 'analise.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const own = url.origin === location.origin, sdk = url.hostname === 'www.gstatic.com';
  if (!own && !sdk) return; // Firestore/Auth passam direto
  // Arquivos do app: rede primeiro (pega atualização), cache se offline. SDK: cache primeiro.
  e.respondWith(sdk
    ? caches.match(e.request).then(r => r || fetch(e.request).then(res => put(e.request, res)))
    : fetch(e.request, { cache: 'no-cache' }).then(res => put(e.request, res)).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
function put(req, res) {
  if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
  return res;
}
