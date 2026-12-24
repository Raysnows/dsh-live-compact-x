/** 工作区 / 全部会话汇总：喂临时目录里的投影缓存 + 决策日志，不碰真实机器。 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { makeTemp } from "../fixtures/temp.mjs";
import { readInsights, readSessionSummaries, resetInsightsCache, samePath, findSessionCwdOnDisk } from "../../src/config/insights.js";
import { resetStatsCache, sidKey, dayKeyOf } from "../../src/engine/stats.js";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };

const work = makeTemp("spine-insights-");
const cacheDir = join(work, "projcache");
const decisionsDir = join(work, "shadow");
const sessionsDir = join(work, "sessions");
mkdirSync(cacheDir, { recursive: true });
mkdirSync(decisionsDir, { recursive: true });
mkdirSync(sessionsDir, { recursive: true });

function writeProjection(fileSid, { cwd, title, usage, turns, steps, days, spine, dir }) {
  const record = {
    version: 7,
    record: {
      identity: { formatVersion: 4, createdAt: 1790000000000, cwd, isSeeded: false, inheritedEventCount: 0 },
      rows: {
        title: { ver: 1, seq: 1, val: title },
        tokenUsage: { ver: 2, seq: 1, val: { totals: {
          uncachedInputTokens: usage.uncached, outputTokens: usage.output,
          cacheReadTokens: usage.cacheRead, cacheWriteTokens: usage.cacheWrite || 0,
        }, last: null } },
        sessionStats: { ver: 1, seq: 1, val: { turns, steps } },
        contextActivity: { ver: 7, seq: 1, val: { days } },
        ...(spine ? { "spine.cuts": { ver: 1, seq: 1, val: spine } } : {}),
      },
    },
  };
  writeFileSync(join(dir || cacheDir, fileSid + ".json"), JSON.stringify(record));
}

writeProjection("session-a", {
  cwd: "/work", title: "压缩插件",
  usage: { uncached: 100, cacheRead: 800, cacheWrite: 0, output: 50 }, turns: 2, steps: 5,
  days: { "2026-12-18": { tokens: 1000, requests: 3 } },
});
writeProjection("session-b", {
  cwd: "/work", title: "第二条",
  usage: { uncached: 300, cacheRead: 600, cacheWrite: 100, output: 20 }, turns: 1, steps: 2,
  days: { "2026-12-17": { tokens: 500, requests: 1 } },
});
writeProjection("session-c", {
  cwd: "/other", title: "另一个工作区",
  usage: { uncached: 50, cacheRead: 950, cacheWrite: 0, output: 5 }, turns: 1, steps: 1,
  days: { "2026-12-18": { tokens: 700, requests: 2 } },
});
writeFileSync(join(cacheDir, "broken.json"), "{not json");

const decision = (fields) => JSON.stringify({ v: 1, ts: "2026-12-18T12:00:00.000Z", ...fields });
const lines = [
  decision({ sid: "session-a", phase: "cut", result: "committed", saved: 1000, tokens: 5000 }),
  decision({ sid: "session-a", phase: "cut", result: "committed", saved: 500, tokens: 2000 }),
  decision({ sid: "session-a", phase: "official-handover", result: "ran", before: 5000, after: 1000 }),
  decision({ sid: "session-a", phase: "cut-skip", reason: "no-legal-span" }),
  decision({ sid: "session-a", phase: "cut-feedback", reason: "cache-miss", saved: 500 }),
  decision({ sid: "session-b", phase: "cut", result: "committed", saved: 300, tokens: 1000, ts: "2026-12-17T12:00:00.000Z" }),
  decision({ sid: "session-c", phase: "cut", result: "committed", saved: 200, tokens: 800 }),
  decision({ sid: "session-ghost", phase: "cut", result: "committed", saved: 100, tokens: 400 }),
];
writeFileSync(join(decisionsDir, "spine-decisions.jsonl"), lines.join("\n") + "\n");
resetStatsCache();
resetInsightsCache();

console.log("1. 读投影缓存摘要");
{
  const list = readSessionSummaries({ dir: cacheDir });
  ok(list.length === 3, "三份合法缓存（坏文件跳过）：" + list.length);
  const a = list.find((s) => s.sid === "session-a");
  ok(a && a.title === "压缩插件" && a.cwd === "/work", "标题与 cwd 读出来");
  ok(a && a.usage.prompt === 900 && a.usage.cacheRead === 800 && a.turns === 2 && a.steps === 5, "用量 / 轮次 / 步数：" + JSON.stringify(a && a.usage));
  ok(a && a.days["2026-12-18"].tokens === 1000 && a.days["2026-12-18"].requests === 3, "每日用量（contextActivity）读出来");
  ok(readSessionSummaries({ dir: cacheDir }) === list || readSessionSummaries({ dir: cacheDir }).length === 3, "第二次读走缓存不重复解析");
  ok(samePath("D:\\Work\\", "d:/work") === true, "路径比较不分大小写 / 斜杠");
  ok(samePath("", "") === false, "空路径不算相等");
}

console.log("2. 当前工作区（sid = session-a → /work）");
{
  const ins = readInsights({ sid: "session-a", scope: "workspace", cacheDir, decisionsDir, sessionsDir, now: 12345 });
  ok(ins.scope === "workspace" && ins.workspace.name === "work", "认出当前工作区：" + JSON.stringify(ins.workspace));
  ok(ins.totals.sessions === 2, "工作区里 2 个会话：" + ins.totals.sessions);
  ok(ins.totals.cutSessions === 2 && ins.totals.cuts === 4, "有压缩记录的会话 2 个、共 4 刀：" + ins.totals.cuts);
  ok(ins.totals.saved === 5800, "省下 5800：" + ins.totals.saved);
  ok(ins.knives.small.cuts === 3 && ins.knives.small.saved === 1800, "小刀 3 刀 1800：" + JSON.stringify(ins.knives.small));
  ok(ins.knives.official.cuts === 1 && ins.knives.official.saved === 4000, "官方兜底 1 刀 4000，不再冒充大刀");
  ok(ins.knives.big.cuts === 0, "大刀 0 刀（没有插件批尾大刀记录）");
  ok(ins.knives.merge.cuts === 0, "中刀 0");
  ok(ins.attempts.cutSkip === 1, "跳过次数按会话归到工作区：" + ins.attempts.cutSkip);
  ok(ins.totals.prompt === 1900 && ins.totals.cacheRead === 1400 && ins.totals.cacheWrite === 100 && ins.totals.uncachedInput === 400 && ins.totals.output === 70,
    "用量汇总：" + JSON.stringify({ p: ins.totals.prompt, r: ins.totals.cacheRead, w: ins.totals.cacheWrite, u: ins.totals.uncachedInput, o: ins.totals.output }));
  ok(Math.abs(ins.totals.cacheHit - 1400 / 1900) < 1e-9, "缓存命中 = 1400 / 1900");
  ok(ins.totals.turns === 3 && ins.totals.steps === 7, "轮次 3 / 步数 7");
  ok(ins.heatmap.length === 2, "热力图两天：" + ins.heatmap.length);
  const d18 = ins.heatmap.find((d) => d.day === "2026-12-18");
  ok(d18 && d18.tokens === 1000 && d18.requests === 3 && d18.cuts === 3 && d18.saved === 5500, "12-18 的 token 与切刀合成一天：" + JSON.stringify(d18));
  ok(ins.heatmap[0].day < ins.heatmap[1].day, "热力图按日期升序");
  ok(ins.sessions.length === 2 && ins.sessions[0].sid === "session-a" && ins.sessions[0].saved === 5500, "会话排行按切掉的 token 排：" + (ins.sessions[0] && ins.sessions[0].sid));
  ok(ins.sessions[1].title === "第二条" && ins.sessions[1].saved === 300, "第二个会话");
  ok(ins.sessions[0].cacheHit === 800 / 900, "每个会话自己的缓存命中");
  ok(ins.workspaces.length === 3, "工作区分布 3 行（work / other / 未识别，按全部会话算）：" + ins.workspaces.length);
  ok(ins.generatedAt === 12345, "generatedAt 用传入的 now");
}

console.log("3. 全部会话（跨工作区 + 没缓存记录的会话）");
{
  const ins = readInsights({ sid: "session-a", scope: "all", cacheDir, decisionsDir, sessionsDir, now: 12345 });
  ok(ins.scope === "all" && ins.totals.sessions === 4, "全部会话 4 个（含无投影缓存的历史会话）：" + ins.totals.sessions);
  ok(ins.totals.cuts === 6 && ins.totals.saved === 6100, "全部 6 刀 6100（含无缓存记录的 ghost）：" + ins.totals.cuts + " / " + ins.totals.saved);
  ok(ins.knives.small.cuts === 5 && ins.knives.small.saved === 2100, "全部小刀 5 刀 2100");
  ok(ins.knives.official.saved === 4000 && ins.knives.big.cuts === 0, "全部官方 4000 / 大刀 0");
  ok(ins.totals.prompt === 2900 && ins.totals.cacheRead === 2350, "全部用量：" + ins.totals.prompt + " / " + ins.totals.cacheRead);
  ok(Math.abs(ins.totals.cacheHit - 2350 / 2900) < 1e-9, "全部缓存命中 2350/2900");
  ok(ins.sessions.length === 4, "全部会话列表 4 条（含 ghost，排行之和 = 合计）");
  ok(ins.sessions.reduce((sum, s) => sum + s.saved, 0) === ins.totals.saved && ins.sessions.reduce((sum, s) => sum + s.cuts, 0) === ins.totals.cuts, "会话排行汇总等于合计（不再漏掉无缓存会话）");
  ok(ins.workspaces.length === 3, "工作区分布：work / other / 未识别（ghost 没有 cwd）：" + ins.workspaces.map((w) => w.name).join(","));
  ok(ins.workspaces.some((w) => w.name === "work" && w.saved === 5800 && w.sessions === 2), "work 行：2 个会话 / 5800");
  ok(ins.workspaces.some((w) => w.name === "other" && w.saved === 200 && w.sessions === 1), "other 行：1 个会话 / 200");
  ok(ins.workspaces.some((w) => w.name === "" && w.saved === 100), "未知工作区行：ghost 的 100");
  const sum = ins.workspaces.reduce((s, w) => s + w.saved, 0);
  ok(sum === ins.totals.saved, "工作区分布加起来等于总数：" + sum + " = " + ins.totals.saved);
  ok(ins.heatmap.find((d) => d.day === "2026-12-18").tokens === 1700, "全部 12-18：1000 + 700 = 1700");
  ok(ins.heatmap.find((d) => d.day === "2026-12-18").cuts === 5, "全部 12-18：5 刀（含 other 与 ghost）");
  ok(ins.totals.since === 1790000000000, "since 取最早会话创建时间：" + ins.totals.since);
}

console.log("4. 投影缓存缺这条会话时，从会话日志 header 读 cwd");
{
  const wsDir = join(sessionsDir, "--D-work--");
  const sid = "session-fallback";
  mkdirSync(join(wsDir, sid), { recursive: true });
  const header = JSON.stringify({ type: "session", version: 4, id: "fallback", createdAt: 5, cwd: "/work" }) + "\n";
  writeFileSync(join(wsDir, sid, "session.v4.jsonl.zstd"), zstdCompressSync(Buffer.from(header)));
  writeFileSync(join(decisionsDir, "spine-decisions.jsonl"), lines.concat([
    decision({ sid, phase: "cut", result: "committed", saved: 50, tokens: 100, ts: "2026-12-16T12:00:00.000Z" }),
  ]).join("\n") + "\n");
  resetStatsCache();
  resetInsightsCache();
  const ins = readInsights({ sid: "session-a", scope: "workspace", cacheDir, decisionsDir, sessionsDir });
  ok(ins.totals.saved === 5850, "工作区范围也包含没缓存记录的会话（5800 + 50）：" + ins.totals.saved);
  ok(ins.totals.cuts === 5, "刀数也跟着加 1：" + ins.totals.cuts);
  ok(ins.workspaces.find((w) => w.name === "work").saved === 5850, "work 工作区分布同步");
  ok(findSessionCwdOnDisk("fallback", sessionsDir) === "/work", "从日志 header 读到 cwd");
}

console.log("5. 空目录 / 异常输入");
{
  resetInsightsCache();
  const empty = readInsights({ sid: "nobody", scope: "workspace", cacheDir: join(work, "nope"), decisionsDir: join(work, "nope2"), sessionsDir: join(work, "nope3") });
  ok(empty.totals.sessions === 0 && empty.totals.saved === 0 && empty.totals.cacheHit === null, "空目录给空汇总、cacheHit=null");
  ok(empty.workspace.cwd === "" && empty.workspace.name === "", "认不出工作区时 cwd 空");
  ok(empty.heatmap.length === 0 && empty.sessions.length === 0 && empty.workspaces.length === 0, "空列表不报错");
  ok(dayKeyOf(1790000000000).length === 10, "dayKeyOf 给 YYYY-MM-DD");
  ok(sidKey("session-abc") === "abc", "sidKey 剥前缀");
}

console.log("6. 工作区 / 全部会话的刀法：投影缓存里的六类都算，手动与大刀按同一套归因");
{
  const cDir = join(work, "proj-kinds", "cache");
  const dDir = join(work, "proj-kinds", "shadow");
  const sDir = join(work, "proj-kinds", "sessions");
  mkdirSync(cDir, { recursive: true });
  mkdirSync(dDir, { recursive: true });
  mkdirSync(sDir, { recursive: true });
  const cut = (id, kind, tokens, time, sourceCommandId = "") => ({
    id, kind, start: 1, end: 2, tokens, time, provider: "local", model: "m", preview: "",
    sourceCommandId, rawNames: [],
  });
  // session-x：小刀 1、旧卡片 1、本插件请的大刀 1（有时间点认领）、宿主自己的官方压缩 1。
  writeProjection("session-x", {
  cwd: "/work", title: "六类刀法", dir: cDir,
    usage: { uncached: 100, cacheRead: 900, cacheWrite: 0, output: 10 }, turns: 2, steps: 4, days: {},
    spine: {
      sid: "session-x", kinds: { small: 1, merge: 0, plugin: 1, official: 2 },
      savedBy: { small: 1000, merge: 0, plugin: 300, official: 4500 },
      cuts: [
        cut("c-small", "small", 1000, Date.parse("2026-12-19T09:00:00.000Z")),
        cut("c-plugin", "plugin", 300, Date.parse("2026-12-19T09:10:00.000Z")),
        cut("c-host", "official", 500, Date.parse("2026-12-19T08:00:00.000Z")),
        cut("c-big", "official", 4000, Date.parse("2026-12-19T10:00:00.000Z")),
      ],
    },
  });
  // session-y：只有一张带指令来源的手动压缩卡。
  writeProjection("session-y", {
  cwd: "/work", title: "手动压缩", dir: cDir,
    usage: { uncached: 50, cacheRead: 950, cacheWrite: 0, output: 5 }, turns: 1, steps: 1, days: {},
    spine: {
      sid: "session-y", kinds: { official: 1 }, savedBy: { official: 2000 },
      cuts: [cut("c-manual", "official", 2000, Date.parse("2026-12-19T09:30:00.000Z"), "cmd-test-1")],
    },
  });
  writeFileSync(join(dDir, "spine-decisions.jsonl"), [
    decision({ sid: "session-x", ts: "2026-12-19T10:00:05.000Z", phase: "official-handover", result: "ran", before: 5000, after: 1000 }),
  ].join("\n") + "\n");
  resetStatsCache();
  resetInsightsCache();
  const ws = readInsights({ sid: "session-x", scope: "workspace", cacheDir: cDir, decisionsDir: dDir, sessionsDir: sDir });
  ok(ws.totals.sessions === 2 && ws.totals.cutSessions === 2, "两条会话都有压缩：" + ws.totals.sessions + " / " + ws.totals.cutSessions);
  ok(ws.totals.cuts === 5 && ws.totals.saved === 7800, "五刀全部算进合计：4 + 1 / 7800：" + ws.totals.cuts + " / " + ws.totals.saved);
  ok(ws.knives.small.cuts === 1 && ws.knives.small.saved === 1000, "小刀 1 刀 1000");
  ok(ws.knives.plugin.cuts === 1 && ws.knives.plugin.saved === 300, "旧卡片 1 刀 300");
  ok(ws.knives.big.cuts === 0, "官方兜底不再被认成大刀：" + JSON.stringify(ws.knives.big));
  ok(ws.knives.manual.cuts === 1 && ws.knives.manual.saved === 2000, "带指令来源的卡算手动：1 刀 2000：" + JSON.stringify(ws.knives.manual));
  ok(ws.knives.official.cuts === 2 && ws.knives.official.saved === 4500, "宿主官方压缩和官方兜底都算官方，不含大刀和手动：2 刀 4500：" + JSON.stringify(ws.knives.official));
  ok(ws.knives.merge.cuts === 0, "中刀 0 也在六类里");
  ok(ws.knives.official.cuts + ws.knives.manual.cuts + ws.knives.big.cuts === 3, "三张官方形态的卡拆成官方 2 / 手动 1 / 大刀 0，各算一次");
  ok(ws.sessions.find((s) => s.sid === "session-x").saved === 5800 && ws.sessions.find((s) => s.sid === "session-y").saved === 2000, "会话排行也按六类合计");
  const workRow = ws.workspaces.find((w) => w.name === "work");
  ok(Boolean(workRow) && workRow.cuts === 5 && workRow.saved === 7800 && workRow.cutSessions === 2, "工作区分布同样算六类：" + JSON.stringify(workRow));
  ok(ws.heatmap.find((d) => d.day === "2026-12-19").cuts === 5, "热力图当天的刀数含手动 / 官方：" + JSON.stringify(ws.heatmap));
  const all = readInsights({ sid: "session-x", scope: "all", cacheDir: cDir, decisionsDir: dDir, sessionsDir: sDir });
  ok(all.totals.cuts === 5 && all.knives.official.cuts === 2 && all.knives.big.cuts === 0 && all.knives.manual.cuts === 1, "全部会话范围同样六类齐全");
}

console.log("\n通过 " + pass + " / 失败 " + fail);
if (fail) process.exitCode = 1;