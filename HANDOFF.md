# HANDOFF — dsh-live-compact-x

> 给任何新对话/新代理：**开工先读这一页**，不用让用户重新整理背景。做完一个阶段（修复、测试、发布、改配置、修日志）**立刻更新本页**，下个对话就能直接接上。

## 最后更新
- 2027-01-01 00:04（本地时间）；维护者：本对话
- 源码：`C:\Users\dell\.dsh\cache\scratch\20261224-1503\dsh-live-compact-x-repo`（本地 1.7.7 发布准备提交，位于 `a20e720` 之后；**版本 1.7.7，未 push/publish/tag**；GitHub main `a20e720`、tag `v1.7.6` 已有；npm 1.7.6 为坏包待 deprecate）
- Node：`C:\Program Files\nodejs\node.exe`（v24.19.0）；当前 DSH 0.4.0-alpha.1
- 安装副本：`C:\Users\dell\.dsh\profiles\desktop\node_modules\dsh-live-compact-x`（本机没有 `vendor\dsh-live-compact-x`）

## 一分钟状态
- **2027-01-01 00:04 本地（版本 1.7.7，本地提交（模型护栏关键旧目标优先级 + live 风险回归），未 push/publish/tag）**：`plan.js` `earlierUsers` 增加 `priority`，`summaryUserMessages` 对 goal/真实用户原话优先保全文（预算不足时优先旧 key 目标，其余明示节选）；`index.js` 提交 messages 带 `source`；新增 merge 吞入 1904 字用户回合（67cae405#21710）全文保留断言；核实 live lost 18：c958 6 条由宿主 compact-checkpoint 15247（range 10299..15236）、da3e 12 条由宿主 4005（10..3994）/6519（4006..6510）吞，67cae405 1 条由插件 merge 21886 吞但卡片保留全文，非插件丢用户。测试 `card-quality` 54/0、`handover` 61/0、`small-cuts` 82/0、全套 `run-all` **TOTAL_ASSERTIONS=2187 BAD=0**；旧 9772757 副本 handover 59/2 失败、card-quality 52/2 失败。模型摘要正文仍可能改写用户话，护栏只保证确定性前置原文；未调用真实模型。
- **2026-12-31 23:58 本地（版本 1.7.7，本地提交（模型护栏旧用户目标 + merge 旧结论归零），未 push/publish/tag）**：`src/engine/index.js` 模型摘要护栏预算 600–4200 → 2000–12000、perMessage 1600，保留 seq106190 等旧长 goal 用户原话；`src/engine/plan.js` `conclusionFacts` 预算上限 12000、maxLines 60（大 span）；新增 `test/fixtures/model-guard.mjs` 静态夹具，`card-quality.test.mjs` 51 条（旧 4200 预算截断关键原话的断言失败）。真实卡对比（165 会话/370 本地卡）：用户全文 161/167=96.4%（6 条 auto compact-checkpoint，非 auto 161/161=100%）；旧结论丢失 18→0 行；卡 max 106206→28979；旧卡整段复读 212786→0；dupLink 16；readbackDup 0；噪音字符中位 76.9%→72.9%、行中位 89.5%→88%（残留噪音受 tool dump 3200/jobs 4/evidence 10/readback≤6 结构性预算限制，失败诊断全保留，不再下压）。最新卡后 472 条用户消息按 replace 语义在 live context（当前日志重放 499/499 live）。未调用真实模型；模型正文改写边界由确定性前置用户原话兜底。
- **2026-12-31 23:55 本地（版本 1.7.7，本地提交（tk-2207f111 验收补齐：工具输出去重 + 模型兜底测试），未 push/publish/tag）**：`plan.js` `toolExcerpt` 对重复成功工具输出做规整去重（失败诊断全保留），tool dump 总预算 3200、后台任务 4；`card-quality.test.mjs` 47 条（父 42e2f9f 副本 36/11 失败），`handover.test.mjs` 59 条（模型正文故意改写时兜底用户原文仍在前且未被替换）；`node test/run-all.mjs` → **TOTAL_ASSERTIONS=2178 BAD=0**。最新卡 replace 后重放：当前日志 499/499 事实用户消息在 final surface（审计快照 472 条）；最近 3 用户消息 362/378 live（16 条为更早被卡正常遮蔽）。模型摘要仍可能改写正文，边界由确定性前置用户原话兜底；本轮未调用真实模型。
- **2026-12-31 23:40 本地（版本 1.7.7，本地提交（真实卡复验补修：用户全文/merge 不丢用户/旧结论保留），未 push/publish/tag）**：按实测员 369 卡复验补修 `plan.js`：`earlierUsers` 水填充分配（短消息/team-context 不整条丢、预算够全文）、用户预算 keepBudget*1.15 上限 14000、perMessage≤4000；`earlierCheckpoints` 仅摘录旧卡结论/关键行（旧卡不整段复读）；`conclusionFacts` 预算 6000、maxLines 18/30。真实卡对比（165 会话/370 本地卡）：真实用户全文 161/167=96.4%（6 条失配全为 auto checkpoint；非 auto 161/161=100%）；旧结论丢失 166→18 行（54→7 卡，small 0）；max 106206→22969、oldCard 212786→0、dupLink 110→16、readbackDup 39→0、dupSeq 1291→875。`card-quality.test.mjs` 46/0（ce757a1 副本 34/12）；全量 `node test/run-all.mjs` → **TOTAL_ASSERTIONS=2176 BAD=0**。本轮未调用真实模型。
- **2026-12-31 23:28 本地（版本 1.7.7，本地提交（噪音预算收敛 + 最近长用户回合回归），未 push/publish/tag）**：补 tk-f66a9312 剩余项；`plan.js` 工具摘录预算上限 4800→3200、后台任务 6→4；`index.js` merge keepBudget 32000→16000、大刀/脚本 40000→20000（用户/结论/旧卡节独立预算不动）；`small-cuts.test.mjs` 新增最新长用户回合不被切进卡（原文仍在 live context）回归；`card-quality.test.mjs` 加后台任务≤4断言（34/0；ce757a1 副本 29/5、687b0eb 副本 15/17）。`node test/run-all.mjs` → **TOTAL_ASSERTIONS=2164 BAD=0**（small-cuts 82、handover 58、card-quality 34）。472 条最新卡后用户消息仍按 `replace(start..end)` 语义留在 live context；以上模型摘要路径为静态/夹具验证，本轮未调用真实模型。
- **2026-12-31 23:25 本地（版本 1.7.7，本地提交（摘要卡长用户指令/旧卡/merge 预算补充），未 push/publish/tag）**：按全量会话数据继续做结构性修复。
  - **改动**：`src/engine/plan.js` 的 `planMessages` 改用全部非 checkpoint 用户消息（移除 <=280 字符阈值）并逐字输出；新增 `summaryUserMessages` 在模型摘要卡确定性前置保留用户原话；`buildModelReference` 增加保留用户原话/版本示例；`isCheckpointSpan` 增加文本识别（旧卡无 source.kind 也不冒充用户）；`src/engine/index.js` 在模型摘要卡前置用户原文（预算 600–4200 字符）。`test/unit/card-quality.test.mjs` 扩为 33 条，并补 `handover.test.mjs` 模型摘要卡保留用户原话断言。
  - **测试**：`node test/run-all.mjs` → **TOTAL_ASSERTIONS=2160 BAD=0**（card-quality 33/0、handover 58/0）；父 `687b0eb` 副本跑新 card-quality 为 15 通过/17 失败。
  - **核对**：最新卡之后约 472 条用户消息位于 cut range 之外，按 `surfaceOp: replace(start..end)` 语义仍在 live context，不重复塞进卡；旧 checkpoint 与噪音已从用户消息节/用户事实/摘要输入排除并受预算约束。未逐会话重放该 472 条（依据 replace 语义）。
  - **未做**：未 push、未 npm publish、未打 1.7.7 tag、未同步安装副本/真机重启。
