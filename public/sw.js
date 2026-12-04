// CLINIC 360 — service worker: la app abre sin conexión; los datos los maneja Firestore (caché offline propia).
const CACHE = 'clinic360-v10';
const SHELL = ['./', './index.html', './cloud.js', './firebase-config.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Nunca interceptar Firestore/Auth (tráfico de datos en vivo)
  if (/googleapis\.com|firebaseio|identitytoolkit|securetoken/.test(u.host)) return;
  // Librerías versionadas (Firebase SDK, jsPDF, fuentes): caché primero
  if (/gstatic\.com|cdnjs\.cloudflare\.com|fonts\.googleapis\.com/.test(u.host)) {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => { const cp = res.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); return res; })));
    return;
  }
  // Archivos de la app: red primero, caché si no hay conexión
  if (u.origin === location.origin) {
    e.respondWith(fetch(e.request, { cache: 'no-store' }).then(res => { const cp = res.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); return res; }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html'))));
  }
});
