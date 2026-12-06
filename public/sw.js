// Service worker de la caisse : garde sur l'appareil les pages de la caisse
// (/pos, dépenses, achats, piscine) et leurs fichiers, pour qu'elles s'ouvrent sans internet.
// Les données (ventes, dépenses, achats) notées hors connexion sont gardées par
// la page elle-même et envoyées dès le retour de la connexion.
const VERSION = 'caisse-v2';
const PAGES = ['/pos', '/pos/depenses', '/pos/achats', '/pos/piscine'];
const ASSETS = ['/receipt-logo-thermal.png', '/demo-logo.jpg', '/logo-massagui.jpg', '/logo-mark.png'];

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (name !== VERSION) await caches.delete(name);
      await self.clients.claim();
    })(),
  );
});

const isStatic = (url) => url.pathname.startsWith('/_next/static/') || ASSETS.includes(url.pathname);

// Garde une page de la caisse, puis tous les fichiers /_next/static qu'elle cite.
async function savePage(cache, path) {
  const res = await fetch(path, { credentials: 'same-origin', cache: 'no-store' });
  // Pas connecté (renvoi vers /login) : on ne garde rien.
  if (!res.ok || res.redirected || new URL(res.url).pathname !== path) return;
  const html = await res.clone().text();
  await cache.put(path, res);
  const files = new Set(html.match(/\/_next\/static\/[^"'\\\s)]+/g) || []);
  await Promise.all(
    [...files].map(async (f) => {
      if (await cache.match(f)) return;
      try {
        const r = await fetch(f);
        if (r.ok) await cache.put(f, r);
      } catch {
        /* réessayé à la prochaine visite */
      }
    }),
  );
}

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'warm') {
    // La page en ligne demande de préparer la caisse hors connexion.
    event.waitUntil(
      (async () => {
        const cache = await caches.open(VERSION);
        for (const f of [...(data.files || []), ...ASSETS]) {
          try {
            if (!(await cache.match(f))) {
              const r = await fetch(f);
              if (r.ok) await cache.put(f, r);
            }
          } catch {
            /* ignoré */
          }
        }
        for (const p of PAGES) {
          try {
            await savePage(cache, p);
          } catch {
            /* hors ligne */
          }
        }
      })(),
    );
  } else if (data.type === 'forget') {
    // Déconnexion : la caisse d'un autre utilisateur ne doit pas rester sur l'appareil.
    event.waitUntil(caches.delete(VERSION));
  }
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Fichiers de l'application (noms uniques par version) : d'abord le cache.
  if (isStatic(url)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(VERSION);
        const hit = await cache.match(url.pathname);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(url.pathname, res.clone());
        return res;
      })(),
    );
    return;
  }

  // Pages de la caisse : d'abord le réseau (données fraîches), le cache si pas d'internet.
  if (req.mode === 'navigate' && PAGES.includes(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(VERSION);
        try {
          const res = await fetch(req);
          if (res.ok && !res.redirected) cache.put(url.pathname, res.clone());
          return res;
        } catch {
          const hit = await cache.match(url.pathname);
          if (hit) return hit;
          return new Response(
            '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Hors connexion</title><body style="font-family:sans-serif;padding:24px"><h1>Pas de connexion</h1><p>Cette page n’a pas encore été ouverte avec internet sur cet appareil. Ouvrez la caisse une fois avec internet : elle marchera ensuite sans connexion.</p><p><a href="/pos">Ouvrir la caisse</a></p>',
            { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
          );
        }
      })(),
    );
  }
});
