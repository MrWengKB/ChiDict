/* 汉语词典 ChiDict。没有服务器程序，也不用任何库：全部读取 data/ 里的静态文件。 */
'use strict';

const $ = id => document.getElementById(id);
const input = $('q'), box = $('suggest'), page = $('page');
const HOME = page.innerHTML, TITLE = document.title;
const KIND = { c: '字', i: '成语', w: '', x: '歇后语' };

let meta = null;          // data/index.json
let keys = [];            // 所有词头，已排序
let kind = [];            // c 字 i 成语 w 词 x 歇后语
let rank = [];            // 0-99，常用程度
let spelling = new Map(); // 序号 → 无调读音；? 表示不确定
let answers = new Map();  // 歇后语：序号 → 谜底
let sound = new Map();    // 字 → 无调读音
let simple = {};          // 繁体 → 简体
let ready;
const shards = new Map();
let en = null;            // en/index.json
let enKeys = [], enRank = [];
let enReady;
const enShards = new Map();

/* ---------- 数据 ---------- */

async function get(url, type) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return r[type]();
}

function load() {
  ready = (async () => {
    meta = await get('data/index.json', 'json');
    const [text, help] = await Promise.all([
      get('data/words.txt?v=' + meta.version, 'text'), get('data/pinyin.json?v=' + meta.version, 'json')]);
    keys = []; kind = []; rank = []; answers = new Map(); spelling = new Map();
    text.split('\n').forEach((line, i) => {
      const [w, k, p, a] = line.split('\t');
      keys.push(w); kind.push(k[0]); rank.push(+k.slice(1));
      if (p) spelling.set(i, p === '?' ? p : p.replace(/ü/g, 'v').split(' '));
      if (a) answers.set(i, a);
    });
    simple = help.simple;
    sound = new Map(Object.entries(help.pinyin).map(([c, p]) => [c, p.replace(/ü/g, 'v').split(' ')]));
  })();
  return ready;
}

// 英汉部分在用到时才加载
function loadEnglish() {
  enReady ||= (async () => {
    const info = await get('en/index.json', 'json');
    const text = await get('en/words.txt?v=' + info.version, 'text');
    enKeys = []; enRank = [];
    for (const line of text.split('\n')) {
      const [w, r] = line.split('\t');
      enKeys.push(w); enRank.push(+r);
    }
    en = info;
  })();
  enReady.catch(() => { enReady = null; });
  return enReady;
}

function lower(arr, x) {
  let lo = 0, hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < x) lo = mid + 1; else hi = mid;
  }
  return lo;
}
function find(key) {
  const i = lower(keys, key);
  return keys[i] === key ? i : -1;
}

async function read(dir, info, cache, key) {
  let n = lower(info.starts, key);
  if (info.starts[n] !== key) n--;
  if (!cache.has(n)) {
    const p = get(`${dir}/s/${n}.json?v=${info.version}`, 'json');
    p.catch(() => cache.delete(n));
    cache.set(n, p);
  }
  return (await cache.get(n))[key];
}
const entry = key => read('data', meta, shards, key);

/* ---------- 英文 ---------- */