- **2026-12-31 23:18 本地（版本 1.7.7，本地已提交（摘要卡 checkpoint/重复约束修正，位于 a0a50f7 之后），未 push/publish/tag）**：按实测员 tk-65ed8d04 的取证补齐结构性修正：旧 `spine-checkpoint`/`compact-checkpoint` 卡不再进用户消息节或用户事实（改放独立「前一张卡」节并按预算保留关键线索）；已在用户消息节出现的用户约束不再在原文节重复（消除 GitHub 链接/约束两节重复）；其余用户段预算/去重、锚点去重、噪音段收敛沿用 a0a50f7。
  - **测试**：`test/unit/card-quality.test.mjs` 22 条（父 687b0eb 副本 12 条断言失败，新实现 22/0）；`node test/run-all.mjs` → **TOTAL_ASSERTIONS=2148 BAD=0**（small-cuts 79、big-tail 83、handover 57、adversarial 81、projection 117、card-quality 22）。
  - **对照实测**：tk-65ed8d04 指出 1213 卡 user 6/6 保留但把 seq996 旧卡 5577 字当 user；1765/1979 噪音 100%/97.6%；已按结构修正，不按样本硬编码。全量会话卡片数据（tk-9b60ddd9）到后再校准阈值。
- **2026-12-31 23:05 本地（版本 1.7.7，本地已提交（摘要卡优化，位于 687b0eb 之后），未 push/publish/tag）**：解决摘要卡丢用户上下文、影响读取的问题；版本保持 1.7.7。
  - **改动**：`src/engine/plan.js` 新增用户消息优先节（按时间顺序、最近优先、去重、关键行节选；版本号/纠正/约束保留）；`conclusionFacts` 按 根因/改动/失败/未验证/结论/文献 分级排序；`literatureAnchors` 按 arXiv/DOI 规范化去重；回读位置按调用合并（≤6 组）、后台任务≤6、证据≤10；用户/结论/工具/锚点预算独立，卡片顺序改为用户→结论→文件/锚点→原文→证据/后台→回读→工具；`buildModelReference` 提示词新增保留用户真实意图/纠正；`pointerOnlyText` 用户段复用同一逻辑。不改变版本号和运行时压缩/缓存协议。
  - **对比（合成 noisy fixture，旧 687b0eb vs 新实现）**：卡片 39,532→17,639 字符（-55%），前 12k 字符关键用户意图命中 0→6/6，arXiv 重复锚点 2→1，模型参考用户意图命中 0→6/6。
  - **测试**：`test/unit/card-quality.test.mjs` 16 条（父 687b0eb 副本 8/8 断言失败，新实现 16/0）；`node test/run-all.mjs` → **TOTAL_ASSERTIONS=2142 BAD=0**（small-cuts 79、big-tail 83、handover 57、adversarial 81、projection 117、card-quality 16、docs 34）。
  - **未完成发布动作**：未 push、未 npm publish、未打 1.7.7 tag、未 deprecate npm 1.7.6、未同步安装副本/真机重启。
- **2026-12-31 22:50 本地（版本 1.7.7，本地已提交（release: v1.7.7 发布准备），未 push/publish/tag）**：用户确认 1.7.6 npm 发布包只升了版本号没带代码，授权直接升 1.7.7 重发。本轮仅改版本号与文档，不改运行时逻辑。
  - **发布状态**：GitHub main 为 `a20e720`（含全部修复与去重），tag `v1.7.6` 指向正确源码；npm 1.7.6 的 tarball 有 8/53 文件与 `a20e720` 不同（旧 engine/projection/client/文档），需 `npm deprecate`；1.7.7 从 `a20e720` 的完整代码重发。
  - **改动文件**：`package.json`（1.7.6→1.7.7）；`README.md`/`README.en.md`（当前版本、安装命令、版本状态与 1.7.7 说明）；`CHANGELOG.md`/`CHANGELOG.en.md`（顶部 1.7.7 六条读者要点，中文技术细节含 1.7.6 tag 正确但 npm 1.7.6 需弃用）；本页 HANDOFF。
  - **1.7.6/1.7.7 功能与验证**：provider 基线差导致小切全拒的问题由 `policyTotal` 修复；本地确定性摘要（`provider=="local" && model=="spine-extract"`，answered-route 已应答）改走 `compaction/prune` + replace，不再触发宿主重建 system prompt；未应答回退 summary 路径；模型摘要/中刀/大刀不变。真机 prune 后 `reset:true` 为 0、切后命中 95.02% → 98.42%。
  - **测试**：`node test/run-all.mjs` → **TOTAL_ASSERTIONS=2126 BAD=0**（small-cuts 79、big-tail 83、handover 57、adversarial 81、projection 117）。
  - **未完成发布动作**：未 push、未 npm publish、未打 1.7.7 tag、未 deprecate npm 1.7.6、未同步安装副本（待 1.7.7 发布后同步）。
- **2026-12-31 20:50 本地（版本 1.7.6，本地已提交（release: v1.7.6 发布准备），未 push/publish/tag）**：用户已明确授权发布新版，本轮完成发布准备，未执行发布动作。
  - **版本与文档**：`package.json` 1.7.5 → 1.7.6（无 lock 文件）；`CHANGELOG.md` / `CHANGELOG.en.md` 顶部新增 1.7.6 读者要点（技术细节保留在中文版），`README.md` / `README.en.md` 当前版本、安装命令、版本状态同步到 1.7.6，保留语言切换与四枚徽标。
  - **读者要点**：小切回本核算恢复触发；本地小切改用不重建系统提示的压缩协议、重启后仍保住前缀缓存；真机切后命中率 95.02%；模型摘要/中刀/大刀路径不变；面板缓存命中卡片去重。
  - **真机已验证（队友）**：prune 后 `reset:true` 为 0；shadowedTokenCount 独立重算 14855 与 prune/决策 tokens 一致；下一步 usage seq1986 cacheRead 218240/input 11450 命中 95.02%，再下一步 98.42%；先前 866e8a6b 切后 76.12% → 98.42%。
  - **测试**：`node test/run-all.mjs` → **TOTAL_ASSERTIONS=2126 BAD=0**（small-cuts 79、big-tail 83、handover 57、adversarial 81、projection 117、client-panel 723）。
  - **未完成发布动作**：未 `git push`、未 `npm publish`、未打 tag、未发 GitHub Release；安装副本/重启后的同步验证由队友执行。
- **2026-12-31 17:45 本地（版本仍 1.7.5，本地已提交（prune 三残留修复，位于 eda23ee 之后），未推送）**：按真上游原版补齐三项残留：
  - **answeredRoute 门禁**：`commitSelectedSpan` 现在要求 `deterministic && (await answeredRouteState(session)) != null` 才走 prune；host 0.4 的 `answeredRoute` 投影（`compactionAnsweredRoute`，最新 `assistant/message` 的 provider/model）无 handle 或未应答时回退旧 `compaction/start + summary + replace + end`。
  - **prune 逐条估价**：`heuristicShadowedTokenCount(session, seqs, tokenMeter)` 用 `session.deriveEventMessage`（替身退回 event.data）+ `tokenMeter.estimateMessage` 逐条累加；非安全整数/负价/非空消息零价/累加溢出统一抛 `spine: invalid heuristic replacement price`，并在 append 前失败、不落事件。
  - **原子配对**：宿主 0.4 `Session.append(inputs[])` 批提交 `compaction/prune` + `user/message` replace（`sourceEventSeqs` 用 `session.seq` 预算 prune seq）；批校验失败原子不落、无孤儿；无 `seq` 的旧替身退回同步双 append，投影 `__prune__` 在下个非 replace 事件自动清除。
  - **测试**：`small-cuts.test.mjs` 新增 7/8/9 节覆盖估价校验、门禁回退、批失败/重试相邻与投影自愈；`host-stub` 模拟 answeredRoute 投影，`synthetic-session` 支持 batch+`seq`。当前 `run-all` → **TOTAL_ASSERTIONS=2126 BAD=0**（small-cuts 79、big-tail 83、handover 57、adversarial 81、projection 117）；父提交 `eda23ee` 副本跑新 small-cuts 60/9（新断言全失败），修复后 79/0。
  - **残留**：没有移植上游 `appendCutCheckpoint/withPendingNativeCompaction/recordLocalCut` 的 penro live 计数（fork 无 penro 层，投影仍按事件记统计）；旧 host 无 seq 的同步双 append 在 replace 失败时可能留下日志级 prune，但投影会忽略且表面不变可重试；未同步安装副本/未重启真机。
