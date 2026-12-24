/*
 * 从 chinese-xinhua 的原始数据生成 data/。
 *
 *   node tools/build.mjs 路径/chinese-xinhua/data 路径/zhwiktionary-chinese.json 路径/english-chinese.json
 *
 * 第二个文件由 wiktionary.mjs 生成，提供现代释义、缺少的词条、拼音和英文。
 * 第三个文件由 translations.py 和 english.mjs 生成，只补前两者都没有的词，释义是英文词。
 *
 * 原始数据请放在本文件夹之外：这里的一切都会发布到网站上。
 */
import { restoreZhu, READING } from './zhu.mjs';
import { restoreText, restoreWords, restoreIdioms, restoreNames, respell, MISSPELT } from './restore.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve(import.meta.dirname, '..');
const src = process.argv[2];
if (!src) { console.error('用法：node tools/build.mjs 路径/chinese-xinhua/data'); process.exit(1); }
const wiki = process.argv[3] ? JSON.parse(restoreZhu(fs.readFileSync(process.argv[3], 'utf8'))) : [];
const english = process.argv[4] ? JSON.parse(restoreZhu(fs.readFileSync(process.argv[4], 'utf8'))) : [];
const read = f => JSON.parse(fs.readFileSync(path.join(src, f + '.json'), 'utf8'));
const SHARD_CHARS = 45_000;
const stats = {};
const count = (k, n = 1) => { stats[k] = (stats[k] || 0) + n; };

/* ---------- 文字与拼音 ---------- */

const H = '\\u3400-\\u9fff\\u{20000}-\\u{3ffff}〇';
const HAN = new RegExp(`^[${H}]+$`, 'u');
const L = 'a-züāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜńňǹḿê';
const latin = s => s.replace(/ɡ/g, 'g').replace(/ɑ/g, 'a');
const bare = s => latin(s).normalize('NFD').replace(/[\u0300\u0301\u0304\u030c]/g, '').normalize('NFC');
const toned = s => s !== bare(s);

const usual = new Map(), simple = {}, tradOf = new Map();
for (const line of fs.readFileSync(path.join(ROOT, 'tools/han.tsv'), 'utf8').trimEnd().split('\n')) {
  const [c, py, s] = line.split('\t');
  if (py) usual.set(c, py);
  if (s !== c) {
    simple[c] = s;
    if (!tradOf.has(s)) tradOf.set(s, []);
    tradOf.get(s).push(c);
  }
}

const syllables = new Set([...[...usual.values()].map(bare), 'm', 'n', 'ng', 'hm', 'ê', 'ei', 'yo', 'o', 'lo', 'dei', 'zhei', 'nei', 'shei', 'tei', 'dia', 'fiao']);

function tidy(s) {
  s = latin(s).normalize('NFC').replace(/\r/g, '')
    .replace(/﹑/g, '、').replace(/﹔/g, '；').replace(/﹐/g, '，').replace(/∶/g, '：').replace(/(?<=[\u4e00-\u9fff])[﹒．](?=[\u4e00-\u9fff])/g, '·').replace(/[﹒．]/g, '.')
    .replace(/[♂●◇╠]/g, '').replace(/[\u3000\t ]+/g, ' ');
  const paren = new RegExp(`\\(([^()]*[${H}～][^()]*)\\)`, 'gu'); // 含中文的括号用全角
  s = s.replace(paren, '（$1）').replace(paren, '（$1）');
  // 中文之间的半角标点
  const near = `[${H}～》）”"。、]`;
  s = s.replace(new RegExp(`(?<=${near}) ?, ?`, 'gu'), '，').replace(new RegExp(`(?<=${near}) ?; ?`, 'gu'), '；')
    .replace(new RegExp(`(?<=[${H}～])!`, 'gu'), '！').replace(new RegExp(`(?<=[${H}～])\\?(?=$|[\\n”》;；）-])`, 'gu'), '？')
    .replace(/-{2,}/g, '——').replace(/([。！？”])——(?=[^，。]{1,24}《)/g, '$1 ——').replace(/([。！？”])——(?=《)/g, '$1 ——');
  return s.trim();
}

/* ---------- 读入 ---------- */

// 原始数据删冒号和左引号时按字节删，连带删坏了一些字（见 restore.mjs）
const mended = Object.fromEntries(['word', 'idiom', 'ci'].map(f => [f, restoreText(fs.readFileSync(path.join(src, f + '.json'), 'utf8'), () => count('还原被毁的字'), f)]));
const heads = JSON.parse(mended.idiom);
const renamed = restoreIdioms(heads, usual, s => bare(s.toLowerCase()));
mended.idiom = JSON.stringify(heads.filter(r => !MISSPELT.has(r.word)));
mended.ci = JSON.stringify(JSON.parse(mended.ci).filter(r => !MISSPELT.has(r.ci)));
count('还原被毁的成语词头', renamed.length);
for (const f in mended) mended[f] = respell(restoreZhu(restoreNames(mended[f], renamed)));
const chars = JSON.parse(mended.word), idioms = JSON.parse(mended.idiom), words = JSON.parse(mended.ci), sayings = read('xiehouyu');
restoreWords(words);
const known = new Set([...idioms.map(r => r.word), ...words.map(r => r.ci), ...chars.map(r => r.word)]);
const common = new Set(); // 现代词，用来判断例句从哪里开始

