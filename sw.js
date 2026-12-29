// 축제 당일 와이파이가 끊겨도 앱이 열리도록 파일을 태블릿에 보관한다.
// 인터넷이 되면 항상 최신 파일을 먼저 쓴다.
const CACHE = 'booth-maehol';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'printer.js', 'filters.js', 'frames.js', 'school.js', 'manifest.webmanifest', 'icon.png', 'emblem.png',
  'font-print.ttf', 'font-head.otf', 'font-title-ko.woff2', 'font-title-en.woff2',
  'art-bird1.png', 'art-bird2.png', 'art-block.png', 'art-domino1.png', 'art-domino2.png', 'art-domino3.png', 'art-emblem.png', 'art-gym.png', 'art-jacket.png', 'art-pants.png', 'art-polo.png', 'art-school.png', 'art-skirt.png', 'art-stage.png', 'art-teacher1.png', 'art-teacher2.png', 'art-track.png', 'art-tree.png', 'art-vest.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const saved = await cache.match(e.request, { ignoreSearch: true });
    const fresh = fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) cache.put(e.request, r.clone()); return r; });
    if (!saved) return fresh;
    fresh.catch(() => {});
    return Promise.race([fresh.catch(() => saved), new Promise(r => setTimeout(() => r(saved), 3000))]);
  })());
});