- **2026-12-31 17:15 本地（版本仍 1.7.5，本地已提交（prune 协议移植，位于 f7c46ba 之后），未推送）**：确定性本地摘要（`provider==="local" && model==="spine-extract"`）改用宿主 0.4 的 `compaction/prune` + `user/message` replace 检查点，不再写会触发宿主重建 system 前缀的 `compaction/summary`；模型摘要路径仍保留 `compaction/start` + `summary` + replace + `end`。
  - **适用性（已验证真机）**：`session-866e8a6b` 2026-12-31 16:24:02 小切 `compaction/summary`（seq 650，range 553..620，tok 9704）的 `provider/model` = `local/spine-extract`，命中新分支；同会话 16:24 后一条 opendesign/deepseek 大刀仍走 summary 路径。
  - **改动**：`src/engine/index.js` 增加 deterministic 分支（`compaction/prune` 只带 `shadowedRange/shadowedSeqs/shadowedTokenCount`，replace 的 `sourceEventSeqs` 以 prune seq 开头）；`noteCutFeedback` 把 `compaction/prune` 也算 dirty；`src/engine/projection.js` 用 `pending.__prune__` 消费 prune 价格，保持小刀统计。
  - **回归测试**：`test/unit/small-cuts.test.mjs` 新增第 6 节（确定性本地小切只写 prune、无 summary/start/end、replace 协议、投影统计）；`big-tail.test.mjs` 脚本档大刀改为断言 prune；`handover.test.mjs` 模型摘要路径断言仍写 summary/start/end、无 prune。
  - **测试**：`node test/run-all.mjs` → **TOTAL_ASSERTIONS=2105 BAD=0**（small-cuts 59、big-tail 83、handover 57、adversarial 81）。
  - **残留**：fork 没有上游的 `answeredRoute != null` 门禁，所有 deterministic 本地卡都走 prune；prune 事件无 `compactionId`，投影靠 `__prune__` 哨兵即时消费；未同步安装副本、未重启 DSH、未真机观察。
- **2026-12-31 16:29 本地（版本仍 1.7.5，本地已提交（小切审查收尾，位于 d9774c0 之后），未推送）**：补齐代码边界审查的 4 个非阻塞项，运行时行为不变。
  - **口径边界**：`src/engine/index.js` 的 `policyTotal` 仍用于小切/中刀的 payback/cacheGuard/merge；`minTokens`/`officialAbove`/`drain`/`spanCap` 与大刀目标/压线（`selectNewestChunk` big 分支、`runBigCut` 门槛）继续用 measured 对话量，理由写入注释（host 线按 measured 口径，切后要压回线下）；`big-tail.test.mjs` 9/10 锁住（usage 基线差 200k 走 bestEffort；逐节点估算低于线但 measured 过线仍触发大刀）。
  - **回归测试**：`adversarial.test.mjs` 新增 1d（cacheGuard 按 policyTotal 触发 cache-prefix，基线抬高时不放行小前缀）与 2b（merge 在 150k 基线差下仍出中刀）；清理 1/1b 的失效 `policyTotalTokens` 参数；`small-cuts.test.mjs` 头注释 12k→SMALL_TAIL_KEEP_TOKENS=8000。父提交副本验证：`d9774c0^` 跑新 adversarial 72/9（1b/1c/1d/2b 失败），`d9774c0` 与当前代码均 81/0；big-tail 82/0。
  - **测试**：`node test/run-all.mjs` → **TOTAL_ASSERTIONS=2096 BAD=0**；adversarial 81/0、small-cuts 53/0、policy 38/0、merge-span 34/0、big-tail 82/0（Node 24）。
  - **未做**：未 push、未 publish、未升版本；安装副本需同步本轮提交后再重启验证。
- **2026-12-31 15:15 本地（版本仍 1.7.5，本地已提交（小切回本核算），未推送）**：修复「完全不做小切」。根因是回本核算把 DSH 0.4 `tokenMeter.measure().totalTokens`（带 provider 用量基线）与逐节点 heuristic 的 `prefixTokens`/`spanTokens` 混用，基线的差值被当成要重写的尾巴，`payback` 被放大到 40~135 步，全部小切被拒成 `no-legal-span`。
  - **修复**：`src/engine/index.js` 的 `selectNewestChunk` 统一用 `priced` 逐节点估算总和做策略核算（`policyTotal`），merge 路径与小切 `cutPolicy` 都改用它；删除 `finishTurn` 传入的 `policyTotalTokens: measured.totalTokens`。阈值/drain/spanCap 仍用原来的 `measuredTotal`。
  - **回归测试**：`test/unit/adversarial.test.mjs` 新增 1c（provider 用量高于逐节点估算时小刀不被基线差误杀，3 条断言）；`test/unit/small-cuts.test.mjs` 的肥尾巴用例改为显式 `paybackSteps:0` 只测尾巴预算收窄（最新一轮 15k 时回本 10.5 步 >8 是正当拒绝，旧用例靠少算 system 才通过）。全套 `node test/run-all.mjs` → **TOTAL_ASSERTIONS=2083 BAD=0**（Node 24）。
  - **真实会话实验（只读重建 surface 后调用仓库真实 `selectNewestChunk`）**：7204@06:34 nodesSum 120650 / total 153770，修复前 null payback 41.09 → 修复后小切 span 10197、payback 5.25、rewrite 4856；2ad2@00:06 nodesSum 158220 / total 231995，日志 payback 75.87 → 修复后 span 12862、payback 3.81、rewrite 4155；5f20@00:04 nodesSum 157737 / total 249724，实验 payback 70.12 → 修复后 span 14824、payback 3.33、rewrite 4590。
  - **未做**：未同步安装副本（`C:\Users\dell\.dsh\profiles\desktop\node_modules\dsh-live-compact-x` 仍是旧代码），未推送、未发版；真机新一轮维护尚未观察。
  - **团队**：`team_create` 因本会话审批自动拒绝而失败（用户要求建队实验，未能创建）；以上为单人排查 + 脚本实验。
- **2026-12-25 15:32 本地（版本仍 1.7.5）**：把同一条发布纪律加到本机全局指令 `C:\Users\dell\.dsh\AGENTS.md`（「dsh-live-compact-x 发布纪律（文档）」，2026-12-25），本机后续会话也要遵循；未改代码/版本、未推送。
- **2026-12-25 12:05 本地（版本仍 1.7.5）**：把「徽标与文档双语」精炼进发布纪律——`AGENTS.md` 的交付/收尾要求新增第 7 条；本页「规则 / 边界」同步一条；本轮未改代码/版本、未推送。
- **2026-12-25 11:10 本地（版本仍 1.7.5，不升版本；README/CHANGELOG 双语 + 徽标 + 来源致谢独立小节）**：
  - **README**：标题下加语言切换「简体中文 | English」，并加 npm 版本 / npm 月下载 / GitHub stars / MIT 许可四枚徽标（shields.io，带真实链接）；删掉原来单独一行英文简介。「来源与致谢」从「版本状态」引用块移出，改成独立的 `## 来源与致谢` 正常小节，放在「适合谁」之后、「能省多少」之前。
  - **英文文档**：新增 `README.en.md`（对照中文全篇翻译）与 `CHANGELOG.en.md`（翻译读者可见要点，技术细节子节保留在中文）；两份都进了 `package.json` 的 `files`；`CHANGELOG.md` 顶部加双语链接。
  - **面板随语言按钮**：`client.js` 的 `loadNews(lang)` / `openDoc(which, lang)` 请求桥时带 `lang`，记录 `newsLang`/`docLang`，`refreshDocLang` 让已打开的文档在切语言时按新语言重取；`NewsCard` 用 `titleEn`/`bulletsEn` 渲染英文（缺失回退中文）；19 条内嵌 `CLIENT_NEWS` 都补了英文标题与要点；英文界面文档卡显示 `README.en.md`/`CHANGELOG.en.md`。`bridge.js` 的 `whatsnew`/`doc` 在 `lang:"en"` 时优先读英文文件，缺失回退中文；`docs.js` 与 projection schema 增加 `readmeEn`/`changelogEn`/`readmeEnExists`/`changelogEnExists`。
  - **测试**：`docs.test` 24→34 条，`bridge.test` 106→113 条，`client-panel.test` 703→722 条；全套 `node test/run-all.mjs` → **TOTAL_ASSERTIONS=2080 BAD=0**（Node 24）。
  - **未做**：版本号仍是 1.7.5，**未打 tag、未发 Release、未 publish npm**（用户说先不升版本）；GitHub main 走 API 推送；本机 profile 副本同步后需重启 DSH 才会生效。
  - **验证范围**：只做了单测与 e2e（React 替身）验证，**未在真机界面人工确认语言切换后的英文文档/更新卡**。
