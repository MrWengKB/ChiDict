// 繁体转简体，wiktionary.mjs 和 english.mjs 共用
import fs from 'node:fs';
import path from 'node:path';

export const map = new Map(), reading = new Map();
for (const l of fs.readFileSync(path.join(import.meta.dirname, 'han.tsv'), 'utf8').trimEnd().split('\n')) {
  const [c, py, s] = l.split('\t');
  reading.set(c, py);
  if (c !== s && s.length === 1) map.set(c, s); // 太生僻的简体（基本平面之外）多数设备显示不出，保留原字
}
for (const [a, b] of ['噁恶', '醯酰', '妳你', '牠它', '揹背', '甦苏', '祕秘', '喫吃', '麪面', '羣群', '裏里', '峯峰', '啓启', '着着', '纔才', '爲为', '衆众', '牀床', '汙污', '彷仿', '摺折', '徵征'].map(x => [...x])) map.set(a, b);
// 这些字在下列词里不跟着转换
const HOLD = /乾(?=[隆坤卦陵])|著(?=[名作称述者书录])|(?<=[名显原编卓土专论译巨遗合昭拙所顯編專論譯遺])著|(?<=[狼慰蕴蘊枕])藉|瞭(?=望)|(?<=商角)徵|(?<=康)乾/u;
export const simplify = s => {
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
