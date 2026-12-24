# 汉语词典 ChiDict

- **订正直接改主数据 `dict/`**（每行一个词条），然后运行 `node tools/publish.mjs` 生成 `data/`。不要手改 `data/` 和 `en/`，也不要用 `tools/import/` 重新生成来做订正。
- 增删词条、改词头或改英文释义后，还要运行 `tools/en-zh.mjs`。命令见 README。
- 改之前先 `git pull --rebase origin main`；同一类错字要全书查找，逐条核对，不整批硬换。
- `tools/idiom-glosses.tsv` 只留待定的条目，定了就写进 `dict/` 并从那里删去。
- 导入新来源时只加 `dict/` 里没有的词条，不得覆盖已有的内容。
- 原始数据在 `../ChiDict-raw/`，不要放进本文件夹：rsync 不看 `.gitignore`，这里的一切都会发布到网站。
- “台湾”条照录，不改。
