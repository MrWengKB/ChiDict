/*
 * 整理 translations.py 取出的两份数据，供 build.mjs 补缺词。
 *
 *   node tools/import/english.mjs 译词.jsonl 汉语词条.jsonl 输出.json EnDict的data/words.txt
 *
 * 有汉语词条的用它的英文释义，没有的用译出这个词的英文词作释义。
 * 译词只留可以当词条的，去掉短语、整句和解释性译文。
 * 输出：[[词, 拼音, [释义…], 是否专名, 原写法, [原页面…]], …]
 */
import fs from 'node:fs';
import { simplify } from '../simplify.mjs';

const [src, own, dest, words] = process.argv.slice(2);
const known = new Set(words ? fs.readFileSync(words, 'utf8').split('\n').map(l => l.split('\t')[0].replace(/\d+$/, '').toLowerCase()) : []);
const HAN = /^\p{Script=Han}{2,}$/u;
const PHRASE = new Set(['Phrase', 'Proverb', 'Prepositional phrase', 'Interjection', 'Verb', 'Adjective', 'Adverb', 'Preposition', 'Conjunction', 'Pronoun', 'Determiner', 'Numeral', 'Particle', '']);
const why = {};
const drop = r => { why[r] = (why[r] || 0) + 1; return false; };
function isWord(t, pos) {
  const n = [...t].length;
  if (!HAN.test(t)) return drop('含链接拼接、标点或字母'); // 分段加链接的译文是临时组合，不是词
  if (['Prefix', 'Suffix', 'Letter', 'Symbol', 'Article', 'Contraction'].includes(pos)) return drop('词缀和符号');
  if (pos === 'Proper noun') return n <= 14 || drop('过长');
  if (/的$/.test(t) || (pos === 'Adverb' && /地$/.test(t))) return drop('以“的”“地”结尾');
  if (n > (PHRASE.has(pos) ? 4 : 10)) return drop('短语或过长');
  if (n > 3 && /的|地地|得很|^(?:一个|一种|一时|某|被|把|使|令|让|在|不可以|关于|对于|有关)|(?:的人|的事|之人|之词)$/.test(t)) return drop('解释性译文');
  return true;
}
const all = new Map();
for (const line of fs.readFileSync(src, 'utf8').trimEnd().split('\n')) {
  const [en, pos, gloss, terms] = JSON.parse(line);
  if (gloss === 'CHECK') continue; // 编者标明有待核对
  terms.forEach(([raw, tr], i) => {
    for (const x of raw.split('//')) {
      const t = x.replace(/^\s*[\^*]?/, '').replace(/^\[\[([^\[\]|]+)\]\]$/, '$1').trim();
      if (!isWord(t, pos)) continue;
      const k = simplify(t);
      if (!all.has(k)) all.set(k, { p: '', e: new Map(), proper: true, t });
      const o = all.get(k);
      o.p ||= tr.split(/[,;/]/)[0].replace(/[\[\]^]/g, '').trim();
      o.proper &&= pos === 'Proper noun';
      const key = [...o.e.keys()].find(y => y.toLowerCase() === en.toLowerCase()) || en;
      // 译词越少、越靠前，对应越准；EnDict 收的英文词优先
      o.e.set(key, (o.e.get(key) || 0) + 1 / (i + 1) / Math.sqrt(terms.length) + (known.has(en.toLowerCase()) ? 0.1 : 0));
    }
  });
}
const tidy = s => simplify(s).replace(/“/g, '「').replace(/”/g, '」');
const chinese = new Map();
for (const line of fs.readFileSync(own, 'utf8').trimEnd().split('\n')) {
  const [t, s, py, pos, defs] = JSON.parse(line);
  const k = s && [...s].length === [...t].length && HAN.test(s) ? simplify(s) : simplify(t);
  // 只指向另一种写法的不收
  const d = defs.filter(x => !/^(?:\([^)]*\) )?(?:alternative|variant|obsolete|misspelling|nonstandard|dated|archaic)[\w -]* (?:form|spelling) of /i.test(x)).map(tidy);
  if (!d.length) { drop('只有异体说明的汉语词条'); continue; }
  if (!chinese.has(k)) chinese.set(k, { p: py, s: [], proper: true, t, from: [] });
  const o = chinese.get(k);
  for (const x of d) if (!o.s.includes(x)) o.s.push(x);
  if (!o.from.includes(t)) o.from.push(t);
  o.proper &&= pos === 'Proper noun' || /^(?:a |an )?(?:\S+ )?(?:surname|given name|county|city|town|township|district|village|subdistrict)\b/i.test(d[0]);
}
const out = [...chinese].map(([k, o]) => [k, o.p.split(',')[0], o.s, o.proper ? 1 : 0, o.t, o.from]);
for (const [k, o] of all) if (!chinese.has(k)) {
  const en = [...o.e].sort((a, b) => b[1] - a[1]).map(x => x[0]);
  out.push([k, o.p, [en.slice(0, 8).join('; ')], o.proper ? 1 : 0, o.t, en, 1]);
}
fs.writeFileSync(dest, '[' + out.map(x => JSON.stringify(x)).join(',\n') + ']');
console.log('汉语词条', chinese.size, '译词', out.length - chinese.size, '剔除', why);
