/* Marginalia service worker — gives the hosted (GitHub Pages) version offline
   support and makes the browser offer "Install app". Deliberately update-friendly:
   the page itself is fetched network-first, so a freshly deployed index.html shows
   up the next time the app is opened online (no stale-cache trap). Cross-origin
   requests — the Anthropic API and the on-device embeddings model from the CDN —
   are never intercepted; they always go straight to the network.

   Bump CACHE_VERSION when you want to guarantee old caches are cleared. */
const CACHE_VERSION = 'marginalia-v1';
const CORE = ['./', './index.html', './manifest.webmanifest',
              './icon-192.png', './icon-512.png', './icon-512-maskable.png'];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE_VERSION).then(c => c.addAll(CORE)).catch(() => {}));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE_VERSION).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url; try { url = new URL(req.url); } catch { return; }
  // Only touch same-origin files. The API, the CDN library and the model weights
  // are cross-origin and must always hit the network.
  if (url.origin !== self.location.origin) return;

  const isPage = req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('.html');
  if (isPage){
    // Network-first: newest deploy wins; fall back to cache when offline.
    e.respondWith((async () => {
      try {
        const net = await fetch(req);
        const c = await caches.open(CACHE_VERSION);
        c.put('./index.html', net.clone()).catch(() => {});
        return net;
      } catch {
        return (await caches.match(req)) || (await caches.match('./index.html')) ||
               (await caches.match('./')) || new Response('Offline', { status: 503 });
      }
    })());
    return;
  }
  // Static same-origin assets (icons, manifest): cache-first.
  e.respondWith((async () => {
    const cached = await caches.match(req);
    if (cached) return cached;
    try {
      const net = await fetch(req);
      const c = await caches.open(CACHE_VERSION);
      c.put(req, net.clone()).catch(() => {});
      return net;
    } catch { return cached || new Response('', { status: 504 }); }
  })());
});
