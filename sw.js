// 开拍 · 口播工作台 —— 离线外壳 Service Worker
// 只缓存界面资源（页面、图标、manifest），不接触摄像头画面、脚本草稿、录制片段或网络请求。
// 修改界面资源后请同步递增 CACHE_VERSION，让旧缓存自动淘汰。
const CACHE_VERSION = 'kaipai-shell-v7';
const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(SHELL_ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('kaipai-shell-') && key !== CACHE_VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function isShellAsset(url) {
  if (url.origin !== self.location.origin) return false;
  const path = url.pathname;
  if (path === '/' || path.endsWith('/index.html')) return true;
  if (path.endsWith('/manifest.webmanifest')) return true;
  if (path.includes('/icons/') && path.endsWith('.png')) return true;
  return false;
}

function putInCache(request, response) {
  if (response && response.ok && response.type === 'basic') {
    const copy = response.clone();
    event_safe_cache_put(request, copy);
  }
}

function event_safe_cache_put(request, response) {
  caches.open(CACHE_VERSION).then((cache) => cache.put(request, response)).catch(() => {});
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return;

  // 页面导航：优先联网拿到最新版；离线或超时则用缓存的外壳页面。
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request, { cache: 'no-cache' });
        if (response && response.ok) {
          const cache = await caches.open(CACHE_VERSION);
          cache.put('./index.html', response.clone()).catch(() => {});
        }
        return response;
      } catch (err) {
        const cached = await caches.match('./index.html', { ignoreSearch: true });
        if (cached) return cached;
        throw err;
      }
    })());
    return;
  }

  if (!isShellAsset(url)) return;

  // 静态外壳：先用缓存保证秒开，同时后台更新，下次打开生效。
  event.respondWith((async () => {
    const cached = await caches.match(request, { ignoreSearch: true });
    const network = fetch(request).then((response) => {
      if (response && response.ok) putInCache(request, response);
      return response;
    }).catch(() => cached);
    return cached || network;
  })());
});
