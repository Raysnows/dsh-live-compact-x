import { join } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";
import { cpSync, readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { makeTemp } from "../test/fixtures/temp.mjs";
import { makeSyntheticSession, installRawBackups, makeToolText } from "../test/fixtures/synthetic-session.mjs";

const work = makeTemp("spine-cache-sim-");
process.env.DSH_HOME = join(work, ".dsh");
process.env.SPINE_SHADOW_DIR = join(work, "shadow");
process.env.SPINE_SETTINGS_FILE = join(work, "spine-settings.json");
process.env.SPINE_PRESETS_FILE = join(work, "spine-presets.json");
process.env.SPINE_SWITCH_FILE = join(work, "spine-switch.json");
mkdirSync(process.env.SPINE_SHADOW_DIR, { recursive: true });
writeFileSync(process.env.SPINE_SETTINGS_FILE, "{}");
writeFileSync(process.env.SPINE_SWITCH_FILE, JSON.stringify({ enabled: true, disabled: [] }));

const host = await import("@deepseek-ai/dsh-compaction-basic");
let summaryCalls = 0;
host.BasicCompactionEngine.prototype.summarize = async function summarize(input) {
  summaryCalls += 1;
  return { summary: [{ type: "text", text: "MODEL SUMMARY: 这一段被批尾切压缩，保留硬事实。" }], provider: "stub", model: "stub-model", rawOutput: [] };
};
const SRC = fileURLToPath(new URL("../src", import.meta.url));
const HIT = 0.1;
const SYSTEM = 26000;
const LINE = 270000;
const OFFICIAL_POST_CONV = 100000;
const INITIAL_TURNS = 45;
const EXTRA_TURNS = 120;
const HORIZON_END = INITIAL_TURNS + EXTRA_TURNS;
const COLD_SUMMARY = process.argv.includes("--cold-summary");
const SUMMARY_EXTRA_TOKENS = 3000;
const settingsFile = process.env.SPINE_SETTINGS_FILE || join(homedir(), ".dsh", "spine-settings.json");
const userSettings = existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile, "utf8")) : {};

function addTurn(syn, turn) {
  const { session } = syn;
  session.append("user/message", { role: "user", content: [{ type: "text", text: "第 " + turn + " 轮：必须保留 export 字段与端口 " + (8000 + turn) + "；不要改上游适配层。继续处理 src/mod_" + turn + ".js 并保留结论。" }] });
  const callId = "simcall_" + turn;
  const assistant = session.append("assistant/message", { message: { role: "assistant", content: [
    { type: "text", text: "第 " + turn + " 轮结论：src/mod_" + turn + ".js 的导出问题已修复，测试通过，结论保持。" },
    { type: "tool-call", id: callId, name: "shell", arguments: JSON.stringify({ command: "npm test -- mod_" + turn }) },
  ] } });
  session.append("tool/result", { message: { role: "tool", toolCallId: callId, content: [{ type: "text", text: makeToolText(turn, 22000) }] } });
  return assistant.seq;
}

async function runProfile({ ratio, keepRounds, model = true }) {
  const copyRoot = join(work, "tree-r" + ratio + "-k" + keepRounds + (model ? "" : "-script"));
  cpSync(SRC, join(copyRoot, "src"), { recursive: true });
  const policyFile = join(copyRoot, "src/engine/policy.js");
  let policy = readFileSync(policyFile, "utf8");
  const re = /export const BIG_TAIL_TARGET_RATIO = [0-9.]+;/;
  if (!re.test(policy)) throw new Error("policy constant not found");
  policy = policy.replace(re, "export const BIG_TAIL_TARGET_RATIO = " + ratio + ";");
  writeFileSync(policyFile, policy);
  const mod = await import(pathToFileURL(join(copyRoot, "src/engine/index.js")).href);
  const { DEFAULTS } = await import(pathToFileURL(join(copyRoot, "src/config/settings.js")).href);
  const settings = { ...DEFAULTS, ...userSettings, officialAbove: LINE, keepRounds, keepRoundTokens: 48000, officialScript: model ? 0 : 1, chunkMin: 8000, chunkMax: 32000, minNetGain: 8000, scriptEngine: 1 };
  const syn = makeSyntheticSession({ turns: INITIAL_TURNS, sessionId: "cache-sim-" + ratio + "-" + keepRounds + "-" + (model ? "model" : "script") + "-" + Math.random().toString(36).slice(2, 8) });
  const quiet = { debug() {}, info() {}, warn() {}, error() {} };
  const ctx = { logger: quiet, tokenMeter: syn.meter, effect: (fn) => (typeof fn === "function" ? fn() : () => {}), on: () => () => {}, registry: { values: () => [] }, sessions: { flush: async () => {} } };
  const agent = { session: syn.session, runMaintenance: async (job) => job(undefined) };
  const engine = new mod.default(ctx, settings);
  installRawBackups(engine, syn.session);
  summaryCalls = 0;
  const startTotal = syn.meter.measure(syn.session).totalTokens;
  const startConv = startTotal - SYSTEM;
  let last = startTotal, baseCost = 0;
  for (let t = INITIAL_TURNS; t < HORIZON_END; t += 1) { addTurn(syn, t); const total = syn.meter.measure(syn.session).totalTokens; baseCost += HIT * last + (total - last); last = total; }
  const syn2 = makeSyntheticSession({ turns: INITIAL_TURNS, sessionId: "cache-sim-" + ratio + "-" + keepRounds + "-" + (model ? "model" : "script") + "-" + Math.random().toString(36).slice(2, 8) });
  const engine2 = new mod.default({ ...ctx, tokenMeter: syn2.meter }, settings);
  installRawBackups(engine2, syn2.session);
  const agent2 = { session: syn2.session, runMaintenance: async (job) => job(undefined) };
  let prev = syn2.meter.measure(syn2.session).totalTokens;
  let cost = 0, hitSum = 0, missSum = 0, growthMiss = 0, extraMainMiss = 0, summaryMiss = 0, offset = 0;
  const cuts = [];
  for (let t = INITIAL_TURNS; t < HORIZON_END; t += 1) {
    addTurn(syn2, t);
    installRawBackups(engine2, syn2.session);
    let total = syn2.meter.measure(syn2.session).totalTokens + offset;
    const conv = total - SYSTEM;
    let hit, miss, cutHere = null;
    if (conv >= LINE) {
      const beforeTotal = total;
      const ran = await engine2.runBigCut(agent2, undefined, { via: "sim", reason: "above-official-line" });
      const afterMeasured = syn2.meter.measure(syn2.session).totalTokens;
      if (ran) {
        const rec = (await import("node:fs")).readFileSync(join(process.env.SPINE_SHADOW_DIR, "spine-decisions.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.phase === "cut" && r.result === "committed" && r.big === true).pop();
        const prefix = rec.prefixTokens;
        const rTokens = rec.rewriteTokens;
        const span = rec.spanTokens;
        const trueAfter = beforeTotal - span + rec.cardTokens;
        offset = trueAfter - afterMeasured;
        total = trueAfter;
        hit = prefix;
        miss = total - prefix;
        hitSum += hit; missSum += miss;
        extraMainMiss += rTokens; growthMiss += 0;
        if (model) {
          const tailTokens = Math.max(0, rTokens - rec.cardTokens);
          const replayTokens = Math.max(0, beforeTotal - tailTokens);
          const summaryCost = COLD_SUMMARY ? span : HIT * replayTokens + SUMMARY_EXTRA_TOKENS;
          summaryMiss += summaryCost;
          cost += summaryCost;
        }
        cost += HIT * hit + miss;
        cutHere = { turn: t, beforeTotal, beforeConv: beforeTotal - SYSTEM, afterTotal: total, afterConv: total - SYSTEM, span, card: rec.cardTokens, tail: rec.rewriteTokens - rec.cardTokens, prefix, rewrite: rTokens, target: rec.targetTokens, saved: rec.saved, hitRatioAfter: +(prefix / total * 100).toFixed(1), minAfter: +(prefix / total * 100).toFixed(1) };
        cuts.push(cutHere);
      } else {
        total = afterMeasured + offset;
        hit = prev; miss = total - prev; hitSum += hit; missSum += miss; growthMiss += miss; cost += HIT * hit + miss;
      }
    } else {
      hit = prev; miss = total - prev; hitSum += hit; missSum += miss; growthMiss += miss; cost += HIT * hit + miss;
    }
    prev = total;
  }
  let prevO = startTotal, costO = 0, officialCuts = 0;
  for (let t = INITIAL_TURNS; t < HORIZON_END; t += 1) {
    const growth = 5529; // 与合成器近似的每轮增长（用真实差值更准，此处仅官方基线）
    let total = prevO + growth;
    if (total - SYSTEM >= LINE) {
      const C = total - SYSTEM;
      const postTotal = SYSTEM + OFFICIAL_POST_CONV;
      costO += C + postTotal;
      officialCuts += 1;
      prevO = postTotal; total = postTotal;
    } else {
      costO += HIT * prevO + (total - prevO);
      prevO = total;
    }
  }
  return { ratio, keepRounds, model, startConv, cuts: cuts.length, cut: cuts[0], firstCut: cuts[0], allCuts: cuts, cost: +cost.toFixed(0), baseCost: +baseCost.toFixed(0), officialCost: +costO.toFixed(0), officialCuts, hitSum, missSum, growthMiss, extraMainMiss, summaryMiss, summaryCalls, modelCalls: summaryCalls, avgHitRate: +(hitSum / (hitSum + missSum) * 100).toFixed(2), minHitRate: cuts.length ? Math.min(...cuts.map((c) => c.hitRatioAfter)) : null };
}

const profiles = [];
for (const ratio of [0.6, 0.65, 0.7, 0.75, 0.8]) profiles.push({ ratio, keepRounds: 3, model: true });
for (const ratio of [0.6, 0.75]) profiles.push({ ratio, keepRounds: 3, model: false });
const rows = [];
for (const p of profiles) {
  const row = await runProfile(p);
  rows.push(row);
  const c = row.firstCut;
  console.log([
    "r=" + p.ratio, "keep=" + p.keepRounds, p.model ? "model" : "script", "cuts=" + row.cuts,
    "firstCut: " + (c ? (c.beforeConv + "→" + c.afterConv + " span=" + c.span + " card=" + c.card + " tail=" + c.tail + " prefix=" + c.prefix + " R=" + c.rewrite + " hitAfter=" + c.hitRatioAfter + "%") : "none"),
    "cost=" + row.cost, "base=" + row.baseCost, "official=" + row.officialCost, "avgHit=" + row.avgHitRate + "%", "summaryMiss=" + row.summaryMiss,
  ].join("  "));
}
writeFileSync(join(work, "rows.json"), JSON.stringify(rows, null, 2));
console.log("ROWS_PATH " + join(work, "rows.json"));
