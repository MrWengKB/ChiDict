/*
 * 从中文版 Wiktionary 的数据包里取出汉语词条，转成 build.mjs 能合并的中间文件。
 *
 *   node tools/wiktionary.mjs zhwiktionary-latest-pages-articles.xml 输出.json
 *
 * 只取：汉语部分的中文释义、普通话拼音、英文对应词。其他语言、词源、翻译等一概不要。
 * 输出文件也请放在本文件夹之外。
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const [src, dest] = process.argv.slice(2);
if (!src || !dest) { console.error('用法：node tools/wiktionary.mjs 数据包.xml 输出.json'); process.exit(1); }
const HAN = /\p{Script=Han}/u;
const TITLE = /^[\p{Script=Han}〇]+(?:[，、·][\p{Script=Han}〇]+)*$/u;

/* ---------- 读数据包 ---------- */

const unescape = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&');
const pages = [], modules = {};
{
  let title = '', ns = '', skip = false, buf = null;
  const done = text => {
    if (skip) return;
    if (ns === '0') { if (TITLE.test(title) && /^==\s*(?:\[\[)?(?:漢語|汉语|官話|中文)/m.test(text)) pages.push([title, unescape(text)]); }
    else if (ns === '828' && /^Module:Labels\/data(?:\/(?:regional|topical|functions|qualifiers|subvarieties|lang\/zh))?$/.test(title)) modules[title] = unescape(text);
  };
  for await (const line of readline.createInterface({ input: fs.createReadStream(src, { highWaterMark: 1 << 20 }) })) {
    if (buf) {
      const i = line.indexOf('</text>');
      if (i < 0) { buf.push(line); continue; }
      buf.push(line.slice(0, i)); done(buf.join('\n')); buf = null;
    } else if (line.startsWith('    <title>')) { title = unescape(line.slice(11, line.indexOf('</title>'))); skip = false; }
    else if (line.startsWith('    <ns>')) ns = line.slice(8, line.indexOf('</ns>'));
    else if (line.startsWith('    <redirect')) skip = true;
    else if (line.startsWith('      <text')) {
      const a = line.indexOf('>');
      if (line[a - 1] === '/') continue;
      const b = line.indexOf('</text>');
      if (b >= 0) done(line.slice(a + 1, b)); else buf = [line.slice(a + 1)];
    }
  }
}

/* ---------- 繁体转简体 ---------- */

const map = new Map(), reading = new Map();
for (const l of fs.readFileSync(path.join(import.meta.dirname, 'han.tsv'), 'utf8').trimEnd().split('\n')) {
  const [c, py, s] = l.split('\t');
  reading.set(c, py);
  if (c !== s && s.length === 1) map.set(c, s); // 太生僻的简体（基本平面之外）多数设备显示不出，保留原字
}
for (const [a, b] of ['噁恶', '醯酰', '妳你', '牠它', '揹背', '甦苏', '祕秘', '喫吃', '麪面', '羣群', '裏里', '峯峰', '啓启', '着着', '纔才', '爲为', '衆众', '牀床', '汙污', '彷仿', '摺折', '徵征'].map(x => [...x])) map.set(a, b);
// 这些字在下列词里不跟着转换
const HOLD = /乾(?=[隆坤卦陵])|著(?=[名作称述者书录])|(?<=[名显原编卓土专论译巨遗合昭拙所顯編專論譯遺])著|(?<=[狼慰蕴蘊枕])藉|瞭(?=望)|(?<=商角)徵|(?<=康)乾/u;
const simplify = s => {
  let out = '', i = 0;
  for (const c of s) {
    let t = map.get(c) ?? c;
    if (t !== c && '乾著藉瞭徵'.includes(c)) {
      const m = s.slice(Math.max(0, i - 2), i + 2).match(HOLD);
      if (m && m[0] === c) t = c;
    }
    out += t;
    i += c.length;
  }
  return out.replace(/计画/g, '计划').replace(/彿/g, '佛').replace(/「|『/g, '“').replace(/」|』/g, '”');
};

/* ---------- 标签 ---------- */

const plainLink = s => s.replace(/\[\[(?:[^\]|]*\|)?([^\]|]*)\]\]/g, '$1').replace(/<[^>]*>/g, '');
const labels = new Map();
for (const t of Object.keys(modules)) {
  for (const m of modules[t].matchAll(/^labels\["([^"]+)"\]\s*=\s*\{([\s\S]*?)^\}/gm)) {
    const body = m[2].replace(/--.*$/gm, '');
    const show = body.match(/\bdisplay\s*=\s*"([^"]*)"/);
    const text = plainLink(show ? show[1] : m[1]);
    const names = [m[1], ...[...(body.match(/aliases\s*=\s*\{([^}]*)\}/)?.[1] || '').matchAll(/"([^"]+)"/g)].map(x => x[1])];
    for (const n of names) if (!labels.has(n) || HAN.test(text)) labels.set(n, text);
  }
}
for (const [k, v] of Object.entries({
  _: '', '&': '和', and: '和', or: '或', ';': '；', chiefly: '主要用于', 主要: '主要用于', usually: '通常', often: '常', sometimes: '有时', 'obs-std': '方言或古语',
  literary: '书面', literally: '字面', literal: '字面', figurative: '比喻', figuratively: '比喻', attributive: '作定语', historical: '历史', dated: '过时', derogatory: '贬义', 'hist-dict': '',
  slang: '俚语', colloquial: '口语', archaic: '古语', obsolete: '废弃', formal: '正式', dialectal: '方言', regional: '方言', neologism: '新词', transitive: '', intransitive: '', countable: '', uncountable: '',
  及物: '', 不及物: '', 可數: '', 不可數: '', in: '', of: '', mainland: '中国大陆', childish: '儿语', humble: '谦辞', honorific: '敬辞', polite: '礼貌', 'by extension': '引申', TCM: '中医', ideophonic: '拟态',
  onomatopoeia: '拟声', euphemistic: '委婉', humorous: '幽默', pejorative: '贬义', rare: '罕用', informal: '非正式', idiomatic: '', collective: '统称', specifically: '特指', especially: '尤指', vulgar: '粗俗', offensive: '冒犯',
})) labels.set(k, v);
const stat = {}, miss = {};
const count = (o, k) => { o[k] = (o[k] || 0) + 1; };
function label(list) {
  const out = [];
  let glue = false;
  for (const raw of list) {
    const k = raw.trim();
    if (!k || /^\w+=/.test(k)) continue;
    let v = labels.get(k) ?? labels.get(k.toLowerCase());
    if (v === undefined) v = HAN.test(k) ? plainLink(k) : (count(miss, k), '');
    if (/[A-Za-z]{3}/.test(v) && !HAN.test(v)) v = '';
    if (!v) { if (k === '_') glue = true; continue; }
    const tight = /^(和|或|；|主要用于|常|通常|有时|亦|也|包括|在|特指|尤指)$/.test(v);
    if (out.length && (tight || glue)) out[out.length - 1] += v; else out.push(v);
    glue = tight;
  }
  const text = out.join('、').replace(/(用[于於]|尤指|特指)、/g, '$1').replace(/(和|或|、|主要用[于於])$/, '');
  return text ? `（${text}）` : '';
}

