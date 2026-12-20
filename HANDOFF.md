# HANDOFF — dsh-live-compact-x

> 给任何新对话/新代理：**开工先读这一页**，不用让用户重新整理背景。做完一个阶段（修复、测试、发布、改配置、修日志）**立刻更新本页**，下个对话就能直接接上。

## 最后更新
- 2026-12-20 15:05（本地时间）；维护者：本对话
- 源码：`D:\deepseek-workspaces\work\plugins\dsh-live-compact-x`（DSH 插件 fork，npm 已发布最新 **1.6.8**：README 首屏、仓库与 npm 搜索关键词等可发现性更新；运行代码与 1.6.7 相同）
- Node：`C:\Users\HP\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe`
- 安装副本（两份，都要同步并核对 sha）：`C:\Users\HP\.dsh\profiles\desktop\node_modules\dsh-live-compact-x` 与 `C:\Users\HP\.dsh\profiles\desktop\vendor\dsh-live-compact-x`

## 一分钟状态
- **npm latest = 1.6.8**（2026-12-20T07:02Z 转正；shasum `ed956ce76e1184a1b9171f4f2adf57b8fe4891b1`，49 文件；tarball sha256 `44876A27DC112359E409F6EE63517B5D673C1BA9099C7ABE5BAC2563F81CF76D`）。**1.6.0–1.6.3 仍为 deprecated**。
- **1.6.8（可发现性更新，运行代码与 1.6.7 相同）已发布**：README 首屏重写为「是什么 / 适合谁 / 能省多少 / 怎么装」+ 面板截图 + 英文简介；package.json 简介与 keywords 补 `context-compression`、`context-management`、`token-saving`、`llm-memory` 等；GitHub 仓库简介与 15 个 topics 已更新；本地提交 `a7e3fed`。两份安装副本（vendor / node_modules）已同步 1.6.8，48 个发布文件与源码 sha256 一致。**本机 `spine-settings.json` 哈希未变。**
- **GitHub**：1.6.8 发布提交 `4bf5e43ed4ad313084d6cc0a8d2243201c2cea3e` 已通过 Git Data API 同步到 main；tag **v1.6.8** 指向该提交；**GitHub Release v1.6.8 已发布（非 pre-release，latest）**。后续 HANDOFF 文档更新另见 main 最新提交（不影响 tag 指向）。仓库简介：`DeepSeek Harness context compression plugin — prefix-cache friendly compaction, token savings, searchable/recallable history, bilingual panel. 中文：DSH 上下文压缩插件，保留缓存前缀、省 token、可检索回读。`；topics 为原 10 个 + `context-compression`、`context-management`、`llm-memory`、`memory`、`token-saving`。
- **全套测试：1738 条断言，BAD = 0**（含新增 `test/unit/migrate.test.mjs` 46 条）。
- **市场**：PR #24742 仍 open、`mergeable_state=clean`，分支 `Raysnows/awesome-dsh-plugin:update-live-compact-1.6.0`（head `c97ad4c2`，含生成器重新生成的 README.zh.md）分类 session、中英文描述为面向用户的说明；PR 标题与正文已更新指向 1.6.8 Release 与 npm（说明 1.6.8 为 metadata-only、运行代码同 1.6.7），等维护者合并。
- 追踪注意：`git push` 到 github.com:443 仍不通（Empty reply），GitHub 同步一律走 API（见 `D:\deepseek-workspaces\work\tmp\gh-sync-166.mjs` / `tools\github-api-push.js`）。

