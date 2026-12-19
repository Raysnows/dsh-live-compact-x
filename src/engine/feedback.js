export const FEEDBACK_MISS_RATIO = 0.05;
export const FEEDBACK_MISS_MULTIPLE = 2;
export const FEEDBACK_MISS_FLOOR = 30000;

export function judgeCutFeedback(pending, usage = {}) {
  const before = Number(pending?.before) || 0;
  const saved = Number(pending?.saved) || 0;
  const cacheRead = Number(usage?.cacheReadTokens) || 0;
  const input = Number(usage?.inputTokens) || 0;
  const expected = Math.max(0, before - saved);
  const extraMiss = Math.max(0, expected - cacheRead);
  const missRatio = expected > 0 ? extraMiss / expected : 0;
  const bad = expected > 0
    && cacheRead < expected * FEEDBACK_MISS_RATIO
    && extraMiss >= FEEDBACK_MISS_FLOOR
    && extraMiss >= saved * FEEDBACK_MISS_MULTIPLE;
  return { expected, cacheReadTokens: cacheRead, inputTokens: input, extraMiss, missRatio: Number(missRatio.toFixed(3)), bad };
}