const isEnglish = s => /^[a-z0-9' .\/-]+$/i.test(s) && /[a-z]/i.test(s);
const enKey = s => s.toLowerCase().replace(/’/g, "'");
const enIndex = k => { const i = lower(enKeys, k); return enKeys[i] === k ? i : -1; };
function enPrefix(k, max) {
  const hits = [];
  for (let i = lower(enKeys, k); i < enKeys.length && enKeys[i].startsWith(k); i++) if (enRank[i] && enKeys[i] !== k) hits.push(i);
  return best(hits, max, i => enRank[i] - enKeys[i].length * 3);
}

/* ---------- 查找 ---------- */

const HAN = /\p{Script=Han}/u;
const clean = s => s.normalize('NFC').replace(/[\uff01-\uff5e]/g, c => ('，！？；：（）'.includes(c) ? c : String.fromCharCode(c.charCodeAt(0) - 0xfee0)))
  .replace(/\s+/g, ' ').replace(/ *([\u3400-\u9fff]) */g, '$1').trim();
const toSimple = s => [...s].map(c => simple[c] || c).join('');
const isWild = s => HAN.test(s) && /[?？*_]/.test(s);
const isPinyin = s => !HAN.test(s) && /^[\p{L}\d' ’-]+$/u.test(s) && /\p{L}/u.test(s);
const plain = s => s.replace(/[，、；：·！？。“”—… ,]/g, '');

// 原样找，再试繁体转简体、去掉标点、大小写
let bald = null;
function findLoose(key) {
  for (const k of [key, toSimple(key), key.toUpperCase()]) { const i = find(k); if (i >= 0) return i; }
  const p = plain(toSimple(key));
  if (p.length < 4) return -1;
  if (!bald) {
    bald = new Map();
    keys.forEach((k, i) => { const b = plain(k); if (b !== k) bald.set(b, i); });
  }
  const i = find(p);
  return i >= 0 ? i : bald.get(p) ?? -1;
}

const size = s => [...s].length;
const best = (list, max, value) => list.map(i => [value(i), i]).sort((a, b) => b[0] - a[0]).slice(0, max).map(x => x[1]);

function prefix(key, max) {
  const hits = [];
  for (let i = lower(keys, key); i < keys.length && keys[i].startsWith(key); i++) hits.push(i);
  return best(hits, max, i => rank[i] - keys[i].length * 3 + (keys[i] === key ? 999 : 0));
}

function containing(key) {
  const out = [];
  for (let i = 0; i < keys.length; i++) if (keys[i].includes(key) && keys[i] !== key) out.push(i);
  return out;
}
function saying(key) {
  const out = [];
  for (const [i, a] of answers) if (a.includes(key) && !keys[i].includes(key)) out.push(i);
  return out;
}

function wild(q) {
  const re = new RegExp('^' + toSimple(q).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/[?？_]/g, '.').replace(/\*+/g, '.*') + '$', 'u');
  const out = [];
  for (let i = 0; i < keys.length; i++) if (re.test(keys[i])) out.push(i);
  return best(out, 500, i => rank[i] - keys[i].length);
}

// 拼音：yinhang、yin hang、yín háng、yh 都能找到“银行”
function byPinyin(q, max) {
  const flat = q.toLowerCase().normalize('NFD').replace(/[\u0300\u0301\u0304\u030c]/g, '').normalize('NFC').replace(/ü/g, 'v').replace(/\d/g, ' ');
  const cuts = new Set();
  let s = '';
  for (const part of flat.split(/[^a-zê]+/).filter(Boolean)) { cuts.add(s.length); s += part; }
  if (!s) return [];
  const END = s.length;
  const crosses = (a, b) => { for (let i = a + 1; i < b; i++) if (cuts.has(i)) return true; return false; };
  // 返回最好的匹配：0 整音节，1 含简拼；没有则为 9。left 为没有用到的字数
  // fixed：这个词已知的读音；没有时各种读音都试，生僻的读音扣分
  let left = 0, fixed = null, sure = false;
  const go = (cs, i, at, level) => {
    if (at === END) { left = cs.length - i; return level; }
    if (i === cs.length) return 9;
    const list = fixed ? [fixed[i]] : sure && sound.has(cs[i]) ? [sound.get(cs[i])[0]] : sound.get(cs[i]);
    if (!list || !list[0]) return /[，、·]/.test(cs[i]) ? go(cs, i + 1, at, level) : 9;
    let top = 9, keep = 0;
    const tryIt = (to, lv) => { if (top > lv) { const r = go(cs, i + 1, to, lv); if (r < top) { top = r; keep = left; } } };
    const base = level;
    for (const r of list) {
      level = base + (r === list[0] ? 0 : 0.25);
      if (s[at] !== r[0]) continue;
      if (s.startsWith(r, at) && !crosses(at, at + r.length)) tryIt(at + r.length, level);
      else if (r.startsWith(s.slice(at)) && END - at > 1 && !crosses(at, END)) tryIt(END, level + 0.4);
      if (r[1] === 'h' && s[at + 1] === 'h') tryIt(at + 2, Math.max(level, 1));
      tryIt(at + 1, r.length === 1 ? level : Math.max(level, 1));
    }
    left = keep;
    return top;
  };
  const hits = [];
  let head = '', ok = false;
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (kind[i] === 'x') continue;
    if (k[0] !== head) { head = k[0]; ok = (sound.get(String.fromCodePoint(k.codePointAt(0))) || []).some(r => r[0] === s[0]); }
    if (!ok) continue;
    left = 0;
    const p = spelling.get(i), cs = [...k];
    sure = !p && cs.length > 1;
    fixed = p && p !== '?' ? p : null;
    const lv = go(fixed ? cs.filter(c => HAN.test(c)) : cs, 0, 0, 0);
    if (lv < 9) hits.push([rank[i] - lv * 60 - (left ? 50 + left * 4 : 0), i]);
  }
  return hits.sort((a, b) => b[0] - a[0]).slice(0, max).map(h => h[1]);
}