## GitHub CI / 合并问题排查（2026-12-20 中午）
- 用户反馈 GitHub 消息显示合并出问题；实查 GitHub Notifications：
  1. **插件仓库 main CI 一直红**（1.6.0 起就失败，含 1.6.6）：`ci` workflow 的 `test (22)` / `test (24)` 在 Ubuntu 上跑 `npm test`，唯一失败是 `test/unit/insights.test.mjs`。根因：测试夹具用 Windows 路径 `D:\work` / `D:\other`，Linux 上 `path.basename("D:\\work")` 得到整串，工作区名不是 `work`（`ins.workspaces.find(w => w.name === "work")` 为 undefined）。运行时真实 Linux 路径 `/...` 不受影响，是测试跨平台问题。修复：测试夹具改用平台无关的 `/work`、`/other`（`samePath` 用例仍保留 Windows 路径）；本地全套 1692 条 BAD=0。只改 `test/`，npm 包不含 test，**1.6.6 npm tarball 不变、无需发新版本**。
  2. **市场 PR #24742 的 `check` 失败**（PR check workflow）：生成器 `node scripts/generate-readme.mjs --check` 报 `README.zh.md is out of sync with data/plugins/`。根因：PR 只手工更新了 README.md，没更新生成的中文 README.zh.md。修复：在临时克隆（codeload 下载）里跑生成器，生成了只含该条目从“用量与计费”挪到“会话与消息”并换 1.6.6 中文描述的 README.zh.md，已通过 API 提交到 fork 分支 `Raysnows/awesome-dsh-plugin:update-live-compact-1.6.0`（新 head `c97ad4c26b7e008e4bc96ac3837815419c47ee33`），PR 正文也已同步说明 README 由生成器重新生成。新 check（run 50580683779）：失败的 `READMEs match data/plugins` 已变绿，awesome-lint 等 5–17 步全部 success；最后一步 `Build (locale parity, date derivation, templates)`（`node scripts/build-site.mjs`，16390 条目）仍在 in_progress，需要稍后复查结果。
- 其他发现：GitHub Actions 有 Node 20 deprecated 警告（warning，不是失败原因）；市场 PR `mergeable=true`，失败 check 挡住了合并。
- 结果：`test/unit/insights.test.mjs` + HANDOFF 已通过 API 同步到插件 GitHub main（提交 `7beadabc`，父 `f2cf135`）；新一轮 ci（run 50580730485）`test (22)`、`test (24)` **全部 success**。**没有改 npm 包内容，1.6.6 tarball 不变，无需发新版本。** 市场 PR 待最终 Build 跑完，PR 当前 `mergeable=true`、`mergeable_state=unstable`（因 check 尚未 completed）；合并由市场维护者执行。

## 可发现性更新（1.6.8，已发布）
- 运行代码与 1.6.7 完全一致，仅改文档与元数据：README.md 首屏（中文简介、English summary、面板截图、一条命令安装、适合谁、诚实标注的合成基准数字）、package.json 简介与 keywords、CHANGELOG 顶部 1.6.8 条目；GitHub 仓库简介与 topics 更新。
- 全套测试仍 **1738 条断言，BAD = 0**；npm 49 文件、两份安装副本 48 个发布文件均与源码 sha256 一致；npm latest=1.6.8、GitHub tag/Release v1.6.8、市场 PR 指向 1.6.8。

## 旧配置 / 旧自定义档升级迁移（1.6.7，已发布）
- 用户问题：从旧版本升级上来，保存过的整套配置和自定义档里都是旧值；新版推荐档调了参（1.6.0 把小刀起点/净收益/连切/大刀线等调过），旧自定义档因为是整套快照，所有旧默认值都被当成显式设置，把新版默认全盖住。
- 方案：宁可少迁、绝不误改用户定制值（用户指出：有的旧自定义档故意把一刀下限设成 1K）。
  - 新结构：`spine-presets.json` 升 version 2；每个档存 `base`（保存时的当前推荐档+服务器默认基线，`CURRENT_BASELINE`）。读取时与 `base` 做三方合并：值和保存时基线相同 → 换成当前基线对应值；值不同（如故意设的 chunkMin 1000 ≠ 基线 8000）→ 用户自己的选择原样保留。未来再改推荐档仍按同一逻辑迁移（需同步 `src/config/migrate.js` 的 `RECOMMENDED`/`CURRENT_BASELINE`，测试会对照 `client.js` 推荐档防漂移）。
  - 老文件（1.6.6 及以前、没有 `base`）：旧数据里分不清「1K 是当年默认还是用户故意设的」，所以**不再按部分命中猜测**。只有整份值恰好逐项等于某套历史基线（1.3.24–1.5.1：收尾线 48k；更早：32k；其余旧默认 minTokens 20k、chunkMin 1000、burstCuts 3、minNetGain 3000、officialAbove 45 万；要求键数与该基线完全一致且每项相同）的「完全没改过的旧推荐快照」才整套升级到新基线；只要有一项不同，就整套数值原样保留（只合并旧键别名），绝不把故意设的 1K 下限抬回 8K。
  - 旧别名 `paybackTurns` 统一并入 `paybackSteps`（两个都在时以新键为准）。
