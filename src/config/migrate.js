/**
 * 旧版配置/自定义档迁移。
 *
 * 自定义档与「保存」在旧版里存的是当时整套生效值的快照：升级后，旧默认值会变成
 * 用户显式设置，把新版推荐档的调参全部盖住。这里不猜「哪个值算用户改过」，
 * 而是拿保存时的基线做三方合并：
 *   - 新格式（记录了 base）：与基线相同的值换成新版基线，不同的值（如故意设的 1K 下限）保留；
 *   - 老文件（1.6.6 及以前，没有 base）：只有整份值与某套历史基线逐项完全相同
 *     （完全没改过的旧推荐档快照）才整套升级到新版基线；只要有一项不同，就整套原样保留，
 *     不拿默认值去猜哪几项「没改过」——自定义的低下限（例如 1K）绝不能被抬回 8K。
 */

export const RECOMMENDED = Object.freeze({
  minTokens: 48000,
  keepRounds: 3,
  keepRoundTokens: 48000,
  chunkMin: 8000,
  chunkMax: 32000,
  burstCuts: 2,
  minNetGain: 8000,
  paybackSteps: 8,
  spanBandRatio: 0.06,
  officialAbove: 270000,
  officialCooldownMs: 1200000,
  bigGate: 650000,
  deepCutAbove: 120000, // 1.7.0：推荐档开放中刀（小刀先试、不划算时中刀兜底；大刀仍从 27 万起）
  mergeMaxSpan: 4,
  mergeBreakEven: 2,
  mergeCooldownMs: 300000,
});

/** 当前「推荐档 + 服务器默认」的完整基线（用作新存档的 base）。 */
export const CURRENT_BASELINE = Object.freeze({
  minTokens: 48000,
  keepRounds: 3,
  keepRoundTokens: 48000,
  pointerTokens: 32000,
  chunkMin: 8000,
  chunkMax: 32000,
  bigGate: 650000,
  minNetGain: 8000,
  burstCuts: 2,
  deepCutAbove: 120000,
  officialAbove: 270000,
  officialCooldownMs: 1200000,
  mergeBreakEven: 2,
  mergeMaxSpan: 4,
  mergeCooldownMs: 300000,
  paybackSteps: 8,
  spanBandRatio: 0.06,
  strictHostContext: 0,
  officialScript: 0,
  cooldownMs: 0,
  scriptEngine: 1,
});

const LEGACY_COMMON = Object.freeze({
  minTokens: 20000,
  keepRounds: 3,
  pointerTokens: 32000,
  chunkMin: 1000,
  chunkMax: 32000,
  bigGate: 650000,
  minNetGain: 3000,
  burstCuts: 3,
  deepCutAbove: 0,
  officialAbove: 450000,
  officialCooldownMs: 1200000,
  mergeBreakEven: 2,
  mergeMaxSpan: 4,
  mergeCooldownMs: 300000,
  paybackSteps: 8,
  spanBandRatio: 0.06,
  strictHostContext: 0,
  officialScript: 0,
  cooldownMs: 0,
  scriptEngine: 1,
});

/** 已知的历史基线：1.3.24–1.5.1（收尾线上调 48k）与更早（32k）。 */
export const LEGACY_BASELINES = Object.freeze([
  Object.freeze({ ...LEGACY_COMMON, keepRoundTokens: 48000 }),
  Object.freeze({ ...LEGACY_COMMON, keepRoundTokens: 32000 }),
]);

const EPSILON = 1e-9;

function numOf(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string" && value.trim() !== "") {
    const number = Number(value);
    return Number.isFinite(number) ? number : undefined;
  }
  return undefined;
}

/** 旧键 paybackTurns 并入 paybackSteps；两个都在时以新键为准。 */
export function normalizeAliases(input) {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const out = {};
  for (const [key, value] of Object.entries(source)) {
    if (key === "paybackTurns") continue;
    out[key] = value;
  }
  if (out.paybackSteps === undefined && source.paybackTurns !== undefined) {
    out.paybackSteps = source.paybackTurns;
  }
  return out;
}

function sameNumber(left, right) {
  const a = numOf(left);
  const b = numOf(right);
  return a !== undefined && b !== undefined && Math.abs(a - b) < EPSILON;
}

/** 老文件只有「整份逐项等于某套历史基线」才算完全没改过的旧快照；有一项不同就整套保留。 */
export function legacyBaselineFor(values) {
  const normalized = normalizeAliases(values);
  const keys = Object.keys(normalized);
  for (const baseline of LEGACY_BASELINES) {
    const baseKeys = Object.keys(baseline);
    if (keys.length !== baseKeys.length) continue;
    if (!keys.every((key) => Object.prototype.hasOwnProperty.call(baseline, key)
      && sameNumber(normalized[key], baseline[key]))) continue;
    return baseline;
  }
  return null;
}

/**
 * 把一份旧值迁到 current：
 * - 传了 base（新格式）就用记录的基线，与基线相同的值换成 current 对应值，不同的值保留；
 * - 没传（老文件）且整份等于某个历史基线时，才整套换成 current 对应值；
 * - 老文件与任何历史基线都不完全一样（用户定制过）时，全部数值原样保留（只归一旧键别名）。
 * 返回 { values, base, changed, legacy }，base 是调用方之后应写入的基线。
 */
export function migrateValues(input, options = {}) {
  const current = options.current && typeof options.current === "object" ? options.current : CURRENT_BASELINE;
  const defaults = options.defaults && typeof options.defaults === "object" ? options.defaults : {};
  const values = normalizeAliases(input);
  let base = options.base && typeof options.base === "object" ? normalizeAliases(options.base) : null;
  let legacy = false;
  if (!base) {
    base = legacyBaselineFor(values);
    legacy = Boolean(base);
  }
  if (!base) return { values, base: { ...current }, changed: false, legacy: false };
  const out = {};
  let changed = false;
  for (const [key, value] of Object.entries(values)) {
    if (!Object.prototype.hasOwnProperty.call(base, key) || !sameNumber(value, base[key])) {
      out[key] = value;
      continue;
    }
    const target = Object.prototype.hasOwnProperty.call(current, key) ? current[key]
      : Object.prototype.hasOwnProperty.call(defaults, key) ? defaults[key] : value;
    out[key] = target;
    if (!sameNumber(value, target)) changed = true;
  }
  return { values: out, base: { ...current }, changed, legacy };
}
