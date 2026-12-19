import { createHash } from "node:crypto";
import { hasPruneMarker } from "./fallback-store.js";

export const MARKER = "[... tool result middle pruned ...]";
export function sha16(text) { return createHash("sha256").update(text).digest("hex").slice(0, 16); }

export function recall({ index, reader, fallback, resolve, session, seq, id, assumePruned }) {
  const rec = index.lookup({ session, id, seq });
  if (!rec) return { ok: false, source: "missing-index", ms: 0 };

  let text = null, source = "log";
  const t0 = process.hrtime.bigint();
  const pruned = typeof assumePruned === "function" ? assumePruned(rec) : false;
  if (!pruned) {
    try {
      const file = resolve(rec.session);
      text = reader.readBySeq(file, rec.seq);
      if (typeof text === "string") {
        const flagged = typeof reader.prunedBySeq === "function" ? reader.prunedBySeq(file, rec.seq) : undefined;
        const wasPruned = flagged === true || (flagged === undefined && hasPruneMarker(text));
        if (wasPruned) { text = null; source = "fallback"; }
      }
    } catch { text = null; }
  } else { source = "fallback"; }
  if (text === null) {
    text = fallback.get(rec.sha);
    if (text !== null) source = "fallback";
  }
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;

  if (text === null) return { ok: false, source: "missing", ms };
  if (sha16(text) !== rec.sha) return { ok: false, source: "sha-mismatch", ms };
  if (Number.isInteger(rec.bytes) && Buffer.byteLength(text) !== rec.bytes) return { ok: false, source: "bytes-mismatch", ms };
  return { ok: true, source, ms, text };
}