// 别字：按步就班 → 按部就班。字数相同，同音字算小错，其他字算大错
function similar(key, max) {
  const cs = [...toSimple(key)], n = cs.length;
  if (n < 2 || n > 16) return [];
  const limit = n === 2 ? 2 : n === 3 ? 3 : 4;
  const mine = cs.map(c => sound.get(c) || []);
  const hits = [];
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].length < n || keys[i].length > n + 2) continue;
    const ks = [...keys[i]];
    if (ks.length !== n) continue;
    let cost = 0;
    for (let j = 0; j < n && cost <= limit; j++) {
      if (ks[j] === cs[j]) continue;
      const other = sound.get(ks[j]);
      cost += other && mine[j].some(p => other.includes(p)) ? 1 : 3;
    }
    if (cost <= limit) hits.push([cost * 40 - rank[i], i]);
  }
  hits.sort((a, b) => a[0] - b[0]);
  return hits.filter(h => h[0] <= hits[0][0] + 70).slice(0, max).map(h => h[1]);
}

// 整句查不到时拆成词
function split(key) {
  const cs = [...toSimple(key)], out = [];
  for (let i = 0; i < cs.length;) {
    let n = Math.min(8, cs.length - i);
    while (n > 0 && find(cs.slice(i, i + n).join('')) < 0) n--;
    if (n) { const k = find(cs.slice(i, i + n).join('')); if (!out.includes(k)) out.push(k); }
    i += n || 1;
  }
  return out;
}

/* ---------- 输入提示 ---------- */

let options = [], active = -1;

