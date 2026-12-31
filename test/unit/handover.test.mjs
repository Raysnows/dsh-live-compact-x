/**
 * 大刀（批尾切）的排队、自愈、空闲执行与失败重排：
 *  - pre-step 的 compactIfNeeded 按当前对话量重新判大刀线（宿主重启丢 pending 也能自愈），
 *    并就地执行我们自己的 runBigCut；切成了就不再让宿主官方整段压一遍；
 *  - 空闲时立刻执行排队的大刀，不必等下一轮用户消息；忙（runMaintenance 拒绝）时保留 pending；
 *  - 失败（缺原文备份 / 摘要报错）保留 pending 并改成 1 分钟后重试，同时让宿主官方兜底；
 *  - 手动 /compact 仍走官方（compactNow）。
 *
 * 跑法：node --experimental-loader ./test/fixtures/host-loader.mjs test/unit/handover.test.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTemp } from "../fixtures/temp.mjs";
import { KEY_GOAL_TEXT, MODEL_GUARD_MESSAGES } from "../fixtures/model-guard.mjs";

const work = makeTemp("spine-handover-");
process.env.DSH_HOME = join(work, ".dsh");
process.env.SPINE_SETTINGS_FILE = join(work, "spine-settings.json");
process.env.SPINE_PRESETS_FILE = join(work, "spine-presets.json");
process.env.SPINE_SWITCH_FILE = join(work, "spine-switch.json");
process.env.SPINE_SHADOW_DIR = join(work, "shadow");
delete process.env.SPINE_OFFICIAL_SCRIPT;
writeFileSync(process.env.SPINE_SETTINGS_FILE, JSON.stringify({ officialAbove: 270000, officialCooldownMs: 1200000 }));
writeFileSync(process.env.SPINE_SWITCH_FILE, JSON.stringify({ enabled: true, disabled: [] }));

const host = await import("@deepseek-ai/dsh-compaction-basic");
let superPressureCalls = 0;
let superCompactNowCalls = 0;
host.BasicCompactionEngine.prototype.compactIfNeeded = async function () { superPressureCalls += 1; return null; };
host.BasicCompactionEngine.prototype.compactNow = async function () { superCompactNowCalls += 1; return null; };
host.BasicCompactionEngine.prototype.summarize = async function () {
  return { summary: [{ type: "text", text: "MODEL SUMMARY" }], provider: "host", model: "host-model", rawOutput: [] };
};

const { default: Engine } = await import("../../src/engine/index.js");
const { officialHandoverDue } = await import("../../src/engine/policy.js");
const { DEFAULTS } = await import("../../src/config/settings.js");
const { makeSyntheticSession, installRawBackups } = await import("../fixtures/synthetic-session.mjs");

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };
const quiet = { debug() {}, info() {}, warn() {}, error() {} };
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
function makeAgent(syn, runMaintenance = async (job) => job(undefined)) {
  return { session: syn.session, runMaintenance };
}
const readDecisions = () => {
  try {
    return readFileSync(join(process.env.SPINE_SHADOW_DIR, "spine-decisions.jsonl"), "utf8")
      .split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  } catch { return []; }
};
const lastCut = () => readDecisions().filter((r) => r.phase === "cut" && r.result === "committed" && r.big === true).pop();

console.log("1. officialHandoverDue：过线 + 冷却到了才算 due");
{
  ok(officialHandoverDue({ conversationTokens: 270000, officialAbove: 270000, lastOfficialAt: 0, cooldownMs: 1200000, now: 5000000 }) === true, "刚好压线 = due");
  ok(officialHandoverDue({ conversationTokens: 269999, officialAbove: 270000, lastOfficialAt: 0, cooldownMs: 0, now: 5000000 }) === false, "差 1 token = 不到");
  ok(officialHandoverDue({ conversationTokens: 300000, officialAbove: 0, lastOfficialAt: 0, cooldownMs: 0, now: 5000000 }) === false, "大刀线 0 = 关");
  ok(officialHandoverDue({ conversationTokens: 300000, officialAbove: 270000, lastOfficialAt: 4000000, cooldownMs: 1200000, now: 5000000 }) === false, "冷却中（差 0.2M）");
  ok(officialHandoverDue({ conversationTokens: 300000, officialAbove: 270000, lastOfficialAt: 3800000, cooldownMs: 1200000, now: 5000000 }) === true, "冷却刚好到点 = due");
  ok(officialHandoverDue() === false, "空入参 false");
}

console.log("2. 宿主重启丢了 pending：pre-step 自愈并执行我们自己的批尾切，不再叫 super 整段压");
{
  superPressureCalls = 0;
  const syn = makeSyntheticSession({ turns: 50, sessionId: "session-handover-prestep" });
  const engine = new Engine(makeCtx(syn), { ...BIG_SETTINGS, officialScript: 1 });
  installRawBackups(engine, syn.session);
  const agent = makeAgent(syn);
  const state = engine.stateFor(agent);
  const beforeNodes = [...syn.session.surface.nodes];
  await engine.compactIfNeeded(agent, "pressure", new AbortController().signal);
  const recs = readDecisions();
  const deferred = recs.filter((r) => r.phase === "big-cut" && r.result === "deferred" && r.via === "pre-step").pop();
  ok(Boolean(deferred), "记下 pre-step 自愈的 deferred（" + (deferred && deferred.reason) + "）");
  ok(deferred && deferred.conversationTokens === 276440 && deferred.reason === "above-official-line", "对话量 / 原因对：" + (deferred && deferred.conversationTokens));
  ok(state.lastOfficialAt > 0, "lastOfficialAt 记上了（冷却从现在算）");
  const rec = lastCut();
  ok(Boolean(rec) && rec.via === "pre-step" && rec.big === true, "大刀真的切成，记录 via=pre-step");
  ok(!state.handoverPending && state.handoverBusy === false, "pending 清掉，busy 复位");
  ok(superPressureCalls === 0, "切成了就不再调 super.compactIfNeeded（不整段重写）");
  const afterNodes = syn.session.surface.nodes;
  const replace = syn.session.ops.find((op) => op.meta?.surfaceOp?.op === "replace");
  const startIdx = beforeNodes.indexOf(replace?.meta?.surfaceOp?.startSeq);
  ok(startIdx > 1 && afterNodes.slice(0, startIdx).every((seq, i) => seq === beforeNodes[i]), "pre-step 这一刀前缀原样不动（" + startIdx + " 个节点）");
}

console.log("3. 没过线 / 冷却中 / 大刀关着：不自愈，照常交给宿主判断");
{
  superPressureCalls = 0;
  const below = makeSyntheticSession({ turns: 10, sessionId: "session-handover-below" });
  const e1 = new Engine(makeCtx(below), { ...BIG_SETTINGS, officialScript: 1 });
  const a1 = makeAgent(below);
  const s1 = e1.stateFor(a1);
  const deferredBefore = readDecisions().filter((r) => r.via === "pre-step" && r.phase === "big-cut").length;
  await e1.compactIfNeeded(a1, "pressure", new AbortController().signal);
  ok(!s1.handoverPending && readDecisions().filter((r) => r.via === "pre-step" && r.phase === "big-cut").length === deferredBefore, "低于大刀线：不自愈、不出刀");
  ok(superPressureCalls === 1, "低于大刀线时照常调 super.compactIfNeeded（宿主自己判断）");

  superPressureCalls = 0;
  const coolingSyn = makeSyntheticSession({ turns: 50, sessionId: "session-handover-cooling" });
  const e2 = new Engine(makeCtx(coolingSyn), { ...BIG_SETTINGS, officialScript: 1 });
  const a2 = makeAgent(coolingSyn);
  const s2 = e2.stateFor(a2);
  s2.lastOfficialAt = Date.now();
  await e2.compactIfNeeded(a2, "pressure", new AbortController().signal);
  ok(!s2.handoverPending && superPressureCalls === 1, "冷却中：不自愈，也不出刀");

  superPressureCalls = 0;
  const offSyn = makeSyntheticSession({ turns: 50, sessionId: "session-handover-off" });
  const e3 = new Engine(makeCtx(offSyn), { ...BIG_SETTINGS, officialAbove: 0, officialScript: 1 });
  const a3 = makeAgent(offSyn);
  const s3 = e3.stateFor(a3);
  await e3.compactIfNeeded(a3, "pressure", new AbortController().signal);
  ok(!s3.handoverPending && superPressureCalls === 1, "officialAbove=0：不自愈，不出刀");
}

console.log("4. 空闲时立刻执行排队的大刀（不用等下一轮用户消息）");
{
  const syn = makeSyntheticSession({ turns: 50, sessionId: "session-handover-idle" });
  const engine = new Engine(makeCtx(syn), { ...BIG_SETTINGS, officialScript: 1 });
  installRawBackups(engine, syn.session);
  const agent = makeAgent(syn);
  const state = engine.stateFor(agent);
  state.handoverPending = "above-official-line";
  const ran = await engine.tryRunHandover(agent);
  ok(ran === true, "runBigCut 通过 runMaintenance 执行成功");
  ok(!state.handoverPending, "成功后 pending 清掉");
  ok(state.lastOfficialAt > 0, "lastOfficialAt 刷新");
  ok(state.handoverBusy === false, "busy 标志复位");
  const rec = lastCut();
  ok(Boolean(rec) && rec.via === "idle" && rec.reason === "above-official-line", "一条 via=idle 的 big cut committed");
}

console.log("5. 忙（runMaintenance 拒绝）时保留 pending，下一次再试");
{
  const syn = makeSyntheticSession({ turns: 10, sessionId: "session-handover-busy" });
  const engine = new Engine(makeCtx(syn), { ...BIG_SETTINGS, officialScript: 1 });
  const busyAgent = makeAgent(syn, async () => { throw new Error("agent \"x\" already has active work"); });
  const state = engine.stateFor(busyAgent);
  state.handoverPending = "above-official-line";
  const cutsBefore = readDecisions().filter((r) => r.phase === "cut" && r.big === true).length;
  const ran = await engine.tryRunHandover(busyAgent);
  ok(ran === false, "busy 返回 false");
  ok(state.handoverPending === "above-official-line", "pending 还在，等下一次 idle / pre-step");
  ok(state.handoverBusy === false, "busy 标志复位");
  ok(readDecisions().filter((r) => r.phase === "cut" && r.big === true).length === cutsBefore, "没有误记一刀");
  // code=busy 也当忙处理
  const busyAgent2 = makeAgent(syn, async () => { const e = new Error("busy"); e.code = "busy"; throw e; });
  const state2 = engine.stateFor(busyAgent2);
  state2.handoverPending = "above-official-line";
  ok((await engine.tryRunHandover(busyAgent2)) === false && state2.handoverPending === "above-official-line", "code=busy 同样保留 pending");
}

console.log("6. 失败（缺原文备份）：保留 pending，改成 1 分钟后重试；宿主官方仍兜底");
{
  superPressureCalls = 0;
  const syn = makeSyntheticSession({ turns: 50, sessionId: "session-handover-fail" });
  const engine = new Engine(makeCtx(syn), { ...BIG_SETTINGS, officialScript: 1 });
  // 故意不装原文备份：commitSelectedSpan 会抛 raw backup missing
  const agent = makeAgent(syn);
  const state = engine.stateFor(agent);
  await engine.compactIfNeeded(agent, "pressure", new AbortController().signal);
  ok(state.handoverPending === "above-official-line", "失败后 pending 重排");
  const waited = Date.now() - Number(state.lastOfficialAt || 0);
  ok(Math.abs(waited - (1200000 - 60000)) < 5000, "冷却改成 1 分钟后重试（已等 " + Math.round(waited / 1000) + "s）");
  ok(superPressureCalls === 1, "失败时照常让 super.compactIfNeeded 兜底（" + superPressureCalls + "）");
  const failed = readDecisions().filter((r) => r.phase === "cut" && r.result === "failed" && r.big === true).pop();
  ok(Boolean(failed) && /raw backup missing/i.test(failed.reason || ""), "记下 big cut failed 原因：" + (failed && failed.reason));
  const before = [...syn.session.surface.nodes];
  ok(before.length === 151, "失败时表面没被改动（仍 151 个节点）");

  // 失败后重试成功：1 分钟闸门未到不空转；到点后装上备份再跑一次
  state.handoverPending = "above-official-line";
  ok((await engine.tryRunHandover(agent)) === false && state.handoverPending === "above-official-line", "重试闸门未到：空闲重试不立刻空转");
  state.bigRetryAfter = 0;
  installRawBackups(engine, syn.session);
  const ran = await engine.tryRunHandover(agent);
  ok(ran === true && !state.handoverPending && Boolean(lastCut()), "失败后下一次空闲重试成功");
}

console.log("7. 空闲时 kickHandoverWhenIdle 会安排执行；没有 pending 不重复");
{
  const syn = makeSyntheticSession({ turns: 10, sessionId: "session-handover-kick" });
  const engine = new Engine(makeCtx(syn), { ...BIG_SETTINGS, officialScript: 1 });
  const agent = makeAgent(syn);
  const state = engine.stateFor(agent);
  state.handoverPending = "above-official-line";
  let calls = 0;
  engine.runBigCut = async () => { calls += 1; return true; };
  engine.kickHandoverWhenIdle(agent);
  await new Promise((resolve) => setImmediate(resolve));
  ok(calls === 1 && !state.handoverPending, "scheduleImmediate 之后执行了一次：" + calls);
  engine.kickHandoverWhenIdle(agent);
  await new Promise((resolve) => setImmediate(resolve));
  ok(calls === 1, "没有 pending 时 kick 不重复执行");
}

console.log("8. 手动 /compact 仍走官方 compactNow");
{
  superCompactNowCalls = 0;
  const syn = makeSyntheticSession({ turns: 10, sessionId: "session-handover-manual" });
  const engine = new Engine(makeCtx(syn), { ...BIG_SETTINGS, officialScript: 1 });
  const agent = makeAgent(syn);
  await engine.compactNow(agent);
  ok(superCompactNowCalls === 1, "compactNow 仍委托宿主官方压缩（" + superCompactNowCalls + "）");
}

console.log("9. 没切成（runBigCut 返回 false）不能吃掉整段冷却：pending 保留、1 分钟后重试");
{
  superPressureCalls = 0;
  const syn = makeSyntheticSession({ turns: 50, sessionId: "session-handover-no-cut" });
  const engine = new Engine(makeCtx(syn), { ...BIG_SETTINGS, officialScript: 1 });
  const agent = makeAgent(syn);
  const state = engine.stateFor(agent);
  engine.runBigCut = async () => false;
  await engine.compactIfNeeded(agent, "pressure", new AbortController().signal);
  ok(state.handoverPending === "above-official-line", "没切成后 pending 仍保留");
  const waited = Date.now() - Number(state.lastOfficialAt || 0);
  ok(Math.abs(waited - (1200000 - 60000)) < 5000, "冷却改成约 1 分钟后重试（已等 " + Math.round(waited / 1000) + "s）");
  ok(superPressureCalls === 1, "没切成时照常让 super.compactIfNeeded 兜底");

  ok(state.bigRetryAfter > Date.now(), "失败后设了约 1 分钟的重试闸门");
  const idleState = engine.stateFor(agent);
  idleState.lastOfficialAt = Date.now();
  idleState.handoverPending = "above-official-line";
  ok((await engine.tryRunHandover(agent)) === false && idleState.handoverPending === "above-official-line", "重试闸门未到：空闲入口不重复空转，pending 保留");
  idleState.bigRetryAfter = 0;
  const ran = await engine.tryRunHandover(agent);
  const idleWaited = Date.now() - Number(idleState.lastOfficialAt || 0);
  ok(ran === false && idleState.handoverPending === "above-official-line", "空闲入口没切成也保留 pending");
  ok(Math.abs(idleWaited - (1200000 - 60000)) < 5000, "空闲入口同样改成约 1 分钟后重试（已等 " + Math.round(idleWaited / 1000) + "s）");
  ok(idleState.bigRetryAfter > Date.now(), "空闲入口失败同样设了重试闸门");
}

console.log("10. 真实摘要 usage 写入事件与决策日志；cut-feedback 不再被 request/header reason=series 误跳过");
{
  const prevSummarize = host.BasicCompactionEngine.prototype.summarize;
  let calls = 0;
  host.BasicCompactionEngine.prototype.summarize = async function () {
    calls += 1;
    return {
      summary: [{ type: "text", text: "MODEL SUMMARY: 故意改写用户要求（不含原话）。" }],
      provider: "host", model: "host-model", rawOutput: [], llmStreamCall: true,
      usage: { inputTokens: 1200, outputTokens: 300, cacheReadTokens: 4000, cacheWriteTokens: 100 },
    };
  };
  try {
    const sid = "session-handover-usage";
    const syn = makeSyntheticSession({ turns: 50, sessionId: sid });
    const engine = new Engine(makeCtx(syn), { ...BIG_SETTINGS, officialScript: 0 });
    installRawBackups(engine, syn.session);
    const agent = makeAgent(syn);
    const state = engine.stateFor(agent);
    state.handoverPending = "above-official-line";
    const ran = await engine.tryRunHandover(agent);
    ok(ran === true && calls === 1, "模型档大刀切成且只调一次模型");
    const summaryEvent = syn.events.find((e) => e.type === "compaction/summary");
    const usage = summaryEvent?.data?.usage;
    ok(summaryEvent && !syn.events.some((e) => e.type === "compaction/prune"),
      "模型摘要路径仍写 compaction/summary，不走 compaction/prune");
    ok(syn.events.some((e) => e.type === "compaction/start") && syn.events.some((e) => e.type === "compaction/end"),
      "模型摘要路径保留 compaction/start + end 生命周期");
    ok(usage && usage.inputTokens === 1200 && usage.outputTokens === 300 && usage.cacheReadTokens === 4000 && usage.cacheWriteTokens === 100,
      "compaction/summary 事件写入真实 usage：" + JSON.stringify(usage));
    ok(summaryEvent?.data?.llmStreamCall === true, "compaction/summary 事件标了 llmStreamCall");
    const checkpointEvent = syn.events.find((e) => e.type === "user/message" && e.data?.source?.kind === "spine-checkpoint");
    ok(JSON.stringify(checkpointEvent?.data?.content || []).includes("必须保留 export 字段与端口"),
      "模型摘要卡确定性前置保留用户原话");
    const cpText = (checkpointEvent?.data?.content || []).map((b) => b?.text || "").join("");
    ok(cpText.includes("必须保留 export 字段与端口") && cpText.includes("故意改写用户要求") &&
      cpText.indexOf("必须保留 export 字段与端口") < cpText.indexOf("故意改写用户要求"),
    "模型正文改写用户话时，兜底原文仍在前且未被替换");
    const rows = readDecisions().filter((r) => r.sid === sid);
    const usable = rows.find((r) => r.phase === "official-summary" && r.result === "usable");
    ok(usable?.summaryUsage?.inputTokens === 1200 && usable?.summaryUsage?.outputTokens === 300,
      "official-summary usable 决策日志带 summaryUsage：" + JSON.stringify(usable?.summaryUsage));
    const cut = rows.find((r) => r.phase === "cut" && r.result === "committed" && r.big === true);
    ok(cut?.summaryUsage?.cacheReadTokens === 4000 && cut?.summaryUsage?.cacheWriteTokens === 100 &&
      Number.isFinite(cut?.prefixTokens) && Number.isFinite(cut?.cardTokens) && Number.isFinite(cut?.rewriteTokens),
      "大刀决策日志带 summaryUsage 与重算面指标：" + JSON.stringify({ usage: cut?.summaryUsage, prefix: cut?.prefixTokens, card: cut?.cardTokens, rewrite: cut?.rewriteTokens }));

    // 压缩后宿主重发 request/header 且 reason="series" 不应再让反馈被跳过
    engine.noteCutFeedback(syn.session, { type: "request/header", data: { reason: "series" } });
    ok(state.feedbackDirty === false, "request/header reason=series 不标脏");
    const pending = state.pendingFeedback;
    ok(pending && pending.saved > 0, "大刀后留有 pendingFeedback");
    const expected = Math.max(0, pending.before - pending.saved);
    engine.noteCutFeedback(syn.session, { type: "assistant/message", data: { usage: { inputTokens: 5000, cacheReadTokens: Math.max(0, expected - 5000) } } });
    const fb = readDecisions().filter((r) => r.sid === sid && r.phase === "cut-feedback").pop();
    ok(fb && !fb.skipped && fb.extraMiss === 5000 && fb.cutAt === pending.at, "下一条 assistant/message 写出带 extraMiss 的真实反馈：" + JSON.stringify(fb));

    // 但切后真的又出现新的 compaction 事件，仍应标脏并跳过
    state.pendingFeedback = pending;
    state.feedbackDirty = false;
    engine.noteCutFeedback(syn.session, { type: "compaction/summary" });
    ok(state.feedbackDirty === true, "新的 compaction/* 事件仍标脏");
    engine.noteCutFeedback(syn.session, { type: "assistant/message", data: { usage: { inputTokens: 5000, cacheReadTokens: 4000 } } });
    const skipped = readDecisions().filter((r) => r.sid === sid && r.phase === "cut-feedback").pop();
    ok(skipped && skipped.skipped === "series-changed", "真正的 series 变化才被跳过：" + JSON.stringify(skipped?.skipped));
  } finally {
    host.BasicCompactionEngine.prototype.summarize = prevSummarize;
  }
}

console.log("11. 模型摘要护栏（2ad2e7c4 夹具）：大卡下保留旧长用户目标 seq106190 全文");
{
  const syn = makeSyntheticSession({ turns: 2, sessionId: "session-handover-guard" });
  const engine = new Engine(makeCtx(syn), { ...BIG_SETTINGS, officialScript: 0 });
  installRawBackups(engine, syn.session);
  engine.summarize = async () => ({
    summary: [{ type: "text", text: "MODEL SUMMARY: 模型正文自己改写，不用它兜底。" }],
    provider: "host", model: "host-model", rawOutput: [],
  });
  const seqs = MODEL_GUARD_MESSAGES.map((message) => syn.session.append("user/message", {
    role: "user",
    content: message.content,
    source: message.source,
  }).seq);
  syn.session.append("user/message", {
    role: "user",
    content: [{ type: "text", text: "最新用户消息：保留在 live context。" }],
    source: { kind: "user" },
  });
  const agent = makeAgent(syn);
  const chunk = {
    start: seqs[0],
    end: seqs.at(-1),
    tokens: 60000,
    prefix: 1000,
    card: { ok: true, text: "MODEL SUMMARY", rawPaths: [] },
  };
  await engine.commitSelectedSpan(agent, chunk, undefined, {});
  const checkpointEvent = syn.events.find((e) => e.type === "user/message" && e.data?.source?.kind === "spine-checkpoint");
  const text = (checkpointEvent?.data?.content || []).map((block) => String(block?.text || "")).join("\n");
  const norm = (s) => String(s).replace(/\s+/g, "");
  ok(norm(text).includes(norm(KEY_GOAL_TEXT)), "模型摘要卡确定性前置保留 seq106190 987 字目标全文",
    "len=" + text.length + " hasSeq=" + text.includes("seq 106190"));
  ok(!text.includes("已按关键行节选"), "护栏不再把旧长用户目标压成关键行节选");
}

console.log("\n通过 " + pass + " / 失败 " + fail);
if (fail) process.exitCode = 1;
