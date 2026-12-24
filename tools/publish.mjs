/*
 * 由主数据 dict/ 生成网站用的 data/。订正都直接改 dict/，再运行：
 *
 *   node tools/publish.mjs
 *
 * dict/ 里每行一个词条：k 词头；n 常用程度（0-99，用来排序）；zhwikt、enwikt 取自 Wiktionary 的哪一页；
 * 其余照原样写进 data/：c 单字，i 成语（s 释义 d 出处 x 例句），w 词语，x 歇后语，p 拼音，e 英文。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
const DICT = path.join(ROOT, 'dict'), SHARD_CHARS = 45_000;
const HAN = /\p{Script=Han}/u;
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const fail = m => { console.error(m); process.exit(1); };
const table = f => fs.readFileSync(path.join(DICT, f), 'utf8').trimEnd().split('\n').map(l => l.split('\t'));

const entries = new Map(), where = new Map();
for (const f of fs.readdirSync(DICT, { recursive: true }).filter(f => f.endsWith('.jsonl')).sort()) {
  fs.readFileSync(path.join(DICT, f), 'utf8').split('\n').forEach((l, i) => {
    if (!l) return;
    let r;
    try { r = JSON.parse(l); } catch (e) { fail(`${f}:${i + 1} 格式有误：${e.message}`); }
    const { k, n, zhwikt, enwikt, ...e } = r;
    if (!k || !Number.isInteger(n) || !(e.c || e.i || e.w || e.x)) fail(`${f}:${i + 1} 缺词头、常用程度或内容`);
    if (entries.has(k)) fail(`${f}:${i + 1} 词头“${k}”重复，已见于 ${where.get(k)}`);
    entries.set(k, { n, zhwikt, enwikt, e });
    where.set(k, `${f}:${i + 1}`);
  });
}
const keys = [...entries.keys()].sort(cmp);
const known = new Map(table('pinyin.tsv')), simple = Object.fromEntries(table('simple.tsv'));

const inUse = new Set(keys.flatMap(k => [...k]));
const pinyin = {};
for (const [c, p] of known) if (inUse.has(c)) pinyin[c] = p;
const missing = [...inUse].filter(c => HAN.test(c) && !known.has(c));

const latin = s => s.replace(/ɡ/g, 'g').replace(/ɑ/g, 'a');
const bare = s => latin(s).normalize('NFD').replace(/[\u0300\u0301\u0304\u030c]/g, '').normalize('NFC');
const kind = e => (e.c ? 'c' : e.i ? 'i' : e.w ? 'w' : 'x');
// 词的无调读音：每个字都是首选读音时为空，不确定时为 ?
const spell = (k, e) => {
  if ([...k].length === 1) return '';
  if (!e.p) return '?';
  const p = e.p.split(' ').map(bare);
  return [...k].filter(c => HAN.test(c)).every((c, i) => p[i] === (pinyin[c] || '').split(' ')[0]) ? '' : p.join(' ');
};
// 每行：词、类别（c 字 i 成语 w 词 x 歇后语）和常用程度、读音、歇后语的谜底
const list = keys.map(k => {
  const { n, e } = entries.get(k);
  return `${k}\t${kind(e)}${n}\t${spell(k, e)}${e.x ? '\t' + e.x.join('；') : ''}`.trimEnd();
}).join('\n');
const helper = JSON.stringify({ pinyin, simple });

const out = path.join(ROOT, 'data');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 's'), { recursive: true });
const hash = crypto.createHash('sha256').update(list).update(helper);
const starts = [];
let buf = [], size = 0, first = null, total = 0;
const flush = () => {
  if (!buf.length) return;
  const t = '{' + buf.join(',\n') + '}';
  hash.update(t);
  total += Buffer.byteLength(t);
  fs.writeFileSync(path.join(out, 's', starts.length + '.json'), t);
  starts.push(first);
  buf = []; size = 0;
};
for (const k of keys) {
  const s = JSON.stringify(k) + ':' + JSON.stringify(entries.get(k).e);
  if (size && size + s.length > SHARD_CHARS) flush();
  if (!buf.length) first = k;
  buf.push(s); size += s.length;
}
flush();
fs.writeFileSync(path.join(out, 'words.txt'), list);
fs.writeFileSync(path.join(out, 'pinyin.json'), helper);
const credits = (f, note, line) => fs.writeFileSync(path.join(out, f), note + '\n' + keys.map(k => line(k, entries.get(k))).filter(Boolean).join('\n') + '\n');
credits('english.txt', '# 取自英文版 Wiktionary 的词条（CC BY-SA 4.0）。每行：词条、原页面。原页面和作者名单：https://en.wiktionary.org/wiki/原页面',
  (k, r) => r.enwikt && `${k}\t${r.enwikt.join('；')}`);
credits('wiktionary.txt', '# 取自中文版 Wiktionary 的内容（CC BY-SA 4.0）。每行：词条、原页面、取用部分。原页面和作者名单：https://zh.wiktionary.org/wiki/原页面',
  (k, r) => r.zhwikt && `${k}\t${r.zhwikt[0]}\t${r.zhwikt.slice(1).join('、')}`);
const version = hash.digest('hex').slice(0, 10);
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({ version, words: keys.length, mb: Math.round((total + Buffer.byteLength(list) + Buffer.byteLength(helper)) / 1e6), starts }));
console.log({ version, entries: keys.length, shards: starts.length });
if (missing.length) console.log('pinyin.tsv 里没有读音的字：', missing.join(''));
