/**
 * Dauntless Scheduler v3.0.0 — Service Worker
 * 每次修改任何靜態資源（CSS/JS/JSON/Icon）皆須同步遞增 CACHE_NAME 與 index.html ?v=
 */
const CACHE_NAME = 'ds-v3.0.1';

const STATIC_ASSETS = [
  './',
  './index.html',
  './ui/tsaa_tokens.css?v=9',
  './style.css?v=9',
  './config.js?v=9',
  './cors-proxy-helper.js?v=9',
  './scheduler-core.js?v=9',
  './app.js?v=9',
  './manifest.json?v=9',
  './icons/icon-192.png?v=9',
  './icons/apple-touch-icon.png?v=9',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  // 嚴格只處理同源靜態資源；絕不攔截或快取 Google Sheets CSV、TaiwanCalendar JSON、GAS API 或字型
  if (url.origin !== self.location.origin) return;

  // config.js 與頁面導覽採 Network-First，確保端點與新版本即時生效
  if (event.request.mode === 'navigate' || url.pathname.endsWith('/config.js') || url.pathname.endsWith('/index.html')) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(event.request, clone));
          }
          return res;
        })
        .catch(() => caches.match(event.request).then((c) => c || caches.match('./index.html')))
    );
    return;
  }

  // 其餘帶 ?v= 版號之靜態檔採 Cache-First，球場弱網秒開
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, clone));
        }
        return res;
      });
    })
  );
});
