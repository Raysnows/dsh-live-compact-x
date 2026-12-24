import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export const DECISIONS_FILE = "spine-decisions.jsonl";
const DEFAULT_MAX_BYTES = 4 * 1024 * 1024;
const DEFAULT_TTL_MS = 1500;

const emptyKnife = () => ({ cuts: 0, tokens: 0, saved: 0 });

function emptyAggregate() {
  return {
    generatedAt: 0,
    since: 0,
    sessions: 0,
    bySid: {},
    days: {},
    feedback: { total: 0, bad: 0, lastAt: 0 },
    knives: { small: emptyKnife(), merge: emptyKnife(), big: emptyKnife(), official: emptyKnife() },
    attempts: { cut: 0, cutSkip: 0, mergeSkip: 0, official: 0, failed: 0 },
    firstBySid: {},
    officialHandovers: {},
    recent: [],
  };
}

function num(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function knifeKey(record) {
  if (record?.big === true) return "big";
  if (record?.phase === "official-handover") return "big";
  if (record?.merge === true) return "merge";
  return "small";
}

export function dayKeyOf(ms) {
  const d = new Date(Number(ms) || 0);
  if (!Number.isFinite(d.getTime())) return "";
  const two = (v) => String(v).padStart(2, "0");
  return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate());
}

const emptySidStat = () => ({
  cuts: 0, saved: 0, tokens: 0,
  kinds: { small: { cuts: 0, saved: 0, tokens: 0 }, merge: { cuts: 0, saved: 0, tokens: 0 }, big: { cuts: 0, saved: 0, tokens: 0 }, official: { cuts: 0, saved: 0, tokens: 0 } },
  attempts: { cut: 0, cutSkip: 0, mergeSkip: 0, official: 0, failed: 0 },
  days: {},
  first: 0, last: 0,
  cutList: [],
});

export function aggregateDecisions(text) {
  const out = emptyAggregate();
  const sessions = new Set();
  const lines = String(text || "").split("\n");
  for (const line of lines) {
    const raw = line.trim();
    if (!raw || raw[0] !== "{") continue;
    let record = null;
    try { record = JSON.parse(raw); } catch { continue; }
    if (!record || typeof record !== "object") continue;
    const sid = String(record.sid ?? record.sessionId ?? "");
    if (sid) sessions.add(sid);
    const ts = Date.parse(String(record.ts || "")) || 0;
    if (ts && (!out.since || ts < out.since)) out.since = ts;
    if (ts && sid && (!out.firstBySid[sid] || ts < out.firstBySid[sid])) out.firstBySid[sid] = ts;
    const phase = String(record.phase || "");
    const result = String(record.result || "");
    const sidStat = sid ? (out.bySid[sid] || (out.bySid[sid] = emptySidStat())) : null;
    if (sidStat && ts) {
      if (!sidStat.first || ts < sidStat.first) sidStat.first = ts;
      if (ts > sidStat.last) sidStat.last = ts;
    }
    const dayKey = ts ? dayKeyOf(ts) : "";
    const dayStat = dayKey ? (out.days[dayKey] || (out.days[dayKey] = { cuts: 0, saved: 0 })) : null;
    if (phase === "cut") {
      if (result === "committed") {
        const key = knifeKey(record);
        const saved = num(record.saved);
        const cutTokens = num(record.tokens) || num(record.before) - num(record.after) || saved;
        const knife = out.knives[key];
        out.knives[key] = {
          cuts: knife.cuts + 1,
          tokens: knife.tokens + cutTokens,
          saved: knife.saved + saved,
        };
        out.attempts.cut += 1;
        out.recent.push({ t: ts, sid, kind: key, saved, tokens: num(record.tokens) });
        if (sidStat) {
          sidStat.cuts += 1;
          sidStat.saved += saved;
          sidStat.tokens += cutTokens;
          sidStat.kinds[key].cuts += 1;
          sidStat.kinds[key].saved += saved;
          sidStat.kinds[key].tokens += cutTokens;
          sidStat.attempts.cut += 1;
          if (sidStat.cutList.length < 500) {
            sidStat.cutList.push({
              ts, saved: num(record.saved),
              start: num(record.startSeq), end: num(record.endSeq),
              tokens: num(record.tokens), big: record.big === true, merge: record.merge === true,
              prefixTokens: num(record.prefixTokens), rewriteTokens: num(record.rewriteTokens),
              cardTokens: num(record.cardTokens),
              provider: String(record.provider || ""), model: String(record.model || ""),
              ...(record.summaryProvider || record.summaryModel ? { summaryProvider: String(record.summaryProvider || ""), summaryModel: String(record.summaryModel || "") } : {}),
              ...(record.summaryUsage && typeof record.summaryUsage === "object" ? { summaryUsage: record.summaryUsage } : {}),
            });
          }
        }
        if (dayStat) { dayStat.cuts += 1; dayStat.saved += saved; }
        if (sidStat && dayKey) {
          const own = sidStat.days[dayKey] || (sidStat.days[dayKey] = { cuts: 0, saved: 0 });
          own.cuts += 1; own.saved += saved;
        }
      } else {
        out.attempts.failed += 1;
        if (sidStat) sidStat.attempts.failed += 1;
      }
      continue;
    }
    if (phase === "official-handover") {
      if (result === "ran") {
        if (ts && sid) {
          const list = out.officialHandovers[sid] || (out.officialHandovers[sid] = []);
          list.push(ts);
        }
        const before = num(record.before);
        const after = num(record.after);
        const saved = Math.max(0, before - after);
        // official-handover 是宿主官方整段压缩的兜底，不是插件的「大刀」；只算官方。
        const knife = out.knives.official;
        out.knives.official = { cuts: knife.cuts + 1, tokens: knife.tokens + before, saved: knife.saved + saved };
        out.attempts.official += 1;
        out.recent.push({ t: ts, sid, kind: "official", saved, tokens: before });
        if (sidStat) {
          sidStat.cuts += 1;
          sidStat.saved += saved;
          sidStat.tokens += before;
          sidStat.kinds.official.cuts += 1;
          sidStat.kinds.official.saved += saved;
          sidStat.kinds.official.tokens += before;
          sidStat.attempts.official += 1;
          if (sidStat.cutList.length < 500) {
            sidStat.cutList.push({ ts, saved, start: 0, end: 0, tokens: before, big: false, merge: false, official: true });
          }
        }
        if (dayStat) { dayStat.cuts += 1; dayStat.saved += saved; }
        if (sidStat && dayKey) {
          const own = sidStat.days[dayKey] || (sidStat.days[dayKey] = { cuts: 0, saved: 0 });
          own.cuts += 1; own.saved += saved;
        }
      } else if (result === "failed") {
        out.attempts.failed += 1;
        if (sidStat) sidStat.attempts.failed += 1;
      }
      continue;
    }
    if (phase === "cut-skip") {
      out.attempts.cutSkip += 1;
      if (sidStat) sidStat.attempts.cutSkip += 1;
      continue;
    }
    if (phase === "merge-skip") {
      out.attempts.mergeSkip += 1;
      if (sidStat) sidStat.attempts.mergeSkip += 1;
      continue;
    }
    if (phase === "cut-feedback") {
      out.feedback.total += 1;
      if (record.reason === "cache-miss") out.feedback.bad += 1;
      if (ts > out.feedback.lastAt) out.feedback.lastAt = ts;
      if (sidStat && !record.skipped && Number.isFinite(Number(record.extraMiss))) {
        const cutAt = num(record.cutAt) || ts;
        for (let index = sidStat.cutList.length - 1; index >= 0; index -= 1) {
          const row = sidStat.cutList[index];
          if (row.extraMiss !== undefined) continue;
          if (row.ts > ts + 1000) continue;
          if (cutAt && Math.abs(row.ts - cutAt) > 120000) continue;
          row.extraMiss = num(record.extraMiss);
          row.feedbackInputTokens = num(record.inputTokens);
          row.feedbackCacheReadTokens = num(record.cacheReadTokens);
          row.feedbackExpected = num(record.expected);
          break;
        }
      }
      continue;
    }
  }
  out.sessions = sessions.size;
  out.recent.sort((a, b) => (b.t || 0) - (a.t || 0));
  out.recent = out.recent.slice(0, 24);
  out.generatedAt = Date.now();
  return out;
}

