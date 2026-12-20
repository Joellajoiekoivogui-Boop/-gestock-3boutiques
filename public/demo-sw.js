// Service worker de la DÉMO : garde demo.html et ses fichiers sur l'appareil
// pour qu'elle s'ouvre et fonctionne entièrement sans internet.
// Portée limitée à /demo… : il ne touche pas au service worker de la caisse (/sw.js).
const VERSION = 'demo-v6';
const FILES = [
  '/demo.html', '/demo-qrcode.js', '/demo-jspdf.min.js', '/demo-jspdf-autotable.min.js',
  '/demo-receipt-parse.js', '/demo-excel.js', '/demo-pdf.min.mjs', '/pdf.worker.min.mjs', '/demo-logo.jpg', '/demo-logo-thermal.png', '/logo-mark.png',
  '/demo-fonts/inter-latin-400-normal.woff2', '/demo-fonts/inter-latin-500-normal.woff2',
  '/demo-fonts/inter-latin-600-normal.woff2', '/demo-fonts/inter-latin-700-normal.woff2',
  '/demo-fonts/montserrat-latin-700-normal.woff2', '/demo-fonts/montserrat-latin-800-normal.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await Promise.all(FILES.map(async (f) => { try { const r = await fetch(f, { cache: 'no-store' }); if (r.ok) await cache.put(f, r); } catch { /* réessayé plus tard */ } }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith('demo-') && name !== VERSION) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const key = url.pathname === '/demo' ? '/demo.html' : url.pathname;
  if (!FILES.includes(key)) return;
  // D'abord le réseau (dernière version de la démo), le cache si pas d'internet.
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    try {
      const res = await fetch(req, { cache: 'no-store' });
      if (res.ok) cache.put(key, res.clone());
      return res;
    } catch {
      const hit = await cache.match(key);
      if (hit) return hit;
      throw new Error('hors connexion');
    }
  })());
});