- 落地位置：`src/config/migrate.js`（基线表与 `migrateValues`/`legacyBaselineFor`）、`src/config/presets.js`（`normalizeItem` 迁移读取、对旧/不识别键宽容、保存新档写 `base`、对外快照不暴露 `base`、写文件 version 2；**读不落盘**，等下次套用/保存等写操作才把迁移结果和 `base` 落盘）、`src/config/settings.js`（`readOverrides` 在内存里按同一规则处理旧设置，同样读不改磁盘；`writeOverrides` 下次保存时把归一后的值写上）。
- 不修改本机 `C:\Users\HP\.dsh\spine-settings.json` 的硬约束仍遵守：测试用临时文件，全套测试前后该文件 sha256 不变。
- 测试：`test/unit/migrate.test.mjs` 46 条（旧快照识别/早期基线/改一项即自定义/当前基线不迁移、完全没改旧整套→新版、改过的旧档整套保留且故意 1K 下限不变、别名、显式 base 三方合并（含故意 1K 低于基线保留）、幂等、preset 文件旧档保留+整份没改旧档升级+新版定制不动+只读不落盘+写时落盘带 base、settings 内存迁移/下次保存落盘/纯旧设置整套升级/单值不误伤/别名照读、服务端基线对照界面推荐档）。全套 **1738 条断言，BAD=0**。
- 真实端到端复测（本机没有旧版，自建临时环境）：从 git 取 1.5.1 原版源码（`git archive c5b3d84` → `tmp/old-1.5.1`），用 1.5.1 自己的 `writeOverrides` / `savePreset` 在临时目录写出旧全局配置 + 旧自定义档（含 `paybackTurns`、45 万基线、改过的 50 万/中刀 12 万、故意 1K 下限），再由安装副本的 1.6.7 模块读取：**21/21 通过**——整份没改过的旧推荐档 21 项全部迁到新基线；改过的旧自定义档/旧设置整套保留（故意 1K 下限不抬回 8K，50 万/12 万/4321/4 轮都在，只归一旧键名）；只读不改旧文件；套用/保存后才落盘 version 2 + base；完全没改过的旧设置整套升级；1.6.6 新版定制（1K 下限 + 45 万）不误迁；1.6.7 新存的 1K 档带 base 且保留 1K。另以安装的 1.6.7 读取本机真实 `spine-settings.json`：哈希不变、值全部为当前基线（chunkMin 8000 / officialAbove 270000 / minTokens 48000 / paybackSteps 8）。
- 状态：用户实测确认后已获授权发布；npm 1.6.7、GitHub main/tag/Release v1.6.7、市场 PR #24742 正文均已更新；四方核对通过（见下）。

