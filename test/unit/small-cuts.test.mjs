/**
 * 小刀回归：推荐档下小刀必须真的触发，并且不冒充大刀。
 *  - 5.5 万～24 万对话：spanBandRatio 把刀长夹到 chunkMin 时，不能因为凑不齐正好一个 chunkMin 就永远 no-legal-span；
 *  - 单轮工具输出太小：可以跨更早的用户轮凑够一刀，起点必须落在工具对之前；
 *  - 最近几轮原文太肥：小刀按 SMALL_TAIL_KEEP_TOKENS=8000 的尾巴预算收窄，只验收窄；
 *    最新一轮本身超预算时回本可能 >8 步而被正当拒绝（回本门槛由 adversarial 1/1b/1c 覆盖）；
 *  - 大刀 pending 过时（宿主兜底已把对话压回大刀线以下）：大刀不再补刀，清掉 pending 交回小刀。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTemp } from "../fixtures/temp.mjs";

const work = makeTemp("spine-small-cuts-");
process.env.DSH_HOME = join(work, ".dsh");
process.env.SPINE_SHADOW_DIR = join(work, "shadow");
process.env.SPINE_SETTINGS_FILE = join(work, "spine-settings.json");
process.env.SPINE_PRESETS_FILE = join(work, "spine-presets.json");
process.env.SPINE_SWITCH_FILE = join(work, "spine-switch.json");
delete process.env.SPINE_OFFICIAL_SCRIPT;
writeFileSync(process.env.SPINE_SETTINGS_FILE, "{}");
writeFileSync(process.env.SPINE_SWITCH_FILE, JSON.stringify({ enabled: true, disabled: [] }));

const engineModule = await import("../../src/engine/index.js");
const { default: Engine, selectNewestChunk, heuristicShadowedTokenCount } = engineModule;
const { DEFAULTS } = await import("../../src/config/settings.js");
const { makeSyntheticSession, installRawBackups, makeToolText, DEFAULT_SYSTEM_TOKENS } = await import("../fixtures/synthetic-session.mjs");
const { spineProjectionDefinition } = await import("../../src/engine/projection.js");

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };
const quiet = { debug() {}, info() {}, warn() {}, error() {} };
const REC = {
  ...DEFAULTS, minTokens: 48000, keepRounds: 3, keepRoundTokens: 48000, chunkMin: 8000, chunkMax: 32000,
  pointerTokens: 32000, minNetGain: 8000, paybackSteps: 8, spanBandRatio: 0.06, burstCuts: 2,
  officialAbove: 270000, officialCooldownMs: 1200000, bigGate: 650000, officialScript: 1, scriptEngine: 1,
  deepCutAbove: 0, strictHostContext: 0, mergeMaxSpan: 4, mergeBreakEven: 2,
};
const ctxOf = (syn) => ({
  logger: quiet, tokenMeter: syn.meter, effect: (fn) => (typeof fn === "function" ? fn() : () => {}),
  on: () => () => {}, registry: { values: () => [] }, sessions: { flush: async () => {} },
});
const decisions = () => {
  try {
    return readFileSync(join(process.env.SPINE_SHADOW_DIR, "spine-decisions.jsonl"), "utf8")
      .split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
};
const pickSmall = (syn, settings = REC) => {
  const m = syn.meter.measure(syn.session);
  const conv = m.totalTokens - DEFAULT_SYSTEM_TOKENS;
  return { m, conv, chunk: selectNewestChunk(syn.session, m, syn.session.id, {
    settings, engine: "cloud", jobs: [], calls: new Map(), rawLookup: () => undefined,
    totalTokens: conv, drain: true, recentRewriteTokens: 0,
  }) };
};

console.log("1. 推荐档在 5.5 万～24 万对话都要能出小刀（不能因 spanCap=chunkMin 凑不齐而永远 no-legal-span）");
for (const turns of [10, 20, 32, 44]) {
  const syn = makeSyntheticSession({ turns, sessionId: "session-small-trigger-" + turns });
  const { m, conv, chunk } = pickSmall(syn);
  const nodes = syn.session.surface.nodes;
  const cardTokens = chunk ? Math.ceil((chunk.card?.text || "").length / 3.5) : 0;
  const s = chunk ? nodes.indexOf(chunk.start) : -1;
  const e = chunk ? nodes.indexOf(chunk.end) : -1;
  const lastUser = nodes.reduce((found, seq, i) => syn.session.eventAt(seq)?.type === "user/message" ? i : found, -1);
  ok(conv >= REC.minTokens && conv < REC.officialAbove, "turns=" + turns + " 对话量在大小刀之间：" + conv);
  ok(chunk && chunk.big !== true && chunk.merge !== true, "出的是小刀不是大刀/中刀（turns=" + turns + "）");
  ok(chunk && chunk.tokens >= REC.chunkMin && chunk.tokens <= REC.chunkMax, "段长在 [chunkMin, chunkMax]：" + (chunk && chunk.tokens));
  ok(chunk && chunk.tokens - cardTokens >= REC.minNetGain, "净收益过门槛：" + (chunk && (chunk.tokens - cardTokens)));
  ok(chunk && chunk.card?.ok === true && cardTokens > 0 && cardTokens < chunk.tokens, "卡片完整且比段小：" + cardTokens);
  ok(s >= 0 && e >= s && s > 0, "切点不在第一条消息（不是整段重压）：" + s + ".." + e);
  ok(s >= 0 && lastUser >= 0 && !(s <= lastUser && lastUser <= e), "不把最新用户消息切进卡里");
  ok(s >= 0 && syn.session.__pairingBefore(nodes[s]) === true && syn.session.__pairingAfter(nodes[e]) === true, "切点工具对平衡");
}

console.log("2. 单轮只有约 5.5k：跨更早用户轮凑够一刀，且起点不落在 tool/result 中间");
{
  const syn = makeSyntheticSession({ turns: 10, sessionId: "session-small-cross-turn" });
  const { chunk } = pickSmall(syn);
  const nodes = syn.session.surface.nodes;
  const s = chunk ? nodes.indexOf(chunk.start) : -1;
  const e = chunk ? nodes.indexOf(chunk.end) : -1;
  const hasUserInside = s >= 0 && nodes.slice(s, e + 1).some((seq) => syn.session.eventAt(seq)?.type === "user/message");
  ok(chunk && s >= 0 && e >= s, "小刀选到段");
  ok(hasUserInside, "段内包含更早的用户消息（不是被用户边界卡死）");
  ok(s >= 0 && syn.session.eventAt(nodes[s])?.type !== "tool/result", "起点不是裸 tool/result（不会 unbalanced）");
  ok(s >= 0 && syn.session.__pairingBefore(nodes[s]) === true && syn.session.__pairingAfter(nodes[e]) === true, "跨轮段工具对平衡");
}

console.log("3. 最近三轮很肥时：小刀也按 8k 尾巴预算收窄，重算面才不会爆");
{
  const syn = makeSyntheticSession({ turns: 20, sessionId: "session-small-fat-tail" });
  for (let turn = 20; turn < 23; turn += 1) {
    syn.session.append("user/message", { role: "user", content: [{ type: "text", text: "第 " + turn + " 轮：保留导出字段，继续。" }] });
    const cid = "call_" + turn;
    syn.session.append("assistant/message", { message: { role: "assistant", content: [{ type: "text", text: "处理第 " + turn + " 轮" }, { type: "tool-call", id: cid, name: "shell", arguments: "{}" }] } });
    syn.session.append("tool/result", { message: { role: "tool", toolCallId: cid, content: [{ type: "text", text: makeToolText(turn, 60000) }] } });
  }
  const before = syn.meter.measure(syn.session);
  const nodes = syn.session.surface.nodes;
  const lastSeq = nodes.at(-1);
  const lastRoundTokens = before.nodes.at(-1).tokens + before.nodes.at(-2).tokens + before.nodes.at(-3).tokens;
  // 最新一轮本身约 15k 时，回本会正当超过 8 步；这里只验尾巴预算收窄，先关回本门槛。
  const { chunk } = pickSmall(syn, { ...REC, paybackSteps: 0 });
  ok(chunk && chunk.big !== true, "肥尾巴下仍出小刀");
  ok(chunk && chunk.after <= lastRoundTokens + 200, "尾巴只剩最新一轮（≤" + (lastRoundTokens + 200) + "，实际 " + (chunk && chunk.after) + "）；否则三轮约 " + lastRoundTokens * 3);
  ok(chunk && chunk.tokens >= REC.chunkMin && chunk.tokens <= REC.chunkMax, "切出的段仍在合法区间：" + (chunk && chunk.tokens));
}

console.log("4. 过时 pending：对话已跌回大刀线以下，大刀不补刀、不冒充，清掉 pending");
{
  const syn = makeSyntheticSession({ turns: 10, sessionId: "session-small-stale-pending" });
  const engine = new Engine(ctxOf(syn), REC);
  installRawBackups(engine, syn.session);
  const agent = { session: syn.session, runMaintenance: async (job) => job(undefined) };
  const state = engine.stateFor(agent);
  state.handoverPending = "above-official-line";
  const beforeNodes = JSON.stringify(syn.session.surface.nodes);
  const ran = await engine.tryRunHandover(agent);
  const skipped = decisions().filter((r) => r.phase === "big-cut" && r.result === "skipped").pop();
  ok(ran === false, "低于大刀线时 runBigCut 返回 false");
  ok(state.handoverPending == null, "pending 已清掉，不会每轮补刀");
  ok(state.bigSkipReason === "below-line", "skip 原因是 below-line：" + state.bigSkipReason);
  ok(JSON.stringify(syn.session.surface.nodes) === beforeNodes, "表面一点没动");
  ok(!decisions().some((r) => r.phase === "cut" && r.result === "committed" && r.big === true), "没有记成大刀");
  ok(skipped && (skipped.reason === "below-target" || skipped.reason === "below-line"), "决策日志记下跳过：" + (skipped && skipped.reason));
}

console.log("5. 刚过大刀线、尾巴很肥：几十 k 的小口子不能冒充大刀/调当前模型");
{
  const syn = makeSyntheticSession({ turns: 25, sessionId: "session-small-big-guard" });
  syn.session.append("user/message", { role: "user", content: [{ type: "text", text: "最后第 25 轮：保留导出字段，继续。" }] });
  const cid = "call_25";
  syn.session.append("assistant/message", { message: { role: "assistant", content: [{ type: "text", text: "处理最后第 25 轮" }, { type: "tool-call", id: cid, name: "shell", arguments: "{}" }] } });
  syn.session.append("tool/result", { message: { role: "tool", toolCallId: cid, content: [{ type: "text", text: makeToolText(25, 700000) }] } });
  const m = syn.meter.measure(syn.session);
  const conv = m.totalTokens - DEFAULT_SYSTEM_TOKENS;
  const engine = new Engine(ctxOf(syn), { ...REC, officialScript: 1 });
  installRawBackups(engine, syn.session);
  const agent = { session: syn.session, runMaintenance: async (job) => job(undefined) };
  const state = engine.stateFor(agent);
  state.handoverPending = "above-official-line";
  const beforeNodes = JSON.stringify(syn.session.surface.nodes);
  const ran = await engine.tryRunHandover(agent);
  const skipped = decisions().filter((r) => r.phase === "big-cut" && r.result === "skipped").pop();
  ok(conv > REC.officialAbove && conv < REC.officialAbove * 1.3, "对话刚过 270k 线：" + conv);
  ok(ran === false, "几十 k 的兜底段被大刀拒绝，没有 commit");
  ok(state.bigSkipReason === "below-big-size", "skip 原因是 below-big-size：" + state.bigSkipReason);
  ok(state.handoverPending == null, "pending 已清掉，交给小刀，不会每分钟重试大刀");
  ok(Number(state.lastOfficialAt) > 0 && Date.now() - state.lastOfficialAt < 5000, "进入大刀冷却，小刀可正常接管");
  ok(JSON.stringify(syn.session.surface.nodes) === beforeNodes, "表面一点没动");
  ok(!decisions().some((r) => r.phase === "cut" && r.result === "committed" && r.big === true), "没有记成大刀，也没有调用模型摘要");
  ok(skipped && skipped.reason === "below-big-size" && skipped.spanTokens > 0 && skipped.spanTokens < skipped.minBigSpan,
    "日志带被拒段长与最小大刀尺寸：" + (skipped && skipped.spanTokens) + "/" + (skipped && skipped.minBigSpan));
}

console.log("6. 确定性本地小切提交：写 compaction/prune + replace，不写 compaction/summary");
{
  const syn = makeSyntheticSession({ turns: 20, sessionId: "session-small-prune" });
  const engine = new Engine(ctxOf(syn), REC);
  installRawBackups(engine, syn.session);
  const { chunk } = pickSmall(syn);
  const agent = { session: syn.session, runMaintenance: async (job) => job(undefined) };
  const beforeNodes = [...syn.session.surface.nodes];
  const committed = await engine.commitSelectedSpan(agent, chunk, undefined, { drain: true });
  ok(committed !== false, "小切提交成功（commitSelectedSpan 成功不返回值）");
  const prune = syn.events.find((e) => e.type === "compaction/prune");
  const shadowed = beforeNodes.slice(beforeNodes.indexOf(chunk.start), beforeNodes.indexOf(chunk.end) + 1);
  ok(Boolean(prune) && prune?.data?.shadowedRange?.start === chunk.start && prune?.data?.shadowedRange?.end === chunk.end &&
    prune?.data?.shadowedTokenCount === chunk.tokens && JSON.stringify(prune?.data?.shadowedSeqs) === JSON.stringify(shadowed),
    "写入 compaction/prune，range/seqs/tokenCount 与切段一致");
  ok(!syn.events.some((e) => e.type === "compaction/summary" || e.type === "compaction/start" || e.type === "compaction/end"),
    "确定性本地小切不写 compaction/summary/start/end");
  const replace = syn.session.ops.find((op) => op.type === "user/message" && op.meta?.surfaceOp?.op === "replace");
  ok(replace && replace.meta.surfaceOp.startSeq === chunk.start && replace.meta.surfaceOp.endSeq === chunk.end,
    "随后用 user/message replace 原位插卡");
  ok(replace && prune && JSON.stringify(replace.meta.sourceEventSeqs) === JSON.stringify([prune.seq, ...shadowed]),
    "replace 的 sourceEventSeqs 以 prune 开头，不再引用 summary/start：" + JSON.stringify(replace?.meta?.sourceEventSeqs));
  const def = spineProjectionDefinition({});
  let state = def.init({ id: syn.session.id });
  for (const event of syn.events) state = def.apply(state, event);
  const cut = state.cuts.at(-1);
  ok(cut?.kind === "small" && cut?.tokens === chunk.tokens && state.saved >= chunk.tokens,
    "投影从 prune 价格记录小刀统计：" + JSON.stringify({ kind: cut?.kind, tokens: cut?.tokens, saved: state.saved }));
}

console.log("7. prune 价格逐条估算与非法价格校验（对齐上游 5341-5348）");
{
  const syn = makeSyntheticSession({ turns: 10, sessionId: "session-small-price" });
  const seqs = syn.session.surface.nodes.slice(1, 5);
  const expected = seqs.reduce((sum, seq) => {
    const event = syn.session.eventAt(seq);
    const message = event?.data?.message ?? event?.data ?? null;
    return sum + (message == null ? 0 : syn.meter.estimateMessage(message));
  }, 0);
  ok(typeof heuristicShadowedTokenCount === "function", "导出 heuristicShadowedTokenCount");
  if (typeof heuristicShadowedTokenCount === "function") {
    ok(heuristicShadowedTokenCount(syn.session, seqs, syn.meter) === expected,
      "逐条 estimateMessage 累加：" + expected);
    const rejects = (cost) => {
      try {
        heuristicShadowedTokenCount(syn.session, seqs, { estimateMessage: () => cost });
        return false;
      } catch (error) {
        return error?.message === "spine: invalid heuristic replacement price";
      }
    };
    ok(rejects(0), "非空消息零价拒绝");
    ok(rejects(-1), "负价拒绝");
    ok(rejects(1.5), "非安全整数拒绝");
    ok(rejects(Number.MAX_SAFE_INTEGER), "累加溢出拒绝");
  }
  const badSyn = makeSyntheticSession({ turns: 20, sessionId: "session-small-price-bad" });
  const ctx = ctxOf(badSyn);
  ctx.tokenMeter = { ...badSyn.meter, estimateMessage: () => 0 };
  const engine = new Engine(ctx, REC);
  installRawBackups(engine, badSyn.session);
  const { chunk } = pickSmall(badSyn);
  const agent = { session: badSyn.session, runMaintenance: async (job) => job(undefined) };
  let error = null;
  try { await engine.commitSelectedSpan(agent, chunk, undefined, { drain: true }); } catch (caught) { error = caught; }
  ok(error?.message === "spine: invalid heuristic replacement price", "非法价格在提交前抛错：" + error?.message);
  ok(!badSyn.events.some((e) => e.type === "compaction/prune" || e.type === "compaction/summary" || e.type === "compaction/start"),
    "非法价格不落任何压缩事件");
}

console.log("8. answeredRoute 门禁：未应答/宿主机无投影时回退 start+summary+end");
{
  const syn = makeSyntheticSession({ turns: 20, sessionId: "session-small-unanswered" });
  const engine = new Engine(ctxOf(syn), REC);
  installRawBackups(engine, syn.session);
  ok(typeof engine.answeredRouteState === "function", "引擎提供 answeredRouteState 门禁查询");
  if (typeof engine.answeredRouteState === "function") {
    ok((await engine.answeredRouteState(syn.session)) != null, "已应答路由投影返回 provider/model");
    engine.answeredRoute = null;
    ok((await engine.answeredRouteState(syn.session)) === null, "宿主机无 answeredRoute 投影时门禁为 false");
  }
  engine.answeredRoute = Promise.resolve({ stateOf: () => null });
  const { chunk } = pickSmall(syn);
  const agent = { session: syn.session, runMaintenance: async (job) => job(undefined) };
  await engine.commitSelectedSpan(agent, chunk, undefined, { drain: true });
  ok(!syn.events.some((e) => e.type === "compaction/prune"), "未应答不写 compaction/prune");
  ok(syn.events.some((e) => e.type === "compaction/start") && syn.events.some((e) => e.type === "compaction/summary") &&
    syn.events.some((e) => e.type === "compaction/end"), "未应答回退 start+summary+end 安全路径");
}

console.log("9. prune+replace 原子相邻、批失败无孤儿、投影对孤儿价格自愈");
{
  const syn = makeSyntheticSession({ turns: 20, sessionId: "session-small-atomic" });
  const engine = new Engine(ctxOf(syn), REC);
  installRawBackups(engine, syn.session);
  const { chunk } = pickSmall(syn);
  const agent = { session: syn.session, runMaintenance: async (job) => job(undefined) };
  const beforeEvents = syn.events.length;
  const beforeSurface = JSON.stringify(syn.session.surface.nodes);
  const realAppend = syn.session.append.bind(syn.session);
  let attempts = 0;
  syn.session.append = (first, ...rest) => {
    if (Array.isArray(first) && attempts++ === 0) throw new Error("simulated batch failure");
    return realAppend(first, ...rest);
  };
  let error = null;
  try { await engine.commitSelectedSpan(agent, chunk, undefined, { drain: true }); } catch (caught) { error = caught; }
  ok(error?.message === "simulated batch failure", "批提交失败向上抛：" + error?.message);
  if (error?.message === "simulated batch failure") {
    ok(syn.events.length === beforeEvents && JSON.stringify(syn.session.surface.nodes) === beforeSurface,
      "批失败原子回滚：无 prune/replace 事件，表面不变");
    const committed = await engine.commitSelectedSpan(agent, chunk, undefined, { drain: true });
    ok(committed !== false, "同一切段重试成功");
    const prune = syn.events.find((e) => e.type === "compaction/prune");
    const replace = syn.events.find((e) => e.type === "user/message" && e.data?.source?.kind === "spine-checkpoint");
    ok(Boolean(prune) && Boolean(replace) && replace.seq === prune.seq + 1,
      "compaction/prune 与 replace 事件号相邻：" + prune?.seq + "/" + replace?.seq);
  }
  const def = spineProjectionDefinition({});
  let state = def.init({ id: "heal" });
  state = def.apply(state, { type: "compaction/prune", seq: 1, time: 1,
    data: { shadowedRange: { start: 1, end: 1 }, shadowedSeqs: [1], shadowedTokenCount: 5 } });
  ok(Boolean(state.pending?.__prune__), "prune 先记下待定价格");
  state = def.apply(state, { type: "step/start", seq: 2, time: 2, data: { turn: 1, step: 1 } });
  ok(!state.pending?.__prune__, "下一个非 replace 事件清掉孤儿价格，不长期悬挂");
  state = def.apply(state, { type: "user/message", seq: 3, time: 3,
    data: { source: { kind: "spine-checkpoint", compactionId: "orphan-next", knife: "small" },
      content: [{ type: "text", text: "x" }] } });
  ok(state.cuts.at(-1)?.tokens === 0, "孤儿 prune 不会被后续无关卡片误消费");
}

console.log("10. 最新长用户回合不被截进卡（用户原话保留在 live context）");
{
  const syn = makeSyntheticSession({ turns: 20, sessionId: "session-small-long-latest-user" });
  const longText = "用户最终指令：保留 1.7.7 版本，停止自动重试，恢复 MD 记录，不得 push/publish。" +
    "这是很长的用户说明。".repeat(150) + "最后一句：保留所有结论。";
  syn.session.append("user/message", { role: "user", content: [{ type: "text", text: longText }] });
  const nodes = syn.session.surface.nodes;
  const latestUser = nodes.at(-1);
  const { chunk } = pickSmall(syn);
  const after = syn.session.surface.nodes;
  const s = chunk ? after.indexOf(chunk.start) : -1;
  const e = chunk ? after.indexOf(chunk.end) : -1;
  const li = after.indexOf(latestUser);
  ok(chunk && s >= 0 && e >= s, "长最新用户消息下仍能出小刀");
  ok(li >= 0 && !(s <= li && li <= e), "最新长用户回合不在被切范围：" + latestUser + " in " + s + ".." + e);
  ok(after.includes(latestUser) && JSON.stringify(syn.session.eventAt(latestUser)).includes("最后一句：保留所有结论"),
    "最新长用户消息原文仍在 surface/live context");
}

console.log("\n通过 " + pass + " / 失败 " + fail);
if (fail) process.exitCode = 1;
