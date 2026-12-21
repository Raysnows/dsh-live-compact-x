export const CACHE_HIT_PRICE_RATIO = 0.1;

export function spanCapFor({ totalTokens = 0, settings = {} } = {}) {
  const hi = Number(settings.chunkMax) || 32000;
  const ratio = Number(settings.spanBandRatio) || 0;
  if (!(ratio > 0)) return hi;
  const lo = Math.min(hi, Number(settings.chunkMin) || 1000);
  const target = Math.round((Number(totalTokens) || 0) * ratio);
  if (!(target > 0)) return lo;
  return Math.max(lo, Math.min(hi, target));
}

export const CACHE_PREFIX_FLOOR = 16000;
export const CACHE_PREFIX_SAFE = 48000;
export const CACHE_REPEAT_SAFE = 80000;
export const CACHE_REPEAT_GAIN = 20000;
export const CACHE_REWRITE_BUDGET = 96000;

export function cacheGuard({ totalTokens = 0, prefixTokens = 0, rewriteTokens = 0, netGain = 0, recentRewriteTokens = 0 } = {}) {
  const total = Number(totalTokens) || 0;
  const prefix = Number(prefixTokens) || 0;
  const rewrite = Number(rewriteTokens) || 0;
  const recent = Number(recentRewriteTokens) || 0;
  if (total > 0 && total < CACHE_PREFIX_SAFE + CACHE_PREFIX_FLOOR
      && (prefix < CACHE_PREFIX_FLOOR || prefix * 2 < rewrite * 3)) return "cache-prefix";
  if (recent > 0 && total > 0 && total < CACHE_REPEAT_SAFE && (Number(netGain) || 0) < CACHE_REPEAT_GAIN) return "repeat-gain";
  if (recent + rewrite > CACHE_REWRITE_BUDGET) return "rewrite-budget";
  return null;
}

export function cutPolicy({ totalTokens = 0, spanTokens = 0, cardTokens = 0, prefixTokens = 0, settings = {}, recentRewriteTokens = 0 } = {}) {
  const rewriteTokens = Math.max(0, (Number(totalTokens) || 0) - (Number(prefixTokens) || 0) - (Number(spanTokens) || 0))
    + Math.max(0, Number(cardTokens) || 0);
  const netGain = (Number(spanTokens) || 0) - (Number(cardTokens) || 0);
  const paybackSteps = Number(settings.paybackSteps ?? settings.paybackTurns) || 0;
  const payback = netGain > 0 ? rewriteTokens / (netGain * CACHE_HIT_PRICE_RATIO) : Infinity;
  if (paybackSteps > 0 && netGain > 0 && payback > paybackSteps) {
    lastVerdict = { allow: false, reason: "payback", payback: Number(payback.toFixed(2)), rewriteTokens, netGain, spanTokens, cardTokens };
    return lastVerdict;
  }
  const guarded = netGain > 0
    ? cacheGuard({ totalTokens, prefixTokens, rewriteTokens, netGain, recentRewriteTokens })
    : null;
  if (guarded) {
    lastVerdict = { allow: false, reason: guarded, payback: Number.isFinite(payback) ? Number(payback.toFixed(2)) : null,
      rewriteTokens, netGain, spanTokens, cardTokens, prefixTokens, recentRewriteTokens };
    return lastVerdict;
  }
  lastVerdict = { allow: true, reason: "ok", payback: Number.isFinite(payback) ? Number(payback.toFixed(2)) : null, rewriteTokens, netGain, spanTokens, cardTokens };
  return lastVerdict;
}

export function mergeEligible({ startTokens = 0, deepCutAbove = 0 } = {}) {
  const line = Number(deepCutAbove) || 0;
  // 中刀只看「这轮维护开始时是否过中刀线」。
  // 不能拿 drain 当否决条件：推荐档 minTokens=收尾线=48k，维护一开跑就是 drain，
  // 旧条件 !drain 让中刀永远没资格（开了开关也一次不触发）。
  return line > 0 && (Number(startTokens) || 0) >= line;
}

export const BIG_TAIL_TARGET_RATIO = 0.6;

export const BIG_TAIL_KEEP_TOKENS = 12000;
// 小刀单独用更紧的尾巴预算：实测（合成 9–44 轮、与用户同配置）12k 尾巴时重算 11.4k / 净收益 10.6k，
// 回本 10.7 步 > 8 被回本门槛拒；放到 8k 后尾巴约 5.9k，回本 5.54 步 ≤ 8，小刀能过且仍不赔本。
export const SMALL_TAIL_KEEP_TOKENS = 8000;