## 已发布内容与四方核对（1.6.7）
- 用户明确说「可以了，发上去吧」后执行发布；1.6.7 只比 1.6.6 多旧配置/旧自定义档迁移，以及 README/CHANGELOG/面板更新日志的 1.6.7 条目。
- **本地源码**：version 1.6.7；全套测试 **1738 条断言，BAD = 0**；`npm pack` 49 文件，tarball sha256 `A26B4B8795357DB7A00BD411E230C002B7DC828047B21DB6D81B00870920D700`，shasum `9e63204b1fcd4d99ec1dc312a0df1eba4f3b7db9`。
- **安装副本**：`vendor\dsh-live-compact-x` 与 `node_modules\dsh-live-compact-x` 的 48 个发布文件与源码 sha256 全部一致（vendor 另有早前测试产生的 `.test-tmp` 临时目录，不参与 npm 包/运行时）。
- **npm tarball**：`https://registry.npmjs.org/dsh-live-compact-x/-/dsh-live-compact-x-1.6.7.tgz` 下载后 sha256 与本地 pack 一致，解包 49 文件全部与源码 sha256 一致；registry latest=1.6.7，1.6.0–1.6.3 deprecated=true。
- **GitHub**：发布提交 `40c0c2c5b09953c861e297e23dd1058903a24ce1`；tag v1.6.7 指向该提交；Release v1.6.7 非 pre-release、latest；main 树与本地 tracked 文件在 HANDOFF 同步后逐一 blob sha 一致。
- **市场**：PR #24742 open / clean；标题与正文指向 1.6.7，文件仅 README.md、README.zh.md、data/plugins/Raysnows__dsh-live-compact-x.yml。
- 验证脚本：`D:\deepseek-workspaces\work\tmp\verify-four-way-167.mjs`；npm 轮询日志 `npm-poll-167.log`、`npm-reg-167.json`。

## 已废弃版本（为什么）
- 1.6.0–1.6.3 都带大刀批尾切（batch tail cut）。它在 pre-step 内、turn 已打开时执行，但 `compaction/start` / `compaction/end` 的 `lifecycle.turn` 固定写 `null`，违反宿主 DSH 0.3.0-rc.4 的会话校验：compaction 的 turn 必须等于当前打开的 turn。重载会话报 `SessionFormatError: compaction/start does not match the open turn`，并被移出工作区列表。
- 1.6.0/1.6.1/1.6.2 另有：内存 `rawSeen` 缺失导致 `raw backup missing` 死循环、no-span 不兜底；1.6.3 加了同刀型 below-line bestEffort，但仍带 turn 缺陷。
- 1.5.1 之前没有自研批尾切（大刀还是交官方整段压），是当前安全回退版本。
- 废弃命令备忘（已执行，不要重复）：`npm deprecate dsh-live-compact-x@1.6.x ...`、`npm dist-tag add dsh-live-compact-x@1.5.1 latest`；GitHub Release 用 PATCH `{prerelease:true}` 加正文警告。

## 今天（2026-12-19 ~ 20 凌晨）时间线 / 修了什么
1. 大刀从「交官方整段压」改成自研 **批尾切**（保留切点前缀缓存、只重写新卡 + 最近几轮）；之后调参：`BIG_TAIL_TARGET_RATIO = 0.6`，尾巴预算 `BIG_TAIL_KEEP_TOKENS = 12000`。
2. 1.6.1/1.6.2：修 `raw backup missing`（切前按需补捕 + 磁盘校验备份回退）；1.6.3：加 below-line bestEffort（尾巴太大压不回目标时不返回 no-span）。
3. **turn 缺陷修复（随 1.6.6 发布）**：`src/engine/index.js` 新增 `openTurnOf(session)`，扫描 `snapshotEvents()` 的 `turn/start`/`turn/end`，把当前打开的 turn 写进 compaction lifecycle；空闲时才写 null。回归断言加在 `test/unit/big-tail.test.mjs` 第 3 节。
4. 两个被写坏的会话日志已修：
   - `session-e7e5f145-f25b-4c7b-842d-a7557f2c9bfc`：seq 2285/2288 的 turn `null→3`。
   - `session-d608cb07-00e0-4904-a00e-588b18fb3ab5`（我们这段对话）：seq 58144/58147 的 turn `null→226`。
   - 重要教训：**DSH 日志是 zstd 分帧存储，第一帧必须只有会话头一行**。我第一次把整份日志重压成一个 zstd 帧，宿主读不到头，把两个会话从工作区名单剔除；另一修复会话按原始帧边界重分帧（7 帧 / 84 帧）、补回工作区名单并验证，02:16 重启后已恢复。**以后修日志只改帧内记录并保留帧边界，绝不整文件重压成单帧。**
   - 备份/校验报告：`D:\deepseek-workspaces\work\session-recovery-20261220`（含 reframe-session.mjs、applied-report、backups、staged）；最初（turn 修复前）的原文件备份另存在其 `pre-turn-fix-backups`。
