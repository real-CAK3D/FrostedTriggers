// Pages come from the network first so updates arrive; big files that never change come from the phone.
const CACHE = 'frosted-triggers-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(clients.claim()));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const fixed = (u.origin === location.origin && (u.pathname.includes('/assets/') || u.pathname.includes('/guns/') || u.pathname.includes('/fx/') || u.pathname.includes('/music/') || u.pathname.endsWith('/sounds.mp3'))) || u.href.includes('/mediapipe-models/');
  if (!fixed && u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    if (fixed) { const hit = await c.match(e.request); if (hit) return hit; }
    try { const r = await fetch(e.request); if (r.ok) c.put(e.request, r.clone()); return r; }
    catch (err) { const hit = await c.match(e.request, { ignoreSearch: true }); if (hit) return hit; throw err; }
  })());
});
