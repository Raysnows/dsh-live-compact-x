import { join } from "node:path";
import { writeFileSync, mkdirSync } from "node:fs";
import { makeTemp } from "../test/fixtures/temp.mjs";

const work = makeTemp("spine-bench-big-");
process.env.DSH_HOME = join(work, ".dsh");
process.env.SPINE_SHADOW_DIR = join(work, "shadow");
process.env.SPINE_SETTINGS_FILE = join(work, "spine-settings.json");
process.env.SPINE_PRESETS_FILE = join(work, "spine-presets.json");
process.env.SPINE_SWITCH_FILE = join(work, "spine-switch.json");
mkdirSync(process.env.SPINE_SHADOW_DIR, { recursive: true });
writeFileSync(process.env.SPINE_SETTINGS_FILE, "{}");
writeFileSync(process.env.SPINE_SWITCH_FILE, JSON.stringify({ enabled: true, disabled: [] }));

const { selectNewestChunk } = await import("../src/engine/index.js");
const { BIG_TAIL_TARGET_RATIO } = await import("../src/engine/policy.js");
const { DEFAULTS } = await import("../src/config/settings.js");
const { makeSyntheticSession, CHARS_PER_TOKEN } = await import("../test/fixtures/synthetic-session.mjs");

const arg = (name, fallback) => {
  const i = process.argv.indexOf("--" + name);
  return i >= 0 && process.argv[i + 1] ? Number(process.argv[i + 1]) : fallback;
};
const HIT = arg("hit", 0.1);
const OFFICIAL_POST = arg("official-post", 100000);
const TURNS = (process.argv.find((a) => a.startsWith("--turns=")) || "--turns=50,60,80").slice(8).split(",").map(Number).filter(Boolean);

const SETTINGS = {
  ...DEFAULTS, chunkMin: 8000, chunkMax: 32000, minNetGain: 8000, keepRounds: 3, keepRoundTokens: 48000,
  officialAbove: 270000, officialCooldownMs: 1200000, officialScript: 1, scriptEngine: 1,
  mergeMaxSpan: 4, mergeBreakEven: 2, paybackSteps: 8, spanBandRatio: 0.06, strictHostContext: 0,
};
const SYSTEM_TOKENS = 26000;
const TARGET = Math.floor(SETTINGS.officialAbove * BIG_TAIL_TARGET_RATIO);