5. 缓存掉到 9.24% 的解释（不是大刀毁缓存）：该会话 16:27Z `session/end-seed`，17:43Z 才恢复，间隔 82 分钟；恢复时 `request/header` 为 `startsSeries:true, reason:resume`，旧缓存已冷。cut-feedback 记录 `expected=281018, cacheReadTokens=14336, missRatio=0.949, skipped="series-changed"`。大刀反而把冷启动的整段请求从约 80 万 token 压到约 28 万（`before 799929 → after 281018`）。
6. 发布事故：在用户测试前自动连发了 1.6.1–1.6.3；用户要求停止发布并废弃。现在已废弃并回退 latest 到 1.5.1。**此后未获用户明确同意，不得 npm publish / git push / 打 tag / 更新市场。**

## 已发布内容与四方核对（1.6.6）
- 用户明确授权“可以进行发布”后执行发布；1.6.4/1.6.5 从未发布，内容全部并入 1.6.6。
- **本地源码**：version 1.6.6；测试 1692/0；`npm pack` 48 文件 319,300 bytes，shasum `a9bdb23c0f33da69f446562a8b5e06e6776214ed`。
- **安装副本**：`vendor\dsh-live-compact-x` 与 `node_modules\dsh-live-compact-x` 各 48 文件，与源码 sha256 一致。
- **npm tarball**：`https://registry.npmjs.org/dsh-live-compact-x/-/dsh-live-compact-x-1.6.6.tgz` 实测 sha1 = `a9bdb23c0f33da69f446562a8b5e06e6776214ed`，48 个文件全部与源码 sha256 一致；latest=1.6.6；1.6.0–1.6.3 deprecated=true。
- **GitHub**：main 树与本地 tracked 文件（92 个）逐一 blob sha 一致；Release v1.6.6 非 pre-release，tag 指向 main 提交。
- 验证脚本：`D:\deepseek-workspaces\work\tmp\verify-four-way-166.mjs`（四方核对）；npm 轮询日志 `npm-poll-166.log`。
- 1.6.6 相对 1.6.5 的改动：`src/engine/index.js` turn 修复（`openTurnOf`，compaction lifecycle turn）；面向用户的 CHANGELOG/CLIENT_NEWS/README 重写（不含函数名/测试名/会话号/本机路径）；版本号升到 1.6.6。

## 规则 / 边界（每次接手都遵守）
- 不改 `C:\Users\HP\.dsh\spine-settings.json`（用户设置文件）。
- 发布/推送/打 tag/更新市场：必须等用户明确说可以；发布前把状态写进本页。
- 修 bug 先找根因；非平凡逻辑留一条可运行断言；改完跑全套 `test/run-all.mjs`。
- 同步两份安装副本并核对 sha，记得宿主进程需重启才会换引擎代码（页面刷新不够）。
- 修会话日志：先备份到工作区、保留/识别 zstd 帧边界、第一帧保持会话头单独一行、校验逐帧解压 + turn 校验；不要直接裸写活跃文件（宁可等宿主空闲或走受影响会话的受控重写）。
- 当前脏日志/备份：`.test-tmp` 是 gitignore 的测试临时区（可清理），真正的修复报告在 `work\session-recovery-20261220`。

## 下一步
1. **1.6.8 已发布**（运行代码同 1.6.7）；若用户报告新缺陷，按 AGENTS.md 第 6 条处理，不在未验证前再连发补丁。
2. 市场 PR #24742 等维护者合并，不催；npm/GitHub latest 均为 1.6.8。
3. 发布后若用户报告新缺陷：按 AGENTS.md 第 6 条处理（必要时 deprecate + latest 回退 1.5.1，并在 Release 加警告），不要在未验证前再连发补丁。
4. 小刀/中刀若用户继续追问：属策略参数（paybackSteps / deepCutAbove）表现，不要为了“看见中刀”在发布后贸然改默认行为；另开一轮并先读设置说明。