async function suggest() {
  const key = clean(input.value);
  if (!key) return close();
  const latin = isEnglish(enKey(key));
  await Promise.all([ready, latin ? loadEnglish().catch(() => {}) : null]);
  if (clean(input.value) !== key) return;
  const list = [];
  const push = (word, note) => { if (!list.some(o => o.word === word)) list.push({ word, note }); };
  const add = (i, note) => push(keys[i], [note, KIND[kind[i]]].filter(Boolean).join(' · '));
  if (isWild(key)) wild(key).slice(0, 8).forEach(i => add(i));
  else if (latin && en) {
    // 同一串字母可能是英文，也可能是拼音，两种都列出来
    const k = enKey(key), exact = enIndex(k);
    const chinese = byPinyin(key, 8);
    const more = enPrefix(k, 8).map(i => enKeys[i]);
    if (exact >= 0) push(enKeys[exact], '英');
    chinese.slice(0, Math.max(4, 8 - more.length - list.length)).forEach(i => add(i));
    more.slice(0, 8 - list.length).forEach(w => push(w, '英'));
    chinese.forEach(i => add(i));
  } else if (isPinyin(key)) byPinyin(key, 8).forEach(i => add(i));
  else {
    const own = findLoose(key), s = toSimple(key);
    if (own >= 0) add(own);
    prefix(s, 8).forEach(i => add(i));
    if (list.length < 8 && size(s) > 1) {
      best(containing(s), 8, i => rank[i] - keys[i].length * 3).forEach(i => add(i));
      if (own < 0 && list.length < 5) similar(key, 4).forEach(i => add(i, '是不是要找'));
    }
  }
  options = list.slice(0, 8);
  active = -1;
  box.replaceChildren(...options.map((o, n) => {
    const w = o.word, li = el('li', { id: 'opt' + n, role: 'option', 'aria-selected': 'false' }, w);
    if (o.note) li.append(el('span', { class: 'note' }, o.note));
    li.addEventListener('mousedown', ev => ev.preventDefault());
    li.addEventListener('click', () => go(w));
    return li;
  }));
  const open = options.length > 0 && document.activeElement === input;
  box.hidden = !open;
  input.setAttribute('aria-expanded', String(open));
  input.removeAttribute('aria-activedescendant');
}

function close() {
  box.hidden = true;
  active = -1;
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
}

function move(step) {
  if (box.hidden || !options.length) return;
  active = (active + step + options.length + (active < 0 && step < 0 ? 1 : 0)) % options.length;
  [...box.children].forEach((li, n) => li.setAttribute('aria-selected', String(n === active)));
  box.children[active].scrollIntoView({ block: 'nearest' });
  input.setAttribute('aria-activedescendant', 'opt' + active);
}

input.addEventListener('input', () => suggest().catch(fail));
input.addEventListener('focus', () => { if (input.value && clean(input.value) !== clean(current())) suggest().catch(fail); });
input.addEventListener('blur', close);
input.addEventListener('keydown', ev => {
  if (ev.isComposing || ev.keyCode === 229) return;
  if (ev.key === 'ArrowDown') { ev.preventDefault(); move(1); }
  else if (ev.key === 'ArrowUp') { ev.preventDefault(); move(-1); }
  else if (ev.key === 'Escape') { if (!box.hidden) { ev.preventDefault(); close(); } }
});
$('search').addEventListener('submit', ev => {
  ev.preventDefault();
  const word = active >= 0 ? options[active].word : clean(input.value);
  if (word) go(word);
});

/* ---------- 页面 ---------- */

const url = w => '#' + encodeURIComponent(w);
function current() {
  try { return decodeURIComponent(location.hash.slice(1)); } catch { return ''; }
}
function go(word) {
  close();
  input.blur();
  if (current() === word) show().catch(fail); else location.hash = url(word);
}

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  n.append(...kids.filter(k => k !== null && k !== undefined));
  return n;
}
const link = (w, text = w) => el('a', { href: url(w) }, text);

// 释义里引号中的词，词典有的就加链接
function rich(s, self) {
  return s.split(/(“[^“”]{1,12}”)/).flatMap(t => {
    const w = t.length > 2 && t[0] === '“' ? t.slice(1, -1) : '';
    return w && w !== self && find(w) >= 0 ? ['“', link(w), '”'] : [t];
  });
}
function lines(s, self) { // 第一行是释义，其余是例句
  const [def, ...ex] = Array.isArray(s) ? s : s.split('\n');
  return el('li', {}, el('p', { class: 'def' }, ...rich(def, self)), ...ex.map(x => el('p', { class: 'ex' }, x)));
}
function senses(list, self) {
  if (list.length === 1) {
    const li = lines(list[0], self), d = el('div', { class: 'one' });
    d.append(...li.childNodes);
    return d;
  }
  return el('ol', {}, ...list.map(s => lines(s, self)));
}
const row = (name, ...value) => el('div', {}, el('dt', {}, name), el('dd', {}, ...value));
const spaced = nodes => nodes.flatMap((n, i) => (i ? [' ', n] : [n]));
const linkIf = w => (find(w) >= 0 ? link(w) : w);

