const CACHE_NAME = 'ai-pet-v1';
const ASSETS = [
  './',
  './index.html',
  './App.jsx', // 如果是打包后的，请改为指向你的 js/css 文件
  './manifest.json'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
});

self.addEventListener('fetch', (e) => {
  e.respondWith(
    caches.match(e.request).then((res) => res || fetch(e.request))
  );
});
