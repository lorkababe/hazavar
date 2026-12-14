// HazaVár: az oldalak mindig a legfrissebb változatból jönnek, a képek a telefonon maradnak, így gyorsan indul és net nélkül is megnyílik
// A képek gyorsítótárát egy manifest tartja naprakészen: ami a kiszolgálón megváltozott, azt a service worker eldobja, a többit megtartja
const PAGES = 'hazavar-pages-v2', IMGS = 'hazavar-img-v16', MKEY = '__img-manifest__';
self.addEventListener('install', e => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('hazavar-') && k !== PAGES && k !== IMGS).map(k => caches.delete(k))))
    .then(() => syncImgs()).then(() => self.clients.claim())
));

let syncAt = 0, syncing = null;
function syncImgs(force) {
  const now = Date.now();
  if (syncing) return syncing;
  if (!force && now - syncAt < 60000) return Promise.resolve();
  syncAt = now;
  syncing = (async () => {
    try {
      const res = await fetch('img/manifest.json?t=' + now, { cache: 'no-store' });
      if (!res.ok) return;
      const fresh = await res.json();
      const c = await caches.open(IMGS);
      const old = await c.match(MKEY);
      const prev = old ? await old.json() : null;
      if (prev) {
        const gone = Object.keys(prev).filter(k => fresh[k] !== prev[k]);
        await Promise.all(gone.map(k => c.delete(new URL(k, self.registration.scope).href, { ignoreSearch: true })));
        if (gone.length) {
          const cl = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
          cl.forEach(x => x.postMessage({ hv: 'imgs-updated', n: gone.length }));
        }
      }
      await c.put(MKEY, new Response(JSON.stringify(fresh), { headers: { 'content-type': 'application/json' } }));
    } catch (e) {}
    finally { syncing = null; }
  })();
  return syncing;
}

self.addEventListener('message', e => { if (e.data === 'sync-imgs') syncImgs(true); });

self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url); if (url.origin !== location.origin) return;
  if (url.pathname.endsWith('/img/manifest.json')) return;
  const isPage = req.mode === 'navigate' || /\.html?$/.test(url.pathname) || url.pathname.endsWith('/');
  if (isPage) {
    // hálózat először, ha nincs net, a legutóbbi mentett változat; közben megnézzük, mely képek változtak
    e.waitUntil(syncImgs());
    e.respondWith(fetch(req, { cache: 'no-cache' }).then(r => { if (r.ok) { const c = r.clone(); caches.open(PAGES).then(x => x.put(req, c)); } return r; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
    return;
  }
  if (/\/img\/|\.(png|jpe?g|webp|svg|mp3|ogg)$/.test(url.pathname)) {
    // képek és hangok: ami már megvan, azonnal jön, közben a háttérben frissül
    e.respondWith(caches.open(IMGS).then(c => c.match(req).then(hit => {
      if (hit) { return hit; }
      return fetch(req).then(r => { if (r.ok) c.put(req, r.clone()); return r; })
        .catch(() => new Response('', { status: 504, statusText: 'nincs halozat' }));
    })));
  }
});
// értesítésre kattintva a játék kerül előre
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(l => { const c = l.find(x => 'focus' in x); return c ? c.focus() : self.clients.openWindow('./'); }));
});