const STROKES = { 1: '一', 2: '丨', 3: '丿', 4: '丶', 5: '乛' };
function charPage(ch, e) {
  const c = e.c;
  const facts = el('dl', { class: 'facts' });
  if (c.b) facts.append(row('部首', c.b));
  if (c.n) facts.append(row('笔画', String(c.n)));
  if (c.t) facts.append(row('繁体', c.t.join(' ')));
  if (c.y) facts.append(row('异体', c.y.join(' ')));
  if (c.o) facts.append(row('笔顺', el('span', { class: 'strokes', title: '一横 丨竖 丿撇 丶点 乛折' }, [...c.o].map(n => STROKES[n]).join(' '))));
  if (c.j) facts.append(row('近义', ...spaced(c.j.map(linkIf))));
  if (c.f) facts.append(row('反义', ...spaced(c.f.map(linkIf))));
  if (c.e) facts.append(row('英文', el('span', { lang: 'en' }, c.e)));
  const a = el('article', {}, el('div', { class: 'charhead' }, el('h1', { class: 'big' }, ch), facts));
  if (c.rare) a.append(el('p', { class: 'form' }, '生僻字，原始数据只有简单释义。'));
  for (const r of c.r) a.append(el('section', {}, el('h2', { class: 'py' }, r.p), senses(r.s, ch)));
  if (c.d) {
    const d = el('details', {}, el('summary', {}, '详细释义与古文例句'));
    d.addEventListener('toggle', () => { // 内容很长，打开时才生成
      if (d.children.length > 1) return;
      for (const s of c.d) d.append(el('h3', {}, el('span', { class: 'py' }, s.p), s.t ? ' ' + s.t : ''), senses(s.s, ch));
    });
    a.append(d);
  }
  return a;
}

function wordPage(w, e) {
  const n = size(w);
  const a = el('article', {}, el('h1', { class: n > 8 ? 'long' : '' }, ...(n > 1 && n <= 8 ? [...w].map(c => (HAN.test(c) && find(c) >= 0 ? link(c) : c)) : [w])));
  if (e.p) a.append(el('p', { class: 'pinyin' }, e.p));
  if (e.i) {
    a.append(el('section', {}, el('h2', {}, '成语'), senses(e.i.s, w)));
    const more = el('dl', { class: 'facts' });
    if (e.i.d) more.append(row('出处', ...rich(e.i.d, w)));
    if (e.i.x) more.append(row('例句', e.i.x[0], e.i.x[1] ? el('span', { class: 'from' }, ' ——' + e.i.x[1]) : ''));
    if (more.children.length) a.append(more);
  }
  if (e.w) a.append(el('section', {}, el('h2', {}, e.i ? '又释' : '释义'), senses(e.w.s, w)));
  if (e.x) a.append(el('section', {}, el('h2', {}, '歇后语'), el('p', { class: 'answer' }, '—— ' + e.x.join('；'))));
  if (e.e) a.append(el('dl', { class: 'facts' }, row('英文', el('span', { lang: 'en' }, e.e))));
  return a;
}

const POS = { Noun: '名词', Verb: '动词', Adjective: '形容词', Adverb: '副词', Pronoun: '代词', Preposition: '介词',
  Conjunction: '连词', Interjection: '叹词', Determiner: '限定词', Numeral: '数词', 'Proper noun': '专名', Phrase: '短语',
  Proverb: '谚语', 'Prepositional phrase': '介词短语', Prefix: '前缀', Suffix: '后缀', Letter: '字母', Symbol: '符号',
  Particle: '助词', Contraction: '缩写', Article: '冠词' };

