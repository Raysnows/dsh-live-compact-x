import { closeSync, existsSync, openSync, readFileSync, readdirSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { zstdDecompressSync } from "node:zlib";
import { dayKeyOf, firstActivityOf, officialHandoversOf, readGlobalStats, sidKey } from "../engine/stats.js";
import { attributeCuts, countCuts } from "../engine/projection.js";
import { shadowDirectory } from "../engine/shadow.js";
import { cutsWithDecisionSaved, estimateCumulativeSaved } from "../engine/saved-estimate.js";
import { sessionsRoot } from "./presets.js";

const num = (value) => { const n = Number(value); return Number.isFinite(n) ? n : 0; };

export function projectionCacheDir() {
  return process.env.SPINE_PROJ_CACHE_DIR
    || join(process.env.DSH_HOME || join(homedir(), ".dsh"), "storages", "session_projcache", "sessions");
}

export function samePath(a, b) {
  const norm = (value) => String(value || "").trim().replace(/[\\/]+$/, "").replace(/\//g, "\\").toLowerCase();
  const left = norm(a);
  return Boolean(left) && left === norm(b);
}

const summaryCache = new Map(); // file -> { mtimeMs, size, summary }
const cwdCache = new Map(); // normalized sid -> cwd

export function resetInsightsCache() {
  summaryCache.clear();
  cwdCache.clear();
}

function summarizeProjection(record, fileSid, mtimeMs) {
  const rec = record && typeof record === "object" ? record.record : null;
  if (!rec || typeof rec !== "object") return null;
  const identity = rec.identity || {};
  const rows = rec.rows || {};
  const usage = rows.tokenUsage && rows.tokenUsage.val && rows.tokenUsage.val.totals ? rows.tokenUsage.val.totals : {};
  const stats = rows.sessionStats && rows.sessionStats.val ? rows.sessionStats.val : {};
  const activity = rows.contextActivity && rows.contextActivity.val ? rows.contextActivity.val.days || {} : {};
  const title = rows.title && typeof rows.title.val === "string" ? rows.title.val : "";
  const spineRow = rows["spine.cuts"] && rows["spine.cuts"].val;
  const cutState = spineRow && typeof spineRow === "object" && Array.isArray(spineRow.cuts)
    ? { sid: String(spineRow.sid || fileSid || ""), kinds: spineRow.kinds || {}, savedBy: spineRow.savedBy || {}, cuts: spineRow.cuts }
    : null;
  const usageTotals = {
    uncachedInput: num(usage.uncachedInputTokens),
    output: num(usage.outputTokens),
    cacheRead: num(usage.cacheReadTokens),
    cacheWrite: num(usage.cacheWriteTokens),
  };
  usageTotals.prompt = usageTotals.uncachedInput + usageTotals.cacheRead + usageTotals.cacheWrite;
  const days = {};
  for (const [day, value] of Object.entries(activity)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !value || typeof value !== "object") continue;
    days[day] = { tokens: num(value.tokens), requests: num(value.requests) };
  }
  return {
    sid: String(fileSid || ""),
    cwd: String(identity.cwd || ""),
    createdAt: num(identity.createdAt),
    title,
    usage: usageTotals,
    turns: num(stats.turns),
    steps: num(stats.steps),
    days,
    cutState,
    updatedAt: num(mtimeMs),
  };
}

export function readSessionSummaries({ dir } = {}) {
  const base = dir || projectionCacheDir();
  let names = [];
  try { names = readdirSync(base).filter((name) => name.endsWith(".json")); } catch { return []; }
  const out = [];
  const seen = new Set();
  for (const name of names) {
    const file = join(base, name);
    let st;
    try { st = statSync(file); } catch { continue; }
    seen.add(file);
    let hit = summaryCache.get(file);
    if (!hit || hit.mtimeMs !== st.mtimeMs || hit.size !== st.size) {
      let summary = null;
      try { summary = summarizeProjection(JSON.parse(readFileSync(file, "utf8")), name.replace(/\.json$/, ""), st.mtimeMs); } catch { summary = null; }
      hit = { mtimeMs: st.mtimeMs, size: st.size, summary };
      summaryCache.set(file, hit);
    }
    if (hit.summary) out.push(hit.summary);
  }
  for (const file of [...summaryCache.keys()]) if (file.startsWith(base) && !seen.has(file)) summaryCache.delete(file);
  return out;
}

function readHeaderCwd(file) {
  let fd;
  try {
    fd = openSync(file, "r");
    const size = Math.min(statSync(file).size, 1024 * 1024);
    if (size <= 0) return "";
    const buf = Buffer.alloc(size);
    const read = readSync(fd, buf, 0, size, 0);
    const magic = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
    const first = buf.indexOf(magic);
    if (first < 0 || read <= 0) return "";
    const second = buf.indexOf(magic, first + 4);
    const frame = buf.subarray(first, second < 0 ? read : second);
    const text = zstdDecompressSync(frame).toString("utf8");
    const parsed = JSON.parse(text.split("\n")[0] || "{}");
    return String(parsed && parsed.cwd ? parsed.cwd : "");
  } catch {
    return "";
  } finally {
    if (fd !== undefined) { try { closeSync(fd); } catch {} }
  }
}

export function findSessionCwdOnDisk(normalizedSid, root = sessionsRoot()) {
  const key = sidKey(normalizedSid);
  if (!key) return "";
  if (cwdCache.has(key)) return cwdCache.get(key);
  let found = "";
  try {
    for (const workspace of readdirSync(root)) {
      const dir = join(root, workspace);
      let entries = [];
      try { entries = readdirSync(dir); } catch { continue; }
      for (const entry of entries) {
        if (sidKey(entry) !== key) continue;
        const file = join(dir, entry, "session.v4.jsonl.zstd");
        if (!existsSync(file)) continue;
        found = readHeaderCwd(file);
        if (found) break;
      }
      if (found) break;
    }
  } catch {}
  cwdCache.set(key, found);
  return found;
}

const KNIFE_KINDS = ["small", "merge", "big", "manual", "official", "plugin"];
const zeroKnife = () => ({ cuts: 0, saved: 0, tokens: 0 });

function cacheCutCounts(cutState, agg) {
  if (!cutState || !Array.isArray(cutState.cuts)) return null;
  const sidForMatch = cutState.sid || "";
  const first = firstActivityOf(agg, sidForMatch);
  const handovers = officialHandoversOf(agg, sidForMatch);
  const cuts = attributeCuts(cutState.cuts, first, { handovers });
  const { kinds, savedBy } = countCuts(cutState, cuts);
  return { kinds, savedBy, cuts };
}
const zeroAttempts = () => ({ cut: 0, cutSkip: 0, mergeSkip: 0, official: 0, failed: 0 });
const addKnife = (target, source) => {
  target.cuts += num(source && source.cuts);
  target.saved += num(source && source.saved);
  target.tokens += num(source && source.tokens);
};

export function readInsights({
  sid = "", scope = "all", cacheDir, decisionsDir, sessionsDir, now = Date.now(),
} = {}) {
  const summaries = readSessionSummaries({ dir: cacheDir });
  const normalizedSid = sidKey(sid);
  const own = normalizedSid ? summaries.find((s) => sidKey(s.sid) === normalizedSid) : null;
  const workspaceCwd = (own && own.cwd) || (normalizedSid ? findSessionCwdOnDisk(normalizedSid, sessionsDir || sessionsRoot()) : "");
  const wantWorkspace = scope === "workspace";

  const summaryByNorm = new Map(summaries.map((s) => [sidKey(s.sid), s]));
  const agg = readGlobalStats({ dir: decisionsDir || shadowDirectory() });

  const cwdByNorm = new Map();
  for (const rawSid of Object.keys(agg.bySid || {})) {
    const key = sidKey(rawSid);
    let cwd = summaryByNorm.get(key) ? summaryByNorm.get(key).cwd : "";
    if (!cwd) cwd = findSessionCwdOnDisk(key, sessionsDir || sessionsRoot());
    cwdByNorm.set(key, cwd || "");
  }

  const inScope = (cwd) => !wantWorkspace || (workspaceCwd && samePath(cwd, workspaceCwd));

  const decisionByNorm = new Map();
  for (const [rawSid, stat] of Object.entries(agg.bySid || {})) decisionByNorm.set(sidKey(rawSid), stat);

  // 每条会话只建一份记录；合计、排行、工作区分布和热力图都从这一份记录派生，
  // 不再各自循环一遍。之前投影缓存 / 决策日志两条路径各自累加，口径和数值都可能分叉。
  const recordByNorm = new Map();
  const addRecord = (summary, rawSid, stat) => {
    const sidText = (summary && summary.sid) || rawSid || "";
    const key = sidKey(sidText);
    if (!key || recordByNorm.has(key)) return;
    const cached = summary ? cacheCutCounts(summary.cutState, agg) : null;
    const cachedCuts = cached ? KNIFE_KINDS.reduce((sum, kind) => sum + num(cached.kinds[kind]), 0) : 0;
    const useCache = Boolean(cached) && (cachedCuts > 0 || !stat || num(stat.cuts) === 0);
    const kinds = {};
    const savedBy = {};
    const tokensBy = {};
    for (const kind of KNIFE_KINDS) { kinds[kind] = 0; savedBy[kind] = 0; tokensBy[kind] = 0; }
    let cutList = [];
    let source = "usage";
    if (useCache) {
      source = "projection";
      for (const kind of KNIFE_KINDS) {
        kinds[kind] = num(cached.kinds[kind]);
        savedBy[kind] = num(cached.savedBy[kind]);
        tokensBy[kind] = savedBy[kind];
      }
      cutList = cached.cuts;
    } else if (stat) {
      source = "decisions";
      for (const kind of KNIFE_KINDS) {
        const value = (stat.kinds && stat.kinds[kind]) || {};
        kinds[kind] = num(value.cuts);
        savedBy[kind] = num(value.saved);
        tokensBy[kind] = num(value.tokens);
      }
      if (!KNIFE_KINDS.some((kind) => kinds[kind] || savedBy[kind])) {
        kinds.small = num(stat.cuts);
        savedBy.small = num(stat.saved);
        tokensBy.small = num(stat.tokens) || num(stat.saved);
      }
      cutList = Array.isArray(stat.cutList) ? stat.cutList.map((row) => ({ ...row, time: row.ts })) : [];
    }
    const cuts = KNIFE_KINDS.reduce((sum, kind) => sum + kinds[kind], 0);
    const saved = KNIFE_KINDS.reduce((sum, kind) => sum + savedBy[kind], 0);
    const tokens = KNIFE_KINDS.reduce((sum, kind) => sum + tokensBy[kind], 0);
    let netSaved = 0;
    if (cutList.length) {
      try {
        const estimate = estimateCumulativeSaved({
          sid: sidText,
          cuts: useCache ? cutsWithDecisionSaved(cutList, stat?.cutList || []) : cutList,
          sessionsDir,
        });
        if (estimate) netSaved = num(estimate.tokens);
      } catch {}
    }
    const cutDays = {};
    if (useCache) {
      for (const cut of cutList) {
        const day = dayKeyOf(cut.time);
        if (!day) continue;
        cutDays[day] = cutDays[day] || { cuts: 0, saved: 0 };
        cutDays[day].cuts += 1;
        cutDays[day].saved += num(cut.tokens);
      }
    } else if (stat && stat.days) {
      for (const [day, d] of Object.entries(stat.days)) cutDays[day] = { cuts: num(d.cuts), saved: num(d.saved) };
    }
    const usage = summary ? summary.usage : { prompt: 0, cacheRead: 0, cacheWrite: 0, uncachedInput: 0, output: 0 };
    recordByNorm.set(key, {
      sid: sidText,
      cwd: (summary && summary.cwd) || cwdByNorm.get(key) || "",
      title: summary ? summary.title : "",
      hasSummary: Boolean(summary),
      usage,
      turns: summary ? summary.turns : 0,
      steps: summary ? summary.steps : 0,
      createdAt: summary ? summary.createdAt : 0,
      updatedAt: summary ? summary.updatedAt : 0,
      days: summary ? summary.days : {},
      stat: stat || null,
      source, kinds, savedBy, tokensBy, cuts, saved, tokens, netSaved, cutDays,
    });
  };
  for (const summary of summaries) addRecord(summary, summary.sid, decisionByNorm.get(sidKey(summary.sid)));
  for (const [rawSid, stat] of Object.entries(agg.bySid || {})) addRecord(null, rawSid, stat);
  const records = [...recordByNorm.values()].filter((record) => inScope(record.cwd));

  const totals = {
    sessions: records.length,
    cutSessions: 0,
    cuts: 0,
    saved: 0,
    tokens: 0,
    prompt: 0,
    cacheRead: 0,
    cacheWrite: 0,
    uncachedInput: 0,
    output: 0,
    cacheHit: null,
    turns: 0,
    steps: 0,
    since: 0,
    cumulativeSaved: 0,
  };
  const dayMap = new Map();
  const addDay = (day, patch) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
    const cur = dayMap.get(day) || { day, tokens: 0, requests: 0, cuts: 0, saved: 0 };
    for (const [key, value] of Object.entries(patch || {})) cur[key] = num(cur[key]) + num(value);
    dayMap.set(day, cur);
  };
  const knives = {};
  for (const kind of KNIFE_KINDS) knives[kind] = zeroKnife();
  const attempts = zeroAttempts();
  for (const record of records) {
    if (record.cuts > 0) totals.cutSessions += 1;
    totals.cuts += record.cuts;
    totals.saved += record.saved;
    totals.tokens += record.tokens;
    totals.cumulativeSaved += record.netSaved;
    totals.prompt += record.usage.prompt;
    totals.cacheRead += record.usage.cacheRead;
    totals.cacheWrite += record.usage.cacheWrite;
    totals.uncachedInput += record.usage.uncachedInput;
    totals.output += record.usage.output;
    totals.turns += record.turns;
    totals.steps += record.steps;
    if (record.createdAt && (!totals.since || record.createdAt < totals.since)) totals.since = record.createdAt;
    const first = record.stat ? num(record.stat.first) : 0;
    if (first && (!totals.since || first < totals.since)) totals.since = first;
    for (const [day, d] of Object.entries(record.days)) addDay(day, { tokens: d.tokens, requests: d.requests });
    for (const [day, d] of Object.entries(record.cutDays)) addDay(day, { cuts: d.cuts, saved: d.saved });
    for (const kind of KNIFE_KINDS) {
      knives[kind].cuts += record.kinds[kind];
      knives[kind].saved += record.savedBy[kind];
      knives[kind].tokens += record.tokensBy[kind];
    }
    if (record.stat) for (const name of Object.keys(attempts)) attempts[name] += num(record.stat.attempts && record.stat.attempts[name]);
  }
  totals.cacheHit = totals.prompt > 0 ? Math.min(1, totals.cacheRead / totals.prompt) : null;

  const cacheHitOf = (usage) => (usage.prompt > 0 ? Math.min(1, usage.cacheRead / usage.prompt) : null);
  const sessions = records.map((record) => ({
    sid: record.sid,
    title: record.title,
    cwd: record.cwd,
    workspace: basename(record.cwd) || record.cwd,
    saved: record.saved,
    cuts: record.cuts,
    netSaved: record.netSaved,
    prompt: record.usage.prompt,
    cacheHit: cacheHitOf(record.usage),
    turns: record.turns,
    steps: record.steps,
    updatedAt: record.updatedAt || num(record.stat && record.stat.last),
    createdAt: record.createdAt || num(record.stat && record.stat.first),
  })).sort((a, b) => (b.saved - a.saved) || (b.updatedAt - a.updatedAt));

  const workspaces = [];
  const wsMap = new Map();
  const rowFor = (cwd, dash) => {
    const key = (cwd || "").toLowerCase();
    let row = wsMap.get(key);
    if (!row) {
      row = { cwd, name: basename(cwd) || cwd || (dash ? "—" : ""), sessions: 0, cutSessions: 0, cuts: 0, saved: 0, cumulativeSaved: 0, prompt: 0, cacheRead: 0, cacheHit: null };
      wsMap.set(key, row);
      workspaces.push(row);
    }
    return row;
  };
  // 工作区分布始终列全部工作区（与「工作区 / 全部会话」切换无关，保持原有展示）。
  for (const record of recordByNorm.values()) {
    const row = rowFor(record.cwd || "", record.hasSummary);
    row.sessions += 1;
    if (record.cuts > 0) row.cutSessions += 1;
    row.cuts += record.cuts;
    row.saved += record.saved;
    row.cumulativeSaved += record.netSaved;
    row.prompt += record.usage.prompt;
    row.cacheRead += record.usage.cacheRead;
  }
  for (const row of workspaces) {
    row.cacheHit = row.prompt > 0 ? Math.min(1, row.cacheRead / row.prompt) : null;
    delete row.cacheRead;
  }
  workspaces.sort((a, b) => (b.saved - a.saved) || (b.sessions - a.sessions));
  const heatmap = [...dayMap.values()].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  return {
    generatedAt: now,
    scope: wantWorkspace ? "workspace" : "all",
    workspace: { cwd: workspaceCwd, name: basename(workspaceCwd) || workspaceCwd },
    totals,
    knives,
    attempts,
    heatmap,
    sessions,
    workspaces,
  };
}