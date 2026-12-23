/* 바뀌지 않는 파일(버전이 붙은 스크립트·글꼴·그림)은 한 번 받아 두고 다시 묻지 않는다. 화면 주소와 서버 자료는 건드리지 않는다 */
const C = 'moj-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  const mine = u.origin === location.origin, font = u.hostname === 'cdn.jsdelivr.net' && u.pathname.includes('/pretendard@');
  if (!(font || (mine && (u.searchParams.has('v') || /\/(vendor|fig)\//.test(u.pathname))))) return;
  e.respondWith((async () => {
    const c = await caches.open(C), hit = await c.match(e.request); if (hit) return hit;
    const r = await fetch(e.request);
    if (r.ok && r.status === 200) {
      const copy = r.clone();
      e.waitUntil((async () => {
        if (mine && u.searchParams.has('v')) for (const k of await c.keys()) { const x = new URL(k.url); if (x.origin === u.origin && x.pathname === u.pathname && x.search !== u.search) await c.delete(k); }
        await c.put(e.request, copy);
      })());
    }
    return r;
  })());
});