// 原始数据丢了所有的左引号：“同啊”。 只剩 同啊”。 按上下文补回，补不回就去掉右引号
const LEAD = /[与同通作即叫称为见跟似用从的指说曰谓写成读像如是及和或]$/;
function quotes(s) {
  if (!s.includes('”')) return pairs(s);
  let out = '';
  const parts = s.split('”');
  const last = parts.pop();
  for (const p of parts) {
    if (p.lastIndexOf('“') >= 0) { out += p + '”'; continue; }
    const m = p.match(/^([\s\S]*[，。；：、（(！？\n ]|)([^，。；：、（(！？\n ]*)$/);
    const [, head, tail] = m;
    let at = -1;
    const cite = p.lastIndexOf('》');
    for (let i = 1; i < tail.length && at < 0; i++) if (LEAD.test(tail.slice(0, i)) && known.has(tail.slice(i))) at = i;
    if (at < 0 && known.has(tail)) at = 0;
    if (at < 0) for (let i = tail.length - 1; i > 0 && at < 0; i--) if (tail.length - i <= 8 && LEAD.test(tail.slice(0, i))) at = i;
    if (at < 0 && tail && tail.length <= 4) at = 0;
    if (cite >= 0 && p.length - cite > 2 && /[。！？’]$/.test(p)) {
      const cut = cite + 1 + p.slice(cite + 1).match(/^(?:[。，]|(?:第[一二三四五六七八九十百○〇0-9]+|卷[一二三四五六七八九十百○〇0-9]+|[（(][^）)]*[）)]|[序跋注上中下折回出章卷节本集](?![\u4e00-\u9fff]{0,1}[，。]))*)/)[0].length;
      const [a, b] = [p.slice(0, cut), p.slice(cut)];
      const said = b.match(/^([^，。；！？‘]{0,10}?(?:曰|云|道|注|谓))(?=.{3})/);
      out += said ? `${a}${said[1]}：“${b.slice(said[1].length)}”` : `${a}${/[。，]$/.test(a) ? '' : '：'}“${b}”`;
      count('补回引号');
    } else if (at >= 0) { out += head + tail.slice(0, at) + '“' + tail.slice(at) + '”'; count('补回引号'); }
    else { out += p; count('去掉单个引号'); }
  }
  return pairs(out + last).replace(/([。！？])”。/g, '$1”');
}
// 直引号成对换成弯引号
function pairs(s) {
  if ((s.match(/"/g) || []).length % 2) return s.replace(/"/g, '');
  let open = false;
  return s.replace(/"/g, () => ((open = !open) ? '“' : '”'));
}
const text = s => quotes(tidy(s)).replace(/^[：；，]\s*/, '');

// 走～走。 → 走：～走。 释义和例子之间的冒号也丢了，能认出例词时补回
function colon(s, word) {
  const p = s.indexOf('～');
  if (p < 1 || s.slice(0, p).includes('：')) return s;
  const plain = s.replace(/～/g, word), k = [...word].length === 1 ? word.length : 0;
  if (!k) return s;
  let best = null;
  for (let a = 0; a <= 3; a++) for (let b = 0; b <= 3; b++) {
    if (a + b < 1 || p - a < 1) continue;
    const t = plain.slice(p - a, p + k + b);
    if (t.length === a + b + k && common.has(t) && (!best || t.length > best.n)) best = { n: t.length, at: p - a };
  }
  while (best && /[他她我你它很不太这那人]/.test(s[best.at - 1])) best.at--;
  if (!best || best.at < 1 || !/[\p{Script=Han}）]$/u.test(s.slice(0, best.at))) return s;
  return s.slice(0, best.at) + '：' + s.slice(best.at);
}

/* ---------- 汉字 ---------- */

const PYLINE = new RegExp(`^[${L}ɡɑ]+$`, 'u');
const PYWORDS = new RegExp(`^[A-Za-z${L}ɡɑ－\\-—,，'’ ·]+$`, 'u');
const entries = new Map(), compounds = new Map();
const entry = k => { if (!entries.has(k)) entries.set(k, {}); return entries.get(k); };

// 高频字：more 字段是完整的字典文本
function parseMore(ch, more) {
  const lines = latin(more).split('\n').map(l => l.trim()).filter(Boolean);
  const top = lines.shift() || '';
  const out = { r: [], d: [] };
  const info = top.match(/总笔画 ?(\d+)/);
  if (info) out.n = +info[1];
  const rad = top.match(/部首 (\S+) 部首笔画/);
  if (rad) out.b = rad[1];
  const order = more.match(/笔顺编号(\d+)/);
  if (order) out.o = order[1];
  // 近义字、反义字：开头连续两行只有汉字和分号
  const glyphs = l => (/^(?:[^\x00-\x7f；]{1,3} ?；)+$/.test(l) ? l.split('；').map(x => x.trim()).filter(x => HAN.test(x)) : null);
  let i = 0;
  if (/^[A-Za-z].*；$/.test(lines[0] || '')) out.e = lines[i++].split('；').map(x => x.trim()).filter(Boolean).join('; ');
  const g1 = glyphs(lines[i] || ''), g2 = glyphs(lines[i + 1] || '');
  if (g1 && g2) { out.j = g1; out.f = g2; }

  const isHead = l => l === ch || (l.startsWith(ch) && /^\d$/.test(l.slice(ch.length)));
  for (; i < lines.length; i++) {
    if (!isHead(lines[i])) continue;
    const sec = { v: [], p: '', body: [] };
    let j = i + 1, z = false;
    for (let k = 0; k < 5 && j < lines.length; k++, j++) { // 异体、读音、词性
      const l = lines[j];
      const zh = l.match(new RegExp(`^([${L}]+)　`, 'u'));
      if (zh) { sec.p = zh[1]; z = true; j++; break; }
      if (PYLINE.test(l)) { sec.p = l; j++; break; }
      if (/^[（(].*[）)]$/.test(l) || /^[^\x00-\x7f。，]+(、[^\x00-\x7f。，]+)*$/.test(l) && !/^〈/.test(l)) sec.v.push(...l.replace(/[（）()①-⑳～?]/g, '').split(/[、，]/));
      else if (/^〈.+〉$/.test(l)) sec.pos = l;
      else if (!/^\(\d+\)$/.test(l)) break;
    }
    if (/^〈.+〉$/.test(lines[j] || '')) sec.pos = lines[j++];
    for (; j < lines.length && !isHead(lines[j]); j++) sec.body.push(lines[j]);
    i = j - 1;
    if (!sec.p) sec.p = out.d.at(-1)?.p || '';
    if (sec.p && !syllables.has(bare(sec.p))) continue; // “佻 tiāotà”一类是词，不是单字读音
    (z ? concise : detailed)(ch, sec, out);
  }
  return out;
}

const junk = l => /^郑码|^笔画数|^[A-Za-z][^\u4e00-\u9fff]*；$/.test(l);

function numbered(lines) { // (1) 独占一行，后面是内容
  const items = [];
  let fresh = true;
  for (const l of lines) {
    if (/^\(\d+\)$/.test(l)) { fresh = true; continue; }
    if (fresh || !items.length) { items.push([l]); fresh = false; } else items.at(-1).push(l);
  }
  return items;
}

function concise(ch, sec, out) {
  const stop = sec.body.findIndex(junk);
  const body = stop < 0 ? sec.body : sec.body.slice(0, stop);
  const s = numbered(body).map(g => colon(text(g.join('')), ch)).filter(Boolean);
  const old = out.r.find(r => r.p === sec.p);
  if (old) old.s.push(...s);
  else if (s.length) out.r.push({ p: sec.p, s });
  out.v = [...(out.v || []), ...sec.v.map(v => [v, sec.p])];
}

function detailed(ch, sec, out) {
  const own = [];
  let word = null;
  const b = sec.body;
  for (let i = 0; i < b.length; i++) {
    const l = b[i], next = b[i + 1] || '';
    if (HAN.test(l.replace(/[，、·（）]/g, '')) && [...l].length > 1 && l.includes(ch) && PYWORDS.test(next)
        && new RegExp(`[${L}]{2}`, 'u').test(next)) {
      word = { w: l, p: next, body: [] };
      if (!compounds.has(l)) compounds.set(l, []);
      compounds.get(l).push(word);
      i++;
    } else if (!junk(l)) (word ? word.body : own).push(l);
  }
  out.v = [...(out.v || []), ...sec.v.map(v => [v, sec.p])];
  const s = numbered(own.filter(l => !/^另见/.test(l)).map(l => l.replace(/ ?\[[^\]\u4e00-\u9fff]*\]/g, '').replace(/^\[[口方书]\]：?/, ''))).map(g => g.filter(Boolean)).filter(g => g.length);
  if (s.length) out.d.push({ p: sec.p, ...(sec.pos && { t: sec.pos.replace(/[〈〉]/g, '') }), s });
}

// 生僻字：explanation 里的 字pinyin 1.… 2.…
function parseShort(ch, e) {
  const t = '\n' + latin(e);
  const re = new RegExp(`\\n\\s*${ch}[^a-z\\n]{0,12}?([${L}]+)\\d?`, 'gu');
  const marks = [...t.matchAll(re)];
  return marks.map((m, i) => {
    const body = t.slice(m.index + m[0].length, marks[i + 1]?.index).replace(/〈.〉/g, '');
    const s = body.split(/\s*(?:[⒈-⒛]|(?<![\d·])\d{1,2}\.(?!\d))\s*/).map(x => x.replace(/\s*\n\s*/g, ' ').trim()).filter(x => x && !/^[?？]$/.test(x));
    return { p: m[1], s };
  }).filter(r => r.s.length && syllables.has(bare(r.p)));
}

const groups = new Map();
for (const r of chars) {
  if (!HAN.test(r.word)) continue;
  if (!groups.has(r.word)) groups.set(r.word, []);
  groups.get(r.word).push(r);
}
const raw = new Map();
for (const [ch, rows] of groups) {
  const full = rows.find(r => r.more.includes('笔顺编号'));
  if (full) { raw.set(ch, { full, rows }); continue; }
}
// 第一遍只为收集现代词（colon 要用）
for (const [ch, { full }] of raw) parseMore(ch, full.more);
for (const w of compounds.keys()) common.add(w);
for (const r of idioms) common.add(r.word);
compounds.clear();

const readings = new Map(); // 字 → 带调读音
const addReading = (ch, p) => {
  if (!p) return;
  if (!readings.has(ch)) readings.set(ch, []);
  if (!readings.get(ch).includes(p)) readings.get(ch).push(p);
};

for (const [ch, rows] of groups) {
  let c;
  if (raw.has(ch)) {
    const { full } = raw.get(ch);
    c = parseMore(ch, full.more);
    const short = parseShort(ch, full.explanation);
    if (!c.r.length) c.r = short.map(r => ({ p: r.p, s: r.s.map(s => colon(text(s), ch)) }));
    // 简明释义没有的读音，从另一本里补
    else for (const r of short) if (toned(r.p) && !c.r.some(x => x.p === r.p)) c.r.push({ p: r.p, s: r.s.map(s => colon(text(s), ch)) });
    if (!c.r.length && c.d.length) { c.r = c.d.map(d => ({ p: d.p, s: d.s.map(g => text(g[0])) })); c.d = []; }
    c.d = c.d.map(d => ({ ...d, s: d.s.map(g => g.map(text)) }));
    // 还缺的读音，取详细释义里各义项的第一行
    for (const p of new Set(c.d.map(d => d.p))) if (toned(p) && !c.r.some(x => x.p === p)) {
      const s = c.d.filter(d => d.p === p).flatMap(d => d.s.map(g => g[0])).filter(x => !/^(又如|（(形声|会意|象形|指事)|同本义)/.test(x));
      if (s.length) c.r.push({ p, s: s.slice(0, 8) });
    }
    const main = latin(full.pinyin);
    c.r.sort((a, b) => (b.p === main) - (a.p === main));
    if (!c.b && full.radicals) c.b = full.radicals;
  } else {
    // 生僻字的字头常常乱码（释义属于另一个字）。读音对得上 Unicode 才收
    const r = [];
    for (const row of rows) {
      const list = parseShort(ch, row.explanation);
      if (list.some(x => bare(x.p) === bare(usual.get(ch) || '-'))) r.push(...list.filter(x => !r.some(y => y.p === x.p)));
      else count('剔除存疑生僻字');
    }
    if (!r.length) continue;
    c = { r: r.map(x => ({ p: x.p, s: x.s.map(s => text(s)) })), d: [], rare: 1 };
    const row = rows.find(x => x.radicals);
    if (row) { c.b = row.radicals; c.n = +row.strokes; }
  }
  if (!c.r.length) { count('没有释义的字'); continue; }
  for (const r of c.r) addReading(ch, r.p);
  // 繁体、异体：字形也有乱码，用读音核对
  const trad = (tradOf.get(ch) || []);
  const other = [...new Set((c.v || []).filter(([v, p]) => [...v].length === 1 && HAN.test(v) && v !== ch && !trad.includes(v)
    && usual.has(v) && bare(usual.get(v)) === bare(p)).map(([v]) => v))];
  delete c.v;
  const alt = trad.filter(t => !(ch === '着' || ch === '了')); // 着、了自身就是正字
  if (alt.length) c.t = alt;
  if (other.length) c.y = other;
  if (!c.d.length) delete c.d;
  entry(ch).c = c;
  count('汉字');
}

/* ---------- 拼音：对齐到每个字 ---------- */

const extra = new Map(); // Wiktionary 单字页的读音，只用来对齐
const sylOf = ch => [...new Set([...(readings.get(ch) || []), usual.get(ch), ...(extra.get(ch) || [])].filter(Boolean).map(bare))];
function align(word, py) {
  const cs = [...word].filter(c => HAN.test(c));
  const s = latin(py).toLowerCase().replace(/[^\p{L}]/gu, '').normalize('NFC');
  const b = [...s].map(x => bare(x)).join('');
  const go = (i, at) => {
    if (i === cs.length) return at === s.length ? [] : null;
    for (const y of sylOf(cs[i]).sort((x, z) => z.length - x.length)) {
      if (!b.startsWith(y, at)) continue;
      const rest = go(i + 1, at + y.length);
      if (rest) return [s.slice(at, at + y.length), ...rest];
    }
    if (cs[i] === '儿' && b[at] === 'r') { const rest = go(i + 1, at + 1); if (rest) return ['r', ...rest]; }
    return null;
  };
  return b.length === s.length ? go(0, 0) : null;
}
const pinyinOf = new Map(); // 词 → 每字读音
const reads = (ch, list) => { for (const p of list) if (toned(p)) addReading(ch, p); };

for (const [w, list] of compounds) {
  for (const c of list) {
    c.a = align(w, c.p);
    if (c.a && !pinyinOf.has(w)) pinyinOf.set(w, c.a);
  }
}
for (const r of idioms) {
  const w = r.word, cs = [...w].filter(c => HAN.test(c));
  if (pinyinOf.has(w)) continue;
  let a = align(w, r.pinyin);
  if (!a) { // 个别音节有误或缺漏：只有一个读音的字可以直接改正
    const p = latin(r.pinyin).split(/[ ，,、]+/).filter(Boolean);
    a = cs.map((c, i) => {
      if (p.length === cs.length && sylOf(c).includes(bare(p[i]))) return p[i];
      return readings.get(c)?.length === 1 ? readings.get(c)[0] : null;
    });
    count(a.every(Boolean) ? '改正成语拼音' : '去掉成语拼音');
    if (!a.every(Boolean)) a = null;
  }
  if (a) pinyinOf.set(w, a);
}
// 其他词：借用已知的词，再看是不是只有一个读音。拿不准就不标
function guess(w) {
  const cs = [...w].filter(c => HAN.test(c));
  const out = cs.map(c => (readings.get(c)?.length === 1 && !entries.get(c)?.c?.rare ? readings.get(c)[0] : null));
  const s = cs.join('');
  for (let n = Math.min(4, cs.length - 1); n > 1; n--) for (let i = 0; i + n <= cs.length; i++) {
    if (!out.slice(i, i + n).includes(null)) continue;
    const a = pinyinOf.get(cs.slice(i, i + n).join(''));
    if (a && a.length === n) a.forEach((p, k) => { if (!out[i + k] && toned(p)) out[i + k] = p; });
  }
  return s && out.every(Boolean) ? out : null;
}

/* ---------- 词语、成语、歇后语 ---------- */

const senses = s => {
  const t = tidy(s.replace(/(?<=")\?|\?(?=[\u4e00-\u9fff]*")/g, '□'));
  return t.split(/\s*(?:\n|^)\s*\d{1,2}[.·]\s*/).flatMap(x => (/[①②]/.test(x) ? x.split(/[①-⑳]/) : [x]))
    .map(x => quotes(x.replace(/\s*\n\s*/g, ' ').trim())).filter(x => x && x !== '无');
};
const modern = new Set(), rich = new Set();

for (const r of idioms) {
  const w = r.word.replace(/,/g, '，').trim();
  const i = { s: senses(r.explanation) };
  if (r.derivation && r.derivation !== '无') i.d = text(r.derivation);
  if (r.example && r.example !== '无') {
    const [x, from] = text(r.example).split('★');
    i.x = from ? [x.trim(), from.trim()] : [x.trim()];
  }
  if (i.d && i.x) rich.add(w);
  entry(w).i = i;
  count('成语');
}

const KEEP = { '卡拉ok': '卡拉OK', '阿q': '阿Q', '阿q正传': '阿Q正传' };
const squash = s => s.replace(/[^\p{Script=Han}]/gu, '');
for (const r of words) {
  let w = r.ci.trim(), note = '';
  const m = w.match(/^(.+?)[(（](.*)[)）]$/);
  if (m) { w = m[1]; if (/\d/.test(m[2])) note = `（${m[2].replace(/\s/g, '').replace('-', '—').replace(/—$/, '— ')}）`; }
  w = (KEEP[w] || w).replace(/,|﹐/g, '，').replace(/\u3000| /g, '');
  if (!KEEP[r.ci] && !/^[\p{Script=Han}〇，、；：·…！？“”《》]+$/u.test(w)) { count('剔除残缺词头'); continue; }
  if ([...w].length < 2) { count('剔除残缺词头'); continue; }
  const s = senses(r.explanation).map(x => x.replaceAll(`亦作“${w}”。`, '').trim()).filter(Boolean);
  if (!s.length) { count('没有释义的词'); continue; }
  if (note) s[0] = note + s[0];
  if (!/^\s*1\./.test(r.explanation)) modern.add(w);
  const e = entry(w);
  if (e.i) { // 成语库里已有的解释不重复
    const have = new Set(squash(e.i.s.join('') + w));
    const fresh = s.filter(x => { const q = [...squash(x.replace(/(语本|语出|典出|见)《.*$/, ''))]; return q.length > 3 && !/^见“/.test(x) && q.filter(c => !have.has(c)).length / q.length > 0.45; });
    if (!fresh.length) continue;
    s.splice(0, s.length, ...fresh);
  }
  if (e.w) { e.w.s.push(...s.filter(x => !e.w.s.includes(x))); continue; }
  e.w = { s };
  count('词语');
}

// 字典正文里带拼音的词：补拼音和英文，词库没有的词连同释义一起收
for (const [w, list] of compounds) {
  const e = entry(w);
  const en = [], s = [];
  for (const c of list) for (const g of numbered(c.body)) {
    let [first, ...rest] = g;
    const m = first.match(/^\[([A-Za-z(][^\]]*)\]\s*(?:\[.\])?：?\s*/);
    if (m) { if (en.length < 3) en.push(m[1].split(';')[0].replace(/╠/g, '--').trim()); first = first.slice(m[0].length); }
    first = first.replace(/^\[.\]：?/, '');
    if (first) s.push(text(first) + (rest.length ? '\n' + rest.map(text).join('\n') : ''));
  }
  if (!e.i && !e.w) {
    if (!s.length) { if (!Object.keys(e).length) entries.delete(w); continue; }
    e.w = { s };
    count('从字典正文补的词');
  }
  if (en.length) e.e = [...new Set(en)].join('; ');
}

for (const r of sayings) {
  const w = r.riddle.trim().replace(/,/g, '，');
  const e = entry(w);
  e.x = [...new Set([...(e.x || []), ...r.answer.split(/[；;]/).map(x => x.trim().replace(/[，。]$/, '')).filter(Boolean)])];
}
count('歇后语', [...entries.values()].filter(e => e.x).length);

/* ---------- 并入中文版 Wiktionary ---------- */

const MARKS = { a: 'āáǎà', e: 'ēéěè', i: 'īíǐì', o: 'ōóǒò', u: 'ūúǔù', ü: 'ǖǘǚǜ', ê: 'ê̄ếê̌ề' };
function placeTone(s) { // goū → gōu
  const tone = '\u0304\u0301\u030c\u0300'.indexOf(s.normalize('NFD').match(/[\u0304\u0301\u030c\u0300]/)?.[0] || '-');
  const b = bare(s);
  if (tone < 0 || b.includes('ê')) return s;
  const at = /[ae]/.test(b) ? b.search(/[ae]/) : b.includes('ou') ? b.indexOf('o') : Math.max(...[...'iouü'].map(v => b.lastIndexOf(v)));
  return at < 0 ? s : b.slice(0, at) + MARKS[b[at]][tone] + b.slice(at + 1);
}
const inExample = r => r.r.some(g => g.s.some(x => x.length > 1)); // 带例句的多为常用词
const updated = new Map(), wikiNew = new Map(), wikiPinyin = new Map(), credit = new Map();
const thank = (k, r, what) => { if (!credit.has(k)) credit.set(k, [r.t, new Set()]); credit.get(k)[1].add(what); };
const keyOf = r => (entries.has(r.t) ? r.t : r.k);
// 两边都有释义的普通词：现代释义在前，旧释义里说法不同的留在后面；方言、古语和地名义项排在最后
const LATE = /^（[^）]*(?:[^官国]话|[粤吴闽湘赣晋平]语|闽南语|闽东语|闽北语|莆仙语|客家语|方言|古语|古旧|古典|文言|废弃|弃用|过时|罕用|书面|～)[^）]*）/;
const POINTER = /^(?:（[^）]*）)?(?:同|见|参见|即)?[“「]?[^，。；]{1,12}[”」]?(?:的)?(?:同义词|近义词|异体|另一种写法|另一种说法)|^同[^，。；]{1,12}。$/;
const DROP = { // 旧释义已经不对，不再显示
  手机: /话筒/, 同性恋: /心理变态/,
};
const OLD_FIRST = new Set(['小区']); // Wiktionary 的释义反而偏，保留旧释义在前
const core = s => s.split('\n')[0].replace(/^（[^）]*）/, '').replace(/^(?:比喻|形容|谓|指)/, '').replace(/[^\p{Script=Han}]/gu, '');
function alike(a, b) { // 旧释义 a 的意思是否已包含在 b 里
  a = core(a); b = core(b);
  if (!a || b.includes(a)) return true;
  if (a.length > 40) return false;
  const have = new Set(b), hit = [...new Set(a)].filter(c => have.has(c)).length;
  return hit / new Set(a).size >= 0.75;
}
function modernFirst(k, old, fresh) {
  old = old.filter(x => !DROP[k]?.test(x));
  if (OLD_FIRST.has(k)) return old;
  let now = fresh.filter(x => !LATE.test(x) && !POINTER.test(x));
  if (now.every(x => /^（[^）]*比喻/.test(x))) now = []; // 只有比喻义时，本义仍在前
  const late = fresh.filter(x => !now.includes(x));
  const kept = old.filter(x => !now.some(y => alike(x, y)));
  return [...now, ...kept, ...late.filter(x => !kept.some(y => alike(x, y)))];
}
const oneSyllable = p => syllables.has(bare(p));

for (const r of wiki) if ([...r.k].length === 1) {
  const m = r.m.map(p => latin(p).toLowerCase()).filter(oneSyllable);
  if (!m.length) continue;
  extra.set(r.k, [...(extra.get(r.k) || []), ...m]);
  if (entries.get(keyOf(r)) || !r.r.length) continue; // 已有的字不动
  const c = { r: [] };
  for (const g of r.r) {
    const p = (g.p.length ? g.p.map(x => latin(x).toLowerCase()).filter(oneSyllable) : m).map(placeTone);
    if (!p.length) continue;
    p.forEach(x => addReading(r.k, x));
    c.r.push({ p: p.join('、'), s: g.s.map(x => x.join('\n')) });
  }
  if (!c.r.length) continue;
  c.rare = 1;
  if (r.e.length) c.e = r.e.slice(0, 3).join('; ');
  const alt = tradOf.get(r.k);
  if (alt) c.t = alt;
  entry(r.k).c = c;
  thank(r.k, r, '释义');
  count('Wiktionary 新字');
}
for (const [k, e] of entries) if (e.w) { // 原数据第六条以后的释义粘在第五条后面，拆开
  const s = e.w.s.flatMap((x, i) => {
    const out = [];
    for (let n = i + 2; ; n++) {
      const at = x.indexOf(` ${n}.`);
      if (at < 1 || i !== e.w.s.length - 1) { out.push(x); return out; }
      out.push(x.slice(0, at).trim()); x = x.slice(at + ` ${n}.`.length).trim();
    }
  }).filter(Boolean);
  if (s.length !== e.w.s.length) { e.w.s = s; count('拆开粘连的释义'); }
}
for (const r of wiki) if ([...r.k].length > 1) {
  const k = keyOf(r), old = entries.get(k);
  if (r.m[0] && !wikiPinyin.has(k)) {
    const a = align(k, r.m[0]);
    if (a && a.some(toned)) wikiPinyin.set(k, [a.map(placeTone), r]);
  }
  if (r.r.length && !(old && (old.i || old.w))) {
    const s = r.r.flatMap(g => g.s.map(x => x.join('\n')));
    entry(k)[r.y ? 'i' : 'w'] = { s };
    wikiNew.set(k, r);
    thank(k, r, '释义');
    count(r.y ? 'Wiktionary 新成语' : 'Wiktionary 新词');
  } else if (wikiNew.has(k) && r.r.length) { // 两个繁体写法对应同一个简体词
    const have = entries.get(k).w || entries.get(k).i;
    have.s.push(...r.r.flatMap(g => g.s.map(x => x.join('\n'))).filter(x => !have.s.includes(x)));
    thank(k, r, '释义');
  }
  else if (old?.w && !old.i && r.r.length && r.m.length) {
    const s = modernFirst(k, old.w.s, r.r.flatMap(g => g.s.map(x => x.join('\n'))));
    if (s.length && s.join() !== old.w.s.join()) {
      if (s[0] !== old.w.s[0]) { updated.set(k, inExample(r)); count('现代释义在前'); } else count('补在旧释义后');
      old.w.s = s;
      thank(k, r, '释义');
    }
  }
  const e = entries.get(k);
  if (e && (e.i || e.w) && !e.e && r.e.length) { e.e = r.e.slice(0, 3).join('; '); thank(k, r, '英文'); count('Wiktionary 补英文'); }
}
// 前面都没有的词，用英文词条的汉语译词补上，释义是英文
const fromEnglish = new Map(), englishPinyin = new Map();
for (const [k, p, s, proper, t, from, word] of english) {
  if (entries.has(k) || entries.has(t)) continue;
  entry(k).w = { s };
  fromEnglish.set(k, { proper, from, word, n: word ? from.length : s.length });
  const full = [...p].map(c => (HAN.test(c) ? usual.get(c) || c : c)).join('');
  const a = p && align(k, full);
  if (a && a.some(toned)) englishPinyin.set(k, a.map(placeTone));
  count((word ? '英文译词' : '英文版汉语词条') + (proper ? ' 新专名' : ' 新词'));
}
/* ---------- 成语释义里的单字解释 ---------- */

// 原始数据丢了被解释的字后面的冒号：“仅才能够；身自身；免避免。” → “仅：才能够；身：自身；免：避免。”
// 只在能确定时补：开头的字词出自成语，后面确是对它的解释；拿不准的记下来，不改
const isWord = s => entries.has(s) || compounds.has(s);
const DEFINES = /^(?:指|古[代时人书印]|旧[指时称]|[本原]指|比喻|形容|表示|都是|都指|一种|(?:即|同|通)[“\p{Script=Han}]|[^，。；]{1,14}的(?:一种|意思|样子|别称|代称|简称|通称|并称)$|用[来以作])/u;
const unsure = [], guessed = [];
// 逐条看过推断的结果，下面这些是普通句子或原文残缺，不是单字解释
const NOT_GLOSS = ('百：样 报：冤仇 不吝：惜 不留：一点 不改：变 不舞：蹈 不说：任何 愁：长 失：差 博：广博籍 博：金 吹：开 园：内 蹉跎时：光 打草：惊 弹丸：那么 东：逝 昏：头昏 诽谤：引以为 凫：胫 师：旅 大：辂 各：走 各有：各 福：多寿 功：世界 国：家的 狗：猪 孤标独：特 一意：孤行 华亭：谷 淮南：王 虮虱：的 人：伦 见：别人 鸡：住 赋：吟 九：条 居功自：恃 景：升 三心：二意 绿：油油 飘：飞的 骈：母 病：久 祁奚：推荐 圈牢养：牛马 百其身：自身 城郭：还是 若敖：氏 杀：只 赏罚不：清 狗：养 犬：养 失败：往往 十：家 守：住 宋：国产 说亲：切 天道人：事 同：吃 文章：厌恶 相：行 洗：干净 南冠楚：国 一：只 一纸：价值 药笼中：备 正：合自己 所：学 众：大队 众：箭 秀才：多数 昏昏：模糊 指日可：以 指：为亲戚 逐日追：逐 牛蹄：印 左：看 头：面人物 休养：何处 薄：薄冰 探头：或 难：辨 玉：贵物 如：同 共：同 人生如：同 不敢：自 不分：界 不分：高 不伦不：同 出入无：间 旁：通 袖：子长 长：颈 吹：影 神：通 叹：一口 勃然奋：发 恍：忽 号啕大：哭 放：开眼 河：梁 互相：称 贯：通 枯：木头 将：门将 尖：嘴 驾：轻车 日月：前 热气：蒸 滂沱大：雨 猫：同 抓：抓 三：二天 奕：奕 倾囊：倒箧 流水：一去 水落：下去 说：长处 说：东家 染：须发 千：古时 奉公：行事 六：亲父 搓手：相摩 亘：古人 无：起始 心：神不宁 日：逐日 一箪：食物 一刻：时光 一年：半年 招：惹 地：地形天 亿：万年 云：雾 握手：谈笑 不可：接 色：面色眉').split(' ');
function headOf(seg, word) { // 段首出自成语的字词，可以是“横、暴”这样并列的
  const list = seg.match(/^((?:\p{Script=Han}{1,3}、)+)/u);
  if (list) {
    const parts = list[1].split('、').filter(Boolean);
    if (parts.every(x => word.includes(x))) {
      const rest = seg.slice(list[1].length);
      for (let n = Math.min(3, rest.length - 1); n > 0; n--) if (word.includes(rest.slice(0, n))) return [list[1] + rest.slice(0, n)];
    }
  }
  const out = [];
  for (let n = Math.min(word.length - 1, seg.length - 1); n > 0; n--) if (word.includes(seg.slice(0, n))) out.push(seg.slice(0, n));
  return out;
}
function gloss(seg, word) { // → [被解释的字词, 把握：2 确定 1 可能]
  const heads = headOf(seg, word);
  let maybe = null;
  for (const h of heads) {
    const rest = seg.slice(h.length), chunks = rest.split(/[，、]/), first = chunks[0];
    if (!/^[\p{Script=Han}“《]/u.test(rest)) continue;
    if ((h === '不' && !rest.startsWith('语助词')) || NOT_GLOSS.some(x => (h + '：' + rest).startsWith(x))) { if (maybe) continue; return null; }
    const last = [...h].at(-1);
    // 后面又以成语里别的字起头，多半是普通句子：“人喊叫，马嘶鸣”
    const plain = /^(?:[就才则便也又而都]|不[就才])/.test(chunks[1] || '') || chunks.slice(1).some(c => word.includes(c[0]) && !h.includes(c[0]) && !isWord(c));
    if (plain) continue;
    const whole = isWord(h + first) || word.includes(h + first);
    const same = first.length > 1 && first.length <= 4 && first.includes(last) && isWord(first); // 免避免、当相当
    if (!whole && (same || (first.length > 1 && isWord(first)) || DEFINES.test(first))) return [h, 2];
    const twice = first[0] === last && !word.includes(last + last) && !isWord(last + last); // 化化生和养育
    if (twice && !whole) return [h, 2];
    // 读起来像普通句子的不算：“居于岩穴”“天虽高”“得不到支持”
    const joined = (h.length === 1 && isWord(last + rest[0])) || /^[虽不很到了的得地着过也又就都而之与和在于是有要能会可已被把向从对给里上下中外前后起来去时]/.test(rest);
    const noun = !joined && chunks.length === 1 && /的[^的]{0,4}$/.test(rest); // 厦高大的房子
    maybe ||= [h, joined ? 0 : 1, noun];
  }
  return maybe;
}
function glosses(s, word) {
  const cut = s.match(/[^。]*。?/g).filter(Boolean);
  let changed = 0;
  for (let i = 0; i < cut.length; i++) {
    const end = cut[i].endsWith('。') ? '。' : '', segs = cut[i].slice(0, cut[i].length - end.length).split('；');
    if (/[：“”～]/.test(cut[i]) && !segs.some(x => gloss(x, word)?.[1] === 2)) break;
    const g = segs.map(x => (x.includes('：') ? null : gloss(x, word)));
    const sure = g.filter(x => x?.[1] === 2).length, some = g.filter(Boolean).length;
    const fair = g.filter(x => x?.[1]).length, heads = new Set(g.map(x => x?.[0])).size === segs.length;
    // 后一句又从头说一遍字面意思，前一句就是单字解释：“瞻往前或向上看。看着我马头的方向……”
    const again = i + 1 < cut.length && !/^(?:[后现常多也又泛原旧借]|形容|比喻|指|同|亦|意思|表示|用|喻|因|言|谓|犹|这|此)/.test(cut[i + 1]);
    // 几段都以成语里的字起头，且至少一段确定，其余也算；只有一段时后面还要有整句的解释
    const ok = segs.length > 1 ? some === segs.length && heads && (sure > 0 || fair === segs.length) : (sure > 0 && i + 1 < cut.length) || (fair > 0 && (again || (g[0][2] && i + 1 < cut.length)));
    if (!ok) { if (!changed && fair && (segs.length > 1 || i + 1 < cut.length)) unsure.push([word, cut[i]]); break; }
    segs.forEach((x, j) => { guessed.push([g[j][1] < 2 ? word : '=' + word, g[j][0] + '：' + x.slice(g[j][0].length)]); });
    cut[i] = segs.map((x, j) => g[j][0] + '：' + x.slice(g[j][0].length)).join('；') + end;
    changed++;
  }
  return changed ? cut.join('') : s;
}
// 程序分不清的，照人工逐条判定的清单
const unmark = s => s.replace(/[：。]/g, ''), judged = new Map();
const rows = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8').split('\n').filter(l => l && l[0] !== '#').map(l => l.split('\t'));
const judge = (w, s, to) => { if (!judged.has(w)) judged.set(w, new Map()); judged.get(w).set(unmark(s), to.replace(/。$/, '')); };
const fixes = rows('./idiom-fixes.tsv'), fixed = new Set(fixes.map(([w, , to]) => w + to)); // 原句有错的
for (const [w, s, to] of fixes) judge(w, s, to);
for (const [w, s] of rows('./idiom-glosses.tsv')) if (!fixed.has(w + s)) judge(w, s, s);
const used = new Set();
const byHand = (s, k) => !judged.has(k) ? s : s.match(/[^。]*。?/g).map(x => {
  const y = x && judged.get(k).get(unmark(x));
  if (!y) return x;
  used.add(k + unmark(x));
  return y + (x.endsWith('。') ? '。' : '');
}).join('');
for (const [k, e] of entries) if (e.i && !wikiNew.has(k)) e.i.s = e.i.s.map(s => {
  const out = byHand(glosses(s, k), k);
  if (out !== s) count('补成语单字释义的冒号');
  return out;
});
for (const [k, m] of judged) for (const s of m.keys()) if (!used.has(k + s)) count('人工清单里没有对上的句子');
if (process.env.UNSURE) { // 供人工检查：没有改的、靠推断改的
  fs.writeFileSync(process.env.UNSURE, unsure.filter(x => !judged.has(x[0])).map(x => x.join('\t')).join('\n'));
  fs.writeFileSync(process.env.UNSURE + '.guessed', guessed.map(x => x.join('\t')).join('\n'));
}

// 释义里编者带立场的说法改成客观称呼；引文、书名和例句保持原文
const PLACE = '[上天重北广南][海津庆京州]|家乡';
const OWN = [ // [说法, 改为]，说法是 Kevin 定的
  [/我国/g, '中国'], [/我党/g, '中共'],
  [new RegExp(`(${PLACE})解放(?=[前后])`, 'g'), '中共接管$1'], // 各地时间不同，不等于建政
  [/(?:中国|全国)?解放(?=前|后|初|以来)/g, '中共建政'],
  [/(?<!人民共和国|独立|明朝)建国(?=前|后|初)/g, '中共建政'],
  [/国民党反动派/g, '国民党'],
];
// 说的是整个国家，不能只写“1949年前”
const NATION = new Set(['睡狮', '老大帝国', '租界', '汇丰银行', '土地税', '小生产', '轧空']);
const AS_IS = new Set(['台湾', '闲敝邑', '我国', '我党']); // 照录；“闲敝邑”的“我国”是解释“敝邑”
const FORCE = new Set(['禹贡', '高丽']); // 句中有“《”或“～”，但确是编者口吻
const FIX = { 函授学校: ['我国解放后', '中国在中共建政后'], 两面干部: ['我方', '中共方面'], 士兵: ['我军士兵', '中国人民解放军士兵'] };
function neutral(line, k) {
  if (FIX[k]) line = line.replace(...FIX[k]);
  const old = NATION.has(k) ? [[/旧中国的/g, '1949年前中国的'], [/旧中国/g, '1949年前的中国']] : [[/旧中国/g, '1949年前']];
  for (const [re, to] of [...OWN, ...old]) line = line.replace(re, (x, ...m) => {
    const all = m.pop(), at = m.pop(), out = to.replace('$1', m[0]);
    const before = all.slice(0, at), after = all.slice(at + x.length);
    const depth = (o, c) => before.split(o).length - before.split(c).length;
    if (!FORCE.has(k) && !before.endsWith('（')) {
      if (depth('“', '”') > 0 || depth('‘', '’') > 0 || depth('《', '》') > 0) return x;
      if (/》[^。]{0,12}[：:][^”]*$/.test(before)) return x; // 《书名》：引文
      // 同一句里有代替词头的“～”，是例句
      if (/～[^。]*$/.test(before.split(/ㄧ|｜/).pop()) || /^[^。ㄧ｜]*～/.test(after)) return x;
      if (/｜[^。]*$/.test(before)) return x; // “｜”隔开的是例句
    }
    count(`${x}→${out}`);
    return out;
  });
  return line;
}
const firstLine = (s, k) => { const [a, ...b] = s.split('\n'); return [neutral(a, k), ...b].join('\n'); };
for (const [k, e] of entries) {
  if (AS_IS.has(k)) continue;
  for (const o of [e.w, e.i, ...(e.c?.r || [])]) if (o?.s) o.s = o.s.map(x => firstLine(x, k));
  if (e.i?.d && !/^[^《]{2,8}《[^》]+》/.test(e.i.d)) e.i.d = neutral(e.i.d);
  for (const d of e.c?.d || []) d.s = d.s.map(x => (Array.isArray(x) ? [typeof x[0] === 'string' ? neutral(x[0]) : x[0], ...x.slice(1)] : firstLine(x)));
}
const blank = [];
for (const [w, e] of entries) {
  if ([...w].length === 1 || (!e.i && !e.w)) continue;
  let a = pinyinOf.get(w) || (wikiNew.has(w) || fromEnglish.has(w) ? null : guess(w));
  if (!a && wikiPinyin.has(w)) { const [p, r] = wikiPinyin.get(w); a = p; thank(w, r, '拼音'); count('Wiktionary 补拼音'); }
  if (a) e.p = a.join(' '); else if (!fromEnglish.has(w)) blank.push(w);
}
for (const [w, [p]] of wikiPinyin) if (!pinyinOf.has(w)) pinyinOf.set(w, p);
for (const w of blank) { // 知道的词多了，再猜一遍；只有方言读音的词不猜
  const r = wikiNew.get(w);
  const a = r && !r.m.length ? null : guess(w);
  if (a) { entries.get(w).p = a.join(' '); count('再推出拼音'); }
}
for (const [w, a] of englishPinyin) pinyinOf.set(w, a);
for (const w of fromEnglish.keys()) { const a = pinyinOf.get(w) || guess(w); if (a) entries.get(w).p = a.join(' '); }
for (const w in READING) if (entries.has(w)) entries.get(w).p = READING[w];
for (const [w, e] of entries) {
  if ([...w].length === 1 || (!e.i && !e.w)) continue;
  if (e.p) { count('有拼音的词'); } else count('没标拼音的词');
}

/* ---------- 输出 ---------- */

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const keys = [...entries.keys()].sort(cmp);
const BASIC = '的一是不了在人有我他这个们中来上大为和国地到以说时要就出会可也你对生能而子那得于着下自之年过发后作里用道行所然家种事成方多经么去法学如都同现当没动面起看定天分还进好小部其些主样理心她本前开但因只从想实';
const family = new Map(); // 含有某字的词有多少，用来排序
for (const k of keys) if (k.length > 1) for (const c of new Set(k)) family.set(c, (family.get(c) || 0) + 1);
// 常用程度 0-99
function score(k, e) {
  if (e.c) return Math.min(99, (e.c.rare ? 5 : 40) + Math.round(4 * Math.log2(1 + (family.get(k) || 0))) + (BASIC.includes(k) ? 15 : 0));
  if (wikiNew.has(k)) { // 新并入的词：有英文对应的多为常用词；只有方言读音的排最后
    const r = wikiNew.get(k);
    return r.m.length ? 20 + (r.e.length ? 30 : 0) + (inExample(r) ? 20 : 0) + (r.r[0].s.length > 1 ? 5 : 0) + (r.y ? 10 : 0) : 2;
  }
  if (fromEnglish.has(k)) { const r = fromEnglish.get(k); return r.proper ? 8 : 25 + Math.min(5, r.n - 1) * 5; }
  let n = 1;
  if (compounds.has(k)) n += 4;
  if (modern.has(k)) n += 3;
  if (updated.has(k)) n += 2;
  if (e.i) n += rich.has(k) ? 4 : 2;
  if (e.w && e.w.s.length > 2) n += 1;
  return Math.min(99, Math.min(9, n) * 10 + (e.e ? 5 : 0) + (updated.get(k) ? 15 : 0));
}
const kind = e => (e.c ? 'c' : e.i ? 'i' : e.w ? 'w' : 'x');
// 词的无调读音：每个字都是首选读音时为空，不确定时为 ?
const spell = (k, e) => {
  if ([...k].length === 1) return '';
  if (!e.p) return '?';
  const p = e.p.split(' ').map(bare), cs = [...k].filter(c => HAN.test(c));
  return cs.every((c, i) => p[i] === bare(readings.get(c)?.[0] || usual.get(c) || '')) ? '' : p.join(' ');
};
// 每行：词、类别（c 字 i 成语 w 词 x 歇后语）和常用程度、读音、歇后语的谜底
const list = keys.map(k => {
  const e = entries.get(k);
  return `${k}\t${kind(e)}${score(k, e)}\t${spell(k, e)}${e.x ? '\t' + e.x.join('；') : ''}`.trimEnd();
}).join('\n');
// 每个字的无调读音，供拼音搜索
const inUse = new Set(keys.flatMap(k => [...k]));
const pinyin = {};
for (const ch of inUse) if (HAN.test(ch)) {
  const s = [...new Set([...(readings.get(ch) || []).map(bare), bare(usual.get(ch) || '')].filter(Boolean))];
  if (s.length) pinyin[ch] = s.join(' ');
}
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
  const s = JSON.stringify(k) + ':' + JSON.stringify(entries.get(k));
  if (size && size + s.length > SHARD_CHARS) flush();
  if (!buf.length) first = k;
  buf.push(s); size += s.length;
}
flush();
fs.writeFileSync(path.join(out, 'words.txt'), list);
fs.writeFileSync(path.join(out, 'pinyin.json'), helper);
if (fromEnglish.size) fs.writeFileSync(path.join(out, 'english.txt'), '# 取自英文版 Wiktionary 的词条（CC BY-SA 4.0）。每行：词条、原页面。原页面和作者名单：https://en.wiktionary.org/wiki/原页面\n'
  + [...fromEnglish].sort((a, b) => cmp(a[0], b[0])).map(([k, r]) => `${k}\t${r.from.join('；')}`).join('\n') + '\n');
if (wiki.length) fs.writeFileSync(path.join(out, 'wiktionary.txt'), '# 取自中文版 Wiktionary 的内容（CC BY-SA 4.0）。每行：词条、原页面、取用部分。原页面和作者名单：https://zh.wiktionary.org/wiki/原页面\n'
  + [...credit].sort((a, b) => cmp(a[0], b[0])).map(([k, [t, w]]) => `${k}\t${t}\t${[...w].join('、')}`).join('\n') + '\n');
const version = hash.digest('hex').slice(0, 10);
fs.writeFileSync(path.join(out, 'index.json'), JSON.stringify({ version, words: keys.length, mb: Math.round((total + Buffer.byteLength(list) + Buffer.byteLength(helper)) / 1e6), starts }));
console.log({ version, entries: keys.length, shards: starts.length, mb: (total / 1e6).toFixed(1), list: Buffer.byteLength(list), helper: helper.length });
console.log(stats);

if (process.env.DEBUG) {
  const no = keys.filter(k => [...k].length > 1 && !entries.get(k).p && !entries.get(k).x);
  console.log('无拼音，常用', no.filter(k => score(k, entries.get(k)) >= 50).length, no.filter(k => score(k, entries.get(k)) >= 50).slice(0, 4000).filter((_, i) => i % 60 === 0).join(' '));
  console.log('无拼音，其他', no.filter((_, i) => i % 2500 === 0).join(' '));
  const n = {}; for (const k of no) for (const c of k) if (readings.get(c)?.length !== 1) n[c] = (n[c] || 0) + 1;
  console.log(Object.entries(n).sort((a, b) => b[1] - a[1]).slice(0, 80).map(([c, x]) => c + x + (readings.get(c) || '')).join(' '));
}
