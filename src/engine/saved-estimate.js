import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { zstdDecompressSync } from "node:zlib";
import { sidKey } from "./stats.js";
import { resolvePriceProfile, usageCostTokens } from "./pricing.js";

// 累计净省估算（等价未命中输入 token，不是钱）。按每刀当时的模型取价：
//   毛省 = Σ 每刀 Δ × 之后模型请求步数 × 该模型缓存读倍数（缓存读价 ÷ 未命中输入价）
//   扣：切后额外未命中 × (1 − 该模型缓存读倍数)；摘要成本按摘要调用真实 usage 或该模型价目估算；
//   usage 分项：未命中输入×1 + 缓存读×cacheRead + 缓存写×cacheWrite + 输出×output。
// 模型优先取刀上记录的 provider/model；历史刀缺失时退回会话日志最近一次 request/header；仍无则用默认回退价。
const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
const STEP_TIME = /"time":(\d+)/;
const logPaths = new Map();
const scans = new Map();
const count = (value) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : 0; };

export function savedSessionsRoot(sessionsDir) {
  return sessionsDir || process.env.SPINE_SESSIONS_DIR
    || join(process.env.DSH_HOME || join(homedir(), ".dsh"), "sessions");
}

export function findSessionLogPath(sid, sessionsDir) {
  const key = sidKey(sid);
  if (!key) return null;
  const root = savedSessionsRoot(sessionsDir);
  const cacheKey = root + "\0" + key;
  if (logPaths.has(cacheKey)) {
    const cached = logPaths.get(cacheKey);
    if (cached && existsSync(cached)) return cached;
  }
  const names = ["session-" + key, key];
  let found = null;
  try {
    for (const workspace of readdirSync(root, { withFileTypes: true })) {
      if (!workspace.isDirectory()) continue;
      for (const name of names) {
        const candidate = join(root, workspace.name, name, "session.v4.jsonl.zstd");
        if (existsSync(candidate)) { found = candidate; break; }
      }
      if (found) break;
    }
  } catch {}
  logPaths.set(cacheKey, found);
  return found;
}

function parseFrame(text, entry) {
  for (const line of text.split("\n")) {
    if (/^\{"type":"step\/start"/.test(line)) {
      const match = STEP_TIME.exec(line);
      if (match) entry.times.push(Number(match[1]));
      continue;
    }
    if (/^\{"type":"request\/header"/.test(line)) {
      try {
        const event = JSON.parse(line);
        const config = event?.data?.header?.config || event?.data?.config;
        if (config && typeof config.model === "string" && config.model) entry.model = config.model;
        if (config && typeof config.provider === "string" && config.provider) entry.provider = config.provider;
      } catch {}
    }
  }
}

function scanSession(file) {
  let entry = scans.get(file);
  if (!entry) entry = { pos: 0, pending: Buffer.alloc(0), times: [], model: "", provider: "" };
  let size = 0;
  try { size = statSync(file).size; } catch { return entry; }
  if (size > entry.pos) {
    const length = size - entry.pos;
    const chunk = Buffer.alloc(length);
    const fd = openSync(file, "r");
    let read = 0;
    try { read = readSync(fd, chunk, 0, length, entry.pos); } catch { read = 0; } finally { try { closeSync(fd); } catch {} }
    if (read > 0) {
      entry.pos += read;
      const fresh = chunk.subarray(0, read);
      const data = entry.pending.length ? Buffer.concat([entry.pending, fresh]) : fresh;
      entry.pending = Buffer.alloc(0);
      let cursor = 0;
      while (cursor < data.length) {
        const start = data.indexOf(MAGIC, cursor);
        if (start < 0) break;
        const next = data.indexOf(MAGIC, start + 4);
        if (next < 0) {
          try {
            parseFrame(zstdDecompressSync(data.subarray(start)).toString("utf8"), entry);
            cursor = data.length;
          } catch {
            entry.pending = Buffer.from(data.subarray(start));
            cursor = data.length;
          }
          break;
        }
        try {
          parseFrame(zstdDecompressSync(data.subarray(start, next)).toString("utf8"), entry);
        } catch {}
        cursor = next;
      }
    }
  }
  scans.set(file, entry);
  return entry;
}

function stepsAfter(times, at) {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= at) lo = mid + 1;
    else hi = mid;
  }
  return times.length - lo;
}

// 兼容旧调用：只给 usage/cut 时按默认回退价算；调用方应尽量传 model profile。
export function summaryCostTokens(usage, cut = {}, profile = null) {
  return summaryCostInfo(usage, cut, profile).tokens;
}

export function summaryCostInfo(usage, cut = {}, profile = null) {
  const price = profile || resolvePriceProfile({ provider: cut?.summaryProvider || cut?.provider || "", model: cut?.summaryModel || cut?.model || "" });
  if (usage && typeof usage === "object") {
    const input = count(usage.inputTokens ?? usage.uncachedInputTokens);
    const output = count(usage.outputTokens);
    const cacheRead = count(usage.cacheReadTokens);
    const cacheWrite = count(usage.cacheWriteTokens);
    if (input + output + cacheRead + cacheWrite > 0) return { tokens: usageCostTokens(usage, price), source: "usage" };
  }
  // 没有真实 usage 的模型档大刀：按该模型价目估算——摘要重放的前缀+切段按缓存读计，新卡按输出计；
  // 这套估算里未命中输入与缓存写按 0 计（没有用量能证明发生了未命中/写入）。真实 usage 到位后会直接覆盖。
  const prefix = count(cut?.prefixTokens);
  const span = count(cut?.spanTokens ?? cut?.tokens);
  const card = count(cut?.cardTokens);
  if (prefix + span > 0 && card > 0) {
    return { tokens: (prefix + span) * Number(price.cacheRead || 0) + card * Number(price.output || 0), source: "estimated" };
  }
  return { tokens: 0, source: "none" };
}