/* ---------- 模板和标记 ---------- */

const LANG = { en: '英语', fr: '法语', de: '德语', es: '西班牙语', ru: '俄语', ja: '日语', it: '意大利语', pt: '葡萄牙语', ko: '朝鲜语', la: '拉丁语', ar: '阿拉伯语', nl: '荷兰语', vi: '越南语', sa: '梵语', grc: '古希腊语', he: '希伯来语' };
const q = s => (s ? `“${s}”` : '');
const NOTHING = new Set(['zh-mw', '分類詞', 'defdate', 'senseid', 'sid', 'c', 'cln', '†', 'zh-obsolete', 'zh-o', 'zh-hg', 'zh-historical-dict', 'rfv-sense', 'attn', 'attention', 'rfc-sense', 'rfex', 'rfm-sense', 'refn', 'zh-cat', 'topics', 'catlangname', 'r', 'cite', 'ref', 'tcl', 'was fwotd', 'rfd-sense', 'elements', 'anchor', 'zh-div-', 'top', 'catlangcode', 'ipachar', 'rfquote-sense', 'nbsp', 'mid']);
let self = '';
function template(body) {
  const parts = body.split('|').map(x => x.trim());
  const name = parts.shift().replace(/_/g, ' ').trim(), n = name.toLowerCase();
  const pos = [], named = {};
  for (const p of parts) { const m = p.match(/^([\w-]+)\s*=\s*([\s\S]*)$/); if (m) { if (/^\d+$/.test(m[1])) pos[m[1] - 1] = m[2]; else named[m[1]] = m[2]; } else pos.push(p); }
  const a = i => (pos[i] || '').replace(/^\*/, '');
  const word = s => s.split(/\/(?=\p{Script=Han})/u)[0].replace(/^[*^]/, '').replace(/#.*$/, '');
  const more = (...x) => { const t = x.find(y => y && HAN.test(y)); return t ? `：${t}` : '。'; };
  if (NOTHING.has(n) || n.startsWith('r:')) return '';
  switch (n) {
    case 'lb': case 'label': case 'lbl': case 'tlb': return label(pos.slice(1));
    case 'qual': case 'qualifier': case 'q': case 'i': case 'qf': return label(pos);
    case 'gloss': case 'gl': return a(0) ? `（${a(0)}）` : '';
    case 'n-g': case 'ng': case 'non-gloss definition': case 'non-gloss': case 'ngd': case 'sub': case 'sup': case 'taxlink': case 'taxfmt': case 'vern': case 'nowrap': case 'big': case 'small': case 'smallcaps': case 'pedia': case 'nobr': return a(0);
    case 'w': case 'wp': case 'lw': return a(1) || a(0).replace(/ ?[（(].*[)）]$/, '').replace(/^:?\w+:/, '');
    case 'zh-l': case 'zh-m': case 'och-l': case 'ltc-l': case 'zh-link': return word(a(0)) + (named.gloss || named.t ? `（${named.gloss || named.t}）` : '');
    case 'l': case 'link': case 'm': case 'mention': case 'll': case 'm+': return word(a(2) || a(1)) + (HAN.test(a(3) + (named.t || '')) ? `（${a(3) || named.t}）` : '');
    case 'lang': return a(1);
    case 'syn of': case 'synonym of': case '之同義詞': case '之同义词': case 'synof': return `${q(word(a(1)))}的同义词${more(a(3), named.t)}`;
    case 'zh-alt-name': case 'zh-altname': case '中文別名': case '中文别名': case 'zh-altterm': return `${q(word(a(0)))}的别名${more(a(1), named.gloss, named.t)}`;
    case 'alt form': case 'alt form of': case 'alternative form of': case 'alt sp': case 'alternative spelling of': case 'altform': case 'alt spelling of': case 'altspell': return `${q(word(a(1)))}的另一种写法${more(a(3), named.t)}`;
    case 'zh-alt-form': case 'zh-alt form': return `${q(word(a(0)))}的另一种写法${more(a(1), named.gloss, named.t)}`;
    case 'zh-alt-lb': return `（也作${pos.map(x => q(word(x))).join('、')}）`;
    case 'zh-original': return `${q(word(a(0)))}的本字${more(named.gloss)}`;
    case 'zh-old-name': return `${q(word(a(0)))}的旧名${more(a(1))}`;
    case 'zh-short': case 'zh-abbrev': case 'zh-abbr': return `${q(word(a(0)))}的简称${more(named.gloss, a(1))}`;
    case 'short for': case 'abbreviation of': case 'abbr of': case 'ellipsis of': case 'clipping of': case 'init of': return `${q(word(a(1)))}的简称${more(a(3), named.t)}`;
    case 'zh-short-comp': case 'zh-etym-short': return `${q(pos.map(word).join(''))}的简称${more(named.gloss, named.t)}`;
    case 'zh-erhua form of': case 'cmn-erhua form of': return `${q(word(named.word || a(0)) || self.replace(/[兒儿]$/, ''))}的儿化形式${more(named.gloss, a(1))}`;
    case 'zh-only': case 'zh-only used in': return `仅用于${q(word(a(0)))}${more(named.t, a(1))}`;
    case 'zh-used': case 'zh-used in': case 'only used in': return `用于${q(word(n[0] === 'o' ? a(1) : a(0)))}${more(named.t, n[0] === 'o' ? '' : a(1))}`;
    case 'zh-used2': return { p: '用于地名。', n: '用于人名。', s: '姓氏。', t: '用于音译。' }[a(0)] || '用于专有名词。';
    case 'zh-character component': return `汉字部件${q(word(a(0)))}的名称。`;
    case 'zh-classifier': case 'zh-mw-def': return `${a(0)}的量词。`;
    case 'zh-div': return a(0) ? `（～${a(0)}）` : '';
    case 'surname': return '姓氏。';
    case 'given name': return '人名。';
    case 'name translit': case 'name obor': return `${LANG[a(1).split(',')[0]] || '外语'}${{ surname: '姓氏', 'male given name': '男名', 'female given name': '女名' }[named.type] || (HAN.test(named.type || '') ? named.type : '人名')} ${pos.slice(2).filter(Boolean).slice(0, 2).join('、')} 的${n === 'name obor' ? '汉字写法' : '音译'}。`;
    case 'sexagenary cycle': return `干支纪年的第${a(1)}个。`;
    case '&lit': case 'zh-&lit': return '\u0001';
    case 'rfdef': case 'def-uncertain': case 'zh-no-solo': return '\u0001';
    case 'place': return place(pos.slice(1), named);
    case 'lj': return a(0);
    case '方': case '口': case '喻': case '粵': case '粤': case '客家': case '植': case '閩南': case '闽南': case '書': case '书': case '古': case '醫': case '动': case '動': case '貶': case '网': case '網': case '褒':
      return `（${{ 方: '方言', 口: '口语', 喻: '比喻', 粵: '粤语', 粤: '粤语', 客家: '客家话', 植: '植物', 閩南: '闽南语', 闽南: '闽南语', 書: '书面', 书: '书面', 古: '古语', 醫: '医学', 动: '动物', 動: '动物', 貶: '贬义', 网: '网络用语', 網: '网络用语', 褒: '褒义' }[name]}）`;
  }
  count(miss, '{{' + n + '}}');
  return '\u0002'; // 不认识的模板：这一条如果因此残缺就不要
}
function place(p, named) {
  if (/<</.test(p[0] || '')) return p[0].replace(/<<(?:[^<>|/]*\/)*([^<>]*)>>/g, '$1');
  const type = (p[0] || '').split('/').map(t => plainLink(t)).filter(t => HAN.test(t)).join('、') || '地名';
  const where = [];
  for (const x of p.slice(1)) {
    if (!x.includes('/')) { if (/^[;；]/.test(x)) break; continue; }
    const name = plainLink(x.slice(x.indexOf('/') + 1)).replace(/^:?\w+:/, '');
    if (HAN.test(name) && !/[A-Za-z]/.test(name)) where.unshift(name);
  }
  if (where.length > 1 && /^(亞洲|亚洲)$/.test(where[0])) where.shift();
  return `${where.join('')}${where.length ? '的' : ''}${type}${HAN.test(named.t || '') ? `（${named.t}）` : ''}。`;
}
function render(s) {
  s = s.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^>]*\/>/g, '').replace(/<ref[\s\S]*?<\/ref>/g, '')
    .replace(/<br\s*\/?>/gi, ' ').replace(/<\/?nowiki\s*\/?>/g, '')
    .replace(/\[\[(?:File|Image|Category|分類|分类|檔案|文件):[^\]]*\]\]/gi, '')
    .replace(/\[\[(?::?\w*:)?([^\]|]*)\]\]/g, '$1').replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1').replace(/\[https?:\S+ ?([^\]]*)\]/g, '$1');
  for (let k = 0; k < 6 && s.includes('{{'); k++) s = s.replace(/\{\{([^{}]*)\}\}/g, (_, b) => template(b));
  s = s.replace(/-\{([^{}]*)\}-/g, (_, b) => (b.match(/zh-(?:hans|cn):([^;]*)/) || [, b.replace(/^.*\|/, '').split(';')[0].replace(/^zh-\w+:/, '')])[1]);
  return simplify(s.replace(/'{2,}/g, '').replace(/<[^>]*>/g, '').replace(/&nbsp;|&#32;|&thinsp;/g, ' ').replace(/&#58;/g, '：')
    .replace(/\s+/g, ' ')).replace(/）（/g, '，').replace(/ ?([，。；：、（）“”]) ?/g, '$1').replace(/。+/g, '。').replace(/^[：，、；*:]\s*/, '').trim();
}
function good(s) {
  if (!s || /[\u0001\u0002{}<>]|\[\[|\]\]|'''|&[a-z]+;/.test(s)) return false;
  const bare = s.replace(/^（[^（）]*）/, '');
  if (!HAN.test(bare)) return false;
  const en = (bare.replace(/（[^）]*）/g, '').match(/[A-Za-zА-я]/g) || []).length, zh = (bare.match(/\p{Script=Han}/gu) || []).length;
  return en <= zh * 3 + 12;
}

/* ---------- 例句 ---------- */

function example(line) {
  const m = line.match(/\{\{(?:zh-x|zh-usex|zh-co|zh-q)\|([\s\S]*)\}\}/);
  if (!m || /\{\{/.test(m[1])) return '';
  const parts = m[1].split('|').map(x => x.trim());
  const pos = parts.filter(x => !/^\w+\s*=/.test(x));
  const ref = parts.find(x => /^ref\s*=/.test(x));
  if (pos[2] && !/^(MSC?|M|CMN|CL|CL-|W|WVC|CI|MSC-?S?|CL-T|CL-TC)$/i.test(pos[2])) return ''; // 方言例句
  let t = render(pos[0].replace(/\{[^{}]*\}/g, '').replace(/[\^@\\]/g, '').replace(/<[^>]*>/g, '')).replace(/(?<=[^\x00-\x7f]) (?=[^\x00-\x7f])/g, '').replace(/\[[^\]]*\]|\/\S/g, '');
  if (!good(t) || t.length > 90 || t.length < 3 || /[A-Za-z*]/.test(t)) return '';
  if (ref) { const r = render(ref.replace(/^ref\s*=\s*/, '')); if (good(r) && !/[A-Za-z]/.test(r) && r.length < 40) t += ` ——${r}`; }
  return t;
}

/* ---------- 逐页 ---------- */

const LECT = [['c', '粤语'], ['mn', '闽南语'], ['mn-t', '潮州话'], ['h', '客家话'], ['w', '吴语'], ['g', '赣语'], ['md', '闽东语'], ['j', '晋语'], ['x', '湘语'], ['px', '莆仙语'], ['mb', '闽北语'], ['c-t', '台山话'], ['m-s', '四川话'], ['mn-l', '雷州话'], ['sp', '平话'], ['dg', '东干语'], ['wph', '吴语']];
const mandarin = v => v.split(',').map(x => x.trim()).filter(x => x && x !== '-' && !/=/.test(x) && !/[A-Za-z0-9]\d/.test(x)).map(x => x.replace(/^\^/, '').replace(/不/g, 'bù').replace(/一/g, 'yī').replace(/\p{Script=Han}/gu, c => reading.get(c) || c).normalize('NFC')).filter(x => !HAN.test(x));

const out = [];
for (const [title, text] of pages) {
  self = title;
  const start = text.search(/^==\s*(?:\[\[)?(?:漢語|汉语|官話|中文)(?:\]\])?\s*==\s*$/m);
  if (start < 0) continue;
  let sec = text.slice(text.indexOf('\n', start) + 1 || text.length);
  const end = sec.search(/^==[^=].*==\s*$/m);
  if (end >= 0) sec = sec.slice(0, end);

  const s = sec.match(/\{\{zh-forms[^{}]*\|s=([^|{}]+)/)?.[1]?.replace(/[\[\]]/g, '').trim();
  const key = s && TITLE.test(s) && [...s].length === [...title].length ? [...simplify(s)].map((c, i) => ('於乾瞭'.includes([...s][i]) ? [...s][i] : c)).join('') : simplify(title);
  const rec = { t: title, k: key, r: [], e: [] };
  let p = [], lect = '', sense = null, heading = '';
  // 先把跨行的模板并成一行
  let depth = 0;
  const flat = sec.replace(/\{\{|\}\}|\n/g, x => { if (x === '{{') depth++; else if (x === '}}') depth = Math.max(0, depth - 1); else if (depth) return ' '; return x; });
  const add = d => {
    if (!good(d)) return null;
    const last = rec.r.at(-1);
    const g = last && last.p.join() === p.join() ? last : (rec.r.push({ p, s: [] }), rec.r.at(-1));
    if (lect && !d.startsWith('（')) d = `（${lect}）${d}`;
    if (d.includes(`“${key}”的`) && d.length < key.length + 14) return null; // 繁简转换后变成说自己
    if (!/[。！？…”]$/.test(d)) d += '。';
    const o = [d];
    if (!g.s.some(x => x[0] === d)) g.s.push(o);
    return o;
  };
  for (const l of flat.split('\n')) {
    let m;
    if ((m = l.match(/^=+\s*(.*?)\s*=+\s*$/))) { heading = m[1]; sense = null; continue; }
    if (/^\{\{zh-pron\b/.test(l.trim())) {
      const par = Object.fromEntries(l.replace(/^.*?\{\{zh-pron\s*\|?|\}\}.*$/g, '').split('|').map(x => x.split(/=(.*)/s).map(y => (y || '').trim())));
      p = par.m ? mandarin(par.m) : [];
      lect = p.length || par.m ? '' : LECT.filter(([k]) => par[k]).map(x => x[1]).slice(0, 3).join('、');
      continue;
    }
    if (!p.length && (m = l.match(/(?:汉语拼音|漢語拼音)(?:\|[^\]]*)?(?:索引)?(?:\|(?:汉语拼音|漢語拼音))?(?:\]\])?\s*(?:[：:]|=)\s*([^|}\n]+)/))) {
      const v = m[1].replace(/<[^>]*>|'''?|\[\[|\]\]/g, '').trim();
      p = v.split(/[,，、;；/]/).map(x => x.trim().normalize('NFC')).filter(x => /^[\p{Script=Latin} '’-]+$/u.test(x) && !/[а-я]/i.test(x)).slice(0, 4);
      continue;
    }
    if ((m = l.match(/^(#+)\s*([^*:#\s].*)$/)) || (/^(釋義|释义|含义|含義|字義|解釋|解释)$/.test(heading) && (m = l.match(/^([*:]?)\s*([^*:#\s=\[{【（(].*)$/)))) { sense = add(render(m[2])); if (sense && /^成[語语]$/.test(heading)) rec.y = 1; continue; }
    if (sense && /^#+[:*]/.test(l) && sense.length < 3) { const x = example(l); if (x && !sense.includes(x)) sense.push(x); continue; }
    if ((m = l.match(/^\*+\s*(?:英語|英语|\{\{en\}\})\s*[：:]\s*(.+)$/)) && rec.e.length < 4) {
      const t = m[1].includes('{{t') ? [...m[1].matchAll(/\{\{t\+?\|en\|([^|{}]+)/g)].map(x => plainLink(x[1])) : render(m[1]).split(/[;；/]|, /);
      for (const x of t) { const y = x.replace(/\([^)]*\)|（[^）]*）/g, '').replace(/[\s.,;]+$/, '').trim(); if (/^[A-Za-z][\x20-\x7eé]*$/.test(y) && y.length < 60 && !rec.e.includes(y) && rec.e.length < 4) rec.e.push(y); }
    }
  }
  rec.m = rec.r.find(x => x.p.length)?.p || p;
  rec.r = rec.r.filter(x => x.s.length);
  if (rec.r.length || rec.m.length || rec.e.length) { out.push(rec); count(stat, rec.r.length ? '有释义' : '只有拼音或英文'); if (rec.r.length && lect) count(stat, '只有方言读音'); }
}
fs.writeFileSync(dest, JSON.stringify(out));
console.log({ 汉语页面: pages.length, 标签: labels.size, ...stat });
if (process.env.DEBUG) console.log(Object.entries(miss).sort((a, b) => b[1] - a[1]).slice(0, 90).map(x => x.join(' ')).join(' | '));
