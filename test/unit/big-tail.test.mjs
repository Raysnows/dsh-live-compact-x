/**
 * 大刀（批尾切）：我们自己的、尽量保住前缀缓存的整窗压缩。
 *  - 选段：从最晚的合法边界往回找，切 [start..end] 后对话落回大刀线 × 0.60；
 *    切点之前的前缀原样保留（缓存命中），切点之后只重写「新卡 + 保留轮」。
 *  - 提交：写 spine-checkpoint + knife=big（不是官方 compact-checkpoint），
 *    面替换只覆盖选中的段，前缀节点一个不动；归纳器可选当前模型或本地脚本。
 *  - 对照官方整段压缩：官方从第一条非 system 消息起全压，前缀缓存全作废。
 *
 * 跑法：node --experimental-loader ./test/fixtures/host-loader.mjs test/unit/big-tail.test.mjs
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTemp } from "../fixtures/temp.mjs";

const work = makeTemp("spine-big-tail-");
process.env.DSH_HOME = join(work, ".dsh");
process.env.SPINE_SHADOW_DIR = join(work, "shadow");
process.env.SPINE_SETTINGS_FILE = join(work, "spine-settings.json");
process.env.SPINE_PRESETS_FILE = join(work, "spine-presets.json");
process.env.SPINE_SWITCH_FILE = join(work, "spine-switch.json");
delete process.env.SPINE_OFFICIAL_SCRIPT;
writeFileSync(process.env.SPINE_SETTINGS_FILE, "{}");
writeFileSync(process.env.SPINE_SWITCH_FILE, JSON.stringify({ enabled: true, disabled: [] }));

const host = await import("@deepseek-ai/dsh-compaction-basic");
const hostCalls = [];
host.BasicCompactionEngine.prototype.summarize = async function summarize(input) {
  hostCalls.push(input);
  return { summary: [{ type: "text", text: "MODEL SUMMARY: 只重写尾巴，前缀缓存命中。" }], provider: "host", model: "host-model", rawOutput: [] };
};
const { default: Engine, selectNewestChunk } = await import("../../src/engine/index.js");
const { bigTailStarts, BIG_TAIL_TARGET_RATIO } = await import("../../src/engine/policy.js");
const { DEFAULTS } = await import("../../src/config/settings.js");
const { makeSyntheticSession, installRawBackups, makeToolText, CHARS_PER_TOKEN } = await import("../fixtures/synthetic-session.mjs");
const { loadBlocks } = await import("../../src/recall/blocks.js");

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };
const quiet = { debug() {}, info() {}, warn() {}, error() {} };
const SYSTEM_TOKENS = 26000;

const BIG_SETTINGS = {
  ...DEFAULTS, chunkMin: 8000, chunkMax: 32000, minNetGain: 8000, keepRounds: 3, keepRoundTokens: 48000,
  officialAbove: 270000, officialCooldownMs: 1200000, officialScript: 1, scriptEngine: 1,
  mergeMaxSpan: 4, mergeBreakEven: 2, paybackSteps: 8, spanBandRatio: 0.06, strictHostContext: 0,
};

function makeCtx(syn) {
  return {
    logger: quiet,
    tokenMeter: syn.meter,
    effect: (fn) => (typeof fn === "function" ? fn() : () => {}),
    on: () => () => {},
    registry: { values: () => [] },
    sessions: { flush: async () => {} },
  };
}
function makeAgent(syn) {
  return { session: syn.session, runMaintenance: async (job) => job(undefined) };
}
const decisions = () => {
  try {
    return readFileSync(join(process.env.SPINE_SHADOW_DIR, "spine-decisions.jsonl"), "utf8")
      .split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
};

console.log("1. bigTailStarts：起点从最晚往最早排，前缀 = 总量 − 段 − 尾");
{
  const items = Array.from({ length: 100 }, () => ({ tokens: 1000 }));
  const starts = bigTailStarts({ items, first: 1, end: 99, minSpan: 30000 });
  ok(starts.length === 70, "span ≥ 30k 的边界有 70 个（" + starts.length + "）");
  ok(starts[0].startIndex === 70 && starts[0].spanTokens === 30000, "第一个是最晚的 70：段 30k（" + starts[0].startIndex + "）");
  ok(starts[0].prefixTokens === 70000 && starts[0].afterTokens === 0, "前缀 70k、尾 0（" + starts[0].prefixTokens + "/" + starts[0].afterTokens + "）");
  ok(starts.at(-1).startIndex === 1 && starts.at(-1).spanTokens === 99000, "最后一个是最早的 1：段 99k");
  const shifted = bigTailStarts({ items, first: 1, end: 50, minSpan: 10000 });
  ok(shifted[0].startIndex === 41 && shifted[0].spanTokens === 10000 && shifted[0].prefixTokens === 41000 && shifted[0].afterTokens === 49000,
    "end=50 时 span=10k 的最晚起点是 41，尾 49k 单独算（" + shifted[0].prefixTokens + "/" + shifted[0].afterTokens + "）");
  const blocked = bigTailStarts({ items, first: 1, end: 99, minSpan: 1000, startOk: (i) => i % 2 === 0 });
  ok(blocked.length === 49 && blocked.every((c) => c.startIndex % 2 === 0), "startOk 过滤掉不平衡的边界（" + blocked.length + "）");
  ok(bigTailStarts({ items, first: 1, end: 0 }).length === 0, "end < first → 空");
  ok(bigTailStarts({}).length === 0, "无参 → 空");
}

console.log("2. 选段：大刀线 27 万触发 → 切到线的 60%，前缀尽量留，最近轮原样保留");
let syn = makeSyntheticSession({ turns: 50, sessionId: "session-big-select" });
{
  const m = syn.meter.measure(syn.session);
  const conversation = m.totalTokens - SYSTEM_TOKENS;
  const target = Math.floor(BIG_SETTINGS.officialAbove * BIG_TAIL_TARGET_RATIO);
  ok(conversation >= BIG_SETTINGS.officialAbove, "合成会话对话量过线：" + conversation);
  ok(target === 162000, "压回目标 = 27 万 × 0.60 = " + target);
  const t0 = Date.now();
  const chunk = selectNewestChunk(syn.session, m, "session-big-select", {
    settings: BIG_SETTINGS, engine: "cloud", big: true, jobs: [], calls: new Map(),
    rawLookup: () => undefined, totalTokens: conversation,
  });
  const ms = Date.now() - t0;
  ok(chunk && chunk.big === true, "大刀出手（" + ms + "ms）");
  const post = conversation - chunk.tokens + chunk.cardTokens;
  ok(post <= target, "切后对话量落回目标以内：" + post + " ≤ " + target);
  ok(chunk.card.ok === true && chunk.cardTokens < chunk.tokens, "卡片完整且比被切的段小（卡 " + chunk.cardTokens + " / 段 " + chunk.tokens + "）");
  const nodes = syn.session.surface.nodes;
  const startIdx = nodes.indexOf(chunk.start);
  const endIdx = nodes.indexOf(chunk.end);
  ok(startIdx > 1, "切点不是第一条消息（不是官方式整段重压）：index " + startIdx + "/" + nodes.length);
  const prefixConversation = chunk.prefix - SYSTEM_TOKENS;
  ok(prefixConversation / conversation > 0.5, "缓存前缀保住 " + (prefixConversation / conversation * 100).toFixed(1) + "%：" + prefixConversation + "/" + conversation);
  ok(chunk.rewriteTokens === chunk.after + chunk.cardTokens, "重写面 = 尾巴 + 新卡 = " + chunk.rewriteTokens);
  ok(chunk.rewriteTokens < conversation * 0.08, "重写面只占原对话的 " + (chunk.rewriteTokens / conversation * 100).toFixed(1) + "%（官方整段是 100%+）");
  ok(chunk.after === chunk.keptTokens && chunk.after > 0, "最近几轮留原处：" + chunk.after + " token");
  const tailNodes = nodes.slice(endIdx + 1);
  ok(tailNodes.length === 6 && nodes[endIdx + 1] && syn.session.eventAt(nodes[endIdx + 1]).type === "user/message", "大刀尾巴按 12k token 预算留下最近 2 轮（6 个节点，从用户消息开始）");
  ok(syn.session.eventAt(chunk.end).type === "tool/result", "切点是一条工具结果（工具对成对）");
  ok(startIdx > 0 && chunk.start === nodes[startIdx], "返回的 start/end 是当前表面上的 seq");
}

console.log("3. 脚本档提交：只替换 [start..end]，前缀字节不动，写 spine-checkpoint + knife=big");
{
  syn = makeSyntheticSession({ turns: 50, sessionId: "session-big-script" });
  hostCalls.length = 0;
  const engine = new Engine(makeCtx(syn), { ...BIG_SETTINGS, officialScript: 1 });
  installRawBackups(engine, syn.session);
  // 脚本档大刀是确定性本地摘要：写 compaction/prune + replace，不写会触发宿主重建 system 的 compaction/summary。
  syn.session.append("turn/start", { turn: 7 });
  const agent = makeAgent(syn);
  const beforeNodes = [...syn.session.surface.nodes];
  const beforeTotal = syn.meter.measure(syn.session).totalTokens;
  const ran = await engine.runBigCut(agent, undefined, { via: "test", reason: "above-official-line" });
  ok(ran === true, "runBigCut 切成");
  ok(!syn.events.some((e) => e.type === "compaction/summary" || e.type === "compaction/start" || e.type === "compaction/end"),
    "确定性本地大刀不写 compaction/summary/start/end（不再触发宿主重置 system）");
  ok(hostCalls.length === 0, "脚本档零模型调用（" + hostCalls.length + "）");
  const replace = syn.session.ops.find((op) => op.meta?.surfaceOp?.op === "replace");
  ok(Boolean(replace) && replace.type === "user/message", "只有一次 surface replace，落在 user/message");
  const prune = syn.events.find((e) => e.type === "compaction/prune");
  ok(Boolean(prune) && prune?.data?.shadowedRange?.start === replace.meta.surfaceOp.startSeq &&
    prune?.data?.shadowedRange?.end === replace.meta.surfaceOp.endSeq &&
    Array.isArray(prune?.data?.shadowedSeqs) && Number.isFinite(prune?.data?.shadowedTokenCount),
    "确定性本地大刀写 compaction/prune，价格覆盖被替换的 span");
  const { startSeq, endSeq } = replace.meta.surfaceOp;
  const startIdx = beforeNodes.indexOf(startSeq);
  const endIdx = beforeNodes.indexOf(endSeq);
  const afterNodes = syn.session.surface.nodes;
  ok(startIdx > 1 && endIdx >= startIdx, "替换的是表面中间一段：" + startIdx + ".." + endIdx);
  ok(afterNodes.slice(0, startIdx).every((seq, i) => seq === beforeNodes[i]), "切点之前的前缀节点一个不动（" + startIdx + " 个）");
  const tailBefore = beforeNodes.slice(endIdx + 1);
  ok(tailBefore.length > 0 && JSON.stringify(afterNodes.slice(-tailBefore.length)) === JSON.stringify(tailBefore), "切点之后的最近轮原样留着（" + tailBefore.length + " 个节点）");
  ok(afterNodes.length === startIdx + 1 + tailBefore.length, "新表面 = 前缀 + 一张新卡 + 尾巴");
  const cardEvent = syn.session.eventAt(afterNodes[startIdx]);
  ok(cardEvent.data?.source?.kind === "spine-checkpoint", "新卡是本插件卡片，不是官方 compact-checkpoint");
  ok(cardEvent.data.source.knife === "big", "来源记 knife=big（投影 / 统计算大刀）");
  ok(Boolean(cardEvent.data.source.compactionId), "带 compactionId 供投影合并 prune/summary");
  const afterTotal = syn.meter.measure(syn.session).totalTokens;
  ok(afterTotal < beforeTotal - 50000, "token 真降了：" + beforeTotal + " → " + afterTotal);
  const conversationAfter = afterTotal - SYSTEM_TOKENS;
  ok(conversationAfter <= Math.floor(BIG_SETTINGS.officialAbove * BIG_TAIL_TARGET_RATIO) + 500, "切后对话量 ≈ 目标：" + conversationAfter);
  const rec = decisions().filter((r) => r.phase === "cut" && r.result === "committed" && r.big === true).pop();
  ok(Boolean(rec), "决策日志有一条 big cut committed");
  ok(rec && rec.saved === beforeTotal - afterTotal && rec.via === "test", "saved / via 记对：" + (rec && rec.saved));
  ok(rec && rec.summarizer === "script" && rec.cardTokens > 0 && rec.prefixTokens > 0 && rec.rewriteTokens > 0, "记下 summarizer / card / prefix / rewrite（" + (rec && rec.summarizer) + "）");
  ok(engine.stateFor(agent).pendingFeedback && engine.stateFor(agent).pendingFeedback.saved > 0, "挂上待对账的真实缓存反馈");
  const recorded = loadBlocks(syn.session.id);
  ok(recorded.length === 1 && recorded[0].startSeq === replace.meta.surfaceOp.startSeq && recorded[0].endSeq === replace.meta.surfaceOp.endSeq, "块索引记下这次切的 seq 范围（可检索/恢复）");
  ok(recorded[0]?.knife === "big" && recorded[0]?.seqs?.includes(replace.meta.surfaceOp.startSeq) && recorded[0]?.seqs?.includes(replace.meta.surfaceOp.endSeq) && Object.keys(recorded[0]?.toolIds || {}).length >= 2, "块索引带 knife、完整原始 seq 与工具 id（用于原文回退）");
  ok(Array.isArray(syn.session.surface.nodes) && syn.session.surface.nodes.length > 0, "表面仍然可读");
}

console.log("4. 模型档：仍由我们的切片选段，当前模型只拿这一段 + 本地参考清单写摘要");
{
  syn = makeSyntheticSession({ turns: 50, sessionId: "session-big-model" });
  hostCalls.length = 0;
  const engine = new Engine(makeCtx(syn), { ...BIG_SETTINGS, officialScript: 0 });
  installRawBackups(engine, syn.session);
  const agent = makeAgent(syn);
  const beforeNodes = [...syn.session.surface.nodes];
  const ran = await engine.runBigCut(agent, undefined, { via: "test", reason: "above-official-line" });
  ok(ran === true, "模型档 runBigCut 也切成");
  ok(hostCalls.length === 1, "当前模型被调了一次（" + hostCalls.length + "）");
  const replace = syn.session.ops.find((op) => op.meta?.surfaceOp?.op === "replace");
  const startSeq = replace?.meta?.surfaceOp?.startSeq;
  const startIdx = beforeNodes.indexOf(startSeq);
  ok(startIdx > 1, "模型档同样只替换尾段（start index " + startIdx + "）");
  const handed = hostCalls[0];
  const ref = handed.messages.map((m) => m.content?.[0]?.text || "").find((text) => text.startsWith("[LOCAL EXTRACTION REFERENCE")) || "";
  const directive = handed.messages.at(-1)?.content?.[0]?.text || "";
  ok(ref.startsWith("[LOCAL EXTRACTION REFERENCE"), "模型收到本地硬事实参考（在重放的前缀之后）");
  ok(directive.includes("PARTIAL-COMPACTION QUALIFICATION") && directive.includes("Condense ONLY the final "), "最后一条是我们追加的“只摘切段”指引");
  ok(handed.messages.length >= 3, "模型输入是完整可缓存重放（" + handed.messages.length + " 条，含参考与指引）");
  ok(handed.messages.slice(0, 1).every((m) => m.role === "system"), "重放以 system 开头，与主请求同前缀");
  ok(handed.messages.slice(0, -2).every((m) => !String(m.content?.[0]?.text || "").includes("MODEL SUMMARY")), "原文消息没被参考改写");
  const afterNodes = syn.session.surface.nodes;
  ok(afterNodes.slice(0, startIdx).every((seq, i) => seq === beforeNodes[i]), "模型档前缀同样一个不动");
  const cardEvent = syn.session.eventAt(afterNodes[startIdx]);
  ok(cardEvent.data?.source?.kind === "spine-checkpoint" && cardEvent.data.source.knife === "big", "模型档的新卡仍记成我们的大刀");
  const rec = decisions().filter((r) => r.phase === "cut" && r.result === "committed" && r.big === true).pop();
  ok(rec && rec.summarizer === "model" && rec.via === "test", "决策记录 summarizer=model（" + (rec && rec.summarizer) + "）");
  const contentText = JSON.stringify(cardEvent.data.content || []);
  ok(contentText.includes("MODEL SUMMARY"), "卡片正文用的是模型摘要");
}

console.log("5. 不够省 / 没有候选：不动表面，不调模型");
{
  const small = makeSyntheticSession({ turns: 10, sessionId: "session-big-small" });
  hostCalls.length = 0;
  const engine = new Engine(makeCtx(small), { ...BIG_SETTINGS, officialAbove: 270000 });
  installRawBackups(engine, small.session);
  const agent = makeAgent(small);
  const before = [...small.session.surface.nodes];
  // 直接调用 runBigCut：此时对话量低于目标（不到大刀线），不该出手。
  const ran = await engine.runBigCut(agent, undefined, { via: "test", reason: "below-line" });
  ok(ran === false && hostCalls.length === 0, "低于目标时直接跳过，不调模型");
  ok(JSON.stringify(before) === JSON.stringify(small.session.surface.nodes), "表面一点没动");
  const skipped = decisions().filter((r) => r.phase === "big-cut" && r.result === "skipped").pop();
  ok(Boolean(skipped) && skipped.reason === "below-target" && skipped.via === "test", "记下 big-cut skipped：" + (skipped && skipped.reason));
}

console.log("6. 增长门槛：两次大刀之间至少长 30k；首次不限；切完立刻再切被拦");
{
  syn = makeSyntheticSession({ turns: 60, sessionId: "session-big-growth" });
  const engine = new Engine(makeCtx(syn), { ...BIG_SETTINGS, officialScript: 1 });
  installRawBackups(engine, syn.session);
  const agent = makeAgent(syn);
  const state = engine.stateFor(agent);
  const conv = syn.meter.measure(syn.session).totalTokens - SYSTEM_TOKENS;
  state.lastBigConversationTokens = conv - 1000;
  const beforeNodes = [...syn.session.surface.nodes];
  const ran = await engine.runBigCut(agent, undefined, { via: "test", reason: "above-official-line" });
  const skipped = decisions().filter((r) => r.phase === "big-cut" && r.result === "skipped" && r.reason === "growth-gate").pop();
  ok(ran === false && Boolean(skipped), "只长 1k → growth-gate 拦下（" + (skipped && skipped.reason) + "）");
  ok(skipped && skipped.minGrowthTokens === 30000 && skipped.lastBigConversationTokens === conv - 1000, "日志带上次切后量、门槛 30k 与实际对话量");
  ok(JSON.stringify(beforeNodes) === JSON.stringify(syn.session.surface.nodes), "被拦时表面一点没动");
  state.lastBigConversationTokens = conv - 30000;
  const ran2 = await engine.runBigCut(agent, undefined, { via: "test", reason: "above-official-line" });
  ok(ran2 === true, "增长正好 30k → 放行并为真切成");
  const afterConv = syn.meter.measure(syn.session).totalTokens - SYSTEM_TOKENS;
  ok(state.lastBigConversationTokens === afterConv && afterConv < conv, "切完把门槛基线更新为切后对话量：" + afterConv);
  const ran3 = await engine.runBigCut(agent, undefined, { via: "test", reason: "above-official-line" });
  ok(ran3 === false, "切完立刻再切（只长一点）→ 再被 growth-gate 拦住");
  ok(decisions().filter((r) => r.phase === "big-cut" && r.result === "skipped" && r.reason === "growth-gate").length >= 2, "两次门槛拦截都进决策日志");
  state.handoverPending = "above-official-line";
  const lastAt = Number(state.lastOfficialAt) || 0;
  const idleRan = await engine.tryRunHandover(agent);
  ok(idleRan === false && state.bigSkipReason === "growth-gate" && state.handoverPending === "above-official-line" && (Number(state.lastOfficialAt) || 0) === lastAt, "空闲入口被增长门槛拦下时：pending 保留、冷却不提前消耗");
}

console.log("7. 补捕：rawSeen 漏了一条但表面原文完整 → 切前按需重建备份并成功切成");
{
  syn = makeSyntheticSession({ turns: 60, sessionId: "session-big-recapture" });
  const engine = new Engine(makeCtx(syn), { ...BIG_SETTINGS, officialScript: 1 });
  installRawBackups(engine, syn.session);
  const agent = makeAgent(syn);
  const removedKey = engine.rawKey(syn.session, "call_30");
  engine.rawSeen.delete(removedKey);
  const prevStore = process.env.SPINE_STORE;
  process.env.SPINE_STORE = "v1";
  let ran = false;
  try { ran = await engine.runBigCut(agent, undefined, { via: "test", reason: "above-official-line" }); }
  finally { if (prevStore === undefined) delete process.env.SPINE_STORE; else process.env.SPINE_STORE = prevStore; }
  ok(ran === true, "漏掉 rawSeen 后仍能切成（不再无限报 raw backup missing）");
  ok(engine.rawSeen.get(removedKey)?.ok === true, "切前补捕写回了 rawSeen 记录");
  ok(JSON.parse(readFileSync(join(process.env.SPINE_SHADOW_DIR, "spine-decisions.jsonl"), "utf8").split("\n").filter(Boolean).pop()).result === "committed", "决策日志最后一条是 committed");
}

console.log("8. 尾巴太大、压不回目标：不能 no-span 空手而归，取能压出的最大一段（bestEffort）");
{
  syn = makeSyntheticSession({ turns: 50, sessionId: "session-big-huge-tail" });
  for (let turn = 50; turn < 51; turn += 1) {
    syn.session.append("user/message", { role: "user", content: [{ type: "text", text: "第 " + turn + " 轮：保留导出字段，继续。" }] });
    const cid = "call_" + turn;
    syn.session.append("assistant/message", { message: { role: "assistant", content: [{ type: "text", text: "处理第 " + turn + " 轮" }, { type: "tool-call", id: cid, name: "shell", arguments: "{}" }] } });
    syn.session.append("tool/result", { message: { role: "tool", toolCallId: cid, content: [{ type: "text", text: makeToolText(turn, 700000) }] } });
  }
  const m = syn.meter.measure(syn.session);
  const conversation = m.totalTokens - SYSTEM_TOKENS;
  const chunk = selectNewestChunk(syn.session, m, syn.session.id, { settings: BIG_SETTINGS, engine: "cloud", big: true, jobs: [], calls: new Map(), rawLookup: () => undefined, totalTokens: conversation });
  ok(conversation > 270000 && conversation < 500000, "对话过线、单轮尾巴约 175k 就超过目标 162k：" + conversation);
  ok(chunk && chunk.big === true && chunk.bestEffort === true, "不再 no-span：返回 bestEffort 大刀");
  ok(chunk && chunk.savedTokens >= BIG_SETTINGS.minNetGain, "仍守净收益门槛：" + (chunk && chunk.savedTokens));
  ok(chunk && chunk.prefix > 0 && chunk.after > 100000, "切的是尽量晚、仍能把对话压回线下的一段，尾巴原样保留：" + (chunk && chunk.prefix) + "/" + (chunk && chunk.after));
}

console.log("9. usage 基线比逐节点估算高、目标不可达：best-effort 压回线下，不整段全清，卡片可降级");
{
  syn = makeSyntheticSession({ turns: 50, sessionId: "session-big-usage-gap" });
  const nodes = syn.session.surface.nodes;
  const targetSeq = nodes.find((seq) => {
    const event = syn.session.eventAt(seq);
    return event?.type === "tool/result" && event.data?.message?.toolCallId === "call_40";
  });
  const targetEvent = syn.session.eventAt(targetSeq);
  const extraFacts = Array.from({ length: 560 }, (_, i) =>
    "必须保留 约束条目 " + i + " port " + (9100 + i) + " 不要改上游适配层 path=src/constraint_" + i + ".js").join("\n");
  targetEvent.data.message.content[0].text += "\n" + extraFacts;
  const m = syn.meter.measure(syn.session);
  const conv = m.totalTokens - SYSTEM_TOKENS;
  const usageGap = 200000;
  const total = conv + usageGap;
  const chunk = selectNewestChunk(syn.session, { ...m, totalTokens: m.totalTokens + usageGap }, syn.session.id, {
    settings: BIG_SETTINGS, engine: "cloud", big: true, jobs: [], calls: new Map(),
    rawLookup: () => undefined, totalTokens: total,
  });
  ok(conv + usageGap - 162000 > 260000, "required 超过最大可切 span，target 确实不可达：" + (conv + usageGap - 162000));
  ok(chunk && chunk.big === true && chunk.bestEffort === true, "退回 bestEffort 大刀，而不是 no-span / 小碎切");
  ok(chunk && chunk.savedTokens >= total - BIG_SETTINGS.officialAbove, "至少把总量压回线下：saved=" + (chunk && chunk.savedTokens));
  ok(chunk && total - chunk.tokens + chunk.cardTokens <= BIG_SETTINGS.officialAbove, "切后总量 ≤ 大刀线：" + (chunk && (total - chunk.tokens + chunk.cardTokens)));
  ok(chunk && chunk.rewriteTokens === chunk.after + chunk.cardTokens, "重写面 = 逐节点尾巴 + 卡片，不含 usage 基线差：" + (chunk && chunk.rewriteTokens));
  const startIdx = chunk ? nodes.indexOf(chunk.start) : -1;
  ok(startIdx > 1 && chunk.prefix > 50000, "保留尽量多的前缀（不是从第 1 条全清）：index " + startIdx + " / prefix " + (chunk && chunk.prefix));
  ok(chunk && chunk.card?.degraded === true && chunk.card?.degradedFacts > 64, "best-effort 卡片可降级且如实记下缺失事实数：" + (chunk && chunk.card?.degradedFacts));
}

console.log("10. 口径锁定：大刀线/门槛仍按 measured 对话量，不因逐节点估算低而误判");
{
  const syn10 = makeSyntheticSession({ turns: 40, sessionId: "session-big-gate-measured" });
  const baseMeter = syn10.meter;
  const gap = 100000;
  const meter = {
    ...baseMeter,
    measure: (session) => {
      const measured = baseMeter.measure(session);
      return { ...measured, totalTokens: measured.totalTokens + gap };
    },
  };
  const engine = new Engine({ ...makeCtx(syn10), tokenMeter: meter }, { ...BIG_SETTINGS, officialScript: 1 });
  installRawBackups(engine, syn10.session);
  const agent = makeAgent(syn10);
  const m0 = baseMeter.measure(syn10.session);
  const nodeConversation = m0.totalTokens - SYSTEM_TOKENS;
  const measuredConversation = nodeConversation + gap;
  const ran = await engine.runBigCut(agent, undefined, { via: "test", reason: "above-official-line" });
  const rec = decisions().filter((r) => r.phase === "cut" && r.result === "committed" && r.big === true).pop();
  ok(nodeConversation < BIG_SETTINGS.officialAbove && measuredConversation >= BIG_SETTINGS.officialAbove,
    "构造：逐节点对话量在线下、measured 对话量过线（" + nodeConversation + " / " + measuredConversation + "）");
  ok(ran === true && Boolean(rec), "大刀触发按 measured 对话量，不因逐节点估算低于线而误判 below-line");
  ok(rec && rec.targetTokens === Math.floor(BIG_SETTINGS.officialAbove * BIG_TAIL_TARGET_RATIO), "目标仍是官方线的 60%：" + (rec && rec.targetTokens));
  ok(rec && rec.rewriteTokens < rec.after, "重写面仍按逐节点尾巴估算（不含 baseline 差）：" + (rec && rec.rewriteTokens));
}

console.log("\n通过 " + pass + " / 失败 " + fail);
if (fail) process.exitCode = 1;