// 译词有词条的给链接
function term([w, p, note]) {
  const li = el('li', {}, find(w) >= 0 ? link(w) : el('span', {}, w));
  if (p) li.append(el('span', { class: 'say', lang: 'zh-Latn' }, ' ' + p));
  if (note) li.append(el('span', { class: 'say', lang: 'en' }, ` (${note})`));
  return li;
}
function englishPage([word, list, more]) {
  const a = el('article', {}, el('h1', { class: word.length > 14 ? 'long' : '', lang: 'en' }, word));
  const groups = new Map();
  for (const [pos, gloss, terms] of list) {
    if (!groups.has(pos)) groups.set(pos, []);
    groups.get(pos).push(el('li', {}, gloss ? el('p', { class: 'gloss', lang: 'en' }, gloss) : null, el('ul', { class: 'words' }, ...terms.map(term))));
  }
  for (const [pos, items] of groups) a.append(el('section', {}, el('h2', {}, POS[pos] || '释义'), el('ol', { class: 'trans' }, ...items)));
  if (more) a.append(el('section', {}, el('h2', {}, list.length ? '相关汉语词' : '汉语词'), el('ul', { class: 'words' }, ...more.map(w => term([w])))));
  a.append(el('p', { class: 'out' }, el('a', { href: 'https://endict.mrwengkb.com/' + url(word), rel: 'noopener' }, '在 EnDict 看英文释义')));
  return a;
}
// 英文释义里含这个词的汉语词条；关联比译词弱，排在后面
function mentions(word, [total, list]) {
  const items = list.filter(w => find(w) >= 0);
  if (!items.length) return null;
  const item = w => el('li', {}, link(w));
  const ul = el('ul', { class: 'words' }, ...items.slice(0, 40).map(item));
  const title = `英文释义里有“${word}”的词`;
  const s = el('section', { class: 'group' }, el('h2', {}, title, el('span', { class: 'count' }, String(total))), ul);
  let at = 40;
  if (items.length > at) {
    const more = el('button', { type: 'button', class: 'more' }, '显示更多');
    more.addEventListener('click', () => {
      const old = at;
      at += 100;
      ul.append(...items.slice(old, at).map(item));
      ul.children[old].querySelector('a').focus();
      if (at >= items.length) {
        more.remove();
        if (total > list.length) s.append(el('p', { class: 'say' }, `只列出常用的 ${list.length} 个。`));
      }
    });
    s.append(more);
  }
  return s;
}
// 一个英文词的全部内容：标题和译词，再是释义里提到它的词
function englishEntry(word, e, heads = e.h || []) {
  const out = heads.map(englishPage);
  const more = e.m && mentions(word, e.m);
  if (more) {
    if (!out.length) out.push(el('article', {}, el('h1', { lang: 'en' }, word)));
    out[out.length - 1].append(more);
  }
  return out;
}
// 英文结果：这个词本身，加上它的原形（went → go）
async function english(key) {
  if (!isEnglish(enKey(key))) return { out: [] };
  try {
    await loadEnglish();
    const k = enKey(key), out = [];
    if (enIndex(k) < 0) return { out };
    const e = await read('en', en, enShards, k);
    out.push(...englishEntry(k, e));
    for (const [base, name] of e.f || []) {
      out.push(el('p', { class: 'form' }, `“${k}”是 ${base} 的${name}。`));
      const b = await read('en', en, enShards, base);
      out.push(...englishEntry(base, b, (b.h || []).filter(h => h[0].toLowerCase() === base)));
    }
    return { out };
  } catch (err) {
    console.warn(err);
    return { out: [], failed: true };
  }
}

