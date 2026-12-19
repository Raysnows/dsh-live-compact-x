export const DEFAULT_COOLDOWN_MS = 300000;

export const OFFICIAL_COMPACTION_KIND = "compact-checkpoint";

const seenKey = Symbol.for("dsh-live-compact-x.official-compaction-seen");
const officialSeen = globalThis[seenKey] ??= new WeakMap();

export function skipLiveOfficialCompaction(session) {
  const seq = lastSourceKindSeq(session, OFFICIAL_COMPACTION_KIND);
  if (seq === undefined || officialSeen.get(session) === seq) return false;
  officialSeen.set(session, seq);
  const boundary = session.firstLiveSeq;
  const knownBoundary = Number.isSafeInteger(boundary) && boundary >= 0;
  return !knownBoundary || seq >= boundary;
}

export function lastSourceKindAgeMs(session, kind, now = Date.now()) {
  const nodes = session?.surface?.nodes;
  if (!Array.isArray(nodes) || nodes.length === 0) return Infinity;
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const event = session.eventAt?.(nodes[index]);
    if (event?.type !== "user/message") continue;
    if (event?.data?.source?.kind !== kind) continue;
    const time = event.time;
    if (typeof time !== "number") return Infinity;
    return Math.max(0, now - time);
  }
  return Infinity;
}

export function lastSourceKindSeq(session, kind) {
  const nodes = session?.surface?.nodes;
  if (!Array.isArray(nodes) || nodes.length === 0) return undefined;
  for (let index = nodes.length - 1; index >= 0; index -= 1) {
    const seq = nodes[index];
    const event = session.eventAt?.(seq);
    if (event?.type !== "user/message") continue;
    if (event?.data?.source?.kind !== kind) continue;
    return seq;
  }
  return undefined;
}

export function inCooldown(session, options = {}) {
  const windowMs = options.windowMs ?? DEFAULT_COOLDOWN_MS;
  if (!(windowMs > 0)) return false;
  const kind = options.kind ?? OFFICIAL_COMPACTION_KIND;
  const now = options.now ?? Date.now();
  return lastSourceKindAgeMs(session, kind, now) < windowMs;
}
