import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { getV2, resetV2, v2Enabled } from "../recall/store-switch.js";
import { hasPruneMarker } from "../recall/fallback-store.js";
import {
  discardShadowFiles,
  ensureShadowDir,
  shadowRootForDir,
  tightenShadow,
  writeShadowFile,
  writeShadowOwner,
  withShadowRoot,
} from "./shadow.js";

export const PRUNE_MARKER = "[... tool result middle pruned ...]";

function sessionsRootFor() {
  return process.env.SPINE_SESSIONS_DIR || join(process.env.DSH_HOME || join(homedir(), ".dsh"), "sessions");
}

function backendFor(shadowRoot) {
  return getV2({ shadowRoot, sessionsRoot: sessionsRootFor() });
}

function backendDefault() {
  const shadowRoot = process.env.SPINE_SHADOW_DIR ||
    join(process.env.DSH_HOME || join(homedir(), ".dsh"), "compaction-spine", "shadow");
  return getV2({ shadowRoot, sessionsRoot: sessionsRootFor() });
}

function sessionIdFromDir(dir) {
  return basename(String(dir || ""));
}

function transientCaptureError(error) {
  return ["ESHADOWBUSY", "EAGAIN", "EBUSY", "EINTR", "EIO"].includes(error?.code);
}

export function contentHash(text) {
  const hash = createHash("sha256");
  hash.update(typeof text === "string" ? Buffer.from(text, "utf8") : text);
  return hash.digest("hex");
}

export function rawName(toolCallId) {
  return `raw-${createHash("sha256").update(String(toolCallId)).digest("hex").slice(0, 16)}.txt`;
}

function readExisting(file, toolCallId) {
  let meta;
  try {
    meta = JSON.parse(readFileSync(`${file}.meta.json`, "utf8"));
  } catch {
    return {
      ok: false,
      reason: existsSync(`${file}.meta.json`) ? "bad-meta" : "missing-meta",
      toolCallId,
    };
  }
  if (meta?.toolCallId !== toolCallId || typeof meta.sha256 !== "string" || !Number.isInteger(meta.bytes)) {
    return { ok: false, reason: "bad-meta", toolCallId };
  }
  let stored;
  try {
    stored = readFileSync(file);
  } catch {
    return { ok: false, reason: "missing-file", toolCallId };
  }
  if (stored.length !== meta.bytes || contentHash(stored) !== meta.sha256) {
    return { ok: false, reason: "hash-mismatch", toolCallId };
  }
  return {
    ok: true,
    existed: true,
    path: file,
    bytes: stored.length,
    sha256: meta.sha256,
    toolCallId,
    label: meta.label || "",
  };
}

function captureV2({ dir, toolCallId, text, turn, name, pathLabel, seq, unpruned }) {
  if (!toolCallId) return { ok: false, reason: "missing-id", toolCallId: "" };
  try {
    const backend = backendFor(shadowRootForDir(dir));
    const record = backend.capture({
      sessionId: sessionIdFromDir(dir),
      toolCallId,
      seq,
      text,
      label: pathLabel || name || "",
      unpruned,
    });
    return record; // 失败也交给引擎处理：v2 不再退回 v1 影子路径
  } catch (error) {
    return { ok: false, reason: "v2-error", toolCallId, retryable: true, detail: String(error?.message || error) };
  }
}

export function readRawToolResult({ dir, toolCallId, access = {}, tighten = true, seq }) {
  if (v2Enabled()) {
    try {
      const backend = backendFor(shadowRootForDir(dir));
      const record = backend.read({ sessionId: sessionIdFromDir(dir), toolCallId, seq });
      if (record.ok) return record;
    } catch {}
  }
  const file = join(dir, rawName(toolCallId));
  if (!existsSync(file)) return { ok: false, reason: "missing-file", toolCallId };
  if (tighten) {
    ensureShadowDir(dir, access);
    tightenShadow(file, "file", access);
    if (existsSync(`${file}.meta.json`)) tightenShadow(`${file}.meta.json`, "file", access);
  }
  return readExisting(file, toolCallId);
}

export function verifiedRaw(record, readFile = readFileSync) {
  const id = record?.toolCallId || "";
  if (!record?.ok || !record.path || !record.sha256 || !id) return { ok: false, toolCallId: id };
  if (record.kind === "v2") {
    try { return backendDefault().verify(record); }
    catch { return { ok: false, toolCallId: id }; }
  }
  let stored;
  try {
    stored = readFile(record.path);
  } catch {
    return { ok: false, toolCallId: id };
  }
  const bytes = typeof stored === "string" ? Buffer.from(stored, "utf8") : stored;
  const text = typeof stored === "string" ? stored : stored.toString("utf8");
  if (contentHash(bytes) !== record.sha256 || bytes.length !== record.bytes) {
    return { ok: false, toolCallId: id };
  }
  return {
    ok: true,
    text,
    toolCallId: id,
    path: record.path,
    sha256: record.sha256,
    bytes: bytes.length,
    label: record.label || "",
  };
}

export function rawExcerptText(surface, record, prunedKnown) {
  const checked = record?.ok ? verifiedRaw(record) : null;
  if (checked?.ok) return { text: checked.text, raw: checked };
  const surfaceText = String(surface ?? "");
  const id = record?.toolCallId || "";
  const pruned = prunedKnown === true || (prunedKnown !== false && hasPruneMarker(surfaceText));
  if (record && pruned) return { text: "", raw: id ? { ok: false, toolCallId: id } : undefined };
  if (record) return { text: surfaceText, raw: { ok: false, toolCallId: id } };
  return { text: surfaceText, raw: undefined };
}

