/**
 * 对抗测试：小刀 / 中刀 / 大刀 在推荐档（用户本机同款参数）下必须各司其职。
 *  - 小刀：48k–大刀线内能出、不调模型、段长合法、不碰最新用户消息；
 *  - 中刀：deepCutAbove=120k 打开后真的能触发（修复旧 drain 否决导致永久不生效）；
 *          合并时走本地卡片不调模型；关闭/冷却时不触发；无卡时不异常；
 *  - 大刀：过 270k 用当前模型写摘要，只记大刀；几十 k 的小口子绝不用模型冒充大刀；
 *  - 过时 pending 掉回线下时清掉，不补刀。
 *
 * 跑法：node --experimental-loader ./test/fixtures/host-loader.mjs test/unit/adversarial.test.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTemp } from "../fixtures/temp.mjs";

const work = makeTemp("spine-adversarial-");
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
  return { summary: [{ type: "text", text: "MODEL SUMMARY: 只重写这一大段，保留前缀。" }], provider: "host", model: "host-model", rawOutput: [] };
};
const { default: Engine, selectNewestChunk } = await import("../../src/engine/index.js");
const { DEFAULTS } = await import("../../src/config/settings.js");
const { lastPolicyVerdict, resetPolicyVerdict, mergeEligible } = await import("../../src/engine/policy.js");
const { makeSyntheticSession, installRawBackups, makeToolText, DEFAULT_SYSTEM_TOKENS } = await import("../fixtures/synthetic-session.mjs");

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };
const quiet = { debug() {}, info() {}, warn() {}, error() {} };
// 与用户本机生效配置一致：中刀 120k 打开，大刀 270k，模型档大刀。
const REC = {
  ...DEFAULTS, minTokens: 48000, keepRounds: 3, keepRoundTokens: 48000, chunkMin: 8000, chunkMax: 32000,
  pointerTokens: 32000, minNetGain: 8000, paybackSteps: 8, spanBandRatio: 0.06, burstCuts: 2,
  officialAbove: 270000, officialCooldownMs: 1200000, bigGate: 650000, officialScript: 0, scriptEngine: 1,
  deepCutAbove: 120000, strictHostContext: 0, mergeMaxSpan: 4, mergeBreakEven: 2, mergeCooldownMs: 300000,
};
const ctxOf = (syn) => ({
  logger: quiet, tokenMeter: syn.meter, effect: (fn) => (typeof fn === "function" ? fn() : () => {}),
  on: () => () => {}, registry: { values: () => [] }, sessions: { flush: async () => {} },
});
const agentOf = (syn) => ({ session: syn.session, runMaintenance: async (job) => job(undefined) });
const decisions = (sid) => {
  try {
    return readFileSync(join(process.env.SPINE_SHADOW_DIR, "spine-decisions.jsonl"), "utf8")
      .split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } })
      .filter((r) => r && (!sid || r.sid === sid));
  } catch { return []; }
};
const addCard = (syn, id, startSeq, endSeq) => {
  syn.session.append("user/message", {
    role: "user",
    content: [{ type: "text", text: "Spine extract.\n旧卡片 " + id + "：摘要保留 constraint 与结论。" }],
    source: { kind: "spine-checkpoint", compactionId: "probe-" + id, knife: "small" },
  }, { surfaceOp: { op: "replace", startSeq, endSeq }, sourceEventSeqs: [startSeq, endSeq] });
};
const makeEngine = (syn) => {
  const engine = new Engine(ctxOf(syn), REC);
  installRawBackups(engine, syn.session);
  return engine;
};

console.log("1. 小刀对抗：48k–大纲线内多个体量都能出，零模型调用，不碰最新用户消息");
for (const turns of [9, 16, 28, 44]) {
  const sid = "adv-small-" + turns;
  const syn = makeSyntheticSession({ turns, sessionId: sid });
  const m = syn.meter.measure(syn.session);
  const conv = m.totalTokens - DEFAULT_SYSTEM_TOKENS;
  hostCalls.length = 0;
  resetPolicyVerdict();
  const chunk = selectNewestChunk(syn.session, m, sid, {
    settings: REC, engine: "cloud", jobs: [], calls: new Map(), rawLookup: () => undefined,
    totalTokens: conv, drain: true, recentRewriteTokens: 0,
  });
  const nodes = syn.session.surface.nodes;
  const s = chunk ? nodes.indexOf(chunk.start) : -1;
  const e = chunk ? nodes.indexOf(chunk.end) : -1;
  const lastUser = nodes.reduce((found, seq, i) => syn.session.eventAt(seq)?.type === "user/message" ? i : found, -1);
  const cardTokens = chunk ? Math.ceil((chunk.card?.text || "").length / 3.5) : 0;
  ok(conv >= REC.minTokens && conv < REC.officialAbove, "turns=" + turns + " 在 48k–270k 之间：" + conv);
  ok(chunk && chunk.big !== true && chunk.merge !== true, "出的是小刀，不是大刀/中刀");
  ok(chunk && chunk.tokens >= REC.chunkMin && chunk.tokens <= REC.chunkMax, "段长合法：" + (chunk && chunk.tokens));
  ok(chunk && chunk.tokens - cardTokens >= REC.minNetGain, "净收益过门槛：" + (chunk && (chunk.tokens - cardTokens)));
  ok(s >= 0 && lastUser >= 0 && !(s <= lastUser && lastUser <= e), "不把最新用户消息切进卡");
  ok(s >= 0 && syn.session.__pairingBefore(nodes[s]) && syn.session.__pairingAfter(nodes[e]), "起止工具对平衡");
  ok(hostCalls.length === 0, "小刀不调用当前模型");
  ok(lastPolicyVerdict()?.allow === true && lastPolicyVerdict()?.payback <= REC.paybackSteps, "小刀回本 ≤ 8 步：" + lastPolicyVerdict()?.payback);
}
console.log("1b. 回本核算：总量必须含 system 开销；12k 大尾巴时该拒就拒，不靠少算 system 放水");
{
  const syn = makeSyntheticSession({ turns: 16, sessionId: "adv-acct" });
  const m = syn.meter.measure(syn.session);
  const conv = m.totalTokens - DEFAULT_SYSTEM_TOKENS;
  resetPolicyVerdict();
  const blocked = selectNewestChunk(syn.session, m, "adv-acct", {
    settings: REC, engine: "cloud", jobs: [], calls: new Map(), rawLookup: () => undefined,
    totalTokens: conv, tailTokens: 12000, drain: true, recentRewriteTokens: 0,
  });
  const v = lastPolicyVerdict();
  ok(blocked === null && v?.reason === "payback", "12k 尾巴重算 11.4k、净收益 10.6k → 回本 10.7 步 > 8，被拦：" + JSON.stringify({ payback: v?.payback, rewrite: v?.rewriteTokens, net: v?.netGain }));
  ok(v && v.rewriteTokens > 11000, "重写面含尾巴 + 卡片，不少算 system：" + v?.rewriteTokens);
}

console.log("1c. 回本核算：provider 用量高于逐节点估算时，小刀不被基线差误杀");
{
  const syn = makeSyntheticSession({ turns: 16, sessionId: "adv-usage-anchor" });
  const m = syn.meter.measure(syn.session);
  const conv = m.totalTokens - DEFAULT_SYSTEM_TOKENS;
  resetPolicyVerdict();
  const chunk = selectNewestChunk(syn.session, m, "adv-usage-anchor", {
    settings: REC, engine: "cloud", jobs: [], calls: new Map(), rawLookup: () => undefined,
    totalTokens: conv, policyTotalTokens: m.totalTokens + 50000, drain: true, recentRewriteTokens: 0,
  });
  const v = lastPolicyVerdict();
  ok(chunk && chunk.big !== true && chunk.merge !== true, "用量基线偏高仍出小刀，而不是被回本门槛误杀");
  ok(v?.allow === true && v?.reason === "ok", "回本按可改写的尾巴核算：" + JSON.stringify(v));
  ok(v && v.rewriteTokens < 12000, "重写面不含 provider 用量基线差：" + v?.rewriteTokens);
}

console.log("1d. cacheGuard 阈值按逐节点估算总量：provider 基线抬高时仍守住小前缀");
{
  const syn = makeSyntheticSession({ turns: 12, toolChars: 6000, systemTokens: 1000, sessionId: "adv-cache-baseline" });
  const m = syn.meter.measure(syn.session);
  const conv = m.totalTokens - 1000;
  const gap = 50000;
  resetPolicyVerdict();
  // paybackSteps=0 只让被测的 cacheGuard 决定；policyTotalTokens 模拟旧代码读 provider 基线的口径
  const chunk = selectNewestChunk(syn.session, m, "adv-cache-baseline", {
    settings: { ...REC, paybackSteps: 0 }, engine: "cloud", jobs: [], calls: new Map(), rawLookup: () => undefined,
    totalTokens: conv + gap, policyTotalTokens: m.totalTokens + gap, drain: true, recentRewriteTokens: 0,
  });
  const v = lastPolicyVerdict();
  ok(chunk === null, "前缀 5.6k 且逐节点总量 < 64k：不因 provider 基线抬高 total 而放行");
  ok(v?.allow === false && v?.reason === "cache-prefix", "cacheGuard 按 policyTotal 估算口径触发 cache-prefix：" + JSON.stringify(v));
}

console.log("2. 中刀对抗：deepCutAbove=120k 打开后真的触发，合并旧卡走本地卡不调模型");
{
  const sid = "adv-merge-on";
  const syn = makeSyntheticSession({ turns: 30, sessionId: sid });
  addCard(syn, "A", 1, 12);
  addCard(syn, "B", 13, 24);
  const beforeMeasure = syn.meter.measure(syn.session);
  const conv = beforeMeasure.totalTokens - DEFAULT_SYSTEM_TOKENS;
  const beforeNodes = syn.session.surface.nodes.length;
  hostCalls.length = 0;
  const engine = makeEngine(syn);
  const agent = agentOf(syn);
  await engine.finishTurn(agent, syn.session.snapshotEvents(), { skipCapture: true });
  const rows = decisions(sid);
  const small = rows.filter((r) => r.phase === "cut" && r.result === "committed" && !r.merge && !r.big);
  const merge = rows.filter((r) => r.phase === "cut" && r.result === "committed" && r.merge === true);
  const big = rows.filter((r) => r.phase === "cut" && r.result === "committed" && r.big === true);
  const cards = syn.session.surface.nodes.map((seq) => syn.session.eventAt(seq)).filter((ev) => ev?.data?.source?.kind === "spine-checkpoint");
  const mergeCard = cards.find((ev) => ev.data.source.knife === "merge");
  ok(conv >= REC.deepCutAbove && conv < REC.officialAbove, "对话过中刀线、未到大刀线：" + conv);
  ok(small.length >= 1, "第 0 刀先小刀（8k 尾巴回本 5.5 步 ≤ 8）：" + small.length);
  ok(merge.length >= 1, "中刀真的触发（" + merge.length + " 次）");
  ok(merge[0].pass >= 1 && (merge[0].tokens || merge[0].spanTokens) >= REC.chunkMin && merge[0].saved > 0, "中刀段长/节省为正：" + JSON.stringify({ pass: merge[0].pass, span: merge[0].tokens || merge[0].spanTokens, saved: merge[0].saved }));
  ok(big.length === 0, "未过大刀线不会记成大刀");
  ok(hostCalls.length === 0, "小刀 + 中刀全程没调用当前模型（中刀用本地卡）");
  ok(Boolean(mergeCard), "表面留下中刀卡（knife=merge）");
  ok(syn.session.surface.nodes.length < beforeNodes, "旧卡被合并，表面节点变少：" + beforeNodes + " -> " + syn.session.surface.nodes.length);
  const afterMeasure = syn.meter.measure(syn.session);
  ok(afterMeasure.totalTokens < beforeMeasure.totalTokens, "中刀后对话量下降：" + beforeMeasure.totalTokens + " -> " + afterMeasure.totalTokens);
  ok(mergeEligible({ startTokens: 150000, deepCutAbove: 120000, drain: true }) === true, "drain 模式下中刀资格不再被误杀");
}

console.log("2b. 中刀对抗：provider 用量基线高于逐节点估算时，合并旧卡不被基线差误杀");
{
  const sid = "adv-merge-baseline";
  const syn = makeSyntheticSession({ turns: 30, sessionId: sid });
  addCard(syn, "A", 1, 12);
  addCard(syn, "B", 13, 24);
  const m = syn.meter.measure(syn.session);
  const conv = m.totalTokens - DEFAULT_SYSTEM_TOKENS;
  const gap = 150000;
  resetPolicyVerdict();
  const chunk = selectNewestChunk(syn.session, m, sid, {
    settings: REC, engine: "cloud", jobs: [], calls: new Map(), rawLookup: () => undefined,
    totalTokens: conv + gap, policyTotalTokens: m.totalTokens + gap, merge: true, recentRewriteTokens: 0,
  });
  ok(chunk && chunk.merge === true, "provider 基线差 150k 时中刀仍出合并（旧代码把基线差算进重写面而拒）");
  ok(chunk && chunk.tokens >= REC.chunkMin && chunk.after > 0, "合并段长/尾巴正常：" + JSON.stringify({ tokens: chunk?.tokens, after: chunk?.after }));
}

console.log("3. 中刀对抗：关闭 / 冷却中 / 没有旧卡 都不乱触发，也不抛异常");
{
  // 关闭
  const sidOff = "adv-merge-off";
  const synOff = makeSyntheticSession({ turns: 30, sessionId: sidOff });
  addCard(synOff, "A", 1, 12);
  addCard(synOff, "B", 13, 24);
  hostCalls.length = 0;
  const engineOff = new Engine(ctxOf(synOff), { ...REC, deepCutAbove: 0 });
  installRawBackups(engineOff, synOff.session);
  await engineOff.finishTurn(agentOf(synOff), synOff.session.snapshotEvents(), { skipCapture: true });
  const rowsOff = decisions(sidOff);
  ok(!rowsOff.some((r) => r.phase === "cut" && r.result === "committed" && r.merge === true), "中刀关着（0）时不会触发");
  ok(hostCalls.length === 0, "关闭时也不调用模型");

  // 冷却中
  const sidCd = "adv-merge-cooldown";
  const synCd = makeSyntheticSession({ turns: 30, sessionId: sidCd });
  addCard(synCd, "A", 1, 12);
  addCard(synCd, "B", 13, 24);
  hostCalls.length = 0;
  const engineCd = makeEngine(synCd);
  const agentCd = agentOf(synCd);
  const stateCd = engineCd.stateFor(agentCd);
  stateCd.lastMergeAt = Date.now();
  await engineCd.finishTurn(agentCd, synCd.session.snapshotEvents(), { skipCapture: true });
  const rowsCd = decisions(sidCd);
  ok(!rowsCd.some((r) => r.phase === "cut" && r.result === "committed" && r.merge === true), "中刀冷却未过不触发");
  ok(hostCalls.length === 0, "冷却中仍不调用模型");

  // 没有旧卡
  const sidNo = "adv-merge-nocards";
  const synNo = makeSyntheticSession({ turns: 30, sessionId: sidNo });
  hostCalls.length = 0;
  const engineNo = makeEngine(synNo);
  let threw = null;
  try { await engineNo.finishTurn(agentOf(synNo), synNo.session.snapshotEvents(), { skipCapture: true }); } catch (error) { threw = error; }
  const rowsNo = decisions(sidNo);
  ok(threw === null, "没有旧卡时维护不抛异常：" + (threw && threw.message));
  ok(!rowsNo.some((r) => r.phase === "cut" && r.result === "committed" && r.merge === true), "没有旧卡不会硬造中刀");
  ok(hostCalls.length === 0, "没有旧卡也不会调用模型");
}

console.log("4. 大刀对抗：过 270k 正常大刀用模型一次、记 big，不冒充小刀/中刀；切完再切被增长门槛挡住");
{
  const sid = "adv-big-normal";
  const syn = makeSyntheticSession({ turns: 55, sessionId: sid });
  const beforeNodes = syn.session.surface.nodes.length;
  hostCalls.length = 0;
  const engine = makeEngine(syn);
  const agent = agentOf(syn);
  const before = syn.meter.measure(syn.session);
  const conv = before.totalTokens - DEFAULT_SYSTEM_TOKENS;
  await engine.finishTurn(agent, syn.session.snapshotEvents(), { skipCapture: true });
  const afterDefer = decisions(sid);
  ok(afterDefer.some((r) => r.phase === "big-cut" && r.result === "deferred" && r.reason === "above-official-line"), "过线先排队等大刀");
  ok(!afterDefer.some((r) => r.phase === "cut" && r.result === "committed"), "排队大刀前不先乱切小刀/中刀");
  const ran = await engine.tryRunHandover(agent);
  const rows = decisions(sid);
  const big = rows.filter((r) => r.phase === "cut" && r.result === "committed" && r.big === true);
  const smallOrMerge = rows.filter((r) => r.phase === "cut" && r.result === "committed" && r.big !== true);
  const card = syn.session.surface.nodes.map((seq) => syn.session.eventAt(seq)).find((ev) => ev?.data?.source?.kind === "spine-checkpoint" && ev.data.source.knife === "big");
  const afterMeasure = syn.meter.measure(syn.session);
  ok(conv >= REC.officialAbove, "对话确实过 270k：" + conv);
  ok(ran === true, "大刀执行成功");
  ok(big.length === 1, "只记 1 次大刀：" + big.length);
  ok(big[0].spanTokens >= Math.ceil(REC.officialAbove * 0.35), "大刀段长是真正的大刀（≥94.5k）：" + big[0].spanTokens);
  ok(big[0].summarizer === "model" && hostCalls.length === 1, "大刀用当前模型写摘要且只调一次：" + hostCalls.length);
  ok(Boolean(card), "大刀卡 knife=big");
  ok(smallOrMerge.length === 0, "这一刀没有被错记成小刀/中刀");
  ok(afterMeasure.totalTokens < before.totalTokens, "大刀后上下文下降：" + before.totalTokens + " -> " + afterMeasure.totalTokens);
  ok(afterMeasure.totalTokens - DEFAULT_SYSTEM_TOKENS < REC.officialAbove, "大刀后对话落回大刀线以下：" + (afterMeasure.totalTokens - DEFAULT_SYSTEM_TOKENS));
  ok(syn.session.surface.nodes.length < beforeNodes, "表面节点变少：" + beforeNodes + " -> " + syn.session.surface.nodes.length);
  const again = await engine.tryRunHandover(agent);
  ok(again === false, "刚切完没有 pending/增长不够，不会立刻再切大刀");
}

console.log("5. 大刀对抗：刚过线只能切几十 k 的小口子 → 拒绝大刀、零模型调用、不记 big，交给小刀");
{
  const sid = "adv-big-tiny";
  const syn = makeSyntheticSession({ turns: 25, sessionId: sid });
  syn.session.append("user/message", { role: "user", content: [{ type: "text", text: "最后第 25 轮：保留导出字段，继续。" }] });
  const cid = "call_25";
  syn.session.append("assistant/message", { message: { role: "assistant", content: [{ type: "text", text: "处理最后第 25 轮" }, { type: "tool-call", id: cid, name: "shell", arguments: "{}" }] } });
  syn.session.append("tool/result", { message: { role: "tool", toolCallId: cid, content: [{ type: "text", text: makeToolText(25, 700000) }] } });
  const m = syn.meter.measure(syn.session);
  const conv = m.totalTokens - DEFAULT_SYSTEM_TOKENS;
  hostCalls.length = 0;
  const engine = makeEngine(syn);
  const agent = agentOf(syn);
  const state = engine.stateFor(agent);
  state.handoverPending = "above-official-line";
  const beforeNodes = JSON.stringify(syn.session.surface.nodes);
  const ran = await engine.tryRunHandover(agent);
  const rows = decisions(sid);
  const skipped = rows.filter((r) => r.phase === "big-cut" && r.result === "skipped").pop();
  ok(conv > REC.officialAbove && conv < REC.officialAbove * 1.3, "刚过 270k 线：" + conv);
  ok(ran === false, "几十 k 的兜底被拒，没有切");
  ok(hostCalls.length === 0, "没有调用当前模型写大刀摘要");
  ok(!rows.some((r) => r.phase === "cut" && r.result === "committed" && r.big === true), "没有记成大刀");
  ok(skipped && skipped.reason === "below-big-size" && skipped.spanTokens < skipped.minBigSpan, "记录 below-big-size：" + JSON.stringify({ span: skipped && skipped.spanTokens, min: skipped && skipped.minBigSpan }));
  ok(state.handoverPending == null && state.bigSkipReason === "below-big-size", "pending 清掉、原因标明");
  ok(JSON.stringify(syn.session.surface.nodes) === beforeNodes, "表面一点没动");
}

console.log("6. 大刀对抗：过时 pending 对话已跌回线下 → 不补刀、不调模型、清 pending");
{
  const sid = "adv-big-stale";
  const syn = makeSyntheticSession({ turns: 10, sessionId: sid });
  hostCalls.length = 0;
  const engine = makeEngine(syn);
  const agent = agentOf(syn);
  const state = engine.stateFor(agent);
  state.handoverPending = "above-official-line";
  const ran = await engine.tryRunHandover(agent);
  const rows = decisions(sid);
  ok(ran === false && state.handoverPending == null && state.bigSkipReason === "below-line", "掉回线下后 pending 清掉并标 below-line");
  ok(hostCalls.length === 0, "过时 pending 不调用模型");
  ok(!rows.some((r) => r.phase === "cut" && r.result === "committed" && r.big === true), "没有大刀 committed");
}

console.log("\n通过 " + pass + " / 失败 " + fail);
if (fail) process.exitCode = 1;
