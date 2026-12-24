/*
 * 生成英汉部分 en/。要先有 data/（释义里提到英文词的汉语词，只收词典里有的）。
 *
 *   node tools/en-zh.mjs 译词.jsonl 汉语词条.jsonl EnDict的data/s
 *
 * 前两个文件由 translations.py 生成；EnDict 的数据只用来认词形（went → go）。
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { simplify } from './simplify.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const [src, own, endict] = process.argv.slice(2);
if (!endict) { console.error('用法：node tools/en-zh.mjs 译词.jsonl 汉语词条.jsonl EnDict的data/s'); process.exit(1); }
const lines = f => fs.readFileSync(f, 'utf8').trimEnd().split('\n');
const SHARD_CHARS = 45_000;
const HAN = /\p{Script=Han}/u;

const zh = new Map(lines(path.join(ROOT, 'data/words.txt')).map(l => {
  const [w, k] = l.split('\t');
  return [w, +k.slice(1)];
}));

// 小写查询词 → Map(原写法 → { s: Map(词性+义项 → [词性, 义项, 译词 Map]), r: 相关词 })
const words = new Map();
function head(en) {
  const k = en.toLowerCase().replace(/’/g, "'");
  if (!words.has(k)) words.set(k, new Map());
  const m = words.get(k);
  if (!m.has(en)) m.set(en, { s: new Map(), r: new Set() });
  return m.get(en);
}

/* ---------- 英文词条的汉语译词 ---------- */