- **2026-12-24 18:20 本地 1.7.5（修复 issue #6：DSH 0.4 新会话失败；GitHub 已发布，npm 待发布）**：
  - **issue #6**（jimyyangsz，2026-12-24 10:06Z，macOS 0.4.0-alpha.1，插件 1.7.0，并核对 v1.7.4）：`cordis.patch.yml` 的预设快照仍引用 DSH 0.4 已移除的 `@deepseek-ai/dsh-workflow-ptc` / `@deepseek-ai/dsh-tool-workflow` 及 `delegation` 的 `isolate.workflowEngine`，导致 `preset-standard` 等内置预设挂载报 `agent-preset/invalid: workflow-ptc ... never started`，所有新会话失败。
  - **修复**：从 `preset-standard` / `preset-ptc` / `preset-cordis` 三段删除上述两行（含 preset-ptc 里 disabled 的失效引用）与 `workflowEngine` 隔离；保留 delegation 组、subagent 工具与 compaction 隔离；0.4 新增的 progress-updates / working-directory-context / tool-registry-native 未写入快照（避免 0.3 宿主引用不存在的包）。README/CHANGELOG 同步。
  - **测试**：`test/unit/preset-patch.test.mjs` 新增 4 条断言（无 workflow-ptc/tool-workflow/tool-ralph、无 workflowEngine、delegation 3 处、subagent 各 3 处）；`node test/run-all.mjs` → **2044 条断言，BAD=0**。
  - **GitHub**：发布提交 `a81cccfa9276260a7a57424bfa5bb9552de39949`（base `30ea009`，5 个改动文件：cordis.patch.yml、package.json、CHANGELOG.md、README.md、test/unit/preset-patch.test.mjs）；tag `v1.7.5`；Release `v1.7.5` 已创建并设为 latest：https://github.com/Raysnows/dsh-live-compact-x/releases/tag/v1.7.5 。
  - **安装副本**：已同步 1.7.5（package.json/cordis.patch.yml/CHANGELOG/README + 原有运行时文件），hash 0 差异；**需重启 DSH 才会读取新的 cordis.patch.yml**。
  - **npm**：仍未发布，registry latest=1.7.0（npm CLI 未登录）。
  - **issue #6**：已回复说明修复与待真机确认，**未关闭**。
  - **限制**：本轮只做源码/单测验证，未在 DSH 0.4 真机新建会话验证（需重启宿主）；长期方案（运行时按宿主包存在性过滤或只覆盖 compaction 行）未做。
  - **CI**：v1.7.4 推送那次 run 51557661762 中 Node 22 的 `bridge.test.mjs` 105/1 失败（Node 24 通过）；本机用 Node 22.24.0 跑 `bridge.test.mjs` 为 106/0，GitHub 上重跑该失败 job 也通过；v1.7.5 推送的 run 51563647198 中 Node 22 和 24 均通过 → 判定为偶发，根因未查明。
- **2026-12-24 17:45 本地 1.7.4（折叠赞助条正立 + 本地脚本/文献回查优化；GitHub 已发布，npm 待用户登录后发布）**：
  - **界面**：折叠赞助条改为正立云朵 SVG + 逐字竖排正立「腾讯云」（英文仅云朵），不再整只 logo `rotate(90deg)`；折叠记忆与版本更新自动展开不变。
  - **本地脚本切法**：`src/engine/plan.js` 新增「文献与标识锚点」节（DOI/arXiv/论文链接/《标题》/统计结论，均带首次 seq，预算 ≤2800）；结论抽取放宽到 1400 字、塞不下改跳过，修正「0 失败」误标 `[失败]`；长文献工具输出自适应预算（最高 14000）并抽中后段表格/DOI/结论行；省略工具正文时列出精确 seq 区间；文件清单上限 14 并支持 pdf/tex/bib/csv/xlsx。
  - **回查**：`src/recall/blocks.js` 支持 DOI/arXiv/引号短语/路径/英文词/无空格中文拆词，IDF + 多词覆盖率 + 对数词频平滑计分，多词密集窗口摘要，`spine_search` 支持 startSeq/endSeq；`spine_recall` 新增 `query` 可在超长单条消息内提取逐字命中片段，并修正同 seq 重读死循环的提示；`src/recall/tool.js` schema/描述同步。
  - **更新检查防御**：`src/config/bridge.js` 的 `fetchNpmLatestVersion` 忽略带 `deprecated` 字段的 latest 结果（防误发版本如 4.6.0 弹出更新）。
  - **4.6.0 误发版本**：npm registry 上 `dsh-live-compact-x@4.6.0` 发布于 2026-11-27，已带 deprecate 说明「版本号填错了（本应是 1.4.6），请不要使用；请装 1.4.6 或更新的版本。」；`dist-tags.latest` 仍是 1.7.0，不会选到 4.6.0；发布 1.7.4 后 latest 将指向 1.7.4。
  - **验证**：`node test/run-all.mjs` → **2040 条断言，BAD=0**（新增 `test/unit/literature-recall.test.mjs` 16 条、client-panel 703 条含折叠竖条正立断言、update-check 17 条含 deprecated 防御）；profile 安装副本 51 个文件与源码 SHA256 一致（version 1.7.4）。
  - **GitHub**：main 已包含发布内容提交 `133b5673b5b894c737cea1f5c8bf463e521bd81a`（以 8c741ec 为父，经 GitHub API 一次性同步 12 个改动文件；HANDOFF 后续修正提交在其上），最新提交以 GitHub 为准；本地 git HTTPS 连接被重置，本地 main 与远端不同 sha，但 tracked 102 个文件 blob 一致；tag `v1.7.4` → 133b567；Release `v1.7.4` 已创建并设为 latest：https://github.com/Raysnows/dsh-live-compact-x/releases/tag/v1.7.4 。
  - **npm**：**未发布**。本机 npm CLI 未登录（`npm whoami` → ENEEDAUTH），浏览器也无 npm 登录态；已在对话中询问用户，用户选择「先只保留 GitHub 发布」。后续在已登录 npm 的终端执行 `npm publish`（仓库已是 1.7.4，`package.json` 版本正确）即可；`latest` 目前仍是 1.7.0。
  - **下一步**：用户登录 npm 后发布 1.7.4（`npm publish`，必要时确认 2FA）；发布后核对 registry latest=1.7.4；DSH 重启/刷新加载 1.7.4 的面板与更新检查。
- **2026-12-24 16:05 本地 1.7.1（DSH 0.4 适配 + 统计统一；npm 待发布）**：
  - **DSH 0.4 兼容**：0.4.0-alpha.1 的 `BasicCompactionConfig` 改为白名单，旧 `compactionRetries` 让 spine 与 Stock 构造都抛 unknown key，`UnavailableCompaction` 使 /compact 报「压缩没有装上」。源码已纳入本机补丁：`engineConfig()` 删除 `compactionRetries`；`shell.js` 的 Stock 兜底不再被跳过；`visibleTakeover` 额外写 `~/.dsh/logs/live-compact-fallback.log`；`static inject` 补 `sessionProjections`；面板隐藏失效的旧重试旋钮（旧配置仍可读入）。
  - **统计口径统一**：`countCuts` 以 `state.kinds/savedBy` 全历史累计为底，只把可见的手动/重分类刀从 official 挪出，40 刀之外的历史不再丢；`stats.js` 修 `sidStat.tokens` / `kinds.tokens` 重复累加；`insights.js` 改为每会话单份 record 派生 totals / knives / sessions / workspaces / cumulativeSaved，无投影缓存的 ghost 也进排行（会话数含 ghost），排行文案改为「按切掉的 token 排」、工作区「切掉」。
  - **验证**：`node test/run-all.mjs` → **1980 条断言，BAD=0**；真实数据 all：510 刀 / 49,137,804，`knives` = `sessions` = `workspaces` = totals；Agi 工作区 190 刀 / 11,865,174（三处一致）；安装副本已同步 1.7.1，`readInsights` 结果一致；`live-compact-fallback.log` 旧报错停在 06:59:29Z（14:59 本地），15:39 真机大压缩成功（276,751→164,236）。页面刷新后的文案未做人工截图确认（e2e 断言覆盖）。
  - **发布**：`git push origin main` 成功（`4604da1`，作者千沧印雪）；npm CLI `ENEEDAUTH`，本机未登录 npm，未发布；tag / GitHub Release 待补。
  - **下一步**：在已登录 npm 的环境执行 `npm publish`（1.7.1）；创建 `v1.7.1` tag / GitHub Release；核对 registry、GitHub、安装副本；用户刷新面板确认排行 / 工作区文案与统计数字。
