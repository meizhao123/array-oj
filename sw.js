/* ArrayOJ 编译器大文件缓存 Service Worker
   - 新用户：只下载 gzip 压缩版（约 28MB，原体积 90MB），这里流式解压后交给编译器；
     压缩包存进 Cache Storage，刷新 / 重开页面直接命中，不再重新下载。
   - 老用户：之前已完整下载过原始 90MB 文件的，直接命中原缓存，不用重下 gz。 */
const CC_CACHE = 'aoj-cc-v2';        // 原始文件缓存（老版本已下载完整的用户）
const GZ_CACHE = 'aoj-cc-gz-v1';     // gzip 压缩版缓存（约 28MB）
const BIG_RE = /\/cc\/dist\/(clang\.wasm|lld\.wasm|sysroot\.tar)$/;
const RAW_SIZE = { 'clang.wasm': 42553880, 'lld.wasm': 23202572, 'sysroot.tar': 28620800 };
const RAW_MIME = { 'clang.wasm': 'application/wasm', 'lld.wasm': 'application/wasm', 'sysroot.tar': 'application/x-tar' };

self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });

function gzUrlOf(u) { return u.origin + u.pathname + '.gz'; }
function rawResponse(stream, name) {
  return new Response(stream, { headers: {
    'Content-Type': RAW_MIME[name] || 'application/octet-stream',
    'Content-Length': String(RAW_SIZE[name] || 0)
  } });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  if (!BIG_RE.test(url.pathname)) return;
  // ?raw=1：页面预下载专用，由页面自己写缓存，SW 不拦截
  if (url.searchParams.get('raw') === '1') return;
  const name = url.pathname.split('/').pop();
  e.respondWith((async () => {
    // 1) 原始文件已缓存（之前下载过完整 90MB 的用户）：直接命中
    try {
      const cache = await caches.open(CC_CACHE);
      const hit = await cache.match(req, { ignoreVary: true });
      if (hit) return hit;
    } catch (err) { /* ignore */ }
    // 2) gzip 压缩版已缓存：流式解压后返回（体积只有原来 1/3）
    try {
      const gzCache = await caches.open(GZ_CACHE);
      const gzHit = await gzCache.match(gzUrlOf(url), { ignoreVary: true });
      if (gzHit && gzHit.body && typeof DecompressionStream !== 'undefined') {
        return rawResponse(gzHit.body.pipeThrough(new DecompressionStream('gzip')), name);
      }
    } catch (err) { /* ignore */ }
    // 3) 都没缓存：尝试下载 gz 再解压；不行就回退原始文件
    try {
      const gzRes = await fetch(gzUrlOf(url), { cache: 'force-cache' });
      if (gzRes && gzRes.ok && gzRes.body && typeof DecompressionStream !== 'undefined') {
        caches.open(GZ_CACHE).then((c) => c.put(gzUrlOf(url), gzRes.clone())).catch(() => {});
        return rawResponse(gzRes.body.pipeThrough(new DecompressionStream('gzip')), name);
      }
    } catch (err) { /* ignore */ }
    const res = await fetch(req, { cache: 'force-cache' });
    if (res && res.ok) caches.open(CC_CACHE).then((c) => c.put(req, res.clone())).catch(() => {});
    return res;
  })());
});
