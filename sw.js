/* ArrayOJ 编译器大文件缓存 Service Worker
   把 cc/dist 下的 clang.wasm / lld.wasm / sysroot.tar（约 90MB）存进 Cache Storage，
   刷新或重开页面直接命中本地缓存，不再重新下载。
   仅拦截这三个同源大文件；其余请求（html/js/css）不受影响。 */
const CC_CACHE = 'aoj-cc-v2';
const BIG_RE = /\/cc\/dist\/(clang\.wasm|lld\.wasm|sysroot\.tar)$/;

self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  if (!BIG_RE.test(url.pathname)) return;
  // ?raw=1：页面预下载专用（由页面自己写入 Cache Storage，SW 不重复缓存，避免 90MB 内存翻倍）
  if (url.searchParams.get('raw') === '1') return;
  e.respondWith((async () => {
    try {
      const cache = await caches.open(CC_CACHE);
      const hit = await cache.match(req, { ignoreVary: true });
      if (hit) return hit;
      const res = await fetch(req, { cache: 'force-cache' });
      if (res && res.ok) { cache.put(req, res.clone()).catch(() => {}); }
      return res;
    } catch (err) {
      return fetch(req);
    }
  })());
});
