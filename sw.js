/*
 * 离线支持。
 * - 页面、脚本、样式：先走网络，断网或太慢时用缓存，所以更新会自动到达。
 * - 词典数据（地址带 ?v=...）：先用缓存，因为同一版本的内容不会变。
 */
const CORE = 'chidict-core';
const DATA = 'chidict-data-';
const ENGLISH = 'chidict-en-';
const TIMEOUT_MS = 3000;
const FILES = ['./', 'about.html', 'style.css', 'js/app.js', 'data/index.json', 'en/index.json',
  'manifest.webmanifest', 'favicon.svg?v=2', 'icons/icon-192.png?v=2', 'icons/icon-512.png?v=2', 'icons/apple-touch-icon.png?v=2', 'icons/icon-512-maskable.png?v=2'];

// 汉语部分和英汉部分各有版本，分开缓存
const prefix = url => (new URL(url).pathname.includes('/en/') ? ENGLISH : DATA);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const core = await caches.open(CORE);
    await core.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
    for (const [dir, cache, files] of [['data', DATA, ['words.txt', 'pinyin.json']], ['en', ENGLISH, ['words.txt']]]) {
      const { version } = await (await core.match(dir + '/index.json')).json();
      const data = await caches.open(cache + version);
      for (const f of files.map(f => `${dir}/${f}?v=${version}`)) if (!(await data.match(f))) await data.add(f);
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => event.waitUntil((async () => {
  await caches.delete('chidict-font-1'); // 旧版存过楷体字体，已不用
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  const v = url.searchParams.get('v');
  event.respondWith(v && /\/(data|en)\//.test(url.pathname) ? cacheFirst(req, v) : networkFirst(event));
});

async function cacheFirst(req, v) {
  const cache = await caches.open(prefix(req.url) + v);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone()).catch(() => {});
  return res;
}

async function networkFirst(event) {
  const req = event.request, cache = await caches.open(CORE);
  const net = fetch(req).then(async res => {
    if (res.ok) {
      const copy = res.clone();
      if (/\/(data|en)\/index\.json$/.test(req.url)) await dropOld(req.url, res.clone());
      await cache.put(req, copy);
    }
    return res;
  });
  event.waitUntil(net.catch(() => {}));
  const slow = new Promise(r => setTimeout(r, TIMEOUT_MS));
  const first = await Promise.race([net.catch(() => null), slow]);
  if (first) return first;
  return (await cache.match(req, { ignoreSearch: true })) || net;
}

// 新版词典替换旧版
async function dropOld(url, res) {
  const { version } = await res.json(), mine = prefix(url);
  for (const k of await caches.keys()) {
    if (k.startsWith(mine) && k !== mine + version) await caches.delete(k);
  }
}