- **2026-12-22 01:30 已发布 1.7.0（用户原话「可以发布了」授权；更新日志已重写为读者视角，不写参考文献）**：
  - **npm**：`dsh-live-compact-x@1.7.0` 已发布一次（PUT 202 → 17:26Z 转正）；registry `latest=1.7.0`，shasum `cbb46a230124999b3d303f46d89a5b7df393f2a2`，integrity `sha512-zrHL4EIU28M8ijod6aFii5P+vjOE5HL6MxIzJvdlzfiTrBuphWIDdCQoa44JUhwN08E2nu4y4p8hJuQ5qHUxNw==`，tarball 51 文件；本地 `tmp/npm-170/dsh-live-compact-x-1.7.0.tgz` sha256 `52342F54CE9EA4AF9440D72C47368C4BAABE6DBE70616B651A0A260793F3C91F`；1.6.0–1.6.3 仍 deprecated。
  - **GitHub**：发布提交 `c8c4cadbc4912aaca3f2b4ccb929dc2c817df94f`（父 `f93e46ee...`，同步 28 改 + 6 增 = 34 个文件到 main）；tag `v1.7.0` 指向该提交；Release `v1.7.0` 已创建（latest，非 pre-release）https://github.com/Raysnows/dsh-live-compact-x/releases/tag/v1.7.0 。
  - **市场**：既有条目 `data/plugins/Raysnows__dsh-live-compact-x.yml` 在 main 上（category session，无 version 字段）；旧 PR #24742 已 merged；本版没有需要单独改的描述/格式，未开新 PR。
  - **四方核对（`tmp/verify-four-way-170.mjs` → FOURWAY_BAD 0）**：源码 1.7.0 = registry tarball 51 文件 sha256 全部一致；`node_modules` 与 `vendor` 两份安装副本各 51 文件 diff 0（version 1.7.0）；GitHub main tree 对本地 100 个 tracked 文件 bad 0；GitHub latest release = v1.7.0、tag 指向 c8c4cadb；市场条目 200。更新日志按读者视角 7 条（每条 ≤77 字），技术细节缩进存放；`docs.test.mjs` 5 条读者守卫 + `client-panel.test.mjs` 676 条，全套 **1969 条断言，BAD = 0**。
  - **当前安装**：`C:\Users\HP\.dsh\profiles\desktop\node_modules\dsh-live-compact-x` 与 `vendor\dsh-live-compact-x` 都是 1.7.0；插件默认 profile 依赖 `file:./vendor/dsh-live-compact-x`，宿主重启/刷新后即可看到 1.7.0 更新卡。本机设置 `C:\Users\HP\.dsh\spine-settings.json` 当前 sha256 `C4E09A973F659560FE7AEBE8A43B121562E62585EBF673D9B5CB70C8A45DBA2C`（非我们修改）。
  - **下一步**：无发布动作待办；用户刷新/重启即可看到更新日志与旋钮折叠。后续迭代遵守：用户明确确认前不发布；更新日志不写参考文献；面板文案只用读者视角。
- **2026-12-22 01:25（历史，发布前准备）**：
  - **版本号 1.7.0（不是 1.6.9）**：本轮含四条以上新功能且改了默认行为（中刀转正且推荐档默认开启、新增中刀优先等四预设、旋钮手风琴、净省按模型价），按既定规则从 1.6.8 升 minor 到 1.7.0；1.6.9 只在本地验证从未发布，已在 CHANGELOG 声明内容并入 1.7.0。`package.json` version=1.7.0；README/config 注释里的 1.6.9 已同步改成 1.7.0。
  - **更新日志重写为读者视角**：CHANGELOG 顶部 `# 1.7.0（2026-12-22 ...）`，7 条零技术术语的要点（中刀转正 / 四个预设 / 旋钮折叠 / 迁移不丢自定义 / 小刀只在划算时切+净省按模型价 / 归因与回查 / 升级提示），每条 ≤77 字；技术细节全部收进缩进的「技术细节（排查与维护用，面板更新卡不显示）」小节（不缩进的顶层要点才进面板）。**遵循 2026-12-18 用户要求：更新日志与面板更新卡不写参考文献。** `client.js` NewsCard 的要点显示上限从 5 调到 8；`docs.test.mjs` 新增 5 条读者守卫，client-panel 676；全套 **1969 条断言，BAD = 0**。
  - **发布清单**：按 `dsh-plugin-publish` 走：先同步两份安装副本→本地 commit→`npm whoami`→`npm pack` 过目清单→`npm publish` 一次（盯浏览器 2FA，PUT 202 后轮询等 latest 转正，不重发）→GitHub 同步（用现有 `tmp/gh-sync-*.mjs` / Release 脚本）→市场 PR/条目版本核对→四方核对。未获用户确认前不得执行；本次用户原话「可以发布了」视为授权。
- **2026-12-22 01:12（历史，手风琴 UI）**：
  - **旋钮面板手风琴（本轮）**：`client.js` 四组旋钮（小刀/中刀/大刀/本地脚本）改为默认全部收起的单开手风琴；组标题是 `<button>`（`data-group-toggle`，`aria-expanded`/`aria-controls` 同步），右侧显示当前关键值（一刀上限+回本步数 / 中刀线+合并窗口 / 大刀线+停切线 / 本地脚本版本），箭头用 11px SVG 折角（12 格 viewBox，展开旋转 90° 并变品牌色，hover 提亮）；内容用 `.sp-group-body` grid-template-rows 0fr→1fr + opacity 过渡（.3s/.25s），收起时 `aria-hidden=true` + `inert`；`SpinePanel` 新增 `knobGroup` 状态和 `toggleKnobGroup`（同屏只展开一组）。`README.md` 同步；`client-panel.test.mjs` 663→675 条（新增手风琴 12 条）。
  - **测试**：全套 **1963 条断言，BAD = 0**。两份安装副本已同步（51 个发布文件 missing 0 / diff 0；新 client.js sha256 `f8c0a464771cd759`（`tmp/verify-sync-169b.mjs` 输出 FILES 51 missing 0 diff 0））；`spine-settings.json` 未改（sha256 `117C74EDBB0AFCF2D54F6B5F1FA8C52A6BE40E1CB005AB1264CB2497631CBCBE`）。
  - **下一步**：用户完整重启后刷新页面，打开压缩页的切点浮层：确认四组默认收起、标题右侧有当前值、点击展开/切换只开一组、箭头旋转；再验证调到某一项（如大刀线）时其他组收起不占屏。未发布/未推送/未打 tag/未动市场。