export function estimateCumulativeSaved({ sid, cuts = [], sessionsDir, defaultProvider = "", defaultModel = "" } = {}) {
  const file = findSessionLogPath(sid, sessionsDir);
  if (!file) return null;
  const entry = scanSession(file);
  if (!entry.times.length) return null;
  const fallback = { provider: defaultProvider || entry.provider || "", model: defaultModel || entry.model || "" };
  let rawTokens = 0;
  let grossTokens = 0;
  let netTokens = 0;
  let summaryTokens = 0;
  let missTokens = 0;
  let counted = 0;
  let estimatedSummaryCuts = 0;
  let usageSummaryCuts = 0;
  const models = new Map();
  const remember = (profile, usedFallback) => {
    const key = (profile.provider || "") + "\0" + (profile.model || "");
    if (!models.has(key)) models.set(key, { ...profile, fallback: usedFallback });
  };
  for (const cut of Array.isArray(cuts) ? cuts : []) {
    const saved = Number(cut && (cut.saved ?? cut.tokens)) || 0;
    const time = Number(cut && cut.time) || 0;
    if (!(saved > 0) || !(time > 0)) continue;
    const steps = stepsAfter(entry.times, time);
    const ownModel = cut && typeof cut.model === "string" && cut.model ? { provider: cut.provider || "", model: cut.model } : null;
    const usedFallback = !ownModel;
    const cutModel = ownModel || fallback;
    const profile = resolvePriceProfile(cutModel);
    remember(profile, usedFallback);
    const raw = saved * steps;
    const gross = raw * profile.cacheRead;
    const miss = extraMissOf(cut) * (1 - profile.cacheRead);
    const summaryInfo = summaryCostInfo(cut && cut.summaryUsage, cut, cut?.summaryModel ? resolvePriceProfile({ provider: cut.summaryProvider || cutModel.provider, model: cut.summaryModel }) : profile);
    if (summaryInfo.source === "estimated") estimatedSummaryCuts += 1;
    if (summaryInfo.source === "usage") usageSummaryCuts += 1;
    rawTokens += raw;
    grossTokens += gross;
    missTokens += miss;
    summaryTokens += summaryInfo.tokens;
    netTokens += gross - miss - summaryInfo.tokens;
    counted += 1;
  }
  return {
    tokens: Math.round(netTokens),
    rawTokens: Math.round(rawTokens),
    grossTokens: Math.round(grossTokens),
    summaryTokens: Math.round(summaryTokens),
    missTokens: Math.round(missTokens),
    steps: entry.times.length,
    cuts: counted,
    models: [...models.values()],
    estimatedSummaryCuts,
    usageSummaryCuts,
  };
}

export function resetSavedEstimateCache() {
  logPaths.clear();
  scans.clear();
}

function extraMissOf(cut = {}) {
  const measured = Number(cut?.extraMiss);
  if (Number.isFinite(measured) && measured >= 0) return measured;
  const rewrite = count(cut?.rewriteTokens);
  return rewrite > 0 ? rewrite : 0;
}

// 把投影里的刀（可能只有 shadowed tokens）与决策日志里的真实 saved / 模型按起止 seq 或时间配对。
export function cutsWithDecisionSaved(cuts = [], decisionCuts = []) {
  const list = Array.isArray(decisionCuts) ? decisionCuts : [];
  return (Array.isArray(cuts) ? cuts : []).map((cut) => {
    const start = Number(cut && cut.start) || 0;
    const end = Number(cut && cut.end) || 0;
    const time = Number(cut && cut.time) || 0;
    let match = start && end ? list.find((row) => Number(row.start) === start && Number(row.end) === end) : null;
    if (!match && time) {
      let best = null;
      let bestGap = Infinity;
      for (const row of list) {
        const gap = Math.abs((Number(row.ts) || 0) - time);
        if (gap < bestGap && gap <= 300000) { best = row; bestGap = gap; }
      }
      match = best;
    }
    const saved = Number(match && match.saved);
    const tokens = Number(match && match.tokens) || Number(cut && cut.tokens) || 0;
    const provider = String(match?.provider || cut?.provider || "");
    const model = String(match?.model || cut?.model || "");
    return {
      time,
      saved: saved > 0 ? saved : tokens,
      tokens,
      spanTokens: tokens,
      provider, model,
      kind: cut?.kind || "",
      ...(Number.isFinite(Number(match?.prefixTokens)) ? { prefixTokens: Number(match.prefixTokens) } : {}),
      ...(Number.isFinite(Number(match?.cardTokens)) ? { cardTokens: Number(match.cardTokens) } : {}),
      ...(Number.isFinite(Number(match?.rewriteTokens)) ? { rewriteTokens: Number(match.rewriteTokens) } : {}),
      ...(match?.summaryUsage && typeof match.summaryUsage === "object" ? { summaryUsage: match.summaryUsage } : (cut?.summaryUsage && typeof cut.summaryUsage === "object" ? { summaryUsage: cut.summaryUsage } : {})),
      ...(match?.summaryProvider || cut?.summaryProvider ? { summaryProvider: String(match?.summaryProvider || cut?.summaryProvider) } : {}),
      ...(match?.summaryModel || cut?.summaryModel ? { summaryModel: String(match?.summaryModel || cut?.summaryModel) } : {}),
      ...(Number.isFinite(Number(match?.extraMiss)) ? { extraMiss: Number(match.extraMiss) } : {}),
    };
  });
}
