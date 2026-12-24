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
| `dict/` | **主数据，所有订正都改这里**：`chars.jsonl` 单字，`idioms.jsonl` 成语，`sayings.jsonl` 歇后语，`words/` 词语（按拼音首字母分文件），`pinyin.tsv` 单字读音，`simple.tsv` 繁简对照 |
| `data/` | 网站用的数据，由 `tools/publish.mjs` 从 `dict/` 生成，不要手改 |
| `en/` | 英汉部分，由 `tools/en-zh.mjs` 生成，不要手改 |
| `tools/idiom-glosses.tsv` | 还没有定的成语释义和词头，只供人看，不参与生成；定了就改 `dict/`，并从这里删去 |
| `data/wiktionary.txt`、`data/english.txt` | 哪些内容取自中文版、英文版 Wiktionary，由 `dict/` 里的 `zhwikt`、`enwikt` 生成 |
| `tools/simplify.mjs`、`tools/han.tsv` | 繁体转简体；汉字读音和繁简对照，由 `tools/import/han.swift` 用 macOS 自带的 ICU 生成 |
| `tools/import/` | 存档：当初从原始数据生成主数据的程序和判定清单，只在导入新来源时用 |

## 订正

1. 在 `dict/` 里找到词条，直接改那一行。每行一个词条，格式说明在 `tools/publish.mjs` 开头：

   ```bash
   grep -rn '"k":"唐突西施"' dict
   ```

2. 生成 `data/`。词头重复、格式有误会报错：

   ```bash
   node tools/publish.mjs
   ```

3. 增删词条、改词头或改了英文释义，再重新生成英汉部分：

   ```bash
   node tools/en-zh.mjs ../ChiDict-raw/enwiktionary-chinese-translations.jsonl ../ChiDict-raw/enwiktionary-chinese-entries.jsonl ../EnDict/data/s
   ```

## 导入新来源

原始数据放在仓库旁边的 `ChiDict-raw/`，不进仓库，也不进网站。不要放在本文件夹里：`pushall` 用的 rsync 不看 `.gitignore`，会把它传上网站。

`tools/import/` 里的程序只写到仓库以外，得到与 `dict/` 同样格式的文件。并入时**只加 `dict/` 里没有的词条，不得覆盖已有的内容**，因为后来的订正只在 `dict/` 里，这些程序不知道。

```bash
node tools/import/wiktionary.mjs ../ChiDict-raw/zhwiktionary-latest-pages-articles.xml ../ChiDict-raw/zhwiktionary-chinese.json
```

```bash
python3 -I tools/import/translations.py ~/Downloads/enwiktionary-DATE.xml.bz2 ../ChiDict-raw/enwiktionary-chinese-translations.jsonl ../ChiDict-raw/enwiktionary-chinese-entries.jsonl
```

```bash
node tools/import/english.mjs ../ChiDict-raw/enwiktionary-chinese-translations.jsonl ../ChiDict-raw/enwiktionary-chinese-entries.jsonl ../ChiDict-raw/english-chinese.json ../EnDict/data/words.txt
```

```bash
node tools/import/build.mjs ../ChiDict-raw/chinese-xinhua/data ../ChiDict-raw/zhwiktionary-chinese.json ../ChiDict-raw/english-chinese.json ../ChiDict-raw/dict-new
```

英文版 Wiktionary 数据包的下载地址见 EnDict 的 README；`translations.py` 要用到 EnDict 仓库里的程序，两个仓库要放在同一个文件夹。

当初的合并规则：两边都有的普通词，Wiktionary 的现代释义在前，chinese-xinhua 里说法不同的释义留在后面，意思重复或已经过时的不再显示；方言、古语、书面语的新义项排在最后。成语和单字保留 chinese-xinhua 的释义。缺少的词条、拼音和英文由 Wiktionary 补上。中文来源都没有的词，再由英文版 Wiktionary 补上，释义是英文。成语释义里单字解释缺少的冒号，在能确定的地方补回（“仅才能够” → “仅：才能够”），程序分不清的由人逐条判定；释义里编者带立场的说法改为客观称呼（“我国”→“中国”、“我党”→“中共”、“解放后”“建国后”→“中共建政后”、“旧中国”→“1949年前”、“国民党反动派”→“国民党”），引文和例句保持原文。没有中文释义的页面、其他语言、词源、翻译都不收。

## 来源

- [中文版 Wiktionary](https://zh.wiktionary.org/)（2026 年 12 月 1 日数据包），作者为各词条的编者，采用 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/deed.zh-hans)。取自它的内容和改编部分同样以 CC BY-SA 4.0 提供，详见 [LICENSE-DATA.md](LICENSE-DATA.md)。
- [英文版 Wiktionary](https://en.wiktionary.org/)（2026 年 12 月 1 日数据包），许可同上。
- [pwxcoo/chinese-xinhua](https://github.com/pwxcoo/chinese-xinhua)。原作者说明数据是从各网站收集整理的，无商业目的，如有侵权将删除。整理方法见 [about.html](about.html)。