let cachedStats = null;
let cachedKey = "";
let cachedAt = 0;

export function readGlobalStats({ dir, ttlMs = DEFAULT_TTL_MS, maxBytes = DEFAULT_MAX_BYTES, now = Date.now() } = {}) {
  if (!dir) return emptyAggregate();
  const file = join(dir, DECISIONS_FILE);
  let key = "";
  try {
    const info = statSync(file);
    key = file + ":" + info.size + ":" + Math.round(info.mtimeMs);
  } catch {
    return emptyAggregate();
  }
  if (cachedStats && cachedKey === key && now - cachedAt < ttlMs) return cachedStats;
  let text = "";
  try {
    const info = statSync(file);
    const fd = readFileSync(file); // 日志按容量轮换，单份不会太大；整读比偏移读取稳
    text = (info.size > maxBytes ? fd.subarray(fd.length - maxBytes) : fd).toString("utf8");
  } catch {
    return cachedStats || emptyAggregate();
  }
  cachedStats = aggregateDecisions(text);
  cachedKey = key;
  cachedAt = now;
  return cachedStats;
}

export function sidKey(sid) {
  const raw = String(sid || "");
  const tail = raw.split(/[\\/]/).pop() || raw;
  return tail.replace(/^session-/, "").replace(/^memory-/, "");
}

export function firstActivityOf(aggregate, sid) {
  const table = aggregate?.firstBySid || {};
  const key = sidKey(sid);
  if (!key) return 0;
  if (Number.isFinite(Number(table[key]))) return Number(table[key]);
  for (const [raw, ts] of Object.entries(table)) {
    const other = sidKey(raw);
    if (other === key) return Number(ts) || 0;
    if (key.length >= 8 && other.length >= 8 && (other.includes(key) || key.includes(other))) return Number(ts) || 0;
  }
  return 0;
}

export function officialHandoversOf(aggregate, sid) {
  const table = aggregate?.officialHandovers || {};
  const key = sidKey(sid);
  if (!key) return [];
  let list = table[key];
  if (!Array.isArray(list)) {
    for (const [raw, candidate] of Object.entries(table)) {
      const other = sidKey(raw);
      if (other === key) { list = candidate; break; }
      if (key.length >= 8 && other.length >= 8 && (other.includes(key) || key.includes(other))) { list = candidate; break; }
    }
  }
  if (!Array.isArray(list)) return [];
  return list.map((ts) => Number(ts) || 0).filter((ts) => ts > 0).sort((a, b) => a - b);
}

export function resetStatsCache() {
  cachedStats = null;
  cachedKey = "";
  cachedAt = 0;
  handoverWatches.clear();
}

const handoverWatches = new Map();

export function watchHandover(sid) {
  const key = sidKey(sid);
  if (!key) return () => {};
  const token = { since: Date.now() };
  handoverWatches.set(key, token);
  return () => { if (handoverWatches.get(key) === token) handoverWatches.delete(key); };
}

export function handoverWatchOf(sid) {
  const entry = handoverWatches.get(sidKey(sid));
  if (!entry) return null;
  return { since: entry.since, when: Math.max(Date.now(), entry.since) };
}
