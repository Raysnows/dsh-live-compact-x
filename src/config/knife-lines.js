const num = (value, fallback = 0) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

export function normalizeKnifeLines(input = {}) {
  const values = { ...input };
  const fixes = [];
  const put = (name, value) => {
    const before = num(values[name], 0);
    if (before === value) return;
    values[name] = value;
    fixes.push({ name, from: before, to: value });
  };

  const C = Math.max(0, num(values.chunkMax, 0));
  if (num(values.chunkMin, 0) > C) put("chunkMin", C);
  if (num(values.keepRoundTokens, 0) < C) put("keepRoundTokens", C);
  const stop = Math.max(num(values.keepRoundTokens, 0), C);
  const minTokens = num(values.minTokens, 0);

  let mid = num(values.deepCutAbove, 0) > 0 ? num(values.deepCutAbove, 0) : 0;
  let big = num(values.officialAbove, 0) > 0 ? num(values.officialAbove, 0) : 0;
  let gate = num(values.bigGate, 0);
  if (mid > 0) {
    const floor = Math.max(stop + C, minTokens);
    if (mid < floor) { mid = floor; put("deepCutAbove", mid); }
  }
  if (big > 0) {
    const floor = Math.max((mid > 0 ? mid : stop) + C, minTokens);
    if (big < floor) { big = floor; put("officialAbove", big); }
  }
  if (big > 0) {
    if (gate < big) { gate = big; put("bigGate", gate); }
  } else if (mid > 0) {
    if (gate < mid + C) { gate = mid + C; put("bigGate", gate); }
  }
  if (mid > 0) {
    const ceiling = big > 0 ? big : gate;
    const room = Math.max(0, ceiling - mid);
    const span = num(values.mergeMaxSpan, 0);
    const maxSpan = Math.max(1, Math.floor(room / Math.max(1, C)));
    if (span > maxSpan) put("mergeMaxSpan", maxSpan);
  }
  return { values, fixes };
}