// 一组词，先显示一部分
function group(title, list, first = 24) {
  if (!list.length) return null;
  const riddles = kind[list[0]] === 'x';
  const item = i => el('li', {}, link(keys[i]), riddles && answers.has(i) ? el('span', {}, ' —— ' + answers.get(i)) : '');
  const ul = el('ul', { class: riddles ? 'sayings' : 'words' }, ...list.slice(0, first).map(item));
  const s = el('section', { class: 'group' }, el('h2', {}, title, el('span', { class: 'count' }, String(list.length))), ul);
  let at = first;
  if (list.length > at) {
    const more = el('button', { type: 'button', class: 'more' }, '显示更多');
    more.addEventListener('click', () => {
      const old = at;
      at += 200;
      ul.append(...list.slice(old, at).map(item));
      ul.children[old].querySelector('a').focus();
      if (at >= list.length) more.remove();
    });
    s.append(more);
  }
  return s;
}
function related(key) {
  const all = containing(key), by = (test, n) => best(all.filter(test), n || 5000, i => rank[i] - keys[i].length * 2);
  const riddles = [...all.filter(i => kind[i] === 'x'), ...(size(key) > 1 ? saying(key) : [])];
  return [
    group(`“${key}”开头的词`, by(i => kind[i] === 'w' && keys[i].startsWith(key))),
    group(`含“${key}”的词`, by(i => kind[i] === 'w' && !keys[i].startsWith(key))),
    group(`含“${key}”的成语`, by(i => kind[i] === 'i')),
    group('相关歇后语', riddles, 6),
  ].filter(Boolean);
}

let seen = 0;
async function show() {
  const mine = ++seen, typed = current(), key = clean(typed);
  close();
  if (!key) {
    page.innerHTML = HOME;
    input.value = '';
    document.title = TITLE;
    return;
  }
  input.value = typed;
  document.title = typed + ' · 汉语词典';
  await ready;
  if (mine !== seen) return;
  const out = [];
  const i = isWild(key) ? -1 : findLoose(key);
  const eng = isWild(key) ? { out: [] } : await english(key);
  const grouped = found => {
    const pick = t => found.filter(t);
    return [group('字', pick(n => kind[n] === 'c'), 40), group('成语', pick(n => kind[n] === 'i'), 40),
      group('词', pick(n => kind[n] === 'w'), 60), group('歇后语', pick(n => kind[n] === 'x'), 20)].filter(Boolean);
  };
  if (mine !== seen) return;
  if (eng.failed) out.push(el('p', { class: 'form' }, '英汉部分没有加载成功，请检查网络后重试。'));
  if (eng.out.length) {
    // 英文结果在前；同一串字母读作拼音时，开头给几个词，完整结果在后面
    const found = byPinyin(key, 500).filter(n => n !== i);
    if (found.length) {
      const jump = el('button', { type: 'button', class: 'more' }, '全部拼音结果');
      out.push(el('p', { class: 'form' }, `拼音 ${key}：`, ...spaced(found.slice(0, 5).map(n => link(keys[n]))), ' ', jump));
      jump.addEventListener('click', () => page.querySelector('.pinyin-hits').scrollIntoView());
    }
    if (i >= 0) out.push(el('p', { class: 'form' }, '词典里还有汉语词条 ', link(keys[i]), '。'));
    out.push(...eng.out);
    if (found.length) out.push(el('div', { class: 'pinyin-hits' }, el('h2', {}, '拼音结果'), ...grouped(found)));
    // 地址就是这个汉语词条的写法时，仍然显示词条本身
    if (i >= 0 && keys[i] === key) {
      const w = keys[i], e = await entry(w);
      out.splice(0, out.length, e.c ? charPage(w, e) : wordPage(w, e), ...eng.out);
    }
  } else if (i >= 0) {
    const w = keys[i], e = await entry(w);
    if (w !== key && plain(w) !== plain(key)) out.push(el('p', { class: 'form' }, `“${key}”按简体“${w}”查找。`));
    out.push(e.c ? charPage(w, e) : wordPage(w, e));
    if (e.c && (e.i || e.w)) out.push(wordPage(w, e));
    if (size(w) <= 4) out.push(...related(w));
  } else {
    const found = isWild(key) ? wild(key) : isPinyin(key) ? byPinyin(key, 500) : null;
    const a = el('article', {}, el('h1', { class: size(key) > 8 ? 'long' : '' }, typed));
    out.push(a);
    if (found?.length) out.push(...grouped(found));
    else {
      a.append(el('p', { class: 'def' }, '词典里没有这个词。'));
      if (HAN.test(key) && !isWild(key)) {
        const s = toSimple(key);
        out.push(group('是不是要找', similar(key, 12)), group('拆开来查', split(key).filter(n => size(keys[n]) < size(s))), ...(size(s) > 1 ? related(s) : []));
      }
      if (out.filter(Boolean).length === 1) a.append(el('p', {}, '可以换个写法，或用 ? 代替记不清的字，例如 画?添足。'));
    }
  }
  if (mine !== seen) return;
  page.replaceChildren(...out.filter(Boolean));
  scrollTo(0, 0);
}

