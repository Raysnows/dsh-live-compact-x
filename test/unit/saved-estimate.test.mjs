/** 累计净省估算：按刀模型价目取价；缺失模型时从日志 request/header 回退；摘要 usage 分项计费。 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { makeTemp } from "../fixtures/temp.mjs";
import { estimateCumulativeSaved, cutsWithDecisionSaved, resetSavedEstimateCache } from "../../src/engine/saved-estimate.js";
import { spineProjectionDefinition } from "../../src/engine/projection.js";
import { resetStatsCache } from "../../src/engine/stats.js";
import { readInsights, resetInsightsCache } from "../../src/config/insights.js";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };
const frame = (events) => zstdCompressSync(Buffer.from(events.map((e) => JSON.stringify(e)).join("\n") + "\n"));
const work = makeTemp("spine-saved-est-");
const sessionsRoot = join(work, "sessions");
const sessionDir = join(sessionsRoot, "--D-work--", "session-est-1");
mkdirSync(sessionDir, { recursive: true });
const logFile = join(sessionDir, "session.v4.jsonl.zstd");
const steps = (times) => times.map((time, i) => ({ type: "step/start", seq: i + 2, time }));
writeFileSync(logFile, frame([{ type: "session/header", id: "session-est-1", cwd: "D:\\work" }, ...steps([1000, 2000, 3000, 4000, 5000])]));
process.env.SPINE_SESSIONS_DIR = sessionsRoot;
resetSavedEstimateCache(); resetStatsCache(); resetInsightsCache();
const DS = { provider: "opendesign", model: "deepseek-v4.1-flash-eco-1214" };
const GLM = { provider: "SiliconFlow", model: "zai-org/GLM-5.3-Flash" };

console.log("1. 每刀 saved × 该刀之后经过的请求步数（按刀模型取缓存读倍数）");
const cuts1 = [
  { ...DS, time: 1500, saved: 100 },
  { ...DS, time: 2500, saved: 50 },
];
const est1 = estimateCumulativeSaved({ sid: "session-est-1", cuts: cuts1 });
ok(est1 && est1.steps === 5 && est1.cuts === 2, "读到 5 个模型请求步");
ok(est1 && est1.rawTokens === 550, "两刀分别剩 4 步与 3 步：毛省 100×4 + 50×3 = 550", JSON.stringify(est1));
ok(est1 && est1.tokens === 11, "deepseek 缓存读 0.02×：round(550×0.02) = 11", JSON.stringify(est1));
const cutsSame = cutsWithDecisionSaved(
  [{ start: 10, end: 20, time: 1500, tokens: 60 }, { start: 0, end: 0, time: 9000000, tokens: 30 }],
  [{ start: 10, end: 20, ts: 1500, saved: 45, provider: "opendesign", model: "deepseek-v4.1-flash-eco-1214" }],
);
ok(cutsSame[0].saved === 45 && cutsSame[1].saved === 30, "真实 saved 按起止 seq 配对，找不到时退回 shadowed tokens");
ok(cutsSame[0].provider === "opendesign" && cutsSame[0].model === "deepseek-v4.1-flash-eco-1214", "决策里的模型随刀带出");

console.log("2. 日志追加新帧后只增量重扫");
appendFileSync(logFile, frame(steps([6000])));
const est2 = estimateCumulativeSaved({ sid: "session-est-1", cuts: cuts1 });
ok(est2 && est2.steps === 6 && est2.rawTokens === 700, "新一步让两刀各多算 100+50：毛省 550 → 700", JSON.stringify(est2));
ok(est2 && est2.tokens === 14, "净省随毛省重算：round(700×0.02) = 14", JSON.stringify(est2));
ok(estimateCumulativeSaved({ sid: "missing-session", cuts: cuts1 }) === null, "没有会话日志时返回 null，不编造");

console.log("3. 投影视图：带按模型 pricing 信息，且整数值读自日志");
const def = spineProjectionDefinition({
  zod: null,
  shadowDir: () => join(work, "shadow"),
  globalStatsReader: () => ({ generatedAt: 1, since: 1, sessions: 0, knives: {}, firstBySid: {} }),
  settingsReader: () => ({ officialAbove: 0 }),
  defaults: {},
  docs: {},
});
let state = def.init({ id: "session-est-1", sessionId: "session-est-1" });
state = def.apply(state, { type: "step/start", seq: 7, time: 6000 });
ok(state.steps === 1, "step/start 让投影 state 变化，视图缓存会失效");
state = def.apply(state, { type: "compaction/summary", time: 2500, data: { compactionId: "c1", shadowedRange: { start: 1, end: 2 }, shadowedTokenCount: 100, provider: "opendesign", model: "deepseek-v4.1-flash-eco-1214" } });
state = def.apply(state, { type: "user/message", seq: 8, time: 2500, data: { source: { kind: "spine-checkpoint", compactionId: "c1", knife: "small" }, content: [{ type: "text", text: "Spine extract. small summary" }] } });
const view = def.wire.view(state);
ok(view.cuts.length === 1 && view.cuts[0].kind === "small", "投影识别出一张小刀");
ok(view.cumulativeSaved === 8, "这张小刀之后还有 4 步：round(100×4×0.02) = 8", String(view.cumulativeSaved));
ok(view.pricing && view.pricing.models && view.pricing.models[0].model === "deepseek-v4.1-flash-eco-1214" && view.pricing.models[0].cacheRead === 0.02, "视图带出当前会话模型价目：" + JSON.stringify(view.pricing));

console.log("4. 会话汇总：决策日志 saved/模型配投影刀，各会话分别估算后累加");
const cacheDir = join(work, "projcache");
const decisionsDir = join(work, "decisions");
mkdirSync(cacheDir, { recursive: true }); mkdirSync(decisionsDir, { recursive: true });
const cutView = view.cuts[0];
writeFileSync(join(cacheDir, "session-est-1.json"), JSON.stringify({
  version: 7,
  record: {
    identity: { formatVersion: 4, createdAt: 1000, cwd: "D:\\work" },
    rows: {
      title: { ver: 1, seq: 1, val: "est" },
      tokenUsage: { ver: 2, seq: 1, val: { totals: { uncachedInputTokens: 10, outputTokens: 2, cacheReadTokens: 90, cacheWriteTokens: 0 }, last: null } },
      sessionStats: { ver: 1, seq: 1, val: { turns: 2, steps: 6 } },
      contextActivity: { ver: 7, seq: 1, val: { days: {} } },
      "spine.cuts": { ver: 1, seq: 1, val: { sid: "session-est-1", saved: 100, kinds: { small: 1 }, savedBy: { small: 100 }, cuts: [cutView] } },
    },
  },
}));
writeFileSync(join(decisionsDir, "spine-decisions.jsonl"), JSON.stringify({
  v: 1, ts: new Date(2500).toISOString(), sid: "session-est-1", phase: "cut", result: "committed",
  big: false, saved: 45, tokens: 100, startSeq: 1, endSeq: 2, ...DS,
}) + "\n");
resetStatsCache(); resetInsightsCache();
const ins = readInsights({ sid: "session-est-1", scope: "all", cacheDir, decisionsDir, sessionsDir: sessionsRoot, now: 9999 });
ok(ins.totals.cuts === 1 && ins.totals.saved === 100, "原来的累计切掉不变（投影 shadowed tokens）");
ok(ins.totals.cumulativeSaved === 4, "累计净省用真实 saved 45 × 4 步 × 2% = 3.6 → 4", String(ins.totals.cumulativeSaved));
const ws = readInsights({ sid: "session-est-1", scope: "workspace", cacheDir, decisionsDir, sessionsDir: sessionsRoot, now: 9999 });
ok(ws.scope === "workspace" && ws.totals.cumulativeSaved === 4, "工作区视图同样有累计净省");

console.log("5. 真实摘要 usage 与切后额外未命中要从净省里扣除（按刀模型价目分项）");
{
  const cutsCost = [
    { ...DS, time: 1500, saved: 100000, summaryUsage: { inputTokens: 1000, outputTokens: 100, cacheReadTokens: 5000 }, extraMiss: 2000 },
  ];
  const est = estimateCumulativeSaved({ sid: "session-est-1", cuts: cutsCost });
  ok(est && est.rawTokens === 500000, "毛省 100000 × 5 步（2000..6000）= 500000");
  ok(est && est.summaryTokens === 1500, "摘要成本 = 未命中输入 1000 + 缓存读 5000×0.02 + 输出 100×4 = 1500", JSON.stringify(est));
  ok(est && est.missTokens === 1960, "切后额外未命中 = 2000×0.98 = 1960");
  ok(est && est.tokens === 6540, "净省 = 500000×0.02 − 1960 − 1500 = 6540", JSON.stringify(est));
  ok(est && est.usageSummaryCuts === 1 && est.estimatedSummaryCuts === 0, "真实 usage 刀数 = 1");
  const matched = cutsWithDecisionSaved(
    [{ start: 1, end: 2, time: 1500, tokens: 100 }],
    [{ start: 1, end: 2, ts: 1500, saved: 90, tokens: 100, prefixTokens: 500, spanTokens: 100, cardTokens: 10, rewriteTokens: 20, summaryUsage: { inputTokens: 5, outputTokens: 1 }, extraMiss: 40, provider: "opendesign", model: "deepseek-v4.1-flash-eco-1214", summaryProvider: "opendesign", summaryModel: "deepseek-v4.1-flash-eco-1214" }],
  );
  ok(matched[0].saved === 90 && matched[0].summaryUsage?.inputTokens === 5 && matched[0].extraMiss === 40 && matched[0].cardTokens === 10,
    "决策日志里的摘要 usage / 额外未命中 / 卡片指标随刀带出：" + JSON.stringify(matched[0]));
  ok(matched[0].model === "deepseek-v4.1-flash-eco-1214" && matched[0].summaryModel === "deepseek-v4.1-flash-eco-1214", "模型与摘要模型随刀带出");
}

console.log("6. 不同模型价目 + 未知模型回退 + 没有 usage 时按模型估摘要成本");
{
  // GLM-5.3-Flash / SiliconFlow：缓存读 0.23/0.8=0.2875、输出 2.8/0.8=3.5；没有使用量时摘要按 (前缀+切段)×0.2875 + 新卡×3.5 估。
  const glmCut = { ...GLM, time: 1500, saved: 100000, prefixTokens: 1000, spanTokens: 500, cardTokens: 100 };
  const glmEst = estimateCumulativeSaved({ sid: "session-est-1", cuts: [glmCut] });
  ok(glmEst && glmEst.grossTokens === 143750 && glmEst.summaryTokens === 781 && glmEst.tokens === 142969,
    "GLM：500000×0.2875 − (1500×0.2875 + 100×3.5) = 142968.75 → 142969：" + JSON.stringify(glmEst));
  ok(glmEst && glmEst.estimatedSummaryCuts === 1 && glmEst.models[0].cacheRead === 0.2875 && glmEst.models[0].output === 3.5 && glmEst.models[0].sourceKey === "priceList",
    "GLM 明细标出估算 1 刀与价目来源");
  // 有真实 usage 时只按 usage 四项计价，不再叠加 prefix/span/card 估算（不重复）。
  const glmUsageCut = { ...glmCut, summaryUsage: { inputTokens: 1000, cacheReadTokens: 5000, cacheWriteTokens: 200, outputTokens: 100 } };
  const glmUsage = estimateCumulativeSaved({ sid: "session-est-1", cuts: [glmUsageCut] });
  ok(glmUsage && glmUsage.summaryTokens === 2988 && glmUsage.estimatedSummaryCuts === 0 && glmUsage.usageSummaryCuts === 1,
    "GLM 真实 usage = 1000 + 5000×0.2875 + 200 + 100×3.5 = 2987.5 → 2988，不重复叠加估算：" + JSON.stringify(glmUsage));
  // deepseek-v3.2 / allgpt：缓存读 0、输出 1.5×：省下的缓存读为 0，反而要付重写与摘要成本，净省为负。
  const v32Cut = { provider: "allgpt", model: "deepseek-v3.2", time: 1500, saved: 100000, extraMiss: 2000, prefixTokens: 1000, spanTokens: 500, cardTokens: 100 };
  const v32Est = estimateCumulativeSaved({ sid: "session-est-1", cuts: [v32Cut] });
  ok(v32Est && v32Est.grossTokens === 0 && v32Est.missTokens === 2000 && v32Est.summaryTokens === 150 && v32Est.tokens === -2150,
    "v3.2：毛省 0 − 额外未命中 2000 − 估算摘要 100×1.5=150 = −2150：" + JSON.stringify(v32Est));
  // 未知模型回退 0.1×/1×/4×
  const unkCut = { provider: "acme", model: "unknown-x", time: 1500, saved: 100000, summaryUsage: { inputTokens: 1000, cacheReadTokens: 5000, outputTokens: 100 } };
  const unkEst = estimateCumulativeSaved({ sid: "session-est-1", cuts: [unkCut] });
  ok(unkEst && unkEst.grossTokens === 50000 && unkEst.summaryTokens === 1900 && unkEst.tokens === 48100 && unkEst.models[0].sourceKey === "fallback",
    "未知模型回退：500000×0.1 − (1000 + 500 + 400) = 48100：" + JSON.stringify(unkEst));
}

console.log("7. 历史刀缺模型时从会话日志 request/header 取模型");
appendFileSync(logFile, frame([{ type: "request/header", time: 6500, data: { header: { config: { provider: "opendesign", model: "deepseek-v4.1-flash-eco-1214" } } } }]));
resetSavedEstimateCache();
{
  const legacy = estimateCumulativeSaved({ sid: "session-est-1", cuts: [{ time: 1500, saved: 100 }, { time: 2500, saved: 50 }] });
  ok(legacy && legacy.tokens === 14 && legacy.models[0].model === "deepseek-v4.1-flash-eco-1214" && legacy.models[0].cacheRead === 0.02,
    "无模型字段的刀退回日志里的会话模型 0.02×：" + JSON.stringify(legacy));
}

console.log("\n通过 " + pass + " / 失败 " + fail);
process.exit(fail ? 1 : 0);