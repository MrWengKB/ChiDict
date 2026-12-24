"""从英文版 Wiktionary 数据包取出两样东西：英文词条的汉语译词，和带英文释义的汉语词条。
用法：python3 -I translations.py enwiktionary-….xml.bz2 译词.jsonl 汉语词条.jsonl
译词每行：[英文词, 词性, 义项提示, [[译词写法, 拼音, 标注], …]]
汉语词条每行：[词, 简体写法或空, 拼音, 词性, [释义, …]]，只取有普通话读音的
展开模板用 EnDict 的 tools/wiktionary/extract.py，两个仓库要放在同一个文件夹里。
数据包是单个 bz2 流，这里按 bz2 块切开并行解压。"""
import bz2, html, json, multiprocessing as mp, os, re, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../EnDict/tools/wiktionary'))
from extract import R

MAGIC, END = (0x314159265359).to_bytes(6, 'big'), 0x177245385090
STEP, OVER = 24_000_000, 2_500_000
T = re.compile(r'\{\{tt?\+?\|(?:cmn|zh)\|([^{}]*)\}\}')
POS = {'Noun', 'Verb', 'Adjective', 'Adverb', 'Pronoun', 'Preposition', 'Conjunction', 'Interjection', 'Determiner', 'Numeral', 'Proper noun', 'Phrase', 'Proverb', 'Prepositional phrase', 'Prefix', 'Suffix', 'Letter', 'Symbol', 'Particle', 'Contraction', 'Article'}
HEAD = re.compile(r'^(={2,6})\s*([^=].*?)\s*\1\s*$')

