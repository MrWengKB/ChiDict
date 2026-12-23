"""把楷体字体切成小份网页字体，供单字页的田字格使用。
用法：python3 font.py ../HanziQuery/kaiti.ttf（需要 fonttools 和 brotli，先生成 data/）
输出 fonts/kai/*.woff2 和 fonts/kai.css；只含词典收了字条的字，每 128 个码位一份，用到哪份才下载哪份。"""
import os, shutil, sys
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
OUT = os.path.join(ROOT, 'fonts/kai')

def cut(a):
    src, name, cps = a
    o = subset.Options(flavor='woff2', hinting=False, layout_features=[], notdef_outline=True, name_IDs=[0, 1, 2, 5, 7, 13, 14])
    f = subset.load_font(src, o); s = subset.Subsetter(o); s.populate(unicodes=cps); s.subset(f)
    subset.save_font(f, f'{OUT}/{name}.woff2', o)

if __name__ == '__main__':
    src = sys.argv[1]
    cmap = TTFont(src).getBestCmap()
    words = [l.split('\t')[0] for l in open(f'{ROOT}/data/words.txt', encoding='utf-8')]
    chars = [ord(w) for w in words if len(w) == 1]
    parts = defaultdict(list)
    for c in chars:
        if c in cmap: parts[c >> 7].append(c)
    shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
    with ProcessPoolExecutor(7) as p: list(p.map(cut, [(src, f'{k << 7:x}', v) for k, v in parts.items()]))
    with open(f'{ROOT}/fonts/kai.css', 'w', encoding='utf-8') as f:
        f.write('/* 中易楷体（与 HanziQuery 所用相同）。由 tools/font.py 生成 */\n')
        for k, v in sorted(parts.items()):
            f.write(f"@font-face{{font-family:LocalKaiti;font-display:block;src:url(kai/{k << 7:x}.woff2) format('woff2');unicode-range:U+{min(v):X}-{max(v):X}}}\n")
    miss = [chr(c) for c in chars if c not in cmap]
    print('单字', len(chars), '字体有', len(chars) - len(miss), '缺', len(miss), ''.join(miss[::max(1, len(miss) // 40)]), '共', len(parts), '份')