- **2026-12-22 01:05（历史，上一阶段）**：
  - **中刀转正 + 四个内置预设（新增「中刀优先」）+ 旧预设迁移**：`client.js` 去掉中刀的 experimental/collapsible/enable 逻辑与 `MidSwitch`（风险弹窗/二次确认已删除），`deepCutAbove` 改为普通启用勾（取消写 0，勾上回 120000），组顺序改为 小刀→中刀→大刀→本地脚本。`PRESETS` 四个：**推荐档** 小刀 48k/8k/8k/2 刀/6%/8 步 + 中刀 12 万起（4 窗/2×/5min）+ 大刀 27 万→16.2 万；**小刀优先** minTokens 20k、burstCuts 4、paybackSteps 4、minNetGain 2000、spanBandRatio 0 + 中刀 20 万起（4/2×/5min）+ 大刀 60 万；**中刀优先**（新） 小刀 burstCuts 1、paybackSteps 12 + 中刀 10 万起（6 窗/2×/3min）+ 大刀 40 万；**大刀优先** minTokens 30k、spanBandRatio 4%、paybackSteps 10、burstCuts 1、minNetGain 4000 + 中刀 12 万起到 20 万（2 窗/2×/5min）+ 大刀 20 万→12 万。`src/config/migrate.js` 的 `RECOMMENDED` 与 `CURRENT_BASELINE.deepCutAbove` 改为 120000（旧基线仍是 0）：带 `base` 的档按字段三方合并（未动的 0→120000，改过的保留，含新基线后显式关 0），无 `base` 的旧档只有整份等于旧推荐快照才整套升级，其余保留，`~/.dsh/spine-settings.json` 无 base 不自动改。`src/config/settings.js` DEFAULTS 仍为 0（仅改注释/说明）。
  - **测试**：全套 **1951 条断言，BAD = 0**（client-panel 663：更新普通中刀勾选与 5 个 mini 勾选数，新增中刀优先参数/四预设都开中刀/无实验性标记与 risk 弹窗；migrate 50：旧推荐快照 `deepCutAbove` 0→120000、三方合并保留自定义 officialAbove、新 base 显式关 0 保留）。两份安装副本已同步（51 个发布文件 missing 0 / diff 0，见 `tmp/verify-sync-169b.mjs`）。
  - **本机设置**：`C:\Users\HP\.dsh\spine-settings.json` 由用户于 00:43 自己把 `deepCutAbove` 改为 0，当前 sha256 `117C74EDBB0AFCF2D54F6B5F1FA8C52A6BE40E1CB005AB1264CB2497631CBCBE`，我们未修改；要开中刀需在面板点「推荐档」或「中刀优先」再保存。
  - **运行状态**：需用户**再次完整重启宿主**加载新的服务端/CSS 与面板代码（client 改动刷新页面即可看到 UI；预设与迁移逻辑在 client 中）。未 npm publish / 未 git push / 未打 tag / 未动市场。
  - **下一步**：用户完整重启/刷新后，看面板切点卡：中刀组不再实验性/收起、出现 5 个预设按钮（含「中刀优先」）；点「推荐档」保存后 `deepCutAbove=120000`，点「中刀优先」保存后按 10 万起中刀/40 万大刀生效；旧自定义档迁移后自定义值保留。确认实测通过前不发布。
- **2026-12-22 00:20（历史，上一阶段）**：
  - **累计净省改为按每刀模型价目算**：新增 `src/engine/pricing.js`（未命中输入归 1；来源优先级：模型价目表精确匹配 provider+model → 本机账单回归 R²=1 → 未知模型回退 1/0.1/1/4）。观测到的 DSH 模型如 DeepSeek-V4.1-Flash-eco 是 1/0.02/1/4；GLM-5.3-Flash@siliconflow 1/0.2875/1/3.5；DeepSeek-V4-Flash@siliconflow 1/0.1/1/3；deepseek-v3.2@allgpt 1/0/1/1.5。`saved-estimate.js` 按每刀模型算毛省、切后额外未命中与摘要成本（真实 usage 优先、不叠加估算；历史无 usage 的模型大刀按 (前缀+切段)×缓存读 + 新卡×输出 估算并计 `estimatedSummaryCuts`；零模型小刀/中刀为 0）；历史刀缺模型从会话日志 request/header 回退；返回 `grossTokens/models/estimatedSummaryCuts/usageSummaryCuts`。每刀写入 provider/model 与摘要模型（index/stats/projection）；面板悬停动态显示实际倍数、来源、真实/估算刀数（单模型/多模型/未知回退，中英文）。
  - **真实会话复算（2026-12-22 00:10，只读；13 刀=11 大刀+2 中刀，1054 步，raw 816.48M）**：DeepSeek-V4.1-Flash-eco 净省 15.73M 等价 token（≈¥15.7）；DeepSeek-V4-Flash 80.92M（≈¥242.7）；GLM-5.3-Flash 233.45M（≈¥186.8）；deepseek-v3.2 −0.32M（≈−¥0.13，缓存读价 0 所以切了反亏）；未知模型回退 80.83M 等价 token。旧固定 2%/4× 对 DS-V4.1 结果相同，但对 V4-Flash 低估约 5.1 倍、对 GLM 低估约 14.8 倍、对 v3.2 把亏损误显示为约 +¥6.3。
  - **大刀成本计入**：真实 usage 归一写 `compaction/summary` 事件 + `official-summary usable`/`cut committed` 决策日志 + 每刀 provider/model/summaryProvider/summaryModel 已保留；`summaryCostInfo` 有真实 usage 时按该模型四项价格只算一次，不叠加估算；历史无 usage 的模型大刀按 `(prefix+span)×h + card×o` 估算并计数，不伪装实测。当前会话最新 1 刀已有真实 summaryUsage（input 5084, cacheRead 452480, output 6866, cacheWrite 0），extraMiss 58257。
  - **回查修复（`src/recall/log-reader.js`、`blocks.js`）**：`recallEventBody` 恢复 tool-call 参数/推理/图片占位，正文仍逐字；`seqRangeOf` 按块内实际 seq 包络检索/过滤，中刀两刀早于声明起点的 18 条事件可搜可召回；`recallBlock` 去重 seq、部分缺失不整块失败并列出缺失、截断返回下一段起始 seq 与收窄提示；进程内正文缓存 4000 条，热搜索约 45–68ms（旧 1.86–1.89s），冷首搜约 2.9s。真实回查：会话 e7e5f145 12 块 1920/1920 条恢复非空（旧版 896 条 assistant/tool-call 为空）、4/4 被修剪工具结果从 raw 备份恢复、12/12 定向召回命中；旧会话 d608cb07 692/692 可恢复、328/328 工具调用可读、随机原词 30/30 命中；merge 块 49502721 seq 5285 恢复成功（2.6ms、2460 字符）。注意召回文本会作为工具结果进当前对话消耗 token，默认 24k 字符≈6–7k token、上限 120k≈34k token；整块 0.45M–1.1M 字符需 19–46 次默认调用，别整块灌回，按需取相关 seq。
  - **测试**：新增 pricing.test 8 条；saved-estimate 28 条；recall **53 条**（含小刀实际 seq 包络回归 5 条）；client-panel 665 条（含 17e 动态悬停 7 条）；projection 109 条。全套 **1949 条断言，BAD=0**；两份安装副本 51 个发布文件已同步并核对 sha256（missing 0 / diff 0；运行文件哈希：pricing.js 037f67779228a6d2、saved-estimate.js 715263010ab44f8f、index.js 73f22555c5d5480b、recall/blocks.js 5bf7c4674a902991、recall/log-reader.js d83f23d923c9e90a、client.js fb08e0ff8e848dce）。`spine-settings.json` sha256 仍 `28BFED1C1032033DE8D546FAA5B5201255545E94C34E30CA2200281D27A39173`。
  - **小刀回查核对（2026-12-22 00:38）**：影子目录所有 `spine-blocks.jsonl` 盘点 = 2 个会话 14 块（12 大刀 + 2 中刀 + 0 小刀），真实小刀块尚不存在；决策日志里历史 82 次小刀（11 个会话，最早 11-21、最晚 12-18 14:01Z）全在 1.6.0 块索引上线之前，没有块索引，所以 `spine_search` 搜不到这些历史小刀内容（历史覆盖缺口，不是 seq 包络 bug）。小刀块代码路径不跨 checkpoint、记录整段实际 seqs，且 `seqRangeOf` 修复对全部刀法通用；已补单元回归（小刀块声明 700–710、实际含 695）覆盖搜索/召回/缩窄/缺失。
  - **运行状态**：宿主当前加载的是 15:43Z 重启的旧提交 `795b46c`，本轮面板悬停动态文案、按模型价目净省、回查修复都需**再次完整重启宿主**才生效；未发布/未推送/未打 tag/未动市场。
  - **下一步（用户完整重启后）**：刷新页面看悬停是否显示当前模型倍数/来源；“累计净省”数值；用小刀/中刀/大刀继续观察；测 `spine_search` 查旧工具调用参数/推理与中刀早先 seq，`spine_recall` 按 seq 收窄与截断提示。用户确认实测通过前不发布。