function fail(err) {
  console.error(err);
  const again = el('button', { type: 'button', class: 'more' }, '再试一次');
  again.addEventListener('click', () => (keys.length ? show() : load().then(show)).catch(fail));
  page.replaceChildren(el('article', {}, el('p', { class: 'def' }, '词典没有加载成功，请检查网络。'), again));
}

page.addEventListener('click', async ev => {
  if (!ev.target.closest('#random')) return;
  await ready;
  let i;
  do i = Math.floor(Math.random() * keys.length); while (kind[i] !== 'i' || rank[i] < 50);
  go(keys[i]);
});
addEventListener('hashchange', () => show().catch(fail));
document.addEventListener('keydown', ev => {
  if (ev.key === '/' && document.activeElement !== input) { ev.preventDefault(); input.focus(); input.select(); }
});

load().catch(() => {});
show().catch(fail);

/* ---------- 离线 ---------- */

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(err => console.warn(err));
  offline();
}

async function offline() {
  const btn = $('offline');
  await Promise.all([ready, loadEnglish()]).catch(() => {});
  if (!meta || !en || !window.caches) return;
  const parts = [['chidict-data-' + meta.version, 'data', meta], ['chidict-en-' + en.version, 'en', en]];
  const files = parts.flatMap(([name, dir, info]) => info.starts.map((_, n) => [name, new URL(`${dir}/s/${n}.json?v=${info.version}`, location.href).href]));
  const all = files.map(f => f[1]);
  const have = async () => new Set((await Promise.all(parts.map(async ([name]) => (await (await caches.open(name)).keys()).map(r => r.url)))).flat());
  const done = () => { btn.textContent = '已可离线使用'; btn.disabled = true; };
  btn.textContent = `保存到本机离线使用（${meta.mb + en.mb} MB）`;
  btn.hidden = false;
  let got = await have();
  if (all.every(u => got.has(u))) return done();
  const save = async () => {
    if (btn.disabled) return;
    btn.disabled = true;
    try {
      got = await have();
      const todo = files.filter(f => !got.has(f[1]));
      let left = todo.length;
      await Promise.all(Array.from({ length: 6 }, async () => {
        while (todo.length) {
          const [name, file] = todo.pop();
          await (await caches.open(name)).add(file);
          left--;
          btn.textContent = `正在保存 ${Math.round(100 * (1 - left / all.length))}%`;
        }
      }));
      navigator.storage?.persist?.();
      done();
    } catch (err) {
      console.warn(err);
      btn.disabled = false;
      btn.textContent = '保存中断，点击继续';
    }
  };
  btn.addEventListener('click', save);
  // 安装成应用后自动保存
  addEventListener('appinstalled', save);
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) save();
}

/* ---------- 安装 ---------- */

let prompt = null;
addEventListener('beforeinstallprompt', ev => {
  ev.preventDefault();
  prompt = ev;
  $('install').hidden = false;
});
addEventListener('appinstalled', () => { $('install').hidden = true; });
$('install').addEventListener('click', () => {
  $('install').hidden = true; // 浏览器每次只允许弹一次
  prompt?.prompt();
  prompt = null;
});