for (const line of lines(src)) {
  const [en, pos, gloss, terms] = JSON.parse(line);
  if (gloss === 'CHECK') continue; // 编者标明有待核对
  for (const [raw, tr, note] of terms) {
    for (const x of raw.split('//')) {
      const t = x.replace(/\[\[(?:[^\[\]|]*\|)?([^\[\]|]*)\]\]/g, '$1').replace(/^\s*[\^*]?/, '').replace(/\s+/g, ' ').trim();
      if (!HAN.test(t) || /[\[\]{}<>=]|&\w+;/.test(t) || [...t].length > 24) continue;
      const w = simplify(t);
      const h = head(en), id = pos + '\t' + gloss;
      if (!h.s.has(id)) h.s.set(id, [pos, gloss, new Map()]);
      const list = h.s.get(id)[2];
      const pinyin = tr.split(/[,;/]/)[0].replace(/[\[\]^']{2,}|[\[\]^]/g, '').trim();
      const about = /[\[\]{}<>=|]/.test(note) ? '' : note;
      const old = list.get(w);
      if (!old) list.set(w, [w, pinyin, about]);
      else { old[1] ||= pinyin; old[2] ||= about; }
    }
  }
}

/* ---------- 汉语词条的英文释义里提到的词，补充译词没有的 ---------- */

const mention = new Map(); // 小写英文 → [原写法, Set(汉语词)]
for (const line of lines(own)) {
  const [t, s, , , defs] = JSON.parse(line);
  const w = [s && simplify(s), simplify(t)].find(x => x && zh.has(x));
  if (!w) continue;
  for (const def of defs) {
    if (/\b(?:form|spelling|synonym|abbreviation|surname|given name) of\b|\b(?:county|district|town|township|village|subdistrict)\b/i.test(def)) continue;
    // 只要并列几个同义词的释义，“某省的一个地方”这类整句里拆出的片段不算
    const pieces = def.replace(/\([^()]*\)/g, ' ').split(/[;,]/).map(x => x.trim()).filter(Boolean);
    if (pieces.some(x => x.split(/\s+/).length > 4)) continue;
    for (const piece of pieces) {
      const en = piece.replace(/\.$/, '').replace(/^(?:to|a|an|the|to be) (?=\S)/, '').replace(/\s+/g, ' ');
      if (!/^[a-z][a-z' -]*[a-z]$/.test(en) || en.split(' ').length > 3) continue;
      const k = en.toLowerCase();
      if (!mention.has(k)) mention.set(k, [en, new Set()]);
      mention.get(k)[1].add(w);
    }
  }
}
for (const [k, [en, set]] of mention) {
  const direct = new Set([...(words.get(k)?.values() || [])].flatMap(h => [...h.s.values()].flatMap(x => [...x[2].keys()])));
  const more = [...set].filter(w => !direct.has(w)).sort((a, b) => zh.get(b) - zh.get(a)).slice(0, 16);
  if (!more.length) continue;
  const h = words.has(k) ? words.get(k).values().next().value : head(en);
  more.forEach(w => h.r.add(w));
}

/* ---------- 词形表和词性（取自 EnDict） ---------- */

const lexicon = new Map();
for (const file of fs.readdirSync(endict)) {
  for (const [w, e] of Object.entries(JSON.parse(fs.readFileSync(path.join(endict, file), 'utf8')))) lexicon.set(w, e);
}

/* ---------- 汉语词条英文释义里的实词：名词、动词、形容词、-ly 副词 ---------- */

// 虚词、代词、数词、情态动词，以及释义里的说明用语。EnDict 给其中不少词标了名词等词性，要单独排除
const STOP = new Set(`a an the and or nor but if then than so as of in on at to for from by with without into onto upon over under
about above below between among through during before after since until against toward towards via per off out up down
i you he she it we they me him her us them my your his its our their mine yours hers ours theirs this that these those
who whom whose which what where when why how there here oneself one ones itself himself herself themselves yourself myself
someone somebody something anyone anybody anything everyone everybody everything nobody nothing none
all any both each every few many more most much other others another such some no not only own same too very just also
two three four five six seven eight nine ten hundred thousand first second third
be am is are was were been being have has had having do does did doing will would shall should can could may might must ought
let etc eg ie vs cf sb sth e.g i.e
especially usually generally often chiefly mainly mostly originally literally figuratively formerly commonly typically
particularly specifically relatively only simply merely namely respectively
used see variant synonym alternative abbreviation classifier form spelling`.split(/\s+/));
const content = w => {
  if (w.length < 2 || STOP.has(w)) return false;
  const e = lexicon.get(w);
  if (!e) return false;
  const pos = [...(e.m || []), ...(e.w || [])].map(x => x[0]);
  return pos.some(p => p === 'n' || p === 'v' || p === 'a') || (w.endsWith('ly') && pos.includes('r'));
};
const tokens = new Map(); // 释义里的词 → 要记到哪些词下面（本身和原形）
function indexAs(t) {
  if (!tokens.has(t)) {
    const own = lexicon.has(t) ? t : t.toLowerCase();
    const bases = (lexicon.get(own)?.f || []).map(x => x[0].toLowerCase()).filter(b => b !== own.toLowerCase() && content(b));
    const k = t.toLowerCase();
    // 只是某个词的变化形式（没有自己的释义）时，记在原形下
    const self = content(k) && (!bases.length || words.has(k) || lexicon.get(k)?.m) ? [k] : [];
    tokens.set(t, [...new Set([...self, ...bases])]);
  }
  return tokens.get(t);
}

const LATIN = /^[\x20-\x7e’‘“”…–—āáǎàēéěèīíǐìōóǒòūúǔùüǚǜ]+$/;
const found = new Map(); // 英文词 → Map(汉语词 → 分数)
for (const file of fs.readdirSync(path.join(ROOT, 'data/s'))) {
  for (const [w, e] of Object.entries(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/s', file), 'utf8')))) {
    const texts = [e.e, e.c?.e, ...(e.w?.s || []).map(x => (Array.isArray(x) ? x[0] : x.split('\n')[0]))]
      .filter(x => typeof x === 'string' && LATIN.test(x));
    for (const text of texts) {
      for (const sense of text.split(/[;；]/)) {
        const def = sense.trim().replace(/^\([^()]*\)\s*/, '');
        if (/\b(?:form|spelling|synonym|abbreviation) of\b|^(?:see|used in)\b/i.test(def)) continue;
        const hits = new Set((def.replace(/’/g, "'").replace(/'s\b/g, '').match(/[A-Za-z]+(?:[-'][A-Za-z]+)*/g) || []).flatMap(indexAs));
        for (const t of hits) {
          if (!found.has(t)) found.set(t, new Map());
          // 常用词在前；释义越短，这个词在其中分量越重
          const score = zh.get(w) - 18 * Math.min(8, hits.size);
          if (!(found.get(t).get(w) >= score)) found.get(t).set(w, score);
        }
      }
    }
  }
}
const MAX = 300;
const mentioned = new Map(); // 英文词 → [总数, [汉语词…]]
for (const [t, m] of found) {
  const shown = new Set([...(words.get(t)?.values() || [])].flatMap(h => [...h.r, ...[...h.s.values()].flatMap(x => [...x[2].keys()])]));
  const rest = [...m].filter(([w]) => !shown.has(w)).sort((a, b) => b[1] - a[1]).map(x => x[0]);
  if (rest.length) mentioned.set(t, [rest.length, rest.slice(0, MAX)]);
}

/* ---------- 词形：went、cats 指向原形 ---------- */

const LABEL = [[/past tense and past participle/, '过去式和过去分词'], [/past tense/, '过去式'], [/past participle/, '过去分词'],
  [/plural/, '复数'], [/comparative/, '比较级'], [/superlative/, '最高级'], [/-ing|present participle/, '现在分词'], [/third|-s form|present/, '第三人称单数']];
const forms = new Map();
for (const [form, e] of lexicon) {
  if (!e.f) continue;
  const k = form.toLowerCase();
  for (const [base, label] of e.f) {
    const b = base.toLowerCase();
    if (b === k || !(words.has(b) || mentioned.has(b))) continue;
    const name = LABEL.find(([re]) => re.test(label))?.[1];
    if (!name) continue;
    if (!forms.has(k)) forms.set(k, new Map());
    forms.get(k).set(b, name);
  }
}

/* ---------- 输出 ---------- */

const entries = new Map();
for (const [k, m] of words) {
  const heads = [...m].sort(([a], [b]) => (b === k) - (a === k)).map(([en, h]) => [en,
    [...h.s.values()].map(([pos, gloss, list]) => [pos, gloss, [...list.values()].map(x => (x[2] ? x : x[1] ? x.slice(0, 2) : x.slice(0, 1)))]),
    ...(h.r.size ? [[...h.r]] : [])]);
  entries.set(k, { h: heads });
}
for (const [k, m] of mentioned) {
  if (!entries.has(k)) entries.set(k, {});
  entries.get(k).m = m;
}
for (const [k, m] of forms) {
  if (!entries.has(k)) entries.set(k, {});
  entries.get(k).f = [...m];
}
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const keys = [...entries.keys()].sort(cmp);
// 常用程度：译词越多越常用；只是词形的为 0
const rank = e => {
  if (!e.h) return e.m ? 1 : 0;
  const n = e.h.reduce((sum, [, senses, more]) => sum + senses.reduce((a, s) => a + s[2].length, 0) + (more?.length || 0) / 4, 0);
  return Math.min(99, Math.max(1, Math.round(14 * Math.log2(1 + n))));
};
const list = keys.map(k => `${k}\t${rank(entries.get(k))}`).join('\n');

const out = path.join(ROOT, 'en');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 's'), { recursive: true });
const hash = crypto.createHash('sha256').update(list);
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
  const s = JSON.stringify(k) + ':' + JSON.stringify(entries.get(k));
  if (size && size + s.length > SHARD_CHARS) flush();
  if (!buf.length) first = k;
  buf.push(s); size += s.length;
}
flush();
fs.writeFileSync(path.join(out, 'words.txt'), list);
const version = hash.digest('hex').slice(0, 10);
const headwords = keys.filter(k => entries.get(k).h || entries.get(k).m).length;
const mb = Math.round((total + Buffer.byteLength(list)) / 1e6);
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({ version, words: headwords, mb, starts }));
console.log({ version, headwords, mentioned: mentioned.size, formsOnly: keys.length - headwords, shards: starts.length, mb, list: Buffer.byteLength(list) });