export const BIG_MIN_GROWTH_TOKENS = 30000;

export function bigGrowthReady({ conversationTokens = 0, lastBigConversationTokens, minGrowth = BIG_MIN_GROWTH_TOKENS } = {}) {
  const last = Number(lastBigConversationTokens);
  if (!Number.isFinite(last) || last <= 0) return true;
  return (Number(conversationTokens) || 0) - last >= Math.max(0, Number(minGrowth) || 0);
}

export function bigTailStarts({ items = [], first = 0, end = -1, startOk = () => true, minSpan = 0 } = {}) {
  const out = [];
  if (!Array.isArray(items) || !Number.isInteger(end) || end < first || first < 0 || end >= items.length) return out;
  let totalAll = 0;
  for (let index = 0; index < items.length; index += 1) totalAll += Number(items[index]?.tokens) || 0;
  let after = 0;
  for (let index = end + 1; index < items.length; index += 1) after += Number(items[index]?.tokens) || 0;
  let span = 0;
  for (let index = end; index >= first; index -= 1) {
    span += Number(items[index]?.tokens) || 0;
    if (span < (Number(minSpan) || 0)) continue;
    if (typeof startOk === "function" && !startOk(index)) continue;
    out.push({ startIndex: index, spanTokens: span, prefixTokens: Math.max(0, totalAll - span - after), afterTokens: after });
  }
  return out;
}

export function officialHandoverDue({
  conversationTokens = 0, officialAbove = 0, lastOfficialAt = 0, cooldownMs = 0, now = Date.now(),
} = {}) {
  const gate = Number(officialAbove) || 0;
  if (!(gate > 0)) return false;
  if ((Number(conversationTokens) || 0) < gate) return false;
  return now - (Number(lastOfficialAt) || 0) >= (Number(cooldownMs) || 0);
}

let lastVerdict = null;
export function lastPolicyVerdict() {
  return lastVerdict;
}
export function resetPolicyVerdict() {
  lastVerdict = null;
}

export function mergeSpanCandidates({
  items = [],
  cards = [],
  end = -1,
  spanCap = 32000,
  hardCap = 0,
  chunkMin = 1000,
  startOk = () => true,
  stopOk = () => true,
  totalTokens = 0,
  breakEven = 0,
} = {}) {
  const min = Math.max(0, Number(chunkMin) || 0);
  const cap = Math.max(min, Number(spanCap) || 0);
  const hard = Math.max(cap, Number(hardCap) || 0);
  const weight = Number(breakEven) > 0 ? Number(breakEven) : 1;
  const out = [];
  const seen = new Set();
  const prefixOf = (startIndex) => {
    let prefix = 0;
    for (let index = 0; index < startIndex; index += 1) prefix += Number(items[index]?.tokens) || 0;
    return prefix;
  };
  const push = (startIndex, stop, spanTokens, kind) => {
    if (stop < 0 || spanTokens < min) return;
    const prefixTokens = prefixOf(startIndex);
    const rewriteTokens = Math.max(0, (Number(totalTokens) || 0) - prefixTokens - spanTokens);
    out.push({
      startIndex,
      stop,
      spanTokens,
      prefixTokens,
      rewriteTokens,
      window: kind,
      margin: spanTokens * weight - rewriteTokens,
    });
  };
  for (const startIndex of cards) {
    if (!Number.isInteger(startIndex) || startIndex < 0 || startIndex > end) continue;
    if (seen.has(startIndex)) continue;
    seen.add(startIndex);
    if (!startOk(startIndex)) continue;
    let toEnd = 0;
    for (let index = startIndex; index <= end; index += 1) toEnd += Number(items[index]?.tokens) || 0;
    if (stopOk(end) && toEnd <= hard) {
      push(startIndex, end, toEnd, "full");
      continue;
    }
    let acc = 0;
    let stop = -1;
    let stopTokens = 0;
    for (let index = startIndex; index <= end; index += 1) {
      const tokens = Number(items[index]?.tokens) || 0;
      if (acc + tokens > cap) break;
      acc += tokens;
      if (stopOk(index)) {
        stop = index;
        stopTokens = acc;
      }
    }
    push(startIndex, stop, stopTokens, "truncated");
  }
  out.sort((left, right) => (right.margin - left.margin) || (right.startIndex - left.startIndex));
  return out;
}