export function captureToolResult(options) {
  const { dir, toolCallId, access = {}, root = shadowRootForDir(dir) } = options;
  if (v2Enabled()) {
    const record = captureV2({ ...options, root });
    if (record) return record;
  }
  if (!toolCallId) return { ok: false, reason: "missing-id", toolCallId: "" };
  if (options.unpruned !== true && !existsSync(join(dir, rawName(toolCallId))) && hasPruneMarker(options.text)) {
    return { ok: false, reason: "already-pruned", toolCallId, unrecoverable: true };
  }
  try {
    ensureShadowDir(dir, access);
  } catch (error) {
    if (error?.code === "ESHADOWACCESS" || error?.code === "ESHADOWCLEANUP") throw error;
    return { ok: false, reason: "unwritable", toolCallId, retryable: transientCaptureError(error) };
  }
  let entered = false;
  try {
    return withShadowRoot(root, () => {
      entered = true;
      return captureToolResultLocked({ ...options, root });
    });
  } catch (error) {
    if (!entered || transientCaptureError(error)) return { ok: false, reason: "unwritable", toolCallId, retryable: transientCaptureError(error) };
    throw error; // In particular, preserve exceptions from failed raw cleanup.
  }
}

function captureToolResultLocked({
  dir,
  toolCallId,
  text,
  turn,
  name,
  pathLabel,
  access = {},
  root = shadowRootForDir(dir),
  unpruned = false,
}) {
  if (!toolCallId) {
    return { ok: false, reason: "missing-id", toolCallId: "" };
  }

  const body = String(text ?? "");
  const file = join(dir, rawName(toolCallId));
  const metaPath = `${file}.meta.json`;
  const bytes = Buffer.from(body, "utf8");
  const hash = contentHash(bytes);
  const prunedBody = unpruned !== true && hasPruneMarker(body);

  if (!existsSync(file) && prunedBody) {
    return { ok: false, reason: "already-pruned", toolCallId, unrecoverable: true };
  }

  const readProtectedExisting = () => readRawToolResult({ dir, toolCallId, access });

  let createdRaw = false;

  try {
    if (existsSync(file)) {
      const existing = readProtectedExisting();
      if (!existing.ok) {
        if (existing.reason === "missing-meta" && !prunedBody) {
          discardShadowFiles([file, metaPath], new Error("incomplete raw/meta pair"));
        } else {
          return existing;
        }
      }
      if (existing.ok && prunedBody) return existing;
      if (existing.ok && (existing.sha256 !== hash || existing.bytes !== bytes.length)) {
        return { ok: false, reason: "duplicate-tool-call-id", toolCallId, retryable: false };
      }
      if (existing.ok) return existing;
    }

    writeShadowFile(file, bytes, access, { exclusive: true, root });
    createdRaw = true;

    writeShadowFile(
      metaPath,
      JSON.stringify({
        toolCallId,
        bytes: bytes.length,
        sha256: hash,
        turn: turn ?? null,
        name: name || "",
        label: pathLabel || "",
      }),
      access,
      { root },
    );

    return {
      ok: true,
      existed: false,
      path: file,
      bytes: bytes.length,
      sha256: hash,
      toolCallId,
      label: pathLabel || "",
    };
  } catch (error) {
    if (createdRaw) discardShadowFiles([file], error);

    if (
      error?.code === "ESHADOWACCESS" ||
      error?.code === "ESHADOWCLEANUP"
    ) {
      throw error;
    }

    if (error?.code === "EEXIST" && existsSync(file)) {
      return readProtectedExisting();
    }

    return { ok: false, reason: "unwritable", toolCallId, retryable: transientCaptureError(error) };
  }
}

export function captureOwnedToolResult(options) {
  const { dir, access = {}, root = shadowRootForDir(dir) } = options;
  if (v2Enabled()) {
    const record = captureV2({ ...options, root });
    if (record) return record;
  }
  ensureShadowDir(dir, access);
  return withShadowRoot(root, () => captureOwnedToolResultLocked({ ...options, root }));
}

function captureOwnedToolResultLocked(options) {
  const { dir, access = {}, root } = options;
  const owner = join(dir, "owner");
  const ownerExisted = existsSync(owner);
  let ownerWritten = false;

  try {
    writeShadowOwner(dir, access, root);
    ownerWritten = true;
    return captureToolResult({ ...options, root });
  } catch (error) {
    if (ownerWritten && !ownerExisted) {
      discardShadowFiles([owner], error);
    }
    throw error;
  }
}

export function pointerFor(record, readFile = readFileSync) {
  const id = record?.toolCallId || "";
  if (!id) return "";
  const checked = record?.ok ? verifiedRaw(record, readFile) : null;
  if (!checked?.ok) return `无完整备份 [${id}]`;
  const label = checked.label ? `${checked.label} ` : "";
  return `${label}原文 ${checked.path} sha256:${checked.sha256.slice(0, 12)} ${checked.bytes}字节 [${id}]`;
}

export function restoreToolText(message, record) {
  const id = message?.toolCallId || message?.message?.toolCallId || "";
  if (!id) return message;
  const checked = verifiedRaw(record?.toolCallId ? record : { ...record, toolCallId: id });
  if (!checked.ok) return message;
  return {
    ...message,
    role: message?.role || message?.message?.role || "tool",
    content: checked.text,
    toolCallId: id,
    __spineRaw: true,
  };
}

export function runPruneAfterCapture(ids, captured, prune) {
  for (const id of ids || []) {
    if (!captured?.has?.(id)) throw new Error(`spine: raw backup missing before prune: ${id}`);
  }
  return prune();
}