- **2026-12-21 23:42（历史，本地 1.6.9 前一阶段）**：
  - **已撤回上一轮错误改动**：不再“小刀回归上游/删回本门槛”，不再停用中刀。用户指出不能把项目长期设计一句话推翻，要用真实预算说话——已用本机会话 `e7e5f145` 真实日志复算：
    - 中刀在旧进程真实触发 2 次：`293,153→186,463`（省 106,690）、`288,238→205,162`（省 83,076），零模型本地卡，是有效刀法，保留。
    - 小刀被拒根因：① 回本核算少算 system（本机 28,509）：改用含 system 的 `policyTotalTokens=measured.totalTokens` 传给 `cutPolicy`/`mergeSpanCandidates`/`cacheGuard`，重写面 = 真实尾巴 + 新卡；② 12k 尾巴预算下典型小刀重写 11.4k / 净收益 10.6k，按 0.1× 命中价回本 10.7 步 > 8，确实赔本。修复不是拆门槛：小刀单独用 `SMALL_TAIL_KEEP_TOKENS=8000`（大刀 12k）；9–44 轮合成基准回本约 5.5 步 ≤ 8 放行且净收益 10.6k ≥ 8k。真实日志 14:09/14:40/15:18 被拒小刀修正后重写 62,251/75,374/87,115，回本 50.6/52.6/69.4 步（实测 0.02× 约 253/263/347 步），拒得对。当前会话快照只读回放（120 节点/约 175.8k 估算）：候选段 9,450、卡 673、尾巴+卡 1,647、净收益 8,777、回本 1.88 步 ≤ 8 → 重启后下一回合收尾应能出小刀。
  - 本轮保留并完成：**归因修复**——`official-handover/ran` 在 stats/projection/bridge 诊断全部算「官方兜底」并单列，不再冒充大刀；只有本插件 `spine-checkpoint` + `knife=big` 算大刀，带 `sourceCommandId` 的官方卡算手动；④ **累计净省（估）**——面板原「累计少带」改名「累计净省（估）」，`estimateCumulativeSaved` 返回扣项后的 net（毛省×2% − 额外未命中×98% − 摘要真实 usage 成本），保留 rawTokens/summaryTokens/missTokens 明细；模型档大刀的宿主 usage 归一写入 `compaction/summary` 事件和 `official-summary usable` / `cut committed` 决策日志；`cut-feedback` 不再被 `request/header reason=series` 误标脏跳过，只有切后新的 `compaction/*` 才跳过，并把 extraMiss 贴到对应刀；⑤ `fmtTokens` ≥1B 用 B；⑥ README / docs/MATH.md 第八节 / CHANGELOG 1.6.9 同步。
  - 测试：全套 **1909 条断言，BAD = 0**（含 handover 摘要 usage + 反馈集成、saved-estimate 净省扣项、小刀 8k 尾巴回本 ≤8、12k 尾巴被准确拦、中刀先小刀再中刀、官方兜底归因新语义）。两份安装副本（node_modules / vendor）49 个文件与源码 sha256 全部一致（index.js `5e45ec4d797b9f08`、policy.js `9d6f77205172bada`、CHANGELOG `95a299275d59e3d9`、README `3004f4245fbf4657`；其余同前）。本机 `spine-settings.json` sha256 `28BFED1C1032033DE8D546FAA5B5201255545E94C34E30CA2200281D27A39173` 未改。
  - 未做（按规则）：**未 npm publish / 未 git push / 未打 tag / 未动市场**。本地改动已 commit（提交信息见 git log），npm latest 仍是 1.6.8。
  - **净省数字（本机 12 刀 = 10 大刀 + 2 中刀，960 步，23:30 复算）**：毛少带 641.8M × 2% = 12.84M 等价未命中输入 token；扣切后额外未命中 0.66M + 摘要约 0.38M → 净省约 **12.3M 等价 token**（按当前模型未命中输入 ¥1/M，约 ¥12.3；同会话实际正常用量花费 ¥10.3，另有摘要调用；是相对不压缩的反事实估算，不是账单）。历史大刀多数缺真实摘要 usage，按保守公式估；重启后新刀带真实 usage。单位「等价未命中输入 token」不是钱；`summaryUsage` 的 1 / 0.02 / 1 / 4 是**相对未命中输入价的价格倍数**，不是 token 数。
  - **下一步（用户实测）**：请用户**完整重启宿主**加载新的服务端 1.6.9（client.js 刷新页面即可；当前运行的旧进程仍是 23:18 前代码，所以之前只看到中刀两刀、小刀 0）。重启后在压缩会话正常跑几轮，看：面板小刀是否出现（不再是 0；中刀应继续可用）、诊断「官方兜底」是否单列且大刀只剩真正 `knife=big`、累计净省（约 12.3M 等价 token）与决策日志（小刀 committed 回本 ≤8；带 `summaryUsage` 的大刀；`cut-feedback` 不再 `series-changed`）。用户明确确认实测通过后才讨论发布（1.6.0–1.6.3 仍 deprecated）。
