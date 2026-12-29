/* ArrayOJ 编译器大文件缓存 Service Worker（v3）
   目标：编译器约 90MB 下载一次后永久保存在浏览器（Cache Storage），
   网站更新、刷新、重开都不再重新下载——不依赖 HTTP 缓存，
   因此不受 GitHub Pages 每次部署刷新版本标记（ETag）的影响。
   页面 preload 负责首次下载（gzip 压缩包，优先 jsDelivr 快源）；
   本 SW 对编译器原始文件的请求做：本地缓存 → 同源 gz 解压 → 网络兜底。 */
const CC_CACHE = 'aoj-cc-v3';
const RAW_RE = /\/cc\/dist\/(clang\.wasm|lld\.wasm|sysroot\.tar)$/;
const RAW_SIZE = { 'clang.wasm': 42553880, 'lld.wasm': 23202572, 'sysroot.tar': 28620800 };
const RAW_MIME = { 'clang.wasm': 'application/wasm', 'lld.wasm': 'application/wasm', 'sysroot.tar': 'application/x-tar' };

self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(self.clients.claim()); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;
  if (!RAW_RE.test(url.pathname)) return;
  if (url.searchParams.get('raw') === '1') return;
  const name = url.pathname.split('/').pop();
  e.respondWith((async () => {
    // 1) 本地缓存命中：直接返回（网站怎么更新都不影响）
    try {
      const cache = await caches.open(CC_CACHE);
      const hit = await cache.match(url.href, { ignoreVary: true });
      if (hit) return hit;
    } catch (err) { /* ignore */ }
    // 2) 没缓存：下载本站 gz 解压返回，并把解压结果写入本地缓存（下次直接命中）
    try {
      const gz = await fetch(url.href + '.gz', { cache: 'force-cache' });
      if (gz && gz.ok && gz.body && typeof DecompressionStream !== 'undefined') {
        const stream = gz.body.pipeThrough(new DecompressionStream('gzip'));
        const parts = stream.tee();
        caches.open(CC_CACHE).then((c) => c.put(url.href, new Response(parts[1], { headers: {
          'Content-Type': RAW_MIME[name] || 'application/octet-stream',
          'Content-Length': String(RAW_SIZE[name] || 0)
        } }))).catch(() => {});
        return new Response(parts[0], { headers: {
          'Content-Type': RAW_MIME[name] || 'application/octet-stream',
          'Content-Length': String(RAW_SIZE[name] || 0)
        } });
      }
    } catch (err) { /* ignore */ }
    // 3) 网络兜底：直接下载原始文件（gz 未部署等极端情况）
    const res = await fetch(req, { cache: 'force-cache' });
    if (res && res.ok) caches.open(CC_CACHE).then((c) => c.put(req, res.clone())).catch(() => {});
    return res;
  })());
});
