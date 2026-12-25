# AGENTS.md — dsh-live-compact-x

开工前先读 [HANDOFF.md](HANDOFF.md)：它记录版本、发布/废弃状态、未提交修复、测试数字、会话日志修复教训。不用重新问用户背景，也不用每次重新整理。

交付/收尾要求：
1. 每个阶段完成后更新 `HANDOFF.md` 的「最后更新」「一分钟状态」「下一步」，保持它是唯一真相源。
2. 严禁在用户明确确认实测通过前执行 `npm publish`、`git push`、打 tag、更新插件市场；`1.6.0–1.6.3` 已废弃（npm deprecate，latest=1.5.1），不要复用这些版本号。
3. 不修改 `C:\Users\HP\.dsh\spine-settings.json`。
4. 非平凡改动要跑 `& 'C:\Users\HP\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe' test/run-all.mjs`；同步 `C:\Users\HP\.dsh\profiles\desktop\node_modules\dsh-live-compact-x` 与 `...\vendor\dsh-live-compact-x` 两份安装副本并核对 sha。
5. 修 DSH 会话日志（`session.v4.jsonl.zstd`）时：先备份；只改帧内记录，保持 zstd 帧边界和「第一帧只有会话头一行」；校验逐帧解压与事件关系；不要把整份日志重压成单个帧（会把会话从工作区名单踢掉，见 HANDOFF）。
6. 发布过的版本若发现缺陷：立刻 `npm deprecate` + 把 `latest` 退回最近稳定版，并在 GitHub Release 标 pre-release/加警告；不要发布未验证版本。
7. 发布纪律·文档：README.md / README.en.md、CHANGELOG.md / CHANGELOG.en.md 四份同步（新版本中英文都写读者要点）；README 顶部保留「简体中文 | English」语言切换与四枚徽标（npm 版本、npm 月下载、GitHub stars、MIT）；面板的文档与更新日志随语言按钮切换，英文缺失回退中文。
