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
  const list = summaries.filter((s) => inScope(s.cwd));

  const totals = {
    sessions: list.length,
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
  for (const s of list) {
    totals.prompt += s.usage.prompt;
    totals.cacheRead += s.usage.cacheRead;
    totals.cacheWrite += s.usage.cacheWrite;
    totals.uncachedInput += s.usage.uncachedInput;
    totals.output += s.usage.output;
    totals.turns += s.turns;
    totals.steps += s.steps;
    if (s.createdAt && (!totals.since || s.createdAt < totals.since)) totals.since = s.createdAt;
    for (const [day, d] of Object.entries(s.days)) addDay(day, { tokens: d.tokens, requests: d.requests });
  }
  totals.cacheHit = totals.prompt > 0 ? Math.min(1, totals.cacheRead / totals.prompt) : null;

  const knives = {};
  for (const kind of KNIFE_KINDS) knives[kind] = zeroKnife();
  const attempts = zeroAttempts();
  const decisionByNorm = new Map();
  for (const [rawSid, stat] of Object.entries(agg.bySid || {})) decisionByNorm.set(sidKey(rawSid), stat);
  const countedByNorm = new Map();
  for (const s of list) {
    const key = sidKey(s.sid);
    if (countedByNorm.has(key)) continue;
    const stat = decisionByNorm.get(key);
    if (stat) {
      for (const name of Object.keys(attempts)) attempts[name] += num(stat.attempts && stat.attempts[name]);
      if (stat.first && (!totals.since || stat.first < totals.since)) totals.since = stat.first;
    }
    const cached = cacheCutCounts(s.cutState, agg);
    const cachedCuts = cached ? KNIFE_KINDS.reduce((sum, kind) => sum + num(cached.kinds[kind]), 0) : 0;
    const useCache = Boolean(cached) && (cachedCuts > 0 || !stat || num(stat.cuts) === 0);
    if (useCache) {
      let cuts = 0;
      let saved = 0;
      let tokens = 0;
      for (const kind of KNIFE_KINDS) {
        knives[kind].cuts += num(cached.kinds[kind]);
        knives[kind].saved += num(cached.savedBy[kind]);
        cuts += num(cached.kinds[kind]);
        saved += num(cached.savedBy[kind]);
      }
      for (const cut of cached.cuts) {
        tokens += num(cut.tokens);
        const day = dayKeyOf(cut.time);
        if (day) addDay(day, { cuts: 1, saved: num(cut.tokens) });
      }
      totals.cuts += cuts;
      totals.saved += saved;
      totals.tokens += tokens;
      try {
        const estimate = estimateCumulativeSaved({
          sid: s.sid,
          cuts: cutsWithDecisionSaved(cached.cuts, stat?.cutList || []),
          sessionsDir,
        });
        if (estimate) totals.cumulativeSaved += estimate.tokens;
      } catch {}
      if (cuts > 0) totals.cutSessions += 1;
      countedByNorm.set(key, { cwd: s.cwd || "", cuts, saved });
      continue;
    }
    if (!stat) continue;
    for (const kind of KNIFE_KINDS) {
      const value = stat.kinds && stat.kinds[kind];
      if (value) addKnife(knives[kind], value);
    }
    for (const [day, d] of Object.entries(stat.days || {})) addDay(day, { cuts: d.cuts, saved: d.saved });
    totals.cuts += num(stat.cuts);
    totals.saved += num(stat.saved);
    totals.tokens += num(stat.tokens);
    try {
      const list = Array.isArray(stat.cutList) ? stat.cutList : [];
      if (list.length) {
        const estimate = estimateCumulativeSaved({
          sid: s.sid,
          cuts: list.map((row) => ({ ...row, time: row.ts })),
          sessionsDir,
        });
        if (estimate) totals.cumulativeSaved += estimate.tokens;
      }
    } catch {}
    if (num(stat.cuts) > 0) totals.cutSessions += 1;
    countedByNorm.set(key, { cwd: s.cwd || "", cuts: num(stat.cuts), saved: num(stat.saved) });
  }
  for (const [rawSid, stat] of Object.entries(agg.bySid || {})) {
    const key = sidKey(rawSid);
    if (countedByNorm.has(key)) continue;
    const cwd = cwdByNorm.get(key) || "";
    if (!inScope(cwd)) continue;
    for (const name of Object.keys(attempts)) attempts[name] += num(stat.attempts && stat.attempts[name]);
    for (const kind of KNIFE_KINDS) {
      const value = stat.kinds && stat.kinds[kind];
      if (value) addKnife(knives[kind], value);
    }
    for (const [day, d] of Object.entries(stat.days || {})) addDay(day, { cuts: d.cuts, saved: d.saved });
    totals.cuts += num(stat.cuts);
    totals.saved += num(stat.saved);
    totals.tokens += num(stat.tokens);
    try {
      const list = Array.isArray(stat.cutList) ? stat.cutList : [];
      if (list.length) {
        const estimate = estimateCumulativeSaved({
          sid: rawSid,
          cuts: list.map((row) => ({ ...row, time: row.ts })),
          sessionsDir,
        });
        if (estimate) totals.cumulativeSaved += estimate.tokens;
      }
    } catch {}
    if (num(stat.cuts) > 0) totals.cutSessions += 1;
    if (stat.first && (!totals.since || stat.first < totals.since)) totals.since = stat.first;
    countedByNorm.set(key, { cwd, cuts: num(stat.cuts), saved: num(stat.saved) });
  }

  const cacheHitOf = (s) => (s.usage.prompt > 0 ? Math.min(1, s.usage.cacheRead / s.usage.prompt) : null);
  const sessions = list.map((s) => {
    const d = countedByNorm.get(sidKey(s.sid)) || decisionByNorm.get(sidKey(s.sid));
    return {
      sid: s.sid,
      title: s.title,
      cwd: s.cwd,
      workspace: basename(s.cwd) || s.cwd,
      saved: num(d && d.saved),
      cuts: num(d && d.cuts),
      prompt: s.usage.prompt,
      cacheHit: cacheHitOf(s),
      turns: s.turns,
      steps: s.steps,
      updatedAt: s.updatedAt,
      createdAt: s.createdAt,
    };
  }).sort((a, b) => (b.saved - a.saved) || (b.updatedAt - a.updatedAt));

  const workspaces = [];
  const wsMap = new Map();
  const rowFor = (cwd, dash) => {
    const key = (cwd || "").toLowerCase();
    let row = wsMap.get(key);
    if (!row) {
      row = { cwd, name: basename(cwd) || cwd || (dash ? "—" : ""), sessions: 0, cutSessions: 0, cuts: 0, saved: 0, prompt: 0, cacheRead: 0, cacheHit: null };
      wsMap.set(key, row);
      workspaces.push(row);
    }
    return row;
  };
  const wsCounted = new Set();
  for (const s of summaries) {
    const row = rowFor(s.cwd || "", true);
    row.sessions += 1;
    row.prompt += s.usage.prompt;
    row.cacheRead += s.usage.cacheRead;
    const key = sidKey(s.sid);
    if (wsCounted.has(key)) continue;
    wsCounted.add(key);
    const stat = decisionByNorm.get(key);
    const cached = cacheCutCounts(s.cutState, agg);
    const cachedCuts = cached ? KNIFE_KINDS.reduce((sum, kind) => sum + num(cached.kinds[kind]), 0) : 0;
    let cuts = 0;
    let saved = 0;
    if (cached && (cachedCuts > 0 || !stat || num(stat.cuts) === 0)) {
      for (const kind of KNIFE_KINDS) {
        cuts += num(cached.kinds[kind]);
        saved += num(cached.savedBy[kind]);
      }
    } else if (stat) {
      cuts = num(stat.cuts);
      saved = num(stat.saved);
    }
    row.cuts += cuts;
    row.saved += saved;
    if (cuts > 0) row.cutSessions += 1;
  }
  for (const [rawSid, stat] of Object.entries(agg.bySid || {})) {
    const key = sidKey(rawSid);
    if (wsCounted.has(key)) continue;
    wsCounted.add(key);
    const cwd = cwdByNorm.get(key) || "";
    const row = rowFor(cwd, false);
    row.cuts += num(stat.cuts);
    row.saved += num(stat.saved);
    if (num(stat.cuts) > 0) row.cutSessions += 1;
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