const rows = [];
for (const turns of TURNS) {
  const syn = makeSyntheticSession({ turns, sessionId: "bench-big-" + turns });
  const m = syn.meter.measure(syn.session);
  const conversation = m.totalTokens - SYSTEM_TOKENS;
  const t0 = performance.now();
  const chunk = selectNewestChunk(syn.session, m, syn.session.id, {
    settings: SETTINGS, engine: "cloud", big: true, jobs: [], calls: new Map(),
    rawLookup: () => undefined, totalTokens: conversation,
  });
  const ms = performance.now() - t0;
  if (!chunk || chunk.bad) { console.log(JSON.stringify({ turns, conversation, skipped: true })); continue; }
  const post = conversation - chunk.tokens + chunk.cardTokens;
  const prefixConversation = chunk.prefix - SYSTEM_TOKENS;
  const rewrite = chunk.rewriteTokens;
  const hitAfterPct = +((chunk.prefix / (chunk.prefix + rewrite)) * 100).toFixed(1);
  const SUMMARY_EXTRA_TOKENS = 3000;
  const summaryReplayTokens = chunk.prefix + chunk.tokens;
  const summaryCostColdTokens = chunk.tokens;
  const summaryCostCachedTokens = HIT * summaryReplayTokens + SUMMARY_EXTRA_TOKENS;
  const summarySavedTokens = summaryCostColdTokens - summaryCostCachedTokens;
  const oursCut = HIT * prefixConversation + rewrite;
  const officialCut = OFFICIAL_POST;
  const oursPerStep = HIT * post;
  const officialPerStep = HIT * OFFICIAL_POST;
  const breakEven = oursPerStep > officialPerStep ? (officialCut - oursCut) / (oursPerStep - officialPerStep) : Infinity;
  const row = {
    turns, conversation, spanTokens: chunk.tokens, cardTokens: chunk.cardTokens, tailTokens: chunk.after,
    prefixConversation, prefixSharePct: +(prefixConversation / conversation * 100).toFixed(1),
    rewriteTokens: rewrite, rewriteSharePct: +(rewrite / conversation * 100).toFixed(1),
    hitAfterPct, extraMissTokens: rewrite,
    summaryPrompt: { replayTokens: summaryReplayTokens, coldCostTokens: +summaryCostColdTokens.toFixed(0), cachedCostTokens: +summaryCostCachedTokens.toFixed(0), savedTokens: +summarySavedTokens.toFixed(0) },
    post, target: TARGET, saved: conversation - post, startSeq: chunk.start, endSeq: chunk.end,
    nodes: syn.session.surface.nodes.length, cardChars: chunk.card.text.length, hardFacts: chunk.card.hardCount,
    ms: +ms.toFixed(1),
    modelSummaryExtraInputTokens: chunk.tokens, // 模型档额外交一次 span 输入 + 卡片输出，脚本档为 0
    cost: { hit: HIT, officialPost: OFFICIAL_POST, oursCutTokens: +oursCut.toFixed(0), officialCutTokens: officialCut,
      oursPerStepTokens: +oursPerStep.toFixed(0), officialPerStepTokens: +officialPerStep.toFixed(0),
      breakEvenSteps: Number.isFinite(breakEven) ? +breakEven.toFixed(1) : null },
  };
  rows.push(row);
  console.log(`turns=${turns}  conv=${conversation.toLocaleString()}  target=${TARGET.toLocaleString()}  →  post=${post.toLocaleString()}  saved=${(conversation - post).toLocaleString()}`);
  console.log(`  span=${chunk.tokens.toLocaleString()}  card=${chunk.cardTokens.toLocaleString()} (${chunk.card.text.length} chars, hard=${chunk.card.hardCount})  tail=${chunk.after.toLocaleString()}`);
  console.log(`  prefix kept=${prefixConversation.toLocaleString()} (${row.prefixSharePct}%)  prefix convo kept=${(prefixConversation / conversation * 100).toFixed(1)}%`);
  console.log(`  rewrite face=${rewrite.toLocaleString()} (${row.rewriteSharePct}% of conv; official = 100%+)  切后提示词缓存命中=${hitAfterPct}% (此前稳态约 97–99%)  额外未命中=${rewrite.toLocaleString()} token`);
  console.log(`  模型档摘要请求：冷读=${summaryCostColdTokens.toLocaleString()} → 前缀重放=${Math.round(summaryCostCachedTokens).toLocaleString()} token 等效（省 ${Math.round(summarySavedTokens).toLocaleString()}；重放 ${summaryReplayTokens.toLocaleString()} token）`);
  console.log(`  选段耗时=${ms.toFixed(1)}ms  nodes ${row.startSeq}..${row.endSeq} / ${row.nodes}`);
  console.log(`  cost@hit=${HIT}: cut step ours=${row.cost.oursCutTokens.toLocaleString()} vs official=${OFFICIAL_POST.toLocaleString()}; per later step ours=${row.cost.oursPerStepTokens.toLocaleString()} vs official=${row.cost.officialPerStepTokens.toLocaleString()}; break-even ≈ ${row.cost.breakEvenSteps ?? "never"} steps`);
}
console.log("\nJSON");
console.log(JSON.stringify({ params: { hit: HIT, officialPost: OFFICIAL_POST, target: TARGET, bigAbove: SETTINGS.officialAbove, charsPerToken: CHARS_PER_TOKEN }, rows }, null, 2));