def blocks(path, start):
    """块起点落在 [start, start+STEP) 字节内的各块，解压后依次给出"""
    size = os.path.getsize(path)
    with open(path, 'rb') as f:
        f.seek(start); raw = f.read(STEP + OVER)
    n = len(raw) * 8; big = int.from_bytes(raw, 'big'); at = []
    for s in range(8):
        d = (big >> s).to_bytes(len(raw), 'big'); i = d.find(MAGIC)
        while i >= 0:
            at.append(i * 8 - s); i = d.find(MAGIC, i + 1)
        if start + len(raw) >= size:
            i = d.rfind(END.to_bytes(6, 'big'))
            if i >= 0: at.append(i * 8 - s)
    at = sorted(p for p in at if p >= 0)
    for a, b in zip(at, at[1:]):
        if a >= STEP * 8: break
        a8, b8 = a // 8, -(-b // 8)
        part = int.from_bytes(raw[a8:b8], 'big') >> (b8 * 8 - b) & ((1 << (b - a)) - 1)
        crc = part >> (b - a - 80) & 0xffffffff
        bits = b - a + 80; v = (part << 80) | (END << 32) | crc; pad = -bits % 8
        yield bz2.decompress(b'BZh9' + (v << pad).to_bytes((bits + pad) // 8, 'big'))

class Zh(R):
    def tmpl(self, m):
        parts = m[1].split('|'); low = parts[0].strip().lower(); pos = [x for x in parts[1:] if '=' not in x]
        if low in ('zh-l', 'zh-m'): return pos[0].split('/')[-1].lstrip('*') if pos else ''
        if low in ('zh-mw', 'zh-div', 'mw', 'zh-classifier'): return ''
        if low in ('zh-short', 'zh-abbrev', 'short for'): return 'short for ' + pos[-1 if low == 'short for' else 0]
        if low in ('zh-altterm', 'zh-original'): return 'alternative form of ' + pos[0]
        return super().tmpl(m)

HANZI = re.compile('^[\u3007\u3400-\u9fff\U00020000-\U0003ffff]{2,}$')
def chinese(text):
    m = re.search(r'<title>(.*?)</title>\s*<ns>0</ns>', text)
    if not m or '==Chinese==' not in text or not HANZI.match(m[1]): return
    body = html.unescape(re.split(r'<text[^>]*>', text, maxsplit=1)[-1].split('</text>')[0])
    body = re.split(r'(?m)^==\s*Chinese\s*==\s*$', body)[-1]
    body = re.sub(r'<!--.*?-->|<ref[^<>]*/>|<ref[^<>]*>.*?</ref>', '', re.split(r'(?m)^==[^=]', body)[0], flags=re.S)
    forms = re.search(r'\{\{zh-forms[^{}]*\|s=([^|{}]*)', body); py = re.search(r'(?m)^\|m=([^\n|]*)', body)
    if not py or not py[1].strip() or py[1].strip() == '-': return
    pos = ''; defs = []
    for line in body.split('\n'):
        h = HEAD.match(line)
        if h: pos = h[2]; continue
        d = re.match(r'#+\s*([^:*#\s].*)$', line)
        if not d or pos in ('References', 'Pronunciation'): continue
        r = Zh(); g = r.render(d[1])
        if r.bad or not re.search(r'\w', g): continue
        defs.append(('(' + '; '.join(r.labels) + ') ' if r.labels else '') + g)
    if defs: return [m[1], forms[1].strip() if forms else '', py[1].strip(), pos, defs]

def page(text):
    m = re.search(r'<title>(.*?)</title>\s*<ns>0</ns>', text)
    if not m or '==English==' not in text and '/translations' not in m[1]: return
    if not re.search(r'\|(?:cmn|zh)\|', text): return
    word = html.unescape(m[1]).removesuffix('/translations'); body = html.unescape(re.split(r'<text[^>]*>', text, maxsplit=1)[-1])
    pos = gloss = ''; lang = 'English' if '/translations' in m[1] else ''
    acc = []
    def done():
        if acc: out.append([word, pos, gloss, list(acc)]); acc.clear()
    out = []
    for line in body.split('\n'):
        h = HEAD.match(line)
        if h:
            done()
            if len(h[1]) == 2: lang = h[2]
            elif h[2] in POS: pos = h[2]
            gloss = ''
        elif line.startswith('{{trans-top') or line.startswith('{{checktrans-top'):
            done(); p = [x for x in line[2:].split('}}')[0].split('|')[1:] if '=' not in x]
            gloss = 'CHECK' if line.startswith('{{check') else (p[0] if p else '')
        elif lang == 'English':
            for t in T.finditer(line):
                p = t[1].split('|'); kw = dict(x.split('=', 1) for x in p if '=' in x)
                note = re.match(r'\s*\{\{(?:q|qualifier|qual|i)\|([^{}]*)\}\}', line[t.end():])
                acc.append([p[0], kw.get('tr', ''), note[1] if note else ''])
    done()
    return out

def both(p, rows):
    rows[0].extend(page(p) or [])
    c = chinese(p)
    if c: rows[1].append(c)

def work(a):
    path, start = a
    data = b''.join(blocks(path, start)).decode('utf-8', 'surrogateescape')
    i = data.find('<page>'); j = data.rfind('</page>') + 7
    if i < 0 or j < 7 or j < i: return data, None, None
    rows = [], []
    for p in data[i:j].split('</page>'): both(p, rows)
    return data[:i], data[j:], rows

if __name__ == '__main__':
    src = sys.argv[1]; files = [open(x, 'w') for x in sys.argv[2:4]]; tail = ''; n = [0, 0]
    fix = lambda s: s.encode('utf-8', 'surrogateescape').decode('utf-8', 'replace')
    def put(rows):
        for i in (0, 1):
            for r in rows[i]: files[i].write(fix(json.dumps(r, ensure_ascii=False)) + '\n')
            n[i] += len(rows[i])
    with mp.Pool(7) as pool:
        for head, rest, rows in pool.imap(work, [(src, s) for s in range(0, os.path.getsize(src), STEP)]):
            if rest is None: tail += head; continue
            edge = [], []
            for p in (tail + head).split('</page>'): both(p, edge)
            put(edge); put(rows); tail = rest
    for f in files: f.close()
    print('译词', n[0], '汉语词条', n[1], '末尾', repr(tail.strip()[-20:]))
