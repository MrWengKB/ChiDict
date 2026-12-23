/*
 * 离线支持。
 * - 页面、脚本、样式：先走网络，断网或太慢时用缓存，所以更新会自动到达。
 * - 词典数据（地址带 ?v=...）和楷体字体：先用缓存，因为内容不会变。
 */
const CORE = 'chidict-core';
const DATA = 'chidict-data-';
const FONT = 'chidict-font-1'; // 换字体时改这个数字，js/app.js 里也要改
const TIMEOUT_MS = 3000;
const FILES = ['./', 'about.html', 'style.css', 'fonts/kai.css', 'js/app.js', 'data/index.json',
  'manifest.webmanifest', 'favicon.svg', 'icons/icon-192.png', 'icons/icon-512.png'];

const dataCache = v => DATA + v;

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const core = await caches.open(CORE);
    await core.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
    const { version } = await (await core.match('data/index.json')).json();
    const data = await caches.open(dataCache(version));
    for (const f of ['data/words.txt?v=', 'data/pinyin.json?v=']) if (!(await data.match(f + version))) await data.add(f + version);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const req = event.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  const v = url.searchParams.get('v');
  if (url.pathname.endsWith('.woff2')) event.respondWith(cacheFirst(req, FONT));
  else event.respondWith(v && url.pathname.includes('/data/') ? cacheFirst(req, dataCache(v)) : networkFirst(event));
});

async function cacheFirst(req, name) {
  const cache = await caches.open(name);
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
      if (req.url.endsWith('/data/index.json')) await dropOld(res.clone());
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
async function dropOld(res) {
  const { version } = await res.json();
  for (const k of await caches.keys()) {
    if ((k.startsWith(DATA) && k !== dataCache(version)) || (k.startsWith('chidict-font-') && k !== FONT)) await caches.delete(k);
  }
}
