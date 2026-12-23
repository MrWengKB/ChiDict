# 汉语词典 ChiDict

免费的汉语词典网站：https://chidict.mrwengkb.com

- 收汉字、词语、成语、歇后语，共 32 万多条
- 输入时有提示；可用汉字、拼音（yinhang）、拼音首字母（hstz）、繁体查询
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
| `tools/build.mjs` | 由原始数据生成 `data/` |
| `tools/han.tsv` | 汉字读音和繁简对照，由 `tools/han.swift` 用 macOS 自带的 ICU 生成 |

重新生成：把 [chinese-xinhua](https://github.com/pwxcoo/chinese-xinhua) 下载到本文件夹之外（这里的一切都会发布），然后运行：

```bash
node tools/build.mjs ~/Downloads/chinese-xinhua/data
```

## 来源

数据来自 [pwxcoo/chinese-xinhua](https://github.com/pwxcoo/chinese-xinhua)。原作者说明数据是从各网站收集整理的，无商业目的，如有侵权将删除。整理方法见 [about.html](about.html)。
