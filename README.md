# 汉语词典 ChiDict

免费的汉语词典网站：https://chidict.mrwengkb.com

- 收汉字、词语、成语、歇后语，共 36 万条
- 输入时有提示；可用汉字、拼音（yinhang）、拼音首字母（hstz）、繁体查询
- 输入英文查汉语说法（约 12 万个英文词和短语，认得 went、cats 这类词形）；汉语词条的英文释义里的实词也能查到该词条；英文和拼音重叠时两种结果都给
- 写了别字会提示正确的词（迫不急待 → 迫不及待）
- 用 ? 代替一个字，* 代替几个字（画?添足）
- 可安装的网页应用（PWA）。安装后，或点“保存到本机离线使用”后，断网也能查

## 工作方式

没有服务器程序。页面加载全部词头（`data/words.txt`）和单字读音（`data/pinyin.json`），打开词条时再取 `data/s/` 里的一个小文件。

| 路径 | 内容 |
| --- | --- |
| `js/app.js` | 查询和页面 |
| `sw.js` | 离线支持 |
| `data/` | 程序生成，不要手改 |
| `en/` | 英汉部分，由 `tools/en-zh.mjs` 生成，不要手改 |
| `tools/build.mjs` | 由原始数据生成 `data/` |
| `tools/restore.mjs` | 还原原始数据里被毁的字：GBK 字节 A3BA（：）和 A1B0（“）被整串删掉，跨字时两个字并成一个，如“模糊”→“凝”，“。好”→“∶” |
| `tools/zhu.mjs` | 把误写成“着”的“著”（zhù）改回，如“仰屋着书”→“仰屋著书” |
| `tools/wiktionary.mjs` | 从中文版 Wiktionary 数据包取出汉语词条，供 `build.mjs` 合并 |
| `data/wiktionary.txt` | 哪些内容取自 Wiktionary |
| `tools/translations.py`、`tools/english.mjs` | 从英文版 Wiktionary 数据包取出汉语词条和译词，供 `build.mjs` 补缺词 |
| `tools/simplify.mjs` | 繁体转简体 |
| `data/english.txt` | 哪些词条取自英文版 Wiktionary |
| `tools/han.tsv` | 汉字读音和繁简对照，由 `tools/han.swift` 用 macOS 自带的 ICU 生成 |

重新生成：把 [chinese-xinhua](https://github.com/pwxcoo/chinese-xinhua) 和 [zhwiktionary-latest-pages-articles.xml.bz2](https://dumps.wikimedia.org/zhwiktionary/latest/) 下载到本文件夹之外（这里的一切都会发布），解压后运行：

```bash
node tools/wiktionary.mjs ~/Downloads/zhwiktionary-latest-pages-articles.xml ~/Downloads/zhwiktionary-chinese.json
```

```bash
python3 -I tools/translations.py ~/Downloads/enwiktionary-DATE.xml.bz2 ~/Downloads/enwiktionary-chinese-translations.jsonl ~/Downloads/enwiktionary-chinese-entries.jsonl
```

```bash
node tools/english.mjs ~/Downloads/enwiktionary-chinese-translations.jsonl ~/Downloads/enwiktionary-chinese-entries.jsonl ~/Downloads/english-chinese.json ../EnDict/data/words.txt
```

```bash
node tools/build.mjs ~/Downloads/chinese-xinhua/data ~/Downloads/zhwiktionary-chinese.json ~/Downloads/english-chinese.json
```

英文版 Wiktionary 数据包的下载地址见 EnDict 的 README；`translations.py` 要用到 EnDict 仓库里的程序，两个仓库要放在同一个文件夹。

英汉部分单独生成（在 `build.mjs` 之后运行，两份 jsonl 同上）：

```bash
node tools/en-zh.mjs ~/Downloads/enwiktionary-chinese-translations.jsonl ~/Downloads/enwiktionary-chinese-entries.jsonl ../EnDict/data/s
```

合并规则：两边都有的普通词，Wiktionary 的现代释义在前，chinese-xinhua 里说法不同的释义留在后面，意思重复或已经过时的不再显示；方言、古语、书面语的新义项排在最后。成语和单字保留 chinese-xinhua 的释义。缺少的词条、拼音和英文由 Wiktionary 补上。中文来源都没有的词，再由英文版 Wiktionary 补上，释义是英文。成语释义里单字解释缺少的冒号，在能确定的地方补回（“仅才能够” → “仅：才能够”），程序分不清的按 `tools/idiom-glosses.tsv` 里人工逐条判定的结果，原句有错的记在 `tools/idiom-fixes.tsv`；释义里编者带立场的说法改为客观称呼（“我国”→“中国”、“我党”→“中共”、“解放后”“建国后”→“中共建政后”、“旧中国”→“1949年前”、“国民党反动派”→“国民党”），引文和例句保持原文。没有中文释义的页面、其他语言、词源、翻译都不收。

## 来源

- [中文版 Wiktionary](https://zh.wiktionary.org/)（2026 年 12 月 1 日数据包），作者为各词条的编者，采用 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.zh-hans)。取自它的内容和改编部分同样以 CC BY-SA 4.0 提供，详见 [LICENSE-DATA.md](LICENSE-DATA.md)。
- [英文版 Wiktionary](https://en.wiktionary.org/)（2026 年 12 月 1 日数据包），许可同上。
- [pwxcoo/chinese-xinhua](https://github.com/pwxcoo/chinese-xinhua)。原作者说明数据是从各网站收集整理的，无商业目的，如有侵权将删除。整理方法见 [about.html](about.html)。
