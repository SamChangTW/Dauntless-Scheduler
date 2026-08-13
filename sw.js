/**
 * Dauntless Scheduler v2.7.4 — Service Worker
 * 提供靜態資源預快取，支援 PWA 離線使用（#8）
 */

// ⚠ 每次修改任何靜態資源（CSS/JS/JSON）都必須同步遞增此版本，
//    否則已安裝的 PWA 會持續讀取舊快取
const CACHE_NAME = 'ds-v2.7.6-fix1';

// 需預快取的靜態資源清單
const STATIC_ASSETS = [
    './',
    './index.html',
    './config.js',
    './cors-proxy-helper.js',
    './app.js',
    './style.css',
    './modal.css',
    './theme.css',
    './manifest.json',
    './ui/tsaa_tokens.css',
    './ui/scheduler.css',
    './ui/theme-loader.js',
    './ui/tsaa_theme.json'
];

// install：預快取所有靜態資源
self.addEventListener('install', e => {
    e.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(STATIC_ASSETS))
            .then(() => self.skipWaiting())
    );
});

// activate：刪除舊版快取
self.addEventListener('activate', e => {
    e.waitUntil(
        caches.keys().then(keys =>
            Promise.all(
                keys
                    .filter(key => key !== CACHE_NAME)
                    .map(key => caches.delete(key))
            )
        ).then(() => self.clients.claim())
    );
});

// fetch：Network-first for config & scripts, Cache-first for static assets
self.addEventListener('fetch', e => {
    // 僅快取 GET 請求；POST（API 寫入）直接走網路
    if (e.request.method !== 'GET') return;

    const url = e.request.url;

    // config.js 採用 Network-First，確保後端/端點設定永遠最新
    if (url.includes('config.js') || url.includes('cors-proxy-helper.js')) {
        e.respondWith(
            fetch(e.request)
                .then(res => {
                    const resClone = res.clone();
                    caches.open(CACHE_NAME).then(cache => cache.put(e.request, resClone));
                    return res;
                })
                .catch(() => caches.match(e.request))
        );
        return;
    }

    e.respondWith(
        caches.match(e.request).then(cached => cached || fetch(e.request))
    );
});