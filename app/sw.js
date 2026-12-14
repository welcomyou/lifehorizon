// Service worker LifeHorizon — PWA cài lên màn hình chính, mở được khi offline.
// - Điều hướng (index.html): mạng trước để luôn dùng bản mới, offline dùng cache
// - File tĩnh (js/icon/manifest): cache-first stale-while-revalidate
//   (script có ?v=… đổi mỗi bản deploy → tự tải bản mới, không kẹt cache cũ)
const VERSION = 'v1.0.2';
const CACHE = `lifehorizon-${VERSION}`;
const PRECACHE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './core/market-history.js?v=4',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.allSettled(PRECACHE.map(u => cache.add(u)));
    self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;

  // Không lưu API hồ sơ. Khi chạy bằng .bat, luôn đọc mã từ máy chủ local.
  if (url.pathname.startsWith('/api/')) return;
  if (['localhost','127.0.0.1'].includes(url.hostname) && e.request.destination === 'script') {
    e.respondWith(fetch(e.request, {cache:'no-cache'}).then(async res => {
      if(res.ok) await (await caches.open(CACHE)).put(e.request,res.clone()).catch(()=>{});
      return res;
    }).catch(()=>caches.match(e.request).then(hit=>hit||Response.error())));
    return;
  }

  // Điều hướng: mạng trước, offline rơi về bản cache
  if (e.request.mode === 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      try {
        const res = await fetch(e.request);
        cache.put('./index.html', res.clone());
        return res;
      } catch {
        return (await cache.match('./index.html')) || Response.error();
      }
    })());
    return;
  }

  // Tĩnh: trả cache ngay + cập nhật nền
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(e.request);
    const refresh = fetch(e.request).then((res) => {
      if (res && res.ok) cache.put(e.request, res.clone());
      return res;
    }).catch(() => null);
    return cached || (await refresh) || Response.error();
  })());
});