- **2026-12-21 22:40 口径核查（本地 1.6.9，未发布）**：原「累计节约」公式确认有问题——`Σ Δ_i × n_i` 只算反事实的原始输入 token 少带量，**没有扣任何真实消耗**（缓存命中/未命中差价、每刀摘要调用、切后前缀缓存重算），不能叫节约/省钱。本机 8 刀截图快照 372.71M 已按日志逐刀复算（8 刀、741 个后续请求，精确复现 372.71M；核对时 9 刀/771 请求约 410M）；该时刻实际主请求用量为未命中输入 1.754M、缓存读 175.492M、输出 0.754M，按 `.dshw-usage.json` 17 个完整回合回归（R²=1）得到真实单价：未命中输入 ¥1/M、缓存命中 ¥0.02/M、输出 ¥4/M（与 DeepSeek 官方价目同比例：命中 2%、输出 4×）。372.71M 按命中价折算毛省 ¥7.45；扣切后首请求额外未命中约 ¥0.30、摘要调用估算 ¥0.29–2.26，净省约 **¥4.9–6.9**（实际账单 ¥8.28）。结论：净省仍为正、不是亏损（前提是前缀缓存命中、价格不变、摘要只为压缩发生），但「372.71M」按未命中价换算净省仅约 4.9–6.9M 等价 token，原始数字夸大约 **50–75 倍**。修复（本地）：面板指标改名「**累计少带**」/英文 Tokens not sent，提示「估算 · 非账单省钱」，悬停写明未扣缓存差价、摘要调用、切后重算，不等于少花的钱；`docs/MATH.md` 第八节给出扣项后的净省公式、价格来源、前提与实测；README/CHANGELOG 同步。改的文件：`client.js`（仅 locale 文本）、`src/engine/saved-estimate.js`（仅注释，计算逻辑不变）、`docs/MATH.md`、`README.md`、`CHANGELOG.md`、`test/e2e/client-panel.test.mjs`（新增 2 条口径断言）；全套 **1880 条断言，BAD = 0**（面板 656）；两份安装副本已按文件 sha256 核对同步（client.js `0bfd28af4a668cdb`、saved-estimate.js `371ca260af5f1fed`、MATH `3720e799def2e34d`、README `130a7fde087d3e4a`、CHANGELOG `f014dac67364c57a`）。**刷新页面/重启后可看到新标签；未 npm publish / 未 git push / 未打 tag / 未动市场 / 未改 `spine-settings.json`。**
- **待用户实测（本地 1.6.9，未发布）**：22:10:50 宿主已完整重启并加载 1.6.9（`preset-gate.jsonl` 有 install 记录）；但 22:09 及以前的失败决策（小刀 `policy=payback`、无中刀）全部来自重启前的旧 1.6.8 进程，新进程目前只有 `engine-entry`、还没有 turn-end 维护决策。下一轮先等压缩会话正常结束一轮后的新决策日志：看 `cut-skip`/`merge-skip` 是否出现、小刀/中刀是否记 committed，再按数据改。若新日志仍是小刀被 `payback` 拒：已定位的结构性原因是重算面按 `totalTokens(会话)-prefix(含 system)` 少算一个 system 开销，且小刀保留旧轮次可能把尾巴留到 60k；备选修复是准确计算 rewrite + 小刀保留边界不超过最近真实用户消息（当前轮从最近 user 起完整保留）+ 追加一个软上限放到 32k 的宽小刀候选。中刀若仍无 `merge-skip`，检查 `deepEligible`/`mergeWindowOpen`/旧卡识别与实际加载的代码版本。前三项已完成：单排 KPI、累计切掉恢复、累计节约新指标（详见下）；新增 `saved-estimate.test.mjs` 11 条；全套 **1878 条断言，BAD = 0**（上一轮 22:10 最终跑）。未 npm publish / 未 git push / 未打 tag / 未动市场 / 未改 `spine-settings.json`。
- **小刀修复根因**：① 推荐档 6% 刀长带在 48k–133k 夹成 8k，选段要求「≤8k 且 ≥8k」凑不齐 → no-legal-span；改为软目标（不足下限可略超，硬上限 32k）。② `expandBack` 跨更早用户轮被 `untrustedNotice` 挡死 → 删除该 break（仍保留最新用户消息与摘要卡作为边界）。③ 起点落在裸 tool/result 导致 unbalanced → 自动向前包进 tool-call 配对。④ 小刀保留的最近几轮无预算，尾巴 67k 重算面使 payback 55>8 永远被拒 → 小刀也用 BIG_TAIL_KEEP_TOKENS=12000 预算。⑤ 过期 pending 大刀在对话量已低于 officialAbove 时仍补小口子并记 big → `runBigCut` 增 below-line 跳过，`compactIfNeeded`/`tryRunHandover` 清 pending。
- **几十 k 大刀守卫（同属本地 1.6.9）**：对话刚过 270k 线、目标不可达时，大刀 `bestEffort` 兜底可能只切 49k–84k 的小口子并用当前模型写摘要。现要求大刀段长 ≥ 大刀线 35%（推荐档即 94.5k），不足则跳过并记 `below-big-size`，清 pending + 设置 `lastOfficialAt` 进入冷却，交给零模型小刀；新增第 5 节回归（49,745 < 94,500 被拒，表面不动、无 big committed、pending 清掉、进冷却）。全套 **1791 条断言，BAD = 0**。
- **最早记录 / 累计节约 / 布局（同属本地 1.6.9）**：「最早记录」一直显示 — 的根因是汇总返回 `totals.since`，面板只读顶层 `since`；现读 `agg.since || agg.totals.since || 最早会话创建时间`。KPI 已恢复单排（累计切掉、累计节约、切刀数、我方卡片、官方卡片、最大一刀、平均每刀、最近一刀；汇总为累计切掉、累计节约、切刀数、会话数、缓存命中、最多刀法、最早记录）。「累计切掉」原口径：替换掉的段 token 相加，不乘后续轮次。「累计节约（约）」：`Σ (切前−切后) × 该刀之后经过的模型请求步数`，步数读会话日志并增量缓存；缺少实测 saved 用段落 token 兜底，无日志的会话不参与；仅 token 量估算，不是钱。`docs/MATH.md` 第八节已重写。真实数据校验：当前会话 8 刀 → 累计节约约 339.3M（累计切掉 1.126M）；全部会话合计约 12.38B。
- **中刀修复（同属本地 1.6.9）**：用户配置 `deepCutAbove=120000` 已开，但 `mergeEligible` 要求 `!drain`；推荐档 minTokens=keepRoundTokens=48k，维护一开跑 `drain` 必为 true → 中刀永远无资格，且第 0 刀返回 null 时仅 `!drain` 才继续试中刀。修复：`mergeEligible` 只看起始对话量是否 ≥ 中刀线（不再被 drain 否决）；`finishTurn` 第 0 刀空手也继续让 pass1 试中刀。对抗测试 `test/unit/adversarial.test.mjs` 68 条：中刀在 121,658 对话量、2 张旧卡时真的触发并合并（147,658→39,682 total，knife=merge，hostCalls=0）；关闭/冷却/无卡均不触发不抛错；小刀 49k–243k 全触发、零模型；大刀 304k 正常用模型 1 次记 big、段 149,267 ≥ 94.5k；刚过线 313k 只能切 49,745 时拒绝、零模型、无 big、pending 清；过时 pending 掉回线下不补刀。全套 **1859 条断言，BAD = 0**。真实会话快照只读回放：156,498 对话量时选到小刀 9,945 token（card 599），旧版同会话为 no-legal-span。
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

## 目标模式 / 计划模式 / 自循环未启动的排查（2026-12-21 22:40）
- 结论：**没触发，不是被拦截也不是加载失败**。
- 本轮用户写的「目标：围绕压缩插件…」只是普通聊天消息（会话日志 seq 8025 `user/message`，`source.kind=user`，带 `rpcId`），不是 `/goal` 指令；全会话 `command/run` 事件 **0 条**，没有 `/goal` 或 `/plan` 命令。
- `goal` 投影 `{current:null,seenGoalIds:[],failure:null}`、`plan` 投影 `{active:false,wanted:null,running:null,entered:false}`、`goalToolTurn` `{directHuman:true,goalRounds:[]}`；会话日志没有任何 `goal/change`、`plan/mode` 事件，也没调用过 `create_goal` / `exit_plan_mode`。
- 宿主能力是加载好的：当前 preset（ptc）系统提示暴露 `create_goal/update_goal/get_goal` 工具说明（会话日志 seq 8 `system/message` 含 `create_goal may infer goal intent...`），且 `goalToolTurn` 投影行存在（只有 `dsh-tool-goal` 加载才会注册它）；`tools.get_goal({})` 本轮直接返回 `{goal:null}`（能调用，未被拦）。
- 自循环（`dsh-goal-round-driver`）不是定时自动开：它只在目标存在且 `phase==="active" && activation==="armed"` 且 agent `idle`、没有别的排队消息时，用 `agent.followup()` 追加下一轮 `<goal_round>`；前提是先由人用 `/goal <目标>` 或模型调用 `create_goal`（需 `requireDirectHuman`）创建目标。没有 `goal/change` 事件，驱动无事可做。
- 计划模式同理：宿主 `dsh-plan-mode` 只认 `/plan`（或 `/plan off`）命令/UI 选择进入；没有 `command/run`、没有 `plan/mode`，`wanted:null`，所以没进入；`exit_plan_mode` 是进入后模型才有的退出工具，模型不能凭空“进入计划模式”。
- 修复方向（若要自循环）：① 在直接人类回合调用 `create_goal({objective, max_goal_rounds})`（或在输入框发 `/goal ...`）；② 若要恢复已存在但被 disarm 的目标，让人类发 `/goal resume` 或用 `update_goal action=resume`；③ 计划模式用 `/plan`；④ 注意「等用户回报数据再下一轮」与无人值守自循环相冲突——目标自循环会在 agent idle 后自动续跑，不会停下等用户。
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
- 发布纪律·文档：README.md / README.en.md、CHANGELOG.md / CHANGELOG.en.md 四份同步（新版本中英文都写读者要点）；README 顶部保留语言切换与四枚徽标（npm 版本、npm 月下载、GitHub stars、MIT）；面板的文档与更新日志随语言按钮切换，英文缺失回退中文。
- 修 bug 先找根因；非平凡逻辑留一条可运行断言；改完跑全套 `test/run-all.mjs`。
- 同步两份安装副本并核对 sha，记得宿主进程需重启才会换引擎代码（页面刷新不够）。
- 修会话日志：先备份到工作区、保留/识别 zstd 帧边界、第一帧保持会话头单独一行、校验逐帧解压 + turn 校验；不要直接裸写活跃文件（宁可等宿主空闲或走受影响会话的受控重写）。
- 当前脏日志/备份：`.test-tmp` 是 gitignore 的测试临时区（可清理），真正的修复报告在 `work\session-recovery-20261220`。

## 下一步
1. **1.7.7 发布准备已完成（2026-12-31）**：本地提交、版本号与四份文档同步，未 push/publish/tag；下一步经用户确认后推送 main、发布 npm 1.7.7、打 tag 与 GitHub Release，并 `npm deprecate dsh-live-compact-x@1.7.6`。
2. **npm latest 仍为 1.7.5**（1.7.6 是坏包，不要误报为可用版本）；1.7.7 发布前再次核对 `package.json` 1.7.7 与 `run-all` 2126/0。
3. **用户实测**：1.7.7 发布并同步安装副本、重启 DSH 后，确认本地小切写 `compaction/prune`、切后缓存命中与面板文档语言切换；真机人工确认尚未做。
4. 若以后要继续做到「每次打开 DSH 检索一次更新、有更新才出现更新图标」等界面需求，先读本轮之前的方案记录；本轮未改动更新检查。
5. issue #6 已回复但未关闭，等报告者真机确认；CI 偶发（v1.7.4 的 Node 22 bridge.test 105/1）未再复现。
