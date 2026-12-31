import { randomBytes, randomUUID } from "node:crypto";
import { closeSync, existsSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { setImmediate as scheduleImmediate } from "node:timers";
import { Worker } from "node:worker_threads";
import { basename, dirname, join, resolve as resolvePath } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadBase, loadCompaction, loadLlm } from "./adapter.js";
import { DEFAULTS, engineConfig, readSettings, stopLineFor } from "../config/settings.js";
import { presetLayerFor } from "../config/presets.js";
import { compactionEnabled } from "../config/switch.js";
import { traceGate } from "./gate.js";
import { recordBlock } from "../recall/blocks.js";
import { hasPruneMarker } from "../recall/fallback-store.js";
import { takePrunedOriginal } from "../recall/prune-hook.js";
import { defaultV2, v2Enabled } from "../recall/store-switch.js";
import { attachBackupHint, attachLogRecall, backgroundJobId, backupClaimOk, buildCard, buildModelReference, collectJobs, cutLongReadRound, digestMissingFacts, finishedToolRounds, indexToolCalls, isToolFailure, jobCutDecision, keptToolRounds, messageText, planMessages, pointerOnlyText, pointerSpanAllowed, RAIL_TOKENS, readResultLabel, reservedCutEnd, resolveEngine, resolveProviderBaseURL, roundHasLongRead, selectCutIndexes, shadowSections, summaryUserMessages, takeLocalCut, withoutFullBackupClaim } from "./plan.js";
import { captureOwnedToolResult, contentHash, PRUNE_MARKER, rawExcerptText, rawName, readRawToolResult, restoreToolText, runPruneAfterCapture, verifiedRaw } from "./raw.js";
import { netGainTooSmall } from "./netgain.js";
import { BIG_MIN_GROWTH_TOKENS, BIG_TAIL_KEEP_TOKENS, BIG_TAIL_TARGET_RATIO, SMALL_TAIL_KEEP_TOKENS, bigGrowthReady, bigTailStarts, cacheGuard, cutPolicy, lastPolicyVerdict, mergeEligible, mergeSpanCandidates, officialHandoverDue, resetPolicyVerdict, spanCapFor } from "./policy.js";
import { judgeCutFeedback } from "./feedback.js";
import { hostContextNotice } from "./notice.js";
import {
  ensureShadowDir,
  appendDecision,
  flushDrainStats,
  noteShadowWarning,
  recoverTimedOutShadowWorker,
  saveShadowTransaction,
  shadowDirectory,
  shadowFileBody,
  shadowMaxBytes,
  sessionDir,
  shadowAccessFused,
  shadowAccessFuseBuffer,
  tightenCreatedShadow,
  tightenShadow,
} from "./shadow.js";
import { buildSendLess, decideThunder } from "./thunder.js";
import { inCooldown, skipLiveOfficialCompaction } from "./cooldown.js";
import { activeCompactionPeers, warnCompactionStandDown } from "./gate.js";

const PI_AI_CATALOG = "@earendil-works/pi-ai/providers/all";
const PI_AI_PACKAGE = "@earendil-works/pi-ai";

function catalogExportTarget(value) {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return "";
  return value.import || value.node || value.default || value.require || "";
}

function catalogPackageRoots(anchor) {
  let dir;
  try { dir = anchor.startsWith("file:") ? dirname(fileURLToPath(anchor)) : dirname(anchor); } catch { return []; }
  const roots = [];
  for (let count = 0; count < 12; count += 1) {
    roots.push(join(dir, "node_modules", PI_AI_PACKAGE));
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return roots;
}

async function importCatalogFromPackage(root) {
  const packageFile = join(root, "package.json");
  if (!existsSync(packageFile)) return [];
  let packageJson;
  try { packageJson = JSON.parse(readFileSync(packageFile, "utf8")); } catch { return []; }
  const target = catalogExportTarget(packageJson.exports?.["./providers/all"]);
  const candidates = target
    ? [resolvePath(root, target)]
    : [join(root, "providers", "all.js"), join(root, "providers", "all.mjs"), join(root, "providers", "all", "index.js")];
  for (const candidate of candidates) {
    try {
      const normalized = normalizeCatalogModule(await import(pathToFileURL(candidate).href));
      if (normalized.length) return normalized;
    } catch {}
  }
  return [];
}

function normalizeCatalogModule(loaded) {
  const source = loaded?.builtinProviders ? loaded : loaded?.default;
  const list = typeof source?.builtinProviders === "function" ? source.builtinProviders() : [];
  return list.map((entry) => {
    let models = [];
    try {
      const declared = typeof entry?.getModels === "function" ? entry.getModels() : entry?.models || [];
      models = (Array.isArray(declared) ? declared : []).map((model) => ({
        id: model?.id || "",
        baseURL: model?.baseUrl || model?.baseURL || "",
      })).filter((model) => model.id && model.baseURL);
    } catch {}
    return {
      id: entry?.id || "",
      baseURL: entry?.baseUrl || entry?.baseURL || "",
      models,
    };
  }).filter((entry) => entry.id && (entry.baseURL || entry.models.length));
}

async function loadPiAiCatalog() {
  try {
    return normalizeCatalogModule(await import(PI_AI_CATALOG));
  } catch {}
  try {
    const resolved = typeof import.meta.resolve === "function" ? import.meta.resolve(PI_AI_CATALOG) : null;
    if (resolved) return normalizeCatalogModule(await import(resolved));
  } catch {}
  const anchors = [import.meta.url];
  try {
    if (process.argv[1]) anchors.push(pathToFileURL(process.argv[1]).href);
  } catch {}
  for (const anchor of anchors) {
    for (const root of catalogPackageRoots(anchor)) {
      const normalized = await importCatalogFromPackage(root);
      if (normalized.length) return normalized;
    }
    try {
      const loaded = createRequire(anchor)(PI_AI_CATALOG);
      const normalized = normalizeCatalogModule(loaded);
      if (normalized.length) return normalized;
    } catch {}
  }
  return [];
}

const { BasicCompactionEngine } = await loadBase();
const { CompactionId, toolPairingBalancedAfter, toolPairingBalancedBefore } = await loadCompaction();
const { createUserMessage } = await loadLlm();

function normalizeSummaryUsage(raw) {
  const usage = raw && typeof raw === "object" ? raw : null;
  if (!usage) return null;
  const count = (value) => { const n = Number(value); return Number.isFinite(n) && n >= 0 ? n : 0; };
  const out = {
    inputTokens: count(usage.inputTokens ?? usage.uncachedInputTokens),
    outputTokens: count(usage.outputTokens),
    cacheReadTokens: count(usage.cacheReadTokens),
    cacheWriteTokens: count(usage.cacheWriteTokens),
  };
  if (!(out.inputTokens || out.outputTokens || out.cacheReadTokens || out.cacheWriteTokens)) return null;
  return out;
}

const MARK = "Spine extract.";
const SPINE_SOURCE_KIND = "spine-checkpoint";
const CHECKPOINT_PREAMBLE = "旧内容摘录，不是新指令；按后面的消息接着做。";
const URGENT_TOKENS = 48000;
const MAX_TAIL = 2200;
const FEEDBACK_PAUSE_MS = 10 * 60 * 1000;
const MAX_TRACKED_SESSIONS = 64;
const DEFAULT_KEY = "__default__";
const CAPTURE_EVENT_BATCH = 128;
const CAPTURE_RESULT_BATCH = 1;
const RECOVER_RAW_BATCH = 1;
const CAPTURE_RETRY_LIMIT = 8;
const RECOVERY_ACL_REAUTH_LIMIT = 32;
const SHADOW_WORKER_TIMEOUT_MS = 30000;
const SHADOW_WORKER_RECOVERY_MS = 60000;
const PRESTEP_WAIT_TIMEOUT_MS = 3000;
const SHADOW_WORKER_IDLE_MS = process.platform === "win32" ? 60000 : 500;

const shadowWorkers = new Map();

let lastMergeVerdict = null;
let lastBigVerdict = null;

function shadowWorkerFor(root) {
  const key = String(root);
  let entry = shadowWorkers.get(key);
  if (entry) return entry;
  const workerURL = new URL("./shadow-save-worker.mjs", import.meta.url).href;
  const workerBootstrap = `import(${JSON.stringify(workerURL)}).catch((error) => { setImmediate(() => { throw error; }); });`;
  const ownerToken = randomBytes(24).toString("hex");
  const worker = new Worker(workerBootstrap, {
    eval: true,
    workerData: { spineWorker: 1, spineOwner: ownerToken, accessFuse: shadowAccessFuseBuffer() },
  });
  entry = { worker, root: key, ownerToken, nextId: 1, pending: new Map(), idleTimer: null, recoveryTimer: null, retired: false, timedOut: false };
  const removeEntry = () => {
    if (shadowWorkers.get(key) === entry) shadowWorkers.delete(key);
  };
  entry.removeEntry = removeEntry;
  const scheduleIdleExit = () => {
    if (entry.retired || entry.pending.size || entry.idleTimer) return;
    entry.idleTimer = setTimeout(() => {
      entry.idleTimer = null;
      if (entry.pending.size) return;
      entry.retired = true;
      removeEntry();
      worker.terminate().catch(() => {});
    }, SHADOW_WORKER_IDLE_MS);
    entry.idleTimer.unref?.();
    worker.unref?.();
  };
  entry.scheduleIdleExit = scheduleIdleExit;
  const fail = (error) => {
    entry.retired = true;
    if (entry.idleTimer) {
      clearTimeout(entry.idleTimer);
      entry.idleTimer = null;
    }
    if (entry.recoveryTimer) {
      clearTimeout(entry.recoveryTimer);
      entry.recoveryTimer = null;
    }
    for (const { reject, timer } of entry.pending.values()) {
      if (timer) clearTimeout(timer);
      reject(error);
    }
    entry.pending.clear();
    removeEntry();
    worker.terminate()
      .then(() => recoverTimedOutShadowWorker(entry.root, entry.ownerToken))
      .catch(() => {});
  };
  worker.on("message", (message) => {
    const task = entry.pending.get(message?.id);
    if (!task) return;
    if (task.timer) clearTimeout(task.timer);
    entry.pending.delete(message.id);
    if (entry.timedOut && entry.pending.size === 0) {
      entry.timedOut = false;
      if (entry.recoveryTimer) {
        clearTimeout(entry.recoveryTimer);
        entry.recoveryTimer = null;
      }
    }
    if (message?.ok) {
      task.resolve(message.result);
      scheduleIdleExit();
      return;
    }
    const error = new Error(message?.error?.message || "spine: shadow worker failed");
    if (message?.error?.code) error.code = message.error.code;
    task.reject(error);
    scheduleIdleExit();
  });
  worker.on("error", (error) => fail(error));
  worker.on("exit", (code) => {
    if (entry.pending.size || (!entry.retired && code !== 0)) {
      fail(Object.assign(new Error(`spine: shadow worker exited ${code}`), { code: "ESHADOWWORKER" }));
    } else {
      entry.retired = true;
      if (entry.idleTimer) clearTimeout(entry.idleTimer);
      entry.idleTimer = null;
      removeEntry();
    }
  });
  shadowWorkers.set(key, entry);
  return entry;
}

function runShadowWorker(payload) {
  const entry = shadowWorkerFor(payload.shadow);
  if (entry.timedOut) {
    return Promise.reject(Object.assign(new Error("spine: shadow worker is finishing a timed-out transaction"), { code: "ESHADOWWORKER" }));
  }
  if (entry.idleTimer) {
    clearTimeout(entry.idleTimer);
    entry.idleTimer = null;
    entry.worker.ref?.();
  }
  const id = entry.nextId++;
  return new Promise((resolve, reject) => {
    const task = { resolve, reject, timer: null, timedOut: false };
    const timer = setTimeout(() => {
      const error = Object.assign(new Error("spine: shadow worker timed out"), { code: "ESHADOWWORKER" });
      task.timedOut = true;
      entry.timedOut = true;
      if ([...entry.pending.values()].every((pending) => pending.timedOut)) entry.worker.unref?.();
      if (!entry.recoveryTimer) {
        entry.recoveryTimer = setTimeout(() => {
          if (entry.retired) return;
          entry.retired = true;
          entry.timedOut = false;
          for (const pending of entry.pending.values()) {
            if (pending.timer) clearTimeout(pending.timer);
            pending.reject(Object.assign(new Error("spine: shadow worker recovery expired"), { code: "ESHADOWWORKER" }));
          }
          entry.pending.clear();
          entry.removeEntry?.();
          entry.worker.terminate()
            .then(() => recoverTimedOutShadowWorker(entry.root, entry.ownerToken))
            .catch(() => {});
        }, SHADOW_WORKER_RECOVERY_MS);
        entry.recoveryTimer.unref?.();
      }
      reject(error);
    }, SHADOW_WORKER_TIMEOUT_MS);
    timer.unref?.();
    task.timer = timer;
    entry.pending.set(id, task);
    try {
      entry.worker.postMessage({ id, payload });
    } catch (error) {
      clearTimeout(timer);
      entry.pending.delete(id);
      reject(error);
      entry.scheduleIdleExit();
    }
  });
}

function failShadowWorker(entry, error) {
  if (!entry || entry.retired) return;
  entry.retired = true;
  if (entry.idleTimer) {
    clearTimeout(entry.idleTimer);
    entry.idleTimer = null;
  }
  for (const { reject, timer } of entry.pending.values()) {
    if (timer) clearTimeout(timer);
    reject(error);
  }
  entry.pending.clear();
  for (const [key, value] of shadowWorkers) {
    if (value === entry) shadowWorkers.delete(key);
  }
  entry.worker.terminate()
    .then(() => recoverTimedOutShadowWorker(entry.root, entry.ownerToken))
    .catch(() => {});
}

function recoveryRetryable(record, dir, toolCallId) {
  if (record?.retryable === true || record?.reason === "unwritable") return true;
  if (record?.reason === "missing-meta") return true;
  if (record?.reason === "missing-file") return !existsSync(join(dir, `${rawName(toolCallId)}.meta.json`));
  return false;
}

function captureErrorRetryable(error) {
  const code = error?.code;
  return code === "ESHADOWBUSY" || ["EAGAIN", "EBUSY", "EINTR", "EIO"].includes(code);
}

function eventContent(session, seq) {
  const event = session.eventAt(seq);
  if (event?.type === "assistant/message") return event.data?.message?.content ?? event.data?.content;
  if (event?.type === "user/message") return event.data?.content ?? event.data?.message?.content;
  return event?.data?.content ?? event?.data?.message?.content ?? event?.data;
}

function eventText(session, seq) {
  const event = session.eventAt(seq);
  if (event?.type === "user/message") return messageText(event.data);
  if (event?.type === "assistant/message") return messageText(event.data?.message);
  return messageText(event?.data);
}

export function heuristicShadowedTokenCount(session, seqs, tokenMeter) {
  return (seqs || []).reduce((sum, seq) => {
    const event = session.eventAt(seq);
    const message = typeof session.deriveEventMessage === "function"
      ? session.deriveEventMessage(event)
      : (event?.data?.message ?? event?.data ?? null);
    const cost = message == null ? 0 : tokenMeter?.estimateMessage?.(message);
    if (!Number.isSafeInteger(cost) || cost < 0 || (message != null && cost === 0) || !Number.isSafeInteger(sum + cost)) {
      throw new Error("spine: invalid heuristic replacement price");
    }
    return sum + cost;
  }, 0);
}

function isCheckpoint(session, seq) {
  const event = session.eventAt(seq);
  const kind = event?.data?.source?.kind;
  if (kind === SPINE_SOURCE_KIND || kind === "compact-checkpoint") return true;
  if (event?.type !== "user/message") return false;
  const text = eventText(session, seq).trimStart();
  return text === MARK || text.startsWith(`${MARK}\n`) || text.startsWith(`${MARK}\r\n`);
}

function isCuttableTurnEnd(event) {
  const reason = event?.data?.reason;
  return reason?.kind === "completed" ||
    reason?.kind === "max-tokens" ||
    (reason?.kind === "other" && reason.label === "max-tokens");
}

function latestTurnCompleted(events) {
  let lastStart = -1;
  let lastEnd = -1;
  let completed = false;
  for (let index = 0; index < (events || []).length; index += 1) {
    const event = events[index];
    if (event?.type === "turn/start") lastStart = index;
    if (event?.type === "turn/end") {
      lastEnd = index;
      completed = isCuttableTurnEnd(event);
    }
  }
  return lastEnd > lastStart && completed;
}

function latestCompletedTurnEnd(events) {
  let found = null;
  for (const event of events || []) {
    if (event?.type === "turn/end" && isCuttableTurnEnd(event)) found = event;
  }
  return found;
}

function latestTurnStart(events) {
  let found = null;
  for (const event of events || []) {
    if (event?.type === "turn/start") found = event;
  }
  return found;
}

function turnStartForBoundary(events, boundary) {
  const list = events || [];
  const boundaryTurn = boundary?.data?.turn;
  const boundaryIndex = boundary?.seq == null
    ? -1
    : list.findIndex((event) => event?.seq === boundary.seq);
  let found = null;
  for (let index = 0; index < list.length; index += 1) {
    if (boundaryIndex >= 0 && index >= boundaryIndex) break;
    const event = list[index];
    if (event?.type !== "turn/start") continue;
    if (boundaryTurn !== undefined && event?.data?.turn !== boundaryTurn) continue;
    found = event;
  }
  return found;
}

function maintenanceOperationSignal(agentSignal, timeoutSignal) {
  const controller = new AbortController();
  const forwardAgent = () => {
    const reason = agentSignal?.reason;
    if (reason?.kind === "disposed") return;
    if (!controller.signal.aborted) controller.abort(reason);
  };
  const forwardTimeout = () => {
    if (!controller.signal.aborted) controller.abort(timeoutSignal?.reason);
  };
  if (agentSignal) {
    agentSignal.addEventListener("abort", forwardAgent, { once: true });
    if (agentSignal.aborted) forwardAgent();
  }
  if (timeoutSignal) {
    timeoutSignal.addEventListener("abort", forwardTimeout, { once: true });
    if (timeoutSignal.aborted) forwardTimeout();
  }
  return controller.signal;
}

/** 当前未结束的 turn：compaction/start 的 turn 必须与它一致（空闲时 null），否则宿主重载会话时报 SessionFormatError。 */
function openTurnOf(session) {
  const events = typeof session?.snapshotEvents === "function" ? session.snapshotEvents() : [];
  let turn = null;
  for (const event of events) {
    if (event?.type === "turn/start") turn = Number.isInteger(event.data?.turn) ? event.data.turn : null;
    else if (event?.type === "turn/end") turn = null;
  }
  return turn;
}

function spineCheckpointSource(compactionId, rawPaths = [], knife = "small") {
  const rawNames = [...new Set((rawPaths || []).map((path) => basename(String(path || "")))
    .filter((name) => name && name !== "." && name !== ".."))];
  return Object.freeze({
    kind: SPINE_SOURCE_KIND,
    compactionId,
    knife: knife === "merge" ? "merge" : knife === "big" ? "big" : "small",
    ...(rawNames.length ? { rawNames } : {}),
  });
}

function eventRole(session, seq) {
  const type = session.eventAt(seq)?.type;
  if (type === "user/message") return "user";
  if (type === "assistant/message") return "assistant";
  if (type === "tool/result") return "tool";
  return "other";
}

export function classifyUserEvent(session, seq, strictHostContext = false) {
  const event = session.eventAt(seq);
  const data = event?.data;
  const source = data?.source;
  const content = data?.content;
  const progressNotice = event?.type === "user/message" && !isCheckpoint(session, seq)
    && source?.kind === "progress-rules" && source.form === "notice";
  const pluginNotice = progressNotice
    && data?.role === "user"
    && typeof data.id === "string" && data.id.length > 0
    && !Object.hasOwn(event, "source")
    && Object.keys(data).every((key) => ["id", "role", "content", "source"].includes(key))
    && source?.kind === "progress-rules" && source.form === "notice"
    && source.summary === "过程纪律：要求正文通报"
    && Object.keys(source).length === 3
    && Array.isArray(content) && content.length === 1
    && content[0]?.type === "text" && typeof content[0].text === "string"
    && Object.keys(content[0]).length === 2;
  const contextNotice = strictHostContext ? false : hostContextNotice(event, source);
  return {
    pluginNotice,
    contextNotice,
    untrustedNotice: event?.type === "user/message" && !pluginNotice,
    isGenuineUserBoundary: event?.type === "user/message" && !pluginNotice && !contextNotice,
  };
}

function cutOk(fn, session, seq) {
  try {
    return fn(session, seq);
  } catch {
    return false;
  }
}

function restartCaptureCursor(events, keepRounds = DEFAULTS.keepRounds) {
  const results = (events || []).filter((event) => event?.type === "tool/result");
  if (results.length <= keepRounds) return 0;
  const boundary = results[results.length - keepRounds - 1];
  return Number.isInteger(boundary?.seq) ? boundary.seq + 1 : 0;
}

function sessionKey(agent) {
  const id = agent?.session?.id;
  return typeof id === "string" && id.length > 0 ? id : DEFAULT_KEY;
}

function shadowBody(messages) {
  return (messages || []).map((message) => shadowSections(message)).join("\n\n");
}

export function freshShadowFile(kind, key, access = {}) {
  const shadow = shadowDirectory();
  ensureShadowDir(shadow, access);

  const dir = sessionDir(shadow, key);
  ensureShadowDir(dir, access);

  return join(
    dir,
    `${kind}-${Date.now()}-${randomBytes(4).toString("hex")}.txt`,
  );
}

function commandFromCall(event) {
  if (event?.type !== "tool/call") return "";
  let args = event.data?.arguments;
  if (typeof args === "string") {
    try {
      args = JSON.parse(args);
    } catch {
      args = {};
    }
  }
  const command = args?.command || args?.cmd || event.data?.name || "";
  return String(command || "").split("\n")[0].trim();
}

function shadowFilePath(requested, key) {
  if (requested) return requested;
  return freshShadowFile("shadow", key);
}

function eventPruned(event, text) {
  const op = event?.surfaceOp;
  if (op === "append") return false;
  if (op && typeof op === "object" && op.op === "replace") return true;
  return hasPruneMarker(text);
}

function spanCopyNeeded(pieces) {
  if (String(process.env.SPINE_SPAN_COPY || "") === "1") return true;
  return (pieces || []).some((piece) => piece?.pruned === true || (piece?.pruned === undefined && hasPruneMarker(piece?.text)));
}

export function saveShadowImpl(
  messages,
  required,
  shadowFile,
  warnKey = DEFAULT_KEY,
  protectPaths = [],
  access = {},
  rotationIO = {},
) {
  const shadow = shadowDirectory();
  const file = shadowFilePath(shadowFile, warnKey);
  const body = shadowFileBody(warnKey, shadowBody(messages));
  const cap = shadowMaxBytes();
  const result = saveShadowTransaction({
    shadow,
    file,
    body,
    required,
    protectPaths,
    sessionKey: warnKey,
    cap,
    access,
    rotationIO,
  });
  if (!result?.ok) {
    if (result?.reason === "scan-incomplete" || result?.reason === "invalid-measurement") {
      const error = result.reason === "scan-incomplete"
        ? "spine: shadow capacity scan is incomplete; backup refused; leaving the span"
        : "spine: shadow capacity measurement is invalid; backup refused; leaving the span";
      this.ctx.logger?.warn?.(error);
    } else if (result?.rotation) {
      this.warnShadowFull(warnKey, shadow, result.rotation.used, cap);
    }
    return result;
  }
  const rotation = result.rotation;
  if (rotation.deleted > 0) {
    this.ctx.logger?.info?.(
      `spine: shadow 轮换 删除 ${rotation.deleted} 个文件，` +
      `腾出 ${rotation.freed} 字节，` +
      `用量 ${rotation.used + Buffer.byteLength(body)}/${cap}`,
    );
  }
  if (rotation.oversize) this.warnShadowOversize(warnKey, cap);
  return result;
}

export { saveShadowImpl as saveShadow };

export function selectNewestChunk(session, measurement, key = DEFAULT_KEY, context = {}) {
  const settings = context.settings ?? readSettings();
  lastMergeVerdict = null;
  lastBigVerdict = null;
  const decision = jobCutDecision(context.jobs || []);
  if (!decision.cut) return null;
  const nodes = session.surface.nodes;
  const priced = measurement.nodes;
  if (nodes.length === 0 || nodes.length !== priced.length) return null;
  // 政策核算必须用逐节点估算的总量：DSH 0.4 的 totalTokens 可能带 provider 用量基线，
  // 而 prefix/span 是逐节点估算；混在一起会把基线差当成尾巴重写，小刀永远回不了本。
  // payback/cacheGuard/merge 都用它；minTokens/officialAbove/drain/spanCap 是 host 阈值口径，继续用 measuredTotal。
  const policyTotal = priced.reduce((sum, node) => sum + (Number(node?.tokens) || 0), 0);
  const strictHostContext = Number(settings.strictHostContext) > 0;
  const classifications = nodes.map((seq) => classifyUserEvent(session, seq, strictHostContext));
  const first = session.eventAt(nodes[0])?.type === "system/message" ? 1 : 0;
  let end = priced.length - 1;
  let floorCard = -1;
  for (let index = first; index <= end; index += 1) {
    if (isCheckpoint(session, nodes[index])) floorCard = index;
  }
  const bigCut = context.big === true;
  while (end >= first) {
    if (!bigCut && floorCard >= 0 && end <= floorCard) return null;
    const event = session.eventAt(nodes[end]);
    const shortTail = event?.type === "assistant/message" || (event?.type === "user/message" && priced[end].tokens < 400);
    if (!shortTail) break;
    if (bigCut) break;
    end -= 1;
  }
  if (!bigCut && floorCard >= 0 && end <= floorCard) return null;
  while (end >= first && !cutOk(toolPairingBalancedAfter, session, nodes[end])) end -= 1;
  const visible = [];
  for (let index = first; index <= end; index += 1) {
    const event = session.eventAt(nodes[index]);
    const toolCalls = event?.type === "assistant/message"
      ? (event.data?.message?.content || []).filter((block) => block.type === "tool-call").length
      : 0;
    const toolCallId = event?.data?.message?.toolCallId || "";
    const call = toolCallId ? context.calls?.get?.(toolCallId) : null;
    visible.push({
      index,
      type: event?.type === "tool/result" ? "tool" : "other",
      toolCalls,
      longRead: event?.type === "tool/result" && call?.name === "read" && (priced[index].tokens || 0) >= settings.chunkMin,
      checkpoint: isCheckpoint(session, nodes[index]),
    });
  }
  const floorVisible = visible.reduce((found, item, index) => item.checkpoint ? index : found, -1);
  let rounds = keptToolRounds(visible, settings.keepRounds, floorVisible);
  if (rounds.length > 1) {
    // 小刀收窄得更紧：留着 12k 尾巴时实测回本 10.7 步仍过不了 8 步门槛，8k 尾巴约 5.5 步才能过；大刀保持 12k。
    const budget = Math.max(1, Number(context.tailTokens ?? context.bigTailTokens) || (bigCut ? BIG_TAIL_KEEP_TOKENS : SMALL_TAIL_KEEP_TOKENS));
    const roundTokens = (list) => {
      let sum = 0;
      for (let i = list[0].start; i <= list.at(-1).end; i += 1) sum += Number(priced[visible[i].index]?.tokens) || 0;
      return sum;
    };
    while (rounds.length > 1 && roundTokens(rounds) > budget) rounds = rounds.slice(1);
  }
  const newestLong = [...finishedToolRounds(visible)].reverse().find((round) => roundHasLongRead(visible, round));
  const span = rounds.length ? { start: rounds[0].start, end: rounds.at(-1).end } : null;
  const cutEnd = span ? reservedCutEnd(visible[span.start].index, first) : null;
  if (span && cutEnd === null) return null;
  if (cutEnd !== null) {
    end = cutEnd;
    if (bigCut) {
      while (end >= first && (classifications[end].isGenuineUserBoundary || !cutOk(toolPairingBalancedAfter, session, nodes[end]))) end -= 1;
    } else {
      while (end >= first && classifications[end].isGenuineUserBoundary && !(floorCard >= 0 && end - 1 <= floorCard)) end -= 1;
      if (floorCard >= 0 && end <= floorCard) return null;
      if (isCheckpoint(session, nodes[end])) return null;
      while (end >= first && !cutOk(toolPairingBalancedAfter, session, nodes[end])) {
        if (floorCard >= 0 && end - 1 <= floorCard) return null;
        end -= 1;
      }
      if (floorCard >= 0 && end <= floorCard) return null;
    }
  }
  if (bigCut && end < first) return null;
  const longSpan = !bigCut && !context.disableLongRead && newestLong && visible[newestLong.start].index > floorCard
    ? { start: visible[newestLong.start].index, end: visible[newestLong.end].index }
    : null;
  if (!bigCut && !longSpan && (end < first || isCheckpoint(session, nodes[end]))) return null;
  const spanPieces = (spanStart, spanEnd) => {
    const pieces = [];
    let pendingCommand = "";
    const callSeqs = new Map();
    for (let index = 0; index < nodes.length; index += 1) {
      const event = session.eventAt(nodes[index]);
      const command = commandFromCall(event);
      if (command) pendingCommand = command;
      for (const block of event?.data?.message?.content || []) {
        if (block?.type === "tool-call" && block.id) callSeqs.set(block.id, nodes[index]);
      }
      if (index < spanStart || index > spanEnd) continue;
      const toolCallId = event?.data?.message?.toolCallId || "";
      const call = toolCallId ? context.calls?.get?.(toolCallId) : null;
      const isTool = event?.type === "tool/result";
      const looked = isTool && context.rawLookup && toolCallId ? (context.rawLookup(toolCallId) || { ok: false, toolCallId }) : null;
      const rawText = eventText(session, nodes[index]);
      const prunedKnown = event?.surfaceOp === "append" ? false : (event?.surfaceOp && typeof event.surfaceOp === "object" ? true : undefined);
      const excerpt = isTool ? rawExcerptText(rawText, looked, prunedKnown) : { text: rawText };
      const text = excerpt.text;
      pieces.push({
        role: eventRole(session, nodes[index]),
        source: event?.data?.source,
        ...classifications[index],
        text,
        isError: Boolean(event?.data?.message?.isError || event?.data?.isError),
        command: call?.command || (event?.type === "tool/result" ? pendingCommand : ""),
        name: call?.name || "",
        toolCallId,
        seq: nodes[index],
        time: event?.time,
        callSeq: toolCallId ? callSeqs.get(toolCallId) : undefined,
        turn: Number.isInteger(event?.data?.turn) ? event.data.turn : call?.turn,
        backgroundStart: event?.type === "tool/result" && Boolean(backgroundJobId(text)),
        raw: looked ? (excerpt.raw?.ok ? excerpt.raw : { ok: false, toolCallId }) : undefined,
        pruned: isTool ? eventPruned(event, rawText) : false,
      });
      if (event?.type === "tool/result") pendingCommand = "";
    }
    return pieces;
  };
  const liveText = (spanStart, spanEnd) => {
    const bits = [];
    for (let index = 0; index < nodes.length; index += 1) {
      if (index >= spanStart && index <= spanEnd) continue;
      bits.push(eventText(session, nodes[index]));
    }
    return bits.join("\n");
  };
  const extras = { jobs: context.jobs || [], ranked: Number(settings.scriptEngine) > 0 };
  const items = nodes.map((seq, index) => {
    const event = session.eventAt(seq);
    const type = event?.type === "user/message" ? "user"
      : event?.type === "assistant/message" ? "assistant"
      : event?.type === "tool/result" ? "tool"
      : event?.type === "system/message" ? "system" : "other";
    return {
      type,
      ...classifications[index],
      tokens: priced[index].tokens,
      checkpoint: isCheckpoint(session, seq),
      balancedBefore: cutOk(toolPairingBalancedBefore, session, seq),
      balancedAfter: cutOk(toolPairingBalancedAfter, session, seq),
    };
  });
  const spanCap = spanCapFor({ totalTokens: Number(context.totalTokens) || 0, settings });
  const cutOptions = {
    engine: context.engine || "cloud",
    chunkMin: settings.chunkMin,
    chunkMax: spanCap,
    hardMax: Math.max(spanCap, Number(settings.chunkMax) || 0),
    pointerMax: settings.pointerTokens,
    maxEnd: end,
    totalTokens: context.totalTokens,
    drain: context.drain === true,
    deep: context.deep === true,
    urgentTokens: URGENT_TOKENS,
  };
  let longPicked = null;
  const forceLongRead = context.forceLongRead === true;
  if (longSpan) {
    const candidate = cutLongReadRound(items, longSpan.start, longSpan.end, cutOptions);
    if (candidate && candidate.start >= longSpan.start && candidate.end <= longSpan.end) {
      longPicked = candidate;
    }
  }
  let ordinaryPicked = null;
  if (!bigCut && end >= first && !isCheckpoint(session, nodes[end])) {
    ordinaryPicked = selectCutIndexes(items, cutOptions);
  }
  if (bigCut) {
    const line = Number(settings.officialAbove) || 0;
    const target = Math.max(1, Math.floor(line * BIG_TAIL_TARGET_RATIO));
    // 目标/压线沿用 measured 对话量：officialAbove 是 host 的 totalTokens 口径，切后要把 measured 压回线下；
    // span/saved/rewrite 仍按逐节点估算，别把 total 换成 policyTotal，否则 usage 基线差大时目标不可达。
    const total = Number(context.totalTokens) || 0;
    const need = total - target;
    if (!(line > 0) || !(need > 0)) {
      lastBigVerdict = { reason: "below-target", target, total, line };
      return null;
    }
    const minGain = Math.max(0, Number(settings.minNetGain) || 0);
    const required = Math.max(need, minGain);
    const starts = bigTailStarts({
      items, first, end,
      startOk: (index) => cutOk(toolPairingBalancedBefore, session, nodes[index]),
      minSpan: Math.max(Number(settings.chunkMin) || 0, 1),
    });
    if (!starts.length) {
      lastBigVerdict = { reason: "no-span", first, end, target, total, need };
      return null;
    }
    // 候选按 span 从小到大（切点从晚到早）排队；每次只从可能达标的最小 span 开始试，
    // 不为了一个够不到的 required 把所有候选的卡片都建一遍。
    const evaluate = (candidate, { degrade = false } = {}) => {
      const pieces = spanPieces(candidate.startIndex, end);
      const spanChars = pieces.reduce((sum, piece) => sum + (piece.text?.length || 0), 0);
      const keepBudget = Math.min(20000, Math.max(8000, Math.round(spanChars * 0.25)));
      let card = buildCard(pieces.map((piece) => piece.text).join("\n"), liveText(candidate.startIndex, end),
        pieces, { ...extras, keepBudget });
      if (card.ok !== true && card.missing?.length && (degrade || card.missing.length <= 64)) card = digestMissingFacts(card);
      const cardTokens = Math.ceil((card.text || "").length / 3.5);
      const saved = candidate.spanTokens - cardTokens;
      const valid = card.ok === true && saved > 0;
      if (!valid) {
        lastBigVerdict = { reason: card.ok === true ? "not-smaller" : "card-incomplete",
          startSeq: nodes[candidate.startIndex], endSeq: nodes[end], spanTokens: candidate.spanTokens,
          cardTokens, missing: Array.isArray(card.missing) ? card.missing.length : 0 };
      }
      return { ...candidate, pieces, card, cardTokens, saved, valid };
    };
    let accepted = null;
    if (starts.at(-1).spanTokens >= required) {
      for (const candidate of starts) {
        if (candidate.spanTokens < required) continue;
        const entry = evaluate(candidate);
        if (entry.valid && entry.saved >= required) { accepted = entry; break; }
      }
    }
    let belowLine = null;
    if (!accepted) {
      // 目标压不回（真实会话里 usage 基线比逐节点估算高，target 可能不可达）时，
      // 至少压回线下：从最晚的达标起点试，尽量多留前缀；卡片事实缺失按 best-effort 降级保留。
      const floor = Math.max(1, minGain, Math.max(0, total - line));
      for (const candidate of starts) {
        if (candidate.spanTokens < floor) continue;
        const entry = evaluate(candidate, { degrade: true });
        if (entry.valid && entry.saved >= floor) { belowLine = entry; break; }
      }
    }
    let fallback = null;
    if (!accepted && !belowLine) {
      for (let index = starts.length - 1; index >= 0; index -= 1) {
        const entry = evaluate(starts[index], { degrade: true });
        if (entry.valid && entry.saved >= Math.max(1, minGain)) { fallback = entry; break; }
      }
    }
    const chosen = accepted || belowLine || fallback;
    if (!chosen) {
      if (!lastBigVerdict) lastBigVerdict = { reason: "not-worth-it", target, total, need, minGain };
      else lastBigVerdict = { ...lastBigVerdict, target, total, need, minGain, fallbackSaved: 0 };
      return null;
    }
    // 大刀只在真的能大刀阔斧时出手：正常达标段至少是 required（约大刀线的 40%），
    // 但目标不可达时的「压回线下」兜底可能只挑中十几 k～几十 k 的小口子。
    // 那种小口子不该用当前模型写大刀摘要，也不该在时间线上冒充大刀；拒绝后交给小刀（零模型脚本卡）。
    const minBigSpan = Math.ceil(line * 0.35);
    if (chosen.spanTokens < minBigSpan) {
      lastBigVerdict = {
        reason: "below-big-size", target, total, need, minGain,
        spanTokens: chosen.spanTokens, minBigSpan,
      };
      return null;
    }
    let text = chosen.card.text;
    if (!text.includes("回读位置")) text += "\n回读位置：卡片里的 seq 即事件号。";
    const after = chosen.afterTokens;
    lastBigVerdict = null;
    return {
      start: nodes[chosen.startIndex], end: nodes[end],
      tokens: chosen.spanTokens, after, keptTokens: after,
      card: spanCopyNeeded(chosen.pieces)
        ? attachBackupHint({ ...chosen.card, text }, freshShadowFile("cut", key))
        : attachLogRecall({ ...chosen.card, text, needsBackup: false }),
      prefix: chosen.prefixTokens, big: true,
      targetTokens: target, cardTokens: chosen.cardTokens, rewriteTokens: after + chosen.cardTokens,
      savedTokens: chosen.saved,
      ...(accepted ? {} : { bestEffort: true }),
    };
  }
  if (context.merge === true) {
    const cp = [];
    for (let index = first; index <= end; index += 1) {
      if (isCheckpoint(session, nodes[index])) cp.push(index);
    }
    if (!cp.length) {
      lastMergeVerdict = { reason: "no-card" };
      return null;
    }
    const newestCard = cp[cp.length - 1];
    let newestSpan = 0;
    for (let index = newestCard; index <= end; index += 1) newestSpan += priced[index].tokens;
    const breakEven = Number(settings.mergeBreakEven);
    // 回本/缓存核算必须与 prefixTokens/spanTokens 用同一套逐节点估算总量：
    // system 节点在 priced 里，provider 用量基线的差值不能被当成重写面。
    const totalTokens = policyTotal;
    const hardCap = Math.max(spanCap, (Number(settings.chunkMax) || 32000) * Math.max(1, Number(settings.mergeMaxSpan) || 0));
    const candidates = mergeSpanCandidates({
      items,
      cards: cp.reverse(),
      end,
      spanCap,
      hardCap,
      chunkMin: settings.chunkMin,
      totalTokens,
      breakEven,
      startOk: (index) => cutOk(toolPairingBalancedBefore, session, nodes[index]),
      stopOk: (index) => cutOk(toolPairingBalancedAfter, session, nodes[index]),
    });
    if (!candidates.length) {
      lastMergeVerdict = { reason: "no-span", cards: cp.length, hardCap,
        nearestCard: nodes[newestCard], nearestSpan: newestSpan, endSeq: nodes[end] };
      return null;
    }
    const rejected = [];
    for (const best of candidates.slice(0, 4)) {
      const spanSeq = { start: nodes[best.startIndex], end: nodes[best.stop] };
      const pieces = spanPieces(best.startIndex, best.stop);
      const keepBudget = Math.min(16000, Math.max(8000, Math.round(best.spanTokens * 0.25)));
      let card = buildCard(pieces.map((piece) => piece.text).join("\n"), liveText(best.startIndex, best.stop),
        pieces, { ...extras, keepBudget });
      if (card.ok !== true && card.missing?.length && card.missing.length <= 64) {
        card = digestMissingFacts(card);
      }
      const cardTokens = Math.ceil((card.text || "").length / 3.5);
      const saved = best.spanTokens - cardTokens;
      const missTokens = best.rewriteTokens + cardTokens;
      const affordable = !(Number.isFinite(breakEven) && breakEven > 0 && saved > 0 && missTokens > saved * breakEven);
      if (card.ok !== true) {
        rejected.push({ ...spanSeq, reason: "card-incomplete", spanTokens: best.spanTokens, cardTokens });
        continue;
      }
      if (!affordable) {
        rejected.push({
          ...spanSeq, reason: "breakeven", spanTokens: best.spanTokens, cardTokens, saved,
          missTokens, rewriteTokens: best.rewriteTokens, breakEven, window: best.window,
          payback: saved > 0 ? Number((missTokens / saved).toFixed(2)) : null,
        });
        continue;
      }
      const mergeGuard = cacheGuard({
        totalTokens, prefixTokens: best.prefixTokens, rewriteTokens: missTokens, netGain: saved,
        recentRewriteTokens: Number(context.recentRewriteTokens) || 0,
      });
      if (mergeGuard) {
        rejected.push({ ...spanSeq, reason: mergeGuard, spanTokens: best.spanTokens, cardTokens, saved });
        continue;
      }
      if (netGainTooSmall(best.spanTokens, card.text, settings.minNetGain)) {
        rejected.push({ ...spanSeq, reason: "netgain", spanTokens: best.spanTokens, cardTokens, saved });
        continue;
      }
      let after = 0;
      for (let index = best.stop + 1; index < priced.length; index += 1) after += priced[index].tokens;
      let tailRest = 0;
      for (let index = best.stop + 1; index <= end; index += 1) tailRest += priced[index].tokens;
      let text = card.text;
      if (!text.includes("回读位置")) text += "\n回读位置：卡片里的 seq 即事件号。";
      return { start: spanSeq.start, end: spanSeq.end, tokens: best.spanTokens, after,
        keptTokens: Math.max(0, after - tailRest),
        card: spanCopyNeeded(pieces)
          ? attachBackupHint({ ...card, text }, freshShadowFile("cut", key))
          : attachLogRecall({ ...card, text, needsBackup: false }),
        prefix: best.prefixTokens, merge: true };
    }
    lastMergeVerdict = { reason: rejected[0]?.reason || "rejected", cards: cp.length, hardCap,
      candidates: candidates.length, nearestCard: nodes[newestCard], nearestSpan: newestSpan,
      ...(rejected[0] || {}) };
    return null;
  }

  const candidates = [];
  const addCandidate = (candidate, usedLongCut) => {
    if (!candidate || candidates.some((item) => item.candidate === candidate)) return;
    candidates.push({ candidate, usedLongCut });
  };
  if (forceLongRead) {
    addCandidate(longPicked, true);
  } else if (longPicked && ordinaryPicked) {
    const longTokens = longPicked.tokens || 0;
    const ordinaryTokens = ordinaryPicked.tokens || 0;
    if (ordinaryTokens >= longTokens) {
      addCandidate(ordinaryPicked, false);
      addCandidate(longPicked, true);
    } else {
      addCandidate(longPicked, true);
      addCandidate(ordinaryPicked, false);
    }
  } else {
    addCandidate(ordinaryPicked, false);
    addCandidate(longPicked, true);
  }
  if (!candidates.length) return null;

  const evaluateCandidate = ({ candidate, usedLongCut }) => {
    const picked = { ...candidate };
    if (picked.pointerOnly) {
      const result = session.eventAt(nodes[picked.end]);
      const id = result?.data?.message?.toolCallId;
      let pairStart = -1;
      if (id) {
        for (let index = picked.end - 1; index >= 0; index -= 1) {
          const blocks = session.eventAt(nodes[index])?.data?.message?.content || [];
          if (blocks.some((block) => block?.type === "tool-call" && block.id === id)) {
            pairStart = index;
            break;
          }
        }
      }
      if (pairStart < 0) return null;
      if (usedLongCut && pairStart < longSpan.start) return null;
      if (!pointerSpanAllowed(items, pairStart, picked.end, context.engine || "cloud")) return null;
      if (!cutOk(toolPairingBalancedBefore, session, nodes[pairStart])) return null;
      picked.start = pairStart;
    }
    if (usedLongCut && (picked.start < longSpan.start || picked.end > longSpan.end)) return null;

    if (!picked.pointerOnly) {
      let expandedStart = picked.start;
      let expandedTokens = items.slice(expandedStart, picked.end + 1)
        .reduce((sum, item) => sum + (item.tokens || 0), 0);
      while (expandedStart > first) {
        const previous = expandedStart - 1;
        if (isCheckpoint(session, nodes[previous])) break;
        if (classifications[previous].isGenuineUserBoundary) break;
        if (usedLongCut && previous < longSpan.start) break;
        const nextTokens = expandedTokens + (priced[previous].tokens || 0);
        if (nextTokens > spanCap) break;
        const trialPieces = spanPieces(previous, picked.end);
        const trialCard = buildCard(
          trialPieces.map((piece) => piece.text).join("\n"),
          liveText(previous, picked.end),
          trialPieces,
          extras,
        );
        if (trialCard.ok !== true) break;
        expandedStart = previous;
        expandedTokens = nextTokens;
      }
      while (expandedStart <= picked.end &&
          !cutOk(toolPairingBalancedBefore, session, nodes[expandedStart])) {
        expandedTokens -= priced[expandedStart].tokens || 0;
        expandedStart += 1;
      }
      if (expandedStart > picked.end) return null;
      picked.start = expandedStart;
    }
    const start = picked.start;
    const candidateEnd = picked.end;
    const tokens = items.slice(start, candidateEnd + 1).reduce((sum, item) => sum + item.tokens, 0);
    if (!picked.pointerOnly && tokens < settings.minNetGain) return null;
    const pieces = spanPieces(start, candidateEnd);
    if (picked.pointerOnly && pieces.some((piece) => piece.role === "tool" && isToolFailure(piece.text, piece.isError))) return null;
    let card = picked.pointerOnly
      ? { ok: true, text: pointerOnlyText(pieces), hardLines: [], missing: [], needsBackup: false, rawPaths: [] }
      : buildCard(pieces.map((piece) => piece.text).join("\n"), liveText(start, candidateEnd), pieces, extras);
    if (card.ok !== true) return null;
    if (!picked.pointerOnly && netGainTooSmall(tokens, card.text, settings.minNetGain)) {
      return null;
    }
    if (!picked.pointerOnly) {
      const prefixTokens = priced.slice(0, start).reduce((sum, item) => sum + (item.tokens || 0), 0);
      const verdict = cutPolicy({
        totalTokens: policyTotal,
        spanTokens: tokens,
        cardTokens: Math.ceil((card.text || "").length / 3.5),
        prefixTokens,
        settings,
        recentRewriteTokens: Number(context.recentRewriteTokens) || 0,
      });
      if (!verdict.allow) return null;
    }
    if (!cutOk(toolPairingBalancedAfter, session, nodes[candidateEnd])) return null;
    let after = 0;
    for (let index = candidateEnd + 1; index < priced.length; index += 1) after += priced[index].tokens;
    let candidateKeptTokens = 0;
    for (const round of rounds) {
      const roundStart = visible[round.start]?.index;
      const roundEnd = visible[round.end]?.index;
      if (!Number.isInteger(roundStart) || !Number.isInteger(roundEnd) || roundStart <= candidateEnd) continue;
      for (let index = roundStart; index <= roundEnd; index += 1) candidateKeptTokens += priced[index].tokens;
    }
    let prefix = 0;
    for (let index = 0; index < start; index += 1) prefix += priced[index].tokens;
    if (!card.text.includes("回读位置")) card = { ...card, text: `${card.text}\n回读位置：卡片里的 seq 即事件号。` };
    card = spanCopyNeeded(pieces)
      ? attachBackupHint(card, freshShadowFile("cut", key))
      : attachLogRecall({ ...card, needsBackup: false });
    return { start: nodes[start], end: nodes[candidateEnd], tokens, after, keptTokens: candidateKeptTokens, card, prefix };
  };

  for (const candidate of candidates) {
    const result = evaluateCandidate(candidate);
    if (result) return result;
  }
  return null;
}

export { isCheckpoint, planMessages, spineCheckpointSource };

export default class SpineCompactionEngine extends BasicCompactionEngine {
  sessionState = new Map();
  shadowFullWarned = new Set();
  rawSeen = new Map();
  callIndex = new Map();
  captureCursor = new Map();
  pendingCaptures = new Set();
  pendingCaptureJobs = new Map();
  pendingCaptureKeys = new Set();
  pendingCatchups = new Map();
  pendingCatchupJobs = new Set();
  pendingCuts = new Set();
  captureRetryStats = new Map();
  retryableCaptureSeqs = new Map();
  retryableCaptureSeeded = new Set();
  captureRecoveryHolds = new Map();
  pruneGuarded = false;
  catalogCache = [];
  catalogPromise = null;

  constructor(ctx, config, resolvedConfig) {
    if (process.env.SPINE_ENGINE_FAIL === "construct") throw new Error("spine: constructor refused");
    super(ctx, resolvedConfig ?? engineConfig(config));
    this.persistCapture = true;
    this.catalogPromise = loadPiAiCatalog().then((catalog) => {
      this.catalogCache = catalog;
      if (!catalog.length) this.catalogPromise = null;
      return catalog;
    }).catch(() => {
      this.catalogPromise = null;
      return [];
    });
    if (process.env.SPINE_ENGINE_FAIL === "after-super") throw new Error("spine: after super");
    this.liveConfig = config;
    try {
      ctx.effect(() => async () => {
        await Promise.allSettled([...this.pendingCuts, ...this.pendingCaptures, ...this.pendingCatchupJobs]);
      });
      ctx.on("session/event", (session, event) => {
        try {
          if (this.standDown?.() || !compactionEnabled(sessionKey({ session }))) return;
          this.noteEvent(session, event);
          this.noteCutFeedback(session, event);
          if (event?.type === "turn/end" && isCuttableTurnEnd(event)) {
            const state = this.sessionState.get(sessionKey({ session }));
            if (state?.liveAgent) this.scheduleTurnEndMaintenance(state.liveAgent, event.seq, event);
          }
          if (event?.type !== "tool/result") return;
          const id = event.data?.message?.toolCallId;
          if (!id) return;
          const key = this.rawKey(session, id);
          const cached = this.cachedCaptureFor(session, event);
          if (cached && !cached.retryable) {
            this.noteCaptureResult(session, event, cached);
            return;
          }
          if (v2Enabled() && hasPruneMarker(messageText(event.data?.message))) {
            const rescued = takePrunedOriginal(messageText(event.data?.message));
            if (rescued) {
              try {
                const sessionId = sessionKey({ session });
                const backend = defaultV2();
                backend.fallback.put(rescued.original);
                const record = backend.capture({
                  sessionId, toolCallId: id, seq: event.seq, text: rescued.original,
                  label: readResultLabel(null, "", event.data?.turn), unpruned: true,
                });
                if (record?.ok) {
                  const okRec = { ...record, aclVerified: true };
                  this.rawSeen.set(key, okRec);
                  this.noteCaptureResult(session, event, okRec);
                  return;
                }
              } catch (error) { noteShadowWarning(ctx.logger, error); }
            }
          }
          if (this.pendingCaptureKeys.has(key)) return;
          this.pendingCaptureKeys.add(key);
          let job;
          job = new Promise((resolve) => {
            scheduleImmediate(() => {
              try {
                if (this.standDown?.()) return;
                const current = this.cachedCaptureFor(session, event);
                if (!current || current.retryable) {
                  const record = this.captureOne(session, event);
                  this.noteCaptureResult(session, event, record);
                }
              } catch (error) {
                noteShadowWarning(ctx.logger, error);
              } finally {
                this.pendingCaptureKeys.delete(key);
                this.pendingCaptures.delete(job);
                if (this.pendingCaptureJobs.get(key) === job) this.pendingCaptureJobs.delete(key);
                resolve();
              }
            });
          });
          this.pendingCaptures.add(job);
          this.pendingCaptureJobs.set(key, job);
        } catch (error) {
          noteShadowWarning(ctx.logger, error);
        }
      });
      ctx.on("agent/created", ({ agent }) => {
        if (this.standDown?.()) return;
        this.stateFor(agent);
      });
      ctx.on("agent/status", ({ agent, status }) => {
        if (status !== "idle") return;
        if (this.standDown?.()) return;
        const state = this.stateFor(agent);
        if (!state.turnEndScheduled) {
          const events = agent.session.snapshotEvents();
          if (state.turnEndSeq <= state.lastMaintenanceTurnEndSeq && latestTurnCompleted(events)) {
            const completed = latestCompletedTurnEnd(events);
            if (completed && Number.isInteger(completed.seq)) {
              state.turnEndSeq = completed.seq;
              state.turnEndEvent = completed;
            }
          }
          this.startTurnMaintenance(agent, events);
        }
        this.kickHandoverWhenIdle(agent);
      });
      ctx.on("agent/pre-step", async ({ agent, signal }, next) => {
        await this.waitForMaintenance(agent, signal);
        return typeof next === "function" ? next() : undefined;
      }, { prepend: true });
      ctx.on("agent/turn-stopping", async ({ agent, signal }) => {
        await this.runTurnStoppingMaintenance(agent, signal);
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      ctx.logger?.warn?.(`spine: 本会话未接管自动小切。${message}`);
    }
  }

  systemOverheadTokens(session) {
    try {
      const meter = this.ctx.tokenMeter;
      if (!meter?.estimateMessage) return 0;
      const nodes = session?.surface?.nodes || [];
      for (let index = nodes.length - 1; index >= 0; index -= 1) {
        const event = session.eventAt(nodes[index]);
        if (event?.type !== "system/message") continue;
        const tokens = Number(meter.estimateMessage(event.data?.message));
        return Number.isFinite(tokens) && tokens > 0 ? tokens : 0;
      }
    } catch {}
    return 0;
  }
  settingsFor(agentOrSession) {
    const sid = sessionKey(agentOrSession && agentOrSession.session ? agentOrSession : { session: agentOrSession });
    return readSettings(this.liveConfig, process.env, presetLayerFor(sid));
  }

  standDown() {
    const peers = activeCompactionPeers(this.ctx);
    if (peers.length) warnCompactionStandDown(this.ctx);
    return peers.length > 0;
  }

  recordDecision(state, record = {}) {
    const key = state?.key || DEFAULT_KEY;
    const prefix = `${key}\0`;
    const session = state?.liveAgent?.session;
    this.reconcileCardRawPaths(state, session);
    const protectPaths = [];
    if (state?.lastCardPath) protectPaths.push(state.lastCardPath);
    for (const rawPath of state?.cardRawPaths || []) {
      if (!rawPath) continue;
      protectPaths.push(rawPath, `${rawPath}.meta.json`);
    }
    const liveIds = new Set();
    for (const seq of session?.surface?.nodes || []) {
      const event = session.eventAt?.(seq);
      const id = event?.type === "tool/result" ? event.data?.message?.toolCallId : "";
      if (id) liveIds.add(id);
    }
    for (const [rawKey, raw] of this.rawSeen || []) {
      if (!rawKey.startsWith(prefix) || !raw?.path || !liveIds.has(rawKey.slice(prefix.length))) continue;
      protectPaths.push(raw.path, `${raw.path}.meta.json`);
    }
    appendDecision(shadowDirectory(), { sid: key, ...record }, { protectPaths });
  }

  reconcileCardRawPaths(state, session) {
    if (!state || !session?.surface?.nodes) return;
    const root = sessionDir(shadowDirectory(), state.key || DEFAULT_KEY);
    const paths = [];
    let sawSpineCard = false;
    for (const seq of session.surface.nodes) {
      const event = session.eventAt?.(seq);
      const source = event?.type === "user/message" ? event.data?.source : null;
      if (source?.kind !== SPINE_SOURCE_KIND) continue;
      sawSpineCard = true;
      for (const name of Array.isArray(source.rawNames) ? source.rawNames : []) {
        if (typeof name !== "string" || !name || name !== basename(name)) continue;
        paths.push(join(root, name));
      }
    }
    if (sawSpineCard) {
      state.cardRawPaths = [...new Set(paths)];
      state.cardRawPathsStructured = true;
    } else if (state.cardRawPathsStructured) {
      state.cardRawPaths = [];
    }
  }

  ownedSignal(signal) {
    const controller = new AbortController();
    const dispose = this.ctx.on("internal/status", () => {
      if (this.standDown?.()) controller.abort();
    }, { global: true });
    if (this.standDown?.()) controller.abort();
    return {
      signal: signal ? AbortSignal.any([signal, controller.signal]) : controller.signal,
      dispose,
    };
  }

  stateFor(agent) {
    const key = sessionKey(agent);
    let state = this.sessionState.get(key);
    if (state) {
      state.liveAgent = agent;
      this.sessionState.delete(key);
      this.sessionState.set(key, state);
      return state;
    }
    state = {
      key,
      liveAgent: agent,
      warming: false,
      localOnly: false,
      approvedCard: null,
      lastPrefix: "",
      lastPrefixTokens: 0,
      turnBase: null,
      maxTurnGrowth: 0,
      maintenanceJob: null,
      retryWaitingJob: null,
      maintenanceAbort: null,
      maintenanceOwner: null,
      turnEndScheduled: false,
      turnEndPending: false,
      handoverBusy: false,
      bigRetryAfter: 0,
      turnEndSeq: -1,
      lastMaintenanceTurnEndSeq: -1,
      lastStoppingTurnEndSeq: -1,
      lastStoppingTurnStartSeq: -1,
      rawCutRetryAttempts: 0,
      lastCardPath: "",
      cardRawPaths: [],
      cardRawPathsStructured: false,
    };
    this.sessionState.set(key, state);
    if (this.sessionState.size > MAX_TRACKED_SESSIONS) {
      for (const [oldKey, old] of this.sessionState) {
        if (this.sessionState.size <= MAX_TRACKED_SESSIONS) break;
        if (oldKey === key || old.warming || old.localOnly) continue;
        this.sessionState.delete(oldKey);
      }
    }
    return state;
  }

  startTurnMaintenance(agent, events = agent.session.snapshotEvents()) {
    if (this.standDown?.() || !compactionEnabled(sessionKey(agent))) return;
    const state = this.stateFor(agent);
    const boundaryCompleted = Number.isInteger(state.turnEndSeq) && state.turnEndSeq >= 0;
    if (!latestTurnCompleted(events) && !boundaryCompleted) return;
    if (state.warming) {
      state.turnEndPending = true;
      return;
    }
    if (state.turnEndSeq <= state.lastMaintenanceTurnEndSeq) return;
    const boundary = state.turnEndEvent || latestCompletedTurnEnd(events);
    const boundaryStartSeq = turnStartForBoundary(events, boundary)?.seq;
    const activeStartSeq = boundaryStartSeq ?? latestTurnStart(events)?.seq;
    const sameStoppingTurn = Number.isInteger(state.lastStoppingTurnStartSeq) &&
      state.lastStoppingTurnStartSeq >= 0 && Number.isInteger(activeStartSeq)
      ? state.lastStoppingTurnStartSeq === activeStartSeq
      : state.lastStoppingTurnEndSeq >= 0 && state.turnEndSeq === state.lastStoppingTurnEndSeq;
    if (state.lastStoppingTurnStartSeq >= 0 && Number.isInteger(activeStartSeq) && !sameStoppingTurn) {
      state.lastStoppingTurnStartSeq = -1;
      state.lastStoppingTurnEndSeq = -1;
    }
    if (sameStoppingTurn) {
      state.lastMaintenanceTurnEndSeq = state.turnEndSeq;
      state.lastStoppingTurnStartSeq = -1;
      state.lastStoppingTurnEndSeq = -1;
      return;
    }
    if (state.turnEndSeq > state.lastMaintenanceTurnEndSeq) {
      state.lastMaintenanceTurnEndSeq = state.turnEndSeq;
    }
    state.warming = true;
    let job;
    job = (async () => {
      await null;
      return this.finishTurn(agent, events, { deferCapture: true });
    })()
      .catch((error) => noteShadowWarning(this.ctx?.logger, error))
      .finally(() => {
        if (!state.pendingMaintenance) state.warming = false;
        if (state.maintenanceJob === job) state.maintenanceJob = null;
        if (state.maintenanceAbort) state.maintenanceAbort = null;
        this.pendingCuts.delete(job);
        if (state.turnEndPending && !state.warming) {
          state.turnEndPending = false;
          this.scheduleTurnEndMaintenance(agent, state.turnEndSeq);
        }
        this.kickHandoverWhenIdle(agent);
      });
    state.maintenanceJob = job;
    this.pendingCuts.add(job);
  }

  async runTurnStoppingMaintenance(agent, signal) {
    if (this.standDown?.() || signal?.aborted) return;
    const state = this.stateFor(agent);
    if (state.warming) {
      state.turnEndPending = true;
      return;
    }
    state.warming = true;
    const owner = {};
    const maintenanceAbort = new AbortController();
    state.maintenanceOwner = owner;
    state.maintenanceAbort = maintenanceAbort;
    const forwardAbort = () => {
      if (!maintenanceAbort.signal.aborted) maintenanceAbort.abort(signal?.reason);
    };
    signal?.addEventListener("abort", forwardAbort, { once: true });
    if (signal?.aborted) forwardAbort();
    let job;
    job = (async () => {
      await null;
      try {
        const settings = this.settingsFor(agent);
        const events = agent.session.snapshotEvents();
        const stoppingEnd = latestCompletedTurnEnd(events);
        const stoppingSeq = stoppingEnd?.seq;
        const stoppingStartSeq = (turnStartForBoundary(events, stoppingEnd) || latestTurnStart(events))?.seq;
        if (Number.isInteger(stoppingSeq)) {
          state.turnEndSeq = Number.isInteger(state.turnEndSeq) ? Math.max(state.turnEndSeq, stoppingSeq) : stoppingSeq;
          state.turnEndEvent = stoppingEnd;
        }
        let catchup = { finished: true, progressed: false, retryRequested: false };
        if (events.length > CAPTURE_EVENT_BATCH) {
          catchup = this.scheduleCaptureCatchup(agent, events, settings, { freezeSnapshot: true });
        } else {
          await this.flushPendingCaptures(agent.session);
          this.captureNew(agent.session, events, settings);
        }
        if (catchup?.promise && !catchup.finished) await catchup.promise;
        if (maintenanceAbort.signal.aborted) return false;
        await this.flushPendingCaptures(agent.session);
        if (maintenanceAbort.signal.aborted) return false;
        const completed = await this.finishTurn(agent, events, { maintenanceRetry: true, skipCapture: true });
        if (completed === true && (stoppingSeq !== undefined || stoppingStartSeq !== undefined)) {
          state.lastStoppingTurnEndSeq = stoppingSeq ?? -1;
          state.lastStoppingTurnStartSeq = stoppingStartSeq ?? -1;
        }
      } finally {
        signal?.removeEventListener("abort", forwardAbort);
        this.pendingCuts.delete(job);
        if (state.maintenanceOwner === owner) {
          state.warming = false;
          state.pendingMaintenance = false;
          state.maintenanceAbort = null;
          state.maintenanceOwner = null;
          if (state.maintenanceJob === job) state.maintenanceJob = null;
          if (state.turnEndPending) {
            state.turnEndPending = false;
            this.scheduleTurnEndMaintenance(agent, state.turnEndSeq);
          }
        }
        this.kickHandoverWhenIdle(agent);
      }
    })();
    state.maintenanceJob = job;
    this.pendingCuts.add(job);
    if (!signal) await job;
    else {
      let abort;
      const aborted = new Promise((resolve) => {
        abort = () => resolve();
        if (signal.aborted) resolve();
        else signal.addEventListener("abort", abort, { once: true });
      });
      try { await Promise.race([job, aborted]); }
      finally { signal.removeEventListener("abort", abort); }
    }
  }

  scheduleTurnEndMaintenance(agent, seq, boundaryEvent = null) {
    if (this.standDown?.()) return;
    const state = this.stateFor(agent);
    if (Number.isInteger(seq)) {
      if (seq >= state.turnEndSeq && boundaryEvent) state.turnEndEvent = boundaryEvent;
      state.turnEndSeq = Math.max(state.turnEndSeq, seq);
    }
    if (state.turnEndScheduled) return;
    state.turnEndScheduled = true;
    scheduleImmediate(async () => {
      state.turnEndScheduled = false;
      if (this.standDown?.()) return;
      const snapshot = agent.session.snapshotEvents();
      const boundary = state.turnEndEvent;
      const events = boundary && !snapshot.some((event) => event?.seq === boundary.seq)
        ? [...snapshot, boundary]
        : snapshot;
      const boundaryCompleted = Number.isInteger(state.turnEndSeq) && state.turnEndSeq >= 0;
      if (!latestTurnCompleted(events) && !boundaryCompleted) return;
      if (state.warming) {
        if (state.turnEndSeq > state.lastMaintenanceTurnEndSeq) state.turnEndPending = true;
        return;
      }
      this.startTurnMaintenance(agent, events);
    });
  }

  async waitForMaintenance(agent, signal) {
    const state = this.stateFor(agent);
    const timeoutMs = Number.isFinite(this.prestepWaitTimeoutMs)
      ? Math.max(1, this.prestepWaitTimeoutMs)
      : PRESTEP_WAIT_TIMEOUT_MS;
    const timeoutController = new AbortController();
    const timeoutTimer = setTimeout(() => timeoutController.abort({ kind: "prestep-timeout" }), timeoutMs);
    try {
      const waitSignal = signal ? AbortSignal.any([signal, timeoutController.signal]) : timeoutController.signal;
      while (!waitSignal.aborted) {
        const jobs = [];
        if (state.maintenanceJob) jobs.push(state.maintenanceJob);
        const catchup = this.pendingCatchups.get(state.key);
        if (catchup?.promise) jobs.push(catchup.promise);
        if (!jobs.length) {
          if (!(state.pendingMaintenance || state.warming || state.retryScheduled)) break;
          await new Promise((resolve) => scheduleImmediate(resolve));
          if (timeoutController.signal.aborted && !signal?.aborted) {
            state.maintenanceAbort?.abort({ kind: "prestep-timeout" });
            if (Number.isInteger(state.turnEndSeq)) {
              state.lastMaintenanceTurnEndSeq = state.turnEndSeq - 1;
              state.turnEndPending = true;
              this.scheduleTurnEndMaintenance(agent, state.turnEndSeq, state.turnEndEvent);
            }
            this.recordDecision(state, { phase: "prestep", result: "timeout", timeoutMs });
            this.ctx.logger?.warn?.(`spine: maintenance wait exceeded ${timeoutMs}ms; letting provider request continue`);
            return;
          }
          continue;
        }
        const settled = Promise.allSettled(jobs);
        let abort;
        const aborted = new Promise((resolve) => {
          abort = () => resolve();
          waitSignal.addEventListener("abort", abort, { once: true });
        });
        await Promise.race([settled, aborted]);
        waitSignal.removeEventListener("abort", abort);
        if (!waitSignal.aborted) await new Promise((resolve) => scheduleImmediate(resolve));
        if (timeoutController.signal.aborted && !signal?.aborted) {
          state.maintenanceAbort?.abort({ kind: "prestep-timeout" });
          if (Number.isInteger(state.turnEndSeq)) {
            state.lastMaintenanceTurnEndSeq = state.turnEndSeq - 1;
            state.turnEndPending = true;
            this.scheduleTurnEndMaintenance(agent, state.turnEndSeq, state.turnEndEvent);
          }
          this.recordDecision(state, { phase: "prestep", result: "timeout", timeoutMs });
          this.ctx.logger?.warn?.(`spine: maintenance wait exceeded ${timeoutMs}ms; letting provider request continue`);
          return;
        }
        if (signal?.aborted) return;
      }
    } finally {
      clearTimeout(timeoutTimer);
    }
  }

  chunkPlan(session, chunk) {
    const messages = [];
    let on = false;
    for (const seq of session.surface.nodes) {
      if (seq === chunk.start) on = true;
      if (!on) continue;
      messages.push({ role: eventRole(session, seq), content: eventText(session, seq) });
      if (seq === chunk.end) break;
    }
    return planMessages(messages);
  }

  scheduleCaptureCatchup(agent, events, settings, options = {}) {
    this.pendingCatchups ||= new Map();
    this.pendingCatchupJobs ||= new Set();
    this.pendingCuts ||= new Set();
    const key = sessionKey(agent);
    let task = this.pendingCatchups.get(key);
    if (task) {
      task.agent = agent;
      task.session = agent.session;
      task.events = events;
      task.settings = settings;
      task.freezeSnapshot ||= options.freezeSnapshot === true;
      task.maintenanceRequested ||= options.maintenanceRequested === true;
      return task;
    }
    let resolve;
    const promise = new Promise((done) => { resolve = done; });
    task = {
      key,
      agent,
      session: agent.session,
      events,
      settings,
      phase: "previsible",
      eventIndex: 0,
      recoverIndex: 0,
      visibleIds: [...new Set(this.surfaceToolIds(agent.session))],
      scheduled: false,
      retryRequested: false,
      captureRetryAttempts: 0,
      progressed: false,
      hadRetry: false,
      failed: false,
      maintenanceRequested: options.maintenanceRequested === true,
      eventTail: Number.isInteger(events?.at?.(-1)?.seq) ? events.at(-1).seq : -1,
      surfaceTail: agent.session.surface?.nodes?.at?.(-1) ?? -1,
      freezeSnapshot: options.freezeSnapshot === true,
      resolve,
      promise,
    };
    this.pendingCatchups.set(key, task);
    this.pendingCatchupJobs.add(promise);
    this.queueCaptureCatchup(task);
    return task;
  }

  queueCaptureRetry(task) {
    if (!task || task.finished || task.scheduled) return;
    task.scheduled = true;
    const delay = Math.min(250, 10 * (2 ** Math.max(0, task.captureRetryAttempts - 1)));
    setTimeout(() => {
      task.scheduled = false;
      if (!task.finished) this.queueCaptureCatchup(task);
    }, delay);
  }

  queueCaptureCatchup(task) {
    if (!task || task.scheduled) return;
    task.scheduled = true;
    scheduleImmediate(() => {
      task.scheduled = false;
      try {
        if (this.standDown?.()) {
          this.finishCaptureCatchup(task);
          return;
        }
        const latest = task.freezeSnapshot ? null : task.session.snapshotEvents?.();
        const latestTail = Number.isInteger(latest?.at?.(-1)?.seq) ? latest.at(-1).seq : -1;
        const latestSurfaceTail = task.session.surface?.nodes?.at?.(-1) ?? -1;
        if (Array.isArray(latest) && (latestTail !== task.eventTail || latest.length !== task.events.length)) {
          task.events = latest;
          task.eventTail = latestTail;
          if (task.phase === "previsible" || task.phase === "visible") {
            task.phase = "events";
            task.visibleIds = null;
            task.recoverIndex = 0;
          }
        }
        if (latestSurfaceTail !== task.surfaceTail) {
          task.surfaceTail = latestSurfaceTail;
          if (task.phase === "previsible" || task.phase === "visible") {
            task.visibleIds = [...new Set(this.surfaceToolIds(task.session))];
            task.recoverIndex = 0;
          }
        }
        if (task.phase === "previsible") {
          const recovered = this.recoverVisibleRawBatch(task.session, {}, task.recoverIndex, RECOVER_RAW_BATCH, task.visibleIds);
          task.progressed ||= recovered.progressed;
          task.recoverIndex = recovered.nextIndex;
          if (!recovered.done) {
            this.queueCaptureCatchup(task);
            return;
          }
          task.phase = "events";
          task.eventIndex = 0;
        }
        if (task.phase === "events") {
          const result = this.captureNewBatch(task.session, task.events, task.settings, {
            eventLimit: CAPTURE_EVENT_BATCH,
            resultLimit: CAPTURE_RESULT_BATCH,
            startIndex: task.eventIndex,
          });
          task.eventIndex = result.nextIndex;
          task.progressed ||= result.progressed;
          if (result.retryable) {
            task.hadRetry = true;
            task.captureRetryAttempts += 1;
            const previousMax = this.captureRetryStats?.get(task.key) || 0;
            if (task.captureRetryAttempts > previousMax) this.captureRetryStats.set(task.key, task.captureRetryAttempts);
            if (task.captureRetryAttempts >= CAPTURE_RETRY_LIMIT) {
              task.phase = "visible";
              task.recoverIndex = 0;
              task.visibleIds = [...new Set(this.surfaceToolIds(task.session))];
              this.queueCaptureCatchup(task);
              return;
            }
            this.queueCaptureRetry(task);
            return;
          }
          if (result.blocked) {
            task.captureBlocked = true;
            task.retryRequested = true;
            task.phase = "visible";
            task.recoverIndex = 0;
            task.visibleIds = [...new Set(this.surfaceToolIds(task.session))];
            this.queueCaptureCatchup(task);
            return;
          }
          if (result.progressed) task.captureRetryAttempts = 0;
          if (!result.done) {
            this.queueCaptureCatchup(task);
            return;
          }
          task.phase = "visible";
          task.recoverIndex = 0;
          task.visibleIds = [...new Set(this.surfaceToolIds(task.session))];
        }
        const recovered = this.recoverVisibleRawBatch(task.session, {}, task.recoverIndex, RECOVER_RAW_BATCH, task.visibleIds);
        task.progressed ||= recovered.progressed;
        task.recoverIndex = recovered.nextIndex;
        if (!recovered.done) {
          this.queueCaptureCatchup(task);
          return;
        }
        this.finishCaptureCatchup(task);
      } catch (error) {
        task.failed = true;
        noteShadowWarning(this.ctx?.logger, error);
        this.finishCaptureCatchup(task);
      }
    });
  }

  finishCaptureCatchup(task) {
    if (!task || task.finished) return;
    task.finished = true;
    this.pendingCatchups.delete(task.key);
    this.pendingCatchupJobs.delete(task.promise);
    task.resolve();
    if (task.failed) {
      const state = this.stateFor(task.agent);
      if (state.maintenanceOwner) {
        state.pendingMaintenance = true;
        state.warming = true;
        state.turnEndPending = true;
      } else {
        state.pendingMaintenance = false;
        state.warming = false;
      }
      return;
    }
    const state = this.stateFor(task.agent);
    if (!this.standDown?.() &&
        (task.captureBlocked || task.retryRequested || task.maintenanceRequested)) {
      state.pendingMaintenance = true;
      state.warming = true;
      if (state.maintenanceOwner) {
        state.turnEndPending = true;
      } else {
        this.scheduleMaintenanceRetry(task.agent);
      }
    } else if (this.standDown?.() || !latestTurnCompleted(task.agent.session.snapshotEvents?.() || [])) {
      if (state.maintenanceOwner) {
        state.turnEndPending = true;
      } else {
        state.pendingMaintenance = false;
        state.warming = false;
      }
    } else if (!state.maintenanceOwner) {
      state.pendingMaintenance = false;
      state.warming = false;
    }
  }

  scheduleMaintenanceRetry(agent) {
    if (this.standDown?.()) return;
    const state = this.stateFor(agent);
    if (state.maintenanceOwner) {
      state.turnEndPending = true;
      return;
    }
    if (state.retryScheduled) return;
    state.retryScheduled = true;
    scheduleImmediate(() => {
      state.retryScheduled = false;
      if (this.standDown?.()) {
        state.pendingMaintenance = false;
        state.warming = false;
        return;
      }
      if (state.maintenanceJob) {
        const waitingJob = state.maintenanceJob;
        if (state.retryWaitingJob === waitingJob) return;
        state.retryWaitingJob = waitingJob;
        const retryAfterJob = () => {
          if (state.retryWaitingJob !== waitingJob) return;
          state.retryWaitingJob = null;
          if (!state.maintenanceJob && state.pendingMaintenance) {
            this.scheduleMaintenanceRetry(agent);
          }
        };
        Promise.resolve(waitingJob).then(retryAfterJob, retryAfterJob);
        return;
      }
      if (state.warming && !state.pendingMaintenance) state.warming = false;
      const events = agent.session.snapshotEvents();
      const done = latestTurnCompleted(events);
      if (!done) {
        state.pendingMaintenance = false;
        state.warming = false;
        return;
      }
      state.warming = true;
      const retryAbort = new AbortController();
      state.maintenanceAbort = retryAbort;
      const job = this.finishTurn(agent, events, { maintenanceRetry: true, skipCapture: true })
        .catch((error) => noteShadowWarning(this.ctx?.logger, error))
        .finally(() => {
          const sameJob = state.maintenanceJob === job && state.maintenanceAbort === retryAbort;
          this.pendingCuts.delete(job);
          if (!sameJob) return;
          const requeueBoundary = state.turnEndPending;
          state.turnEndPending = false;
          state.pendingMaintenance = false;
          state.warming = false;
          state.maintenanceAbort = null;
          state.maintenanceJob = null;
          if (requeueBoundary) this.scheduleTurnEndMaintenance(agent, state.turnEndSeq, state.turnEndEvent);
        });
      state.maintenanceJob = job;
      this.pendingCuts.add(job);
    });
  }

  async finishTurn(agent, events, options = {}) {
    if (this.standDown?.() || !compactionEnabled(sessionKey(agent))) return null;
    const settings = this.settingsFor(agent);
    const state = this.stateFor(agent);
    if (state.maintenanceAbort?.signal.aborted) return false;
    if (!state.maintenanceAbort) {
      state.maintenanceAbort = new AbortController();
    }
    const signal = AbortSignal.any([AbortSignal.timeout(30000), state.maintenanceAbort.signal]);
    let maintenanceCompleted = false;
    const ev = events || agent.session.snapshotEvents();
    const deferCapture = options.deferCapture === true;
    let catchup = { finished: true, progressed: false, retryRequested: false };
    if (options.skipCapture) {
    } else if (deferCapture) {
      state.pendingMaintenance = true;
      try {
        catchup = this.scheduleCaptureCatchup(agent, ev, settings, { maintenanceRequested: true });
      } catch (error) {
        state.pendingMaintenance = false;
        state.warming = false;
        throw error;
      }
    } else {
      if (ev.length > CAPTURE_EVENT_BATCH) {
        catchup = this.scheduleCaptureCatchup(agent, ev, settings, { freezeSnapshot: true });
      } else {
        await this.flushPendingCaptures(agent.session);
        this.captureNew(agent.session, ev, settings);
      }
    }
    if (catchup?.promise && !catchup.finished) {
      if (options.maintenanceRetry || (!deferCapture && ev.length <= CAPTURE_EVENT_BATCH)) {
        await catchup.promise;
      } else {
        return null;
      }
    }
    await this.flushPendingCaptures(agent.session);
    const jobs = collectJobs(ev);
    const calls = indexToolCalls(ev);
    try {
      await agent.runMaintenance(async (agentSignal) => {
        if (this.standDown?.()) return;
        const op = maintenanceOperationSignal(agentSignal, signal);
        const markCompleted = () => {
          if (!op.aborted && !signal.aborted) maintenanceCompleted = true;
        };
        let measurement = this.ctx.tokenMeter.measure(agent.session);
        const overhead = this.systemOverheadTokens(agent.session);
        const conversationOf = (measured) => Math.max(0, (Number(measured?.totalTokens) || 0) - overhead);
        const settleTurnBaseline = () => {
          state.turnBase = conversationOf(measurement);
          state.maxTurnGrowth = 0;
        };
        const conversation = conversationOf(measurement);
        if (conversation < settings.minTokens || conversation >= settings.bigGate) {
          const gateOfficial = Number(settings.officialAbove) || 0;
          const gateCooldown = Number(settings.officialCooldownMs) || 0;
          const gateLast = Number(state.lastOfficialAt) || 0;
          if (conversation >= settings.bigGate && bigGrowthReady({ conversationTokens: conversation, lastBigConversationTokens: state.lastBigConversationTokens }) && officialHandoverDue({ conversationTokens: conversation, officialAbove: gateOfficial, lastOfficialAt: gateLast, cooldownMs: gateCooldown })) {
            state.lastOfficialAt = Date.now();
            state.handoverPending = "above-big-gate";
            this.recordDecision(state, { phase: "big-cut", result: "deferred",
              totalTokens: measurement.totalTokens, conversationTokens: conversation, systemOverhead: overhead, reason: "above-big-gate" });
          }
          this.recordDecision(state, {
            phase: "maintenance-skip",
            reason: conversation < settings.minTokens ? "below-min-tokens" : "above-big-gate",
            totalTokens: measurement.totalTokens,
            conversationTokens: conversation,
            systemOverhead: overhead,
          });
          settleTurnBaseline();
          markCompleted();
          return;
        }
        if (!op.aborted && skipLiveOfficialCompaction(agent.session)) {
          state.lastBigConversationTokens = 0;
          this.recordDecision(state, { phase: "maintenance-skip", reason: "official-checkpoint" });
          this.ctx.logger?.info?.("spine cooldown: live official compaction seen, skip this pass");
          settleTurnBaseline();
          markCompleted();
          return;
        }
        if (inCooldown(agent.session, { windowMs: settings.cooldownMs })) {
          this.recordDecision(state, { phase: "maintenance-skip", reason: "cooldown" });
          settleTurnBaseline();
          markCompleted();
          return;
        }
        this.ensurePruneGuard();
        if (this.catalogPromise) await this.catalogPromise;
        const resolved = this.engineFor(agent);
        if (state.engine !== resolved.engine || state.engineSource !== resolved.source) {
          this.ctx.logger?.info?.(`spine engine=${resolved.engine} source=${resolved.source}`);
          state.engine = resolved.engine;
          state.engineSource = resolved.source;
        }
        this.recordDecision(state, {
          phase: "engine",
          engine: resolved.engine,
          source: resolved.source,
          provider: agent?.session?.requestHeader?.()?.config?.provider || "",
          model: agent?.session?.requestHeader?.()?.config?.model || "",
          catalogReady: this.catalogCache.length > 0,
        });
        const cloud = resolved.engine !== "local";
        const last = conversationOf(measurement);
        const base = state.turnBase ?? last;
        const growth = Math.max(0, last - base);
        state.maxTurnGrowth = Math.max(state.maxTurnGrowth || 0, growth);
        const stopLine = stopLineFor(settings);
        const projected = state.maxTurnGrowth > 0 && last + state.maxTurnGrowth > stopLine;
        const drain = cloud && (projected || last >= URGENT_TOKENS);
        const drainNotes = [];
        let maintenanceFailed = false;
        const mergeWindowOpen = () => {
          const cd = Number(settings.mergeCooldownMs) || 0;
          return Date.now() - (Number(state.lastMergeAt) || 0) >= cd;
        };
        const burst = drain ? 8 : Math.max(1, Number(settings.burstCuts) || 1);
        const deepEligible = mergeEligible({ startTokens: conversation, deepCutAbove: settings.deepCutAbove, drain });
        resetPolicyVerdict();
        for (let pass = 0; pass < burst; pass += 1) {
          const measured = measurement;
          const measuredTotal = conversationOf(measured);
          if (drain && measuredTotal <= stopLine) break;
          const feedbackPaused = Number(state.smallCutPauseUntil || 0) > Date.now();
          const gateAbove = Number(settings.officialAbove) || 0;
          const gateCd = Number(settings.officialCooldownMs) || 0;
          if (pass === 0 && bigGrowthReady({ conversationTokens: measuredTotal, lastBigConversationTokens: state.lastBigConversationTokens }) && officialHandoverDue({ conversationTokens: measuredTotal, officialAbove: gateAbove, lastOfficialAt: state.lastOfficialAt, cooldownMs: gateCd })) {
            state.lastOfficialAt = Date.now();
            state.handoverPending = "above-official-line";
            this.recordDecision(state, { phase: "big-cut", result: "deferred",
              totalTokens: measured.totalTokens, conversationTokens: measuredTotal, systemOverhead: overhead, reason: "above-official-line" });
            break;
          }
          const passEngine = pass === 0 ? resolved.engine : deepEligible ? "cloud" : resolved.engine;
          const rewriteWindow = (state.recentRewrites || []).filter((entry) => Date.now() - entry.at < 10 * 60 * 1000);
          state.recentRewrites = rewriteWindow;
          const recentRewriteTokens = rewriteWindow.reduce((sum, entry) => sum + (Number(entry.tokens) || 0), 0);
          const chunk = feedbackPaused ? null : selectNewestChunk(agent.session, measured, state.key, {
            settings,
            engine: passEngine,
            merge: pass > 0 && deepEligible && mergeWindowOpen(),
            jobs,
            calls,
            rawLookup: (id) => this.rawSeen.get(`${state.key}\0${id}`),
            totalTokens: measuredTotal,
            drain,
            recentRewriteTokens,
          });
          if (chunk === null) {
            const policy = lastPolicyVerdict();
            const policyNote = policy && !policy.allow
              ? { policy: policy.reason, payback: policy.payback, netGain: policy.netGain,
                rewriteTokens: policy.rewriteTokens, spanTokens: policy.spanTokens, cardTokens: policy.cardTokens }
              : {};
            if (pass === 0 && deepEligible && burst > 1 && mergeWindowOpen()) continue;
            if (lastMergeVerdict) {
              this.recordDecision(state, {
                phase: "merge-skip",
                totalTokens: measured.totalTokens,
                conversationTokens: measuredTotal,
                systemOverhead: overhead,
                deepCutAbove: Number(settings.deepCutAbove) || 0,
                ...lastMergeVerdict,
              });
              lastMergeVerdict = null;
            }
            if (drain && measuredTotal > stopLine) {
              this.recordDecision(state, {
                phase: "cut-skip",
                reason: feedbackPaused ? "feedback-pause" : "no-legal-span",
                totalTokens: measured.totalTokens,
                conversationTokens: measuredTotal,
                systemOverhead: overhead,
                drain: true,
                stopLine,
                ...policyNote,
              });
              this.ctx.logger?.warn?.(`spine drain stopped at ${measuredTotal} conversation tokens; no legal span`);
            } else {
              const officialAbove = Number(settings.officialAbove) || 0;
              const cooldown = Number(settings.officialCooldownMs) || 0;
              const lastOfficial = Number(state.lastOfficialAt) || 0;
              const due = bigGrowthReady({ conversationTokens: measuredTotal, lastBigConversationTokens: state.lastBigConversationTokens }) && officialHandoverDue({ conversationTokens: measuredTotal, officialAbove, lastOfficialAt: lastOfficial, cooldownMs: cooldown });
              if (due) {
                state.lastOfficialAt = Date.now();
                state.handoverPending = "no-small-span-above-line";
                this.recordDecision(state, { phase: "big-cut", result: "deferred",
                  totalTokens: measured.totalTokens, conversationTokens: measuredTotal, systemOverhead: overhead, reason: "no-small-span-above-line" });
              } else {
                this.recordDecision(state, { phase: "cut-skip", reason: feedbackPaused ? "feedback-pause" : "no-legal-span", totalTokens: measured.totalTokens, conversationTokens: measuredTotal, systemOverhead: overhead, drain: false, ...policyNote });
                this.ctx.logger?.debug?.("spine cut skipped");
              }
            }
            break;
          }
          const tailBeyondKept = chunk.after - (chunk.keptTokens || 0);
          if (!drain && tailBeyondKept > MAX_TAIL && measuredTotal < URGENT_TOKENS) break;
          const before = measured.totalTokens;
          const started = Date.now();
          let reduced = false;
          try {
            state.localOnly = true;
            state.approvedCard = chunk.card;
            const committed = await this.commitSelectedSpan(agent, chunk, op, { drain });
            if (committed === false) {
              maintenanceFailed = true;
              break;
            }
            measurement = this.ctx.tokenMeter.measure(agent.session);
            const after = measurement.totalTokens;
            reduced = after < before;
            const saved = before - after;
            if (chunk.merge) state.lastMergeAt = Date.now();
            if (saved > 0) {
              state.recentRewrites = [...(state.recentRewrites || []).filter((entry) => Date.now() - entry.at < 10 * 60 * 1000),
                { at: Date.now(), tokens: Math.max(0, after - (chunk.prefix || 0)) }];
              this.recordDecision(state, {
                phase: "cut",
                result: "committed",
                before,
                after,
                saved,
                tokens: chunk.tokens,
                drain,
                pass,
                engineUsed: passEngine,
                merge: chunk.merge === true,
                prefixTokens: chunk.prefix || 0,
                cardTokens: Math.ceil((chunk.card?.text || "").length / 3.5),
                rewriteTokens: chunk.rewriteTokens || (Number(chunk.after) || 0) + Math.ceil((chunk.card?.text || "").length / 3.5),
                degraded: chunk.card?.degraded === true,
                degradedFacts: chunk.card?.degradedFacts || 0,
                provider: String(agent?.session?.requestHeader?.()?.config?.provider || ""),
                model: String(agent?.session?.requestHeader?.()?.config?.model || ""),
                ...(chunk.summaryUsage ? { summaryUsage: chunk.summaryUsage } : {}),
                ...(chunk.summaryProvider ? { summaryProvider: chunk.summaryProvider, summaryModel: chunk.summaryModel || "" } : {}),
              });
              state.pendingFeedback = {
                before: Number(before) || 0,
                saved: Number(saved) || 0,
                at: Date.now(),
                provider: String(agent?.session?.requestHeader?.()?.config?.provider || ""),
                model: String(agent?.session?.requestHeader?.()?.config?.model || ""),
              };
              state.feedbackDirty = false;
              drainNotes.push({
                kind: "cut",
                saved,
                afterPrefix: Math.max(0, after - (chunk.prefix || 0)),
                tailBeyondKept,
                prefix: chunk.prefix || 0,
                total: after,
                tokens: chunk.tokens,
                gate: "cut",
              });
            }
            this.ctx.logger?.info?.(`spine cut ${Date.now() - started}ms ${before} -> ${after} chunk=${chunk.tokens} saved=${saved}`);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (message.includes("raw backup missing before cut") && error?.retryable === true) {
              catchup.retryRequested = true;
              if (catchup.finished && state.rawCutRetryAttempts < CAPTURE_RETRY_LIMIT) {
                state.rawCutRetryAttempts += 1;
                this.scheduleMaintenanceRetry(agent);
              }
            }
            maintenanceFailed = true;
            this.recordDecision(state, { phase: "cut", result: "failed", reason: message, drain });
            this.ctx.logger?.warn?.(`spine cut failed: ${message}`);
            break;
          }
          if (!reduced) {
            maintenanceFailed = true;
            this.ctx.logger?.warn?.(`spine cut did not reduce ${before}; leaving the prefix for the gate`);
            break;
          }
          if (!drain && pass + 1 >= burst) break;
        }
        if (drainNotes.length) flushDrainStats(shadowDirectory(), drainNotes, { sid: state.key, drain });
        state.turnBase = measurement.totalTokens;
        state.maxTurnGrowth = 0;
        await this.ctx.sessions?.flush?.(agent.session);
        this.rememberPrefix(agent);
        if (!maintenanceFailed) {
          state.rawCutRetryAttempts = 0;
          markCompleted();
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.ctx.logger?.warn?.(`spine after-turn skipped: ${message}`);
    } finally {
      state.localOnly = false;
    }
    return maintenanceCompleted;
  }

  async flushPendingCaptures(session = null, ids = null) {
    if (!session) {
      if (!this.pendingCaptures?.size) return;
      await Promise.allSettled([...this.pendingCaptures]);
      return;
    }
    const key = session.id || DEFAULT_KEY;
    const pendingIds = ids || this.surfaceToolIds(session);
    const jobs = [...new Set(pendingIds)]
      .map((id) => this.pendingCaptureJobs?.get?.(`${key}\0${id}`))
      .filter(Boolean);
    if (jobs.length) await Promise.allSettled(jobs);
  }

  chunkToolCallIds(session, chunk) {
    const nodes = session?.surface?.nodes || [];
    const start = nodes.indexOf(chunk?.start);
    const end = nodes.indexOf(chunk?.end);
    if (start < 0 || end < start) return [];
    const ids = [];
    for (const seq of nodes.slice(start, end + 1)) {
      const event = session.eventAt?.(seq);
      if (event?.type !== "tool/result") continue;
      const id = event.data?.message?.toolCallId;
      if (id) ids.push(id);
    }
    return ids;
  }

  summaryReplay(session, spanMessages, chunk) {
    if (!Array.isArray(spanMessages) || !spanMessages.length) return null;
    const nodes = session?.surface?.nodes || [];
    const endIdx = nodes.indexOf(chunk?.end);
    if (endIdx < 0) return null;
    const derive = (seq) => {
      const event = session.eventAt(seq);
      if (!event) return null;
      if (typeof session.deriveEventMessage === "function") {
        try { return session.deriveEventMessage(event); } catch { /* fall back to portable projection */ }
      }
      const role = event.type === "system/message" ? "system" : eventRole(session, seq);
      if (role === "other") return null;
      const toolCallId = event?.data?.message?.toolCallId;
      return { role, content: eventContent(session, seq), ...(toolCallId ? { toolCallId } : {}) };
    };
    const messages = [];
    for (const seq of nodes.slice(0, endIdx + 1)) {
      const message = derive(seq);
      if (message) messages.push(message);
    }
    if (!messages.length) return null;
    const anchors = spanMessages.map((m) => messageText(m).replace(/\s+/g, " ").trim().slice(0, 140));
    const first = anchors.find(Boolean) || "";
    const last = [...anchors].reverse().find(Boolean) || first;
    const directive = [
      "PARTIAL-COMPACTION QUALIFICATION (the conversation above is a prefix-cache replay of the current prompt through the selected span):",
      "Condense ONLY the final " + spanMessages.length + " messages of that replay — from the message beginning with " + JSON.stringify(first) + " through the message beginning with " + JSON.stringify(last) + ".",
      "Every earlier message is retained verbatim and must NOT be summarized, repeated, or replaced. The local extraction reference above (if any) refers only to that selected block.",
      "Do not mention this replay or qualification. Return only the checkpoint text in the format required by the final user message, and do not call any tools.",
    ].join("\n");
    const tools = session.requestHeader?.()?.tools;
    return { messages, directive, spanMessages: spanMessages.length, ...(tools === undefined ? {} : { tools }) };
  }

  async commitSelectedSpan(agent, chunk, signal, options = {}) {
    if (this.standDown?.()) return false;
    signal?.throwIfAborted();
    const session = agent.session;
    if (chunk.card?.ok !== true || !chunk.card.text) throw new Error("spine: approved card missing; leaving the span");
    const assertCurrentSpan = (expected) => {
      const nodes = session.surface.nodes;
      const start = nodes.indexOf(chunk.start);
      const end = nodes.indexOf(chunk.end);
      if (start < 0 || end < start) throw new Error("spine: selected span is not on the surface");
      const selected = nodes.slice(start, end + 1);
      if (expected && (selected.length !== expected.length || selected.some((seq, i) => seq !== expected[i]))) {
        throw new Error("spine: selected span changed before commit");
      }
      const strictHostContext = Number(this.settingsFor(agent).strictHostContext) > 0;
      const items = nodes.map(seq => ({
        type: session.eventAt(seq)?.type === "user/message" ? "user" : "other",
        ...classifyUserEvent(session, seq, strictHostContext),
        checkpoint: isCheckpoint(session, seq),
      }));
      const floor = items.findLastIndex(item => item.checkpoint);
      const wideSpan = chunk.merge === true || chunk.big === true;
      if ((!wideSpan && start <= floor) || (!wideSpan && !pointerSpanAllowed(items, start, end, this.engineFor(agent).engine))) {
        throw new Error("spine: selected span violates checkpoint or user boundary");
      }
      if (!cutOk(toolPairingBalancedBefore, session, chunk.start) || !cutOk(toolPairingBalancedAfter, session, chunk.end)) {
        throw new Error("spine: selected span violates tool pairing");
      }
      return selected;
    };
    const shadowedSeqs = assertCurrentSpan();
    const messages = [];
    for (const seq of shadowedSeqs) {
      const event = session.eventAt(seq);
      if (event?.type === "tool/result") {
        const id = event.data?.message?.toolCallId;
        let raw = id ? this.rawSeen.get(this.rawKey(session, id)) : null;
        if (id && raw?.ok && raw.recovered && raw.aclVerified !== true) {
          try {
            const verified = readRawToolResult({
              dir: sessionDir(shadowDirectory(), session.id || DEFAULT_KEY),
              toolCallId: id,
              tighten: true,
            });
            const sameBackup = verified?.ok && verified.path === raw.path &&
              verified.sha256 === raw.sha256 && verified.bytes === raw.bytes;
            raw = sameBackup
              ? { ...verified, recovered: false, aclVerified: true }
              : { ...raw, ok: false, reason: verified?.reason || "hash-mismatch", aclVerified: false };
            this.rawSeen.set(this.rawKey(session, id), raw);
          } catch (error) {
            noteShadowWarning(this.ctx?.logger, error);
            raw = {
              ...raw,
              ok: false,
              reason: "unwritable",
              toolCallId: id,
              aclVerified: false,
              retryable: raw?.retryable === true || captureErrorRetryable(error),
            };
            this.rawSeen.set(this.rawKey(session, id), raw);
          }
        }
        if (id && !verifiedRaw(raw).ok) {
          // 补捕：内存索引可能漏掉（重启/旧版本/写入失败），但当前表面事件仍是完整原文；
          // 从事件正文按需重建备份（日志已被修剪的原文绝不伪造）。
          const eventText = messageText(event.data?.message);
          if (eventText && !eventPruned(event, eventText)) {
            try {
              this.rawSeen.delete(this.rawKey(session, id));
              this.captureOne(session, event);
              raw = this.rawSeen.get(this.rawKey(session, id)) || raw;
            } catch (error) { noteShadowWarning(this.ctx?.logger, error); }
          }
          if (!verifiedRaw(raw).ok) {
            // 正文已被修剪的记录：只信盘上已校验的备份/兜底副本（v1 文件或 v2 fallback）。
            try {
              const dir = sessionDir(shadowDirectory(), session.id || DEFAULT_KEY);
              const found = readRawToolResult({ dir, toolCallId: id, tighten: true, seq: event.seq });
              if (found?.ok) { raw = { ...found, recovered: true, aclVerified: false }; this.rawSeen.set(this.rawKey(session, id), raw); }
            } catch (error) { noteShadowWarning(this.ctx?.logger, error); }
          }
        }
        if (!verifiedRaw(raw).ok) {
          const currentText = messageText(event.data?.message);
          if (id && eventPruned(event, currentText)) {
            // 宿主在 append 前就把正文修剪掉了，且盘上也没有原文可恢复：
            // 不伪造备份，用当前已修剪的正文继续；卡片/摘要会标明没有完整备份。
            raw = { ok: false, reason: "already-pruned", toolCallId: id, unrecoverable: true };
            this.rawSeen.set(this.rawKey(session, id), raw);
          } else {
            const missing = new Error(`spine: raw backup missing before cut: ${id || "unknown"}`);
            missing.retryable = raw == null || raw.retryable === true;
            throw missing;
          }
        }
      }
      messages.push({
        role: eventRole(session, seq),
        content: eventContent(session, seq),
        toolCallId: event?.data?.message?.toolCallId || "",
        seq,
        time: Number(event?.time) || 0,
        ...(event?.data?.source ? { source: event.data.source } : {}),
        ...(Number.isInteger(event?.data?.turn) ? { turn: event.data.turn } : {}),
        ...(event?.data?.message?.isError || event?.data?.isError ? { isError: true } : {}),
      });
    }
    const bigModel = chunk.big === true && !(Number(this.settingsFor(agent).officialScript) > 0);
    const cacheReplay = bigModel ? this.summaryReplay(session, messages, chunk) : null;
    const summarized = await this.summarize({ messages, ...(cacheReplay ? { cacheReplay } : {}), ...(bigModel ? {} : { liveCompact: { card: chunk.card } }) }, agent, signal);
    const summaryUsage = normalizeSummaryUsage(summarized?.usage);
    chunk.summaryUsage = summaryUsage;
    chunk.summaryProvider = String(summarized?.provider || "");
    chunk.summaryModel = String(summarized?.model || "");
    if (typeof this.stateFor === "function") {
      const state = this.stateFor(agent);
      state.lastCardPath = chunk.card?.shadowFile || "";
      state.cardRawPaths = [...new Set([...(state.cardRawPaths || []), ...(chunk.card?.rawPaths || [])])];
      state.cardRawPathsStructured = true;
    }
    const deterministic = summarized.provider === "local" && summarized.model === "spine-extract";
    const answeredRoute = deterministic ? await this.answeredRouteState(session) : null;
    signal?.throwIfAborted();
    if (this.standDown?.()) return false;
    assertCurrentSpan(shadowedSeqs);
    const compactionId = CompactionId(randomUUID());
    // 模型摘要可能改写/漏掉用户原话：在卡中确定性前置保留用户消息（原文引用），不依赖模型或 shortUsers 截断。
    const modelUserGuard = deterministic
      ? ""
      : summaryUserMessages(messages, {
          // 旧的长用户目标（goal_round 等）也是关键原话：给足预算避免只留最新一条。
          budget: Math.max(2000, Math.min(12000, Math.round((Number(chunk.tokens) || 0) * 0.25))),
          perMessage: 1600,
        });
    const checkpointMessage = createUserMessage({
      content: [
        { type: "text", text: `${CHECKPOINT_PREAMBLE}\n\n` },
        ...(modelUserGuard ? [{ type: "text", text: `${modelUserGuard}\n\n` }] : []),
        ...summarized.summary,
      ],
      source: spineCheckpointSource(compactionId, chunk.card?.rawPaths || [], chunk.big === true ? "big" : chunk.merge ? "merge" : "small"),
    });
    const framedTokens = typeof this.ctx.tokenMeter.estimateMessage === "function"
      ? this.ctx.tokenMeter.estimateMessage(checkpointMessage)
      : Math.ceil(JSON.stringify(checkpointMessage.content || []).length / 4) + 8;
    if (typeof framedTokens === "number" && framedTokens >= chunk.tokens) {
      throw new Error(`summary is not smaller than the shadowed content (${framedTokens} >= ${chunk.tokens})`);
    }
    if (options.drain === true && Number.isFinite(chunk.prefix) && chunk.prefix > 0) {
      const estimatedSaved = chunk.tokens - Number(framedTokens || 0);
      const minimumSaved = Math.ceil(chunk.tokens * 0.01);
      if (estimatedSaved < minimumSaved) {
        this.ctx.logger?.warn?.(`spine drain stopped: estimated saving ${estimatedSaved} < rewrite guard ${minimumSaved}`);
        return false;
      }
    }
    const localPrune = deterministic && answeredRoute != null;
    const shadowedTokenCount = localPrune
      ? heuristicShadowedTokenCount(session, shadowedSeqs, this.ctx.tokenMeter)
      : chunk.tokens;
    const price = {
      shadowedRange: { start: chunk.start, end: chunk.end },
      shadowedSeqs: [...shadowedSeqs],
      shadowedTokenCount,
    };
    const lifecycle = { compactionId, turn: openTurnOf(session) };
    let started = false;
    let replaced = false;
    let ended = false;
    try {
      // 宿主每见一次 compaction/summary 就会全量重建 system sections，击穿前缀缓存；
      // 确定性本地卡（provider/model 固定）且宿主有已应答路由投影时，走 compaction/prune + replace，不写 summary。
      // 未应答时回退旧的 start+summary+end 路径（宿主不支持 prune 协议时也安全）。
      if (localPrune) {
        // 宿主 0.4 Session.append 支持数组批提交：prune + replace 原子相邻，任一校验失败都不落盘、不插队。
        // shortcut: 无 seq getter 的最小替身退回同步双 append；replace 失败时的日志级 prune 由投影在下个事件自愈忽略。
        if (Number.isSafeInteger(session.seq)) {
          const pruneSeq = session.seq;
          session.append([
            ["compaction/prune", price],
            ["user/message", checkpointMessage, {
              surfaceOp: { op: "replace", startSeq: chunk.start, endSeq: chunk.end },
              sourceEventSeqs: [pruneSeq, ...shadowedSeqs],
            }],
          ]);
        } else {
          const pruneEvent = session.append("compaction/prune", price);
          session.append("user/message", checkpointMessage, {
            surfaceOp: { op: "replace", startSeq: chunk.start, endSeq: chunk.end },
            sourceEventSeqs: [pruneEvent.seq, ...shadowedSeqs],
          });
        }
        replaced = true;
      } else {
        const startEvent = session.append("compaction/start", lifecycle);
        started = true;
        const summaryEvent = session.append("compaction/summary", {
          compactionId,
          summary: summarized.summary,
          ...summarized.rawOutput === undefined ? {} : { rawOutput: summarized.rawOutput },
          shadowedRange: { start: chunk.start, end: chunk.end },
          shadowedSeqs: [...shadowedSeqs],
          shadowedTokenCount: chunk.tokens,
          provider: summarized.provider,
          model: summarized.model,
          ...(summaryUsage ? { usage: summaryUsage } : {}),
          ...(summarized?.llmStreamCall === true ? { llmStreamCall: true } : {}),
        });
        session.append("user/message", checkpointMessage, {
          surfaceOp: { op: "replace", startSeq: chunk.start, endSeq: chunk.end },
          sourceEventSeqs: [startEvent.seq, summaryEvent.seq, ...shadowedSeqs],
        });
        replaced = true;
        session.append("compaction/end", lifecycle);
        ended = true;
      }
      try {
        recordBlock(session.id || this.stateFor(agent).key, {
          id: compactionId,
          knife: chunk.big === true ? "big" : chunk.merge === true ? "merge" : "small",
          startSeq: chunk.start, endSeq: chunk.end, seqs: [...shadowedSeqs], tokens: chunk.tokens,
          toolIds: Object.fromEntries(shadowedSeqs.flatMap((seq) => {
            const event = session.eventAt(seq);
            const id = event?.type === "tool/result" ? event.data?.message?.toolCallId : "";
            return id ? [[seq, id]] : [];
          })),
          cardTokens: framedTokens,
          cardText: (summarized.summary || []).map((b) => typeof b === "string" ? b : String(b?.text || "")).join("\n"),
          provider: summarized.provider || "", model: summarized.model || "",
          createdAt: Date.now(),
          startTime: Number(session.eventAt(chunk.start)?.time) || 0, endTime: Number(session.eventAt(chunk.end)?.time) || 0,
        });
      } catch (error) {
        this.ctx.logger?.debug?.("spine: block index write skipped: " + String(error?.message ?? error));
      }
      await this.ctx.sessions.flush(session);
    } catch (error) {
      if (started && !ended) {
        const message = error instanceof Error ? error.message : String(error);
        try {
          session.append("compaction/end", replaced ? lifecycle : { ...lifecycle, error: message });
        } catch {}
      }
      if (!replaced) throw error;
      this.ctx.logger?.warn?.(`spine compaction persistence unknown after replacement: ${message}`);
      return false;
    }
  }

  async answeredRouteState(session) {
    if (this.answeredRoute == null) return null;
    try {
      const handle = await this.answeredRoute;
      if (!handle || typeof handle.stateOf !== "function") return null;
      return handle.stateOf(session) ?? null;
    } catch {
      return null;
    }
  }

  rememberPrefix(agent) {
    const state = this.stateFor(agent);
    try {
      const messages = agent.session.deriveMessages();
      state.lastPrefix = (messages || []).map(messageText).join("\n");
      state.lastPrefixTokens = this.ctx.tokenMeter.measure(agent.session).totalTokens;
    } catch {}
  }

  async runBigCut(agent, signal, { via = "maintenance", reason = "" } = {}) {
    if (this.standDown?.() || !compactionEnabled(sessionKey(agent))) return false;
    signal?.throwIfAborted();
    const settings = this.settingsFor(agent);
    const state = this.stateFor(agent);
    state.bigSkipReason = "";
    const session = agent.session;
    const measurement = this.ctx.tokenMeter.measure(session);
    const before = Number(measurement?.totalTokens) || 0;
    const overhead = this.systemOverheadTokens(session);
    // 增长/大刀线门槛沿用 measured 对话量（与 finishTurn 的 drain/阈值一致）；
    // 逐节点 policyTotal 只用于小切/中刀的 rewrite/span/payback 计价。
    const conversation = Math.max(0, before - overhead);
    if (!bigGrowthReady({ conversationTokens: conversation, lastBigConversationTokens: state.lastBigConversationTokens })) {
      state.bigSkipReason = "growth-gate";
      this.recordDecision(state, { phase: "big-cut", result: "skipped", via, reason: "growth-gate",
        totalTokens: before, conversationTokens: conversation, systemOverhead: overhead,
        lastBigConversationTokens: Number(state.lastBigConversationTokens) || 0, minGrowthTokens: BIG_MIN_GROWTH_TOKENS });
      return false;
    }
    const line = Number(settings.officialAbove) || 0;
    if (!(line > 0) || conversation < line) {
      // 大刀执行前当前对话已跌回大刀线以下（例如宿主兜底已压过）：不能再按大刀目标补刀，
      // 否则 270k 刚过线时会被记成只切十几 k 的「大刀」；交给小刀按自己的线正常切。
      state.bigSkipReason = "below-line";
      this.recordDecision(state, { phase: "big-cut", result: "skipped", via, reason: "below-target",
        totalTokens: before, conversationTokens: conversation, systemOverhead: overhead, officialAbove: line });
      return false;
    }
    const events = session.snapshotEvents ? session.snapshotEvents() : [];
    const chunk = selectNewestChunk(session, measurement, state.key, {
      settings,
      engine: this.engineFor(agent).engine,
      big: true,
      jobs: collectJobs(events),
      calls: indexToolCalls(events),
      rawLookup: (id) => this.rawSeen.get(`${state.key}\0${id}`),
      totalTokens: conversation,
    });
    if (!chunk) {
      if (lastBigVerdict?.reason === "below-big-size") state.bigSkipReason = "below-big-size";
      this.recordDecision(state, { phase: "big-cut", result: "skipped", via, reason: reason || "no-candidate",
        totalTokens: before, conversationTokens: conversation, systemOverhead: overhead, ...(lastBigVerdict || {}) });
      return false;
    }
    const started = Date.now();
    state.localOnly = true;
    state.approvedCard = chunk.card;
    let committed = false;
    try {
      committed = await this.commitSelectedSpan(agent, chunk, signal, { big: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.recordDecision(state, { phase: "cut", result: "failed", big: true, via, reason: message,
        before, tokens: chunk.tokens, prefixTokens: chunk.prefix || 0 });
      throw error;
    } finally {
      state.localOnly = false;
    }
    if (committed === false) return false;
    const afterMeasured = this.ctx.tokenMeter.measure(session);
    const after = Number(afterMeasured?.totalTokens) || 0;
    const saved = before - after;
    if (!(saved > 0)) {
      this.recordDecision(state, { phase: "cut", result: "failed", big: true, via, reason: "did-not-reduce", before, after, tokens: chunk.tokens });
      return false;
    }
    const scriptMode = Number(settings.officialScript) > 0;
    state.recentRewrites = [...(state.recentRewrites || []).filter((entry) => Date.now() - entry.at < 10 * 60 * 1000),
      { at: Date.now(), tokens: Math.max(0, chunk.rewriteTokens || (after - (chunk.prefix || 0))) }];
    this.recordDecision(state, {
      phase: "cut", result: "committed", big: true,
      before, after, saved, tokens: chunk.tokens, via, reason,
      engineUsed: this.engineFor(agent).engine,
      summarizer: scriptMode ? "script" : "model",
      startSeq: chunk.start, endSeq: chunk.end,
      prefixTokens: chunk.prefix || 0, rewriteTokens: chunk.rewriteTokens || 0,
      spanTokens: chunk.tokens, cardTokens: chunk.cardTokens || 0,
      targetTokens: chunk.targetTokens || 0,
      degraded: chunk.card?.degraded === true, degradedFacts: chunk.card?.degradedFacts || 0,
      provider: String(agent?.session?.requestHeader?.()?.config?.provider || ""),
      model: String(agent?.session?.requestHeader?.()?.config?.model || ""),
      ...(chunk.summaryUsage ? { summaryUsage: chunk.summaryUsage } : {}),
      ...(chunk.summaryProvider ? { summaryProvider: chunk.summaryProvider, summaryModel: chunk.summaryModel || "" } : {}),
      ...(chunk.bestEffort ? { bestEffort: true } : {}),
      ...(scriptMode ? {
        cardChars: (chunk.card?.text || "").length,
        hardCount: chunk.card?.hardCount ?? (Array.isArray(chunk.card?.hardLines) ? chunk.card.hardLines.length : 0),
        missing: Array.isArray(chunk.card?.missing) ? chunk.card.missing.length : 0,
      } : {}),
    });
    state.pendingFeedback = {
      before: Number(before) || 0,
      saved: Number(saved) || 0,
      at: Date.now(),
      provider: String(agent?.session?.requestHeader?.()?.config?.provider || ""),
      model: String(agent?.session?.requestHeader?.()?.config?.model || ""),
    };
    state.feedbackDirty = false;
    state.lastBigConversationTokens = Math.max(0, after - this.systemOverheadTokens(session));
    this.ctx.logger?.info?.(`spine big cut ${Date.now() - started}ms ${before} -> ${after} span=${chunk.tokens} prefix=${chunk.prefix || 0} rewrite=${chunk.rewriteTokens || 0} saved=${saved} via=${via}`);
    return true;
  }

  async compactIfNeeded(agent, trigger, signal) {
    const traceKey = String(agent?.session?.id || agent?.session?.sid || "?");
    const lastTrace = (this._entryTraceAt ||= new Map()).get(traceKey) || 0;
    if (Date.now() - lastTrace > 60000) {
      this._entryTraceAt.set(traceKey, Date.now());
      traceGate({ phase: "engine-entry", trigger: String(trigger || ""), sid: traceKey, standDown: Boolean(this.standDown?.()) });
    }
    if (this.standDown?.()) return null;
    const state = this.stateFor(agent);
    state.liveAgent = agent;
    state.localOnly = false;
    this.ensurePruneGuard();
    const owned = this.ownedSignal(signal);
    try {
      const enabled = compactionEnabled(sessionKey(agent));
      if (enabled && !state.handoverPending && !state.handoverBusy) {
        const gateSettings = this.settingsFor(agent);
        const gate = Number(gateSettings.officialAbove) || 0;
        if (gate > 0) {
          const gateMeasured = this.ctx.tokenMeter.measure(agent.session);
          const gateOverhead = this.systemOverheadTokens(agent.session);
          const gateConversation = Math.max(0, (Number(gateMeasured.totalTokens) || 0) - gateOverhead);
          if (bigGrowthReady({ conversationTokens: gateConversation, lastBigConversationTokens: state.lastBigConversationTokens }) && officialHandoverDue({
            conversationTokens: gateConversation, officialAbove: gate,
            lastOfficialAt: state.lastOfficialAt, cooldownMs: gateSettings.officialCooldownMs,
          })) {
            state.lastOfficialAt = Date.now();
            state.handoverPending = "above-official-line";
            this.recordDecision(state, { phase: "big-cut", result: "deferred",
              totalTokens: gateMeasured.totalTokens, conversationTokens: gateConversation, systemOverhead: gateOverhead,
              reason: "above-official-line", via: "pre-step" });
          }
        }
      }
      if (enabled && state.handoverPending && !state.handoverBusy && !(state.bigRetryAfter > Date.now())) {
        const why = state.handoverPending;
        state.handoverPending = null;
        state.handoverBusy = true;
        const handoverAbort = new AbortController();
        const handoverTimer = setTimeout(() => handoverAbort.abort(), 180000);
        try {
          const ran = await this.runBigCut(agent, AbortSignal.any([handoverAbort.signal, owned.signal]), { via: "pre-step", reason: why });
          if (ran) {
            state.bigRetryAfter = 0;
            return null;
          }
          if (state.bigSkipReason === "below-line") {
            // 对话已经跌回大刀线以下：不是这把大刀没切好，而是不该由大刀来切；清掉待办，交给小刀。
            state.handoverPending = null;
            state.bigRetryAfter = 0;
          } else if (state.bigSkipReason === "below-big-size") {
            // 过线但只能切出几十 k 的小口子：不拿大刀/当前模型凑数，清掉待办并进冷却，交给小刀正常切。
            state.handoverPending = null;
            state.bigRetryAfter = 0;
            state.lastOfficialAt = Date.now();
          } else if (state.bigSkipReason === "growth-gate") {
            state.handoverPending = why;
          } else {
            // 没切成（no-span / card-incomplete / not-worth-it）不能吃掉整段冷却：保留待办，约 1 分钟后重试。
            state.handoverPending = why;
            state.bigRetryAfter = Date.now() + 60000;
            const cd = Number(this.settingsFor(agent).officialCooldownMs) || 0;
            state.lastOfficialAt = Date.now() - Math.max(0, cd - 60000);
          }
        } catch (error) {
          state.handoverPending = why;
          state.bigRetryAfter = Date.now() + 60000;
          const cd = Number(this.settingsFor(agent).officialCooldownMs) || 0;
          state.lastOfficialAt = Date.now() - Math.max(0, cd - 60000);
          this.ctx.logger?.warn?.(`spine big cut failed: ${String(error?.message || error)}`);
        } finally {
          clearTimeout(handoverTimer);
          state.handoverBusy = false;
        }
      }
      return await super.compactIfNeeded(agent, trigger, owned.signal);
    } finally {
      owned.dispose?.();
    }
  }

  async tryRunHandover(agent) {
    const state = this.stateFor(agent);
    if (!state || !state.handoverPending || state.handoverBusy) return false;
    if (state.bigRetryAfter > Date.now()) return false;
    if (this.standDown?.() || !compactionEnabled(sessionKey(agent))) return false;
    const why = state.handoverPending;
    state.handoverBusy = true;
    const handoverAbort = new AbortController();
    const handoverTimer = setTimeout(() => handoverAbort.abort(), 180000);
    try {
      let ran = false;
      try {
        const job = async (agentSignal) => {
          const signal = agentSignal ? AbortSignal.any([agentSignal, handoverAbort.signal]) : handoverAbort.signal;
          return this.runBigCut(agent, signal, { via: "idle", reason: why });
        };
        ran = typeof agent?.runMaintenance === "function" ? await agent.runMaintenance(job) : await job(undefined);
      } catch (error) {
        const code = error && typeof error === "object" ? error.code : "";
        const message = String(error && error.message ? error.message : error);
        if (code === "busy" || /already has active work/i.test(message)) return false;
        state.handoverPending = why;
        state.bigRetryAfter = Date.now() + 60000;
        const cd = Number(this.settingsFor(agent).officialCooldownMs) || 0;
        state.lastOfficialAt = Date.now() - Math.max(0, cd - 60000);
        return false;
      }
      if (!ran) {
        if (state.bigSkipReason === "below-line") {
          // 过时的 pending：对话已回大刀线以下，清掉待办，不再按大刀补刀。
          state.handoverPending = null;
          state.bigRetryAfter = 0;
          return false;
        }
        if (state.bigSkipReason === "below-big-size") {
          // 只能切出几十 k：同样清掉待办、进冷却，不调用当前模型写大刀摘要；小刀接管。
          state.handoverPending = null;
          state.bigRetryAfter = 0;
          state.lastOfficialAt = Date.now();
          return false;
        }
        state.handoverPending = why;
        if (state.bigSkipReason !== "growth-gate") {
          state.bigRetryAfter = Date.now() + 60000;
          const cd = Number(this.settingsFor(agent).officialCooldownMs) || 0;
          state.lastOfficialAt = Date.now() - Math.max(0, cd - 60000);
        }
        return false;
      }
      state.bigRetryAfter = 0;
      state.handoverPending = null;
      state.lastOfficialAt = Date.now();
      return true;
    } finally {
      clearTimeout(handoverTimer);
      state.handoverBusy = false;
    }
  }

  kickHandoverWhenIdle(agent) {
    const state = this.stateFor(agent);
    if (!state.handoverPending || state.handoverBusy) return;
    const run = () => {
      if (!state.handoverPending || state.handoverBusy) return;
      void this.tryRunHandover(agent).catch((error) => {
        this.ctx.logger?.warn?.(`spine: idle handover failed: ${String(error && error.message ? error.message : error)}`);
      });
    };
    if (state.maintenanceJob) Promise.resolve(state.maintenanceJob).then(run, run);
    else scheduleImmediate(run);
  }

  async compactNow(agent, signal, sourceCommandId) {
    if (this.standDown?.()) return null;
    const owned = this.ownedSignal(signal);
    try {
      return await super.compactNow(agent, owned.signal, sourceCommandId);
    } finally {
      owned.dispose?.();
    }
  }

  engineFor(agent) {
    const header = agent?.session?.requestHeader?.()?.config || {};
    const context = agent?.session?.requestContext?.() || {};
    const provider = header.provider || context.provider || "";
    const model = header.model || context.model || "";
    const listed = this.listedProviders();
    const baseURL = resolveProviderBaseURL({
      provider,
      model,
      headerURL: header.baseURL || context.baseURL || "",
      listed,
      layers: this.providerLayers(),
      directory: this.configurableProviders(provider),
      patchText: this.profilePatchText(),
      launchURL: this.accountLaunchURL(provider),
      catalog: this.catalogProviders(),
    });
    return resolveEngine({ provider, baseURL });
  }

  listedProviders() {
    try {
      return this.ctx.llm?.listProviders?.() || this.ctx.get?.("llm")?.listProviders?.() || [];
    } catch {
      return [];
    }
  }

  hostService(name) {
    const rootOf = (node) => {
      try { const hit = node?.[Symbol.for("cordis.root")]; if (hit) return hit; } catch {}
      try { return node?.root; } catch { return undefined; }
    };
    const parentOf = (node) => { try { return node?.parent; } catch { return undefined; } };
    const nodes = [this.ctx, rootOf(this.ctx), parentOf(this.ctx)];
    for (const node of nodes) {
      if (!node || typeof node.get !== "function") continue;
      try {
        const hit = node.get(name);
        if (hit) return hit;
      } catch {}
    }
    return undefined;
  }

  providerLayers() {
    try {
      const rows = this.hostService("configEditor")?.configuration?.() || [];
      return rows.map((row) => ({ settingsNs: row?.entry?.options?.id, override: row?.override, inherited: row?.inherited }));
    } catch {
      return [];
    }
  }

  configurableProviders(provider) {
    if (provider !== "deepseek-account") return [];
    try {
      const llm = this.ctx.llm || this.hostService("llm");
      return llm?.listConfigurableProviders?.() || [];
    } catch {
      return [];
    }
  }

  accountLaunchURL(provider) {
    if (provider !== "deepseek-account") return "";
    try {
      const environment = this.hostService("launchEnvironment");
      return environment ? environment.get("DEEPSEEK_BASE_URL")?.value ?? "" : process.env.DEEPSEEK_BASE_URL ?? "";
    } catch {
      return " ";
    }
  }

  catalogProviders() {
    if (!this.catalogPromise) {
      this.catalogPromise = loadPiAiCatalog().then((catalog) => {
        this.catalogCache = catalog;
        if (!catalog.length) this.catalogPromise = null;
        return catalog;
      }).catch(() => {
        this.catalogPromise = null;
        return [];
      });
    }
    return this.catalogCache || [];
  }

  profilePatchText() {
    const candidates = [];
    try {
      const profile = this.hostService("profileContext");
      if (profile?.patchPath) candidates.push(profile.patchPath);
      if (profile?.dir) candidates.push(join(profile.dir, "cordis.patch.yml"));
    } catch {}
    const home = process.env.DSH_HOME;
    const flag = process.argv.indexOf("--profile");
    const name = flag >= 0 ? process.argv[flag + 1] : process.env.DSH_PROFILE;
    if (home && name && !String(name).startsWith("-")) candidates.push(join(home, "profiles", name, "cordis.patch.yml"));
    for (const path of candidates) {
      try {
        if (path && existsSync(path)) return readFileSync(path, "utf8");
      } catch {}
    }
    return "";
  }

  rawKey(session, toolCallId) {
    return `${session?.id || DEFAULT_KEY}\0${toolCallId}`;
  }

  cachedCaptureFor(session, event) {
    const id = event?.data?.message?.toolCallId;
    if (!id) return null;
    const key = this.rawKey(session, id);
    const cached = this.rawSeen.get(key);
    if (!cached || cached.retryable === true) return cached || null;
    if (cached.unrecoverable) {
      const text = messageText(event.data?.message);
      if (hasPruneMarker(text)) return cached;
      const refused = { ok: false, reason: "duplicate-tool-call-id", toolCallId: id, retryable: false };
      this.rawSeen.set(key, refused);
      return refused;
    }
    if (!cached.ok || !Number.isInteger(cached.bytes) || typeof cached.sha256 !== "string") return cached;
    const text = messageText(event.data?.message);
    if (hasPruneMarker(text)) return cached;
    const bytes = Buffer.byteLength(String(text ?? ""), "utf8");
    const sha256 = contentHash(String(text ?? ""));
    if (cached.bytes === bytes && cached.sha256 === sha256) return cached;
    const refused = { ok: false, reason: "duplicate-tool-call-id", toolCallId: id, retryable: false };
    this.rawSeen.set(key, refused);
    return refused;
  }

  captureOne(session, event, access = {}) {
    if (this.standDown?.()) return null;
    const id = event?.data?.message?.toolCallId;
    if (!id) return null;
    const key = session?.id || DEFAULT_KEY;
    const mapKey = this.rawKey(session, id);
    const cached = this.cachedCaptureFor(session, event);
    if (cached && !cached.retryable) return cached;
    const platform = access.platform ?? process.platform;
    if (!access.runner && platform === "win32" && shadowAccessFused()) {
      const skipped = { ok: false, reason: "unwritable", toolCallId: id };
      this.rawSeen.set(mapKey, skipped);
      return skipped;
    }
    const call = this.callIndex.get(session?.id || DEFAULT_KEY)?.get(id) || null;
    try {
      const shadow = shadowDirectory();
      ensureShadowDir(shadow, access);

      const dir = sessionDir(shadow, key);
      const record = captureOwnedToolResult({
        dir,
        root: shadow,
        toolCallId: id,
        seq: event.seq,
        text: messageText(event.data?.message),
        turn: event.data?.turn,
        name: call?.name || "",
        pathLabel: readResultLabel(
          call?.name,
          call?.filePath,
          event.data?.turn,
        ),
        access,
        unpruned: event?.surfaceOp === "append",
      });
      const cached = record?.ok ? { ...record, aclVerified: true } : record;
      this.rawSeen.set(mapKey, cached);
      return cached;
    } catch (error) {
      if (
        error?.code === "ESHADOWACCESS" ||
        error?.code === "ESHADOWCLEANUP"
      ) {
        noteShadowWarning(this.ctx?.logger, error);
        const refused = { ok: false, reason: "unwritable", toolCallId: id };
        this.rawSeen.set(mapKey, refused);
        return refused;
      }
      const message = error instanceof Error ? error.message : String(error);
      this.ctx?.logger?.warn?.(`spine: raw backup failed: ${message}`);
      const record = { ok: false, reason: "unwritable", toolCallId: id, retryable: captureErrorRetryable(error) };
      this.rawSeen.set(mapKey, record);
      return record;
    }
  }

  noteCutFeedback(session, event) {
    const key = sessionKey({ session });
    const state = this.sessionState.get(key);
    if (!state) return;
    const type = event?.type;
    // request/header 在压缩后重发时 reason=series 是压缩本身造成的，不是「又被别的压缩改写了」；
    // 只有切后又出现新的 compaction/* 事件才算 series-changed。genuine 新用户轮不影响前缀缓存测量。
    if (type === "compaction/start" || type === "compaction/summary" || type === "compaction/end" || type === "compaction/prune") {
      state.feedbackDirty = true;
      return;
    }
    if (type !== "assistant/message") return;
    const pending = state.pendingFeedback;
    if (!pending) return;
    state.pendingFeedback = null;
    const dirty = Boolean(state.feedbackDirty);
    state.feedbackDirty = false;
    const usage = event.data?.usage;
    const judged = judgeCutFeedback(pending, usage);
    const record = {
      phase: "cut-feedback",
      saved: Number(pending.saved) || 0,
      before: Number(pending.before) || 0,
      cutAt: Number(pending.at) || 0,
      expected: judged.expected,
      cacheReadTokens: judged.cacheReadTokens,
      inputTokens: judged.inputTokens,
      extraMiss: judged.extraMiss,
      missRatio: judged.missRatio,
    };
    if (dirty || !usage) {
      this.recordDecision(state, { ...record, skipped: dirty ? "series-changed" : "no-usage" });
      return;
    }
    if (judged.bad) {
      state.smallCutPauseUntil = Date.now() + FEEDBACK_PAUSE_MS;
      this.recordDecision(state, { ...record, pauseUntil: state.smallCutPauseUntil, reason: "cache-miss" });
    } else {
      this.recordDecision(state, record);
    }
  }
  noteEvent(session, event) {
    const found = indexToolCalls([event]);
    if (!found.size) return;
    const key = session?.id || DEFAULT_KEY;
    let index = this.callIndex.get(key);
    if (!index) {
      index = new Map();
      this.callIndex.set(key, index);
    }
    for (const [id, call] of found) {
      if (!index.has(id)) index.set(id, call);
    }
  }

  noteCaptureResult(session, event, record) {
    const key = session?.id || DEFAULT_KEY;
    this.retryableCaptureSeqs ||= new Map();
    this.retryableCaptureSeeded ||= new Set();
    let seqs = this.retryableCaptureSeqs.get(key);
    if (!seqs) {
      seqs = new Set();
      this.retryableCaptureSeqs.set(key, seqs);
    }
    const seq = Number.isInteger(event?.seq) ? event.seq : null;
    if (seq === null) return;
    if (record?.retryable) seqs.add(seq);
    else seqs.delete(seq);
  }

  captureCursorStart(session, events, settings) {
    const key = session?.id || DEFAULT_KEY;
    let cursor = this.captureCursor.has(key) ? this.captureCursor.get(key) : this.readCaptureCursor(key);
    if (cursor == null) cursor = restartCaptureCursor(events, settings.keepRounds);
    if (!Number.isSafeInteger(cursor) || cursor < 0 || events.length < cursor) cursor = restartCaptureCursor(events, settings.keepRounds);
    this.retryableCaptureSeqs ||= new Map();
    this.retryableCaptureSeeded ||= new Set();
    let retryable = this.retryableCaptureSeqs.get(key);
    if (!retryable) {
      retryable = new Set();
      this.retryableCaptureSeqs.set(key, retryable);
    }
    if (!this.retryableCaptureSeeded.has(key)) {
      for (const seq of session?.surface?.nodes || []) {
        const event = session.eventAt?.(seq);
        const id = event?.type === "tool/result" && event.data?.message?.toolCallId;
        if (id && this.rawSeen.get(this.rawKey(session, id))?.retryable) retryable.add(seq);
      }
      this.retryableCaptureSeeded.add(key);
    }
    if (retryable.size) cursor = Math.min(cursor, Math.min(...retryable));
    return cursor;
  }

  captureNewBatch(session, events, settings = readSettings(this.liveConfig), limits = {}) {
    if (this.standDown?.()) {
      return {
        seen: new Set(),
        progressed: false,
        retryable: false,
        done: true,
        nextIndex: Number.isInteger(limits.startIndex) ? limits.startIndex : 0,
      };
    }
    if (!Array.isArray(events)) events = [];
    const key = session?.id || DEFAULT_KEY;
    const cursor = this.captureCursorStart(session, events, settings);
    let next = cursor;
    let retry = null;
    let retryIndex = null;
    let blocked = null;
    let processed = 0;
    let captures = 0;
    let progressed = false;
    let exhausted = true;
    const seen = new Set();
    const eventLimit = Math.max(1, limits.eventLimit || CAPTURE_EVENT_BATCH);
    const resultLimit = Math.max(1, limits.resultLimit || CAPTURE_RESULT_BATCH);
    let index = Math.max(0, Number.isInteger(limits.startIndex) ? limits.startIndex : 0);
    const indexedSeq = Number.isInteger(events[index]?.seq) ? events[index].seq : null;
    if (index > 0 && indexedSeq !== null && indexedSeq > cursor) {
      const rewind = events.findIndex((event) => Number.isInteger(event?.seq) && event.seq >= cursor);
      index = rewind >= 0 ? rewind : 0;
    }
    for (; index < events.length; index += 1) {
      const event = events[index];
      const seq = Number.isInteger(event?.seq) ? event.seq : next;
      if (seq < cursor) continue;
      this.noteEvent(session, event);
      if (event?.type === "tool/result") {
        const id = event.data?.message?.toolCallId;
        if (id && !seen.has(id)) {
          seen.add(id);
          const cached = this.cachedCaptureFor(session, event);
          const record = cached && !cached.retryable ? cached : this.captureOne(session, event);
          if (!cached || cached.retryable) {
            if (record?.ok) progressed = true;
            captures += 1;
          }
          this.noteCaptureResult(session, event, record);
          if (record?.unrecoverable) {
            progressed = true;
          } else if (record?.retryable && retry === null) {
            retry = seq;
            retryIndex = index;
          } else if (record?.ok === false && !record.retryable && blocked === null) {
            blocked = seq;
            retryIndex = index;
          }
        }
      }
      next = seq + 1;
      processed += 1;
      if (retry !== null || blocked !== null || processed >= eventLimit || captures >= resultLimit) {
        exhausted = false;
        index += 1;
        break;
      }
    }
    next = retry ?? blocked ?? next;
    this.captureCursor.set(key, next);
    this.writeCaptureCursor(key, next);
    const lastEvent = events.at(-1);
    const lastSeq = Number.isInteger(lastEvent?.seq) ? lastEvent.seq : events.length - 1;
    return {
      seen,
      progressed,
      retryable: retry !== null,
      blocked: blocked !== null,
      done: exhausted && retry === null && blocked === null && next > lastSeq,
      nextIndex: retryIndex ?? index,
    };
  }

  captureNew(session, events, settings = readSettings(this.liveConfig)) {
    if (this.standDown?.()) return new Set();
    if (!Array.isArray(events)) events = [];
    const key = session?.id || DEFAULT_KEY;
    const cursor = this.captureCursorStart(session, events, settings);
    let next = cursor;
    let retry = null;
    let blocked = null;
    const seen = new Set();
    for (const event of events) {
      const seq = Number.isInteger(event?.seq) ? event.seq : next;
      if (seq < cursor) continue;
      this.noteEvent(session, event);
      if (event?.type === "tool/result") {
        const id = event.data?.message?.toolCallId;
        if (id && !seen.has(id)) {
          seen.add(id);
          const cached = this.cachedCaptureFor(session, event);
          const record = cached && !cached.retryable ? cached : this.captureOne(session, event);
          this.noteCaptureResult(session, event, record);
          if (record?.unrecoverable) {
          } else if (record?.retryable && retry === null) retry = seq;
          else if (record?.ok === false && !record.retryable && blocked === null) blocked = seq;
        }
      }
      next = seq + 1;
      if (blocked !== null) break;
    }
    next = retry ?? blocked ?? next;
    this.captureCursor.set(key, next);
    this.writeCaptureCursor(key, next);
    this.recoverVisibleRaw(session);
    return seen;
  }

  captureCursorFile(key) {
    return join(sessionDir(shadowDirectory(), key), `spine-capture-${contentHash(key)}.json`);
  }

  readCaptureCursor(key, access = {}) {
    if (this.persistCapture !== true) return null;
    try {
      const current = this.captureCursorFile(key);
      const legacy = !existsSync(current);
      const file = legacy ? join(shadowDirectory(), "spine-capture.json") : current;
      if (!existsSync(file)) return null;
      tightenShadow(shadowDirectory(), "dir", access);
      if (!legacy) tightenShadow(sessionDir(shadowDirectory(), key), "dir", access);
      tightenShadow(file, "file", access);
      const parsed = JSON.parse(readFileSync(file, "utf8"));
      const cursor = legacy ? parsed?.sessions?.[key] : parsed?.key === key && parsed?.v === 1 ? parsed.cursor : null;
      return Number.isSafeInteger(cursor) && cursor >= 0 ? cursor : null;
    } catch {
      return null;
    }
  }

  writeCaptureCursor(key, cursor, access = {}) {
    if (this.standDown?.()) return;
    if (this.persistCapture !== true || !Number.isSafeInteger(cursor) || cursor < 0) return;
    let tmp;
    let fd;
    try {
      ensureShadowDir(shadowDirectory(), access);
      const file = this.captureCursorFile(key);
      ensureShadowDir(dirname(file), access);
      const candidate = `${file}.${process.pid}-${randomBytes(8).toString("hex")}.tmp`;
      fd = openSync(candidate, "wx", 0o600);
      tmp = candidate;
      tightenCreatedShadow(tmp, fd, access, { remember: false });
      writeFileSync(fd, JSON.stringify({ v: 1, key, cursor }));
      closeSync(fd);
      fd = undefined;
      renameSync(tmp, file);
    } catch (error) {
      noteShadowWarning(this.ctx?.logger, error);
    } finally {
      if (fd !== undefined) { try { closeSync(fd); } catch {} }
      if (tmp) { try { unlinkSync(tmp); } catch {} }
    }
  }

  recoverVisibleRaw(session, access = {}) {
    if (this.standDown?.()) return;
    const dir = sessionDir(shadowDirectory(), session?.id || DEFAULT_KEY);
    const ids = [...new Set(this.surfaceToolIds(session))];
    if (ids.length && existsSync(dir)) ensureShadowDir(dir, access);
    for (const id of ids) {
      const mapKey = this.rawKey(session, id);
      if (this.rawSeen.has(mapKey)) continue;
      try {
        const record = readRawToolResult({ dir, toolCallId: id, access, tighten: false });
        const retryable = recoveryRetryable(record, dir, id);
        const cached = record?.ok
          ? { ...record, recovered: true, aclVerified: false }
          : { ...record, ...(retryable ? { retryable: true } : {}), recovered: true, aclVerified: false };
        this.rawSeen.set(mapKey, cached);
        if (!cached.ok) {
          const event = (session?.surface?.nodes || [])
            .map((seq) => session.eventAt?.(seq))
            .find((candidate) => candidate?.type === "tool/result" && candidate.data?.message?.toolCallId === id);
          if (event) this.noteCaptureResult(session, event, cached);
          if (retryable) this.captureRecoveryHolds.set(session?.id || DEFAULT_KEY, this.captureRecoveryFingerprint(session));
        }
      } catch (error) {
        noteShadowWarning(this.ctx?.logger, error);
        const failed = { ok: false, reason: "unwritable", toolCallId: id, retryable: true, recovered: true, aclVerified: false };
        this.rawSeen.set(mapKey, failed);
        const event = (session?.surface?.nodes || [])
          .map((seq) => session.eventAt?.(seq))
          .find((candidate) => candidate?.type === "tool/result" && candidate.data?.message?.toolCallId === id);
        if (event) this.noteCaptureResult(session, event, failed);
        this.captureRecoveryHolds.set(session?.id || DEFAULT_KEY, this.captureRecoveryFingerprint(session));
      }
    }
  }

  recoverVisibleRawBatch(session, access = {}, startIndex = 0, limit = RECOVER_RAW_BATCH, visibleIds = null) {
    if (this.standDown?.()) return { nextIndex: startIndex, done: true, progressed: false };
    const ids = visibleIds || [...new Set(this.surfaceToolIds(session))];
    const dir = sessionDir(shadowDirectory(), session?.id || DEFAULT_KEY);
    if (ids.length && startIndex === 0 && existsSync(dir)) {
      try {
        ensureShadowDir(dir, access);
      } catch (error) {
        noteShadowWarning(this.ctx?.logger, error);
        return { nextIndex: ids.length, done: true, progressed: false };
      }
    }
    let index = Math.max(0, startIndex);
    let processed = 0;
    let progressed = false;
    while (index < ids.length && processed < Math.max(1, limit)) {
      const id = ids[index++];
      const mapKey = this.rawKey(session, id);
      if (this.rawSeen.has(mapKey)) continue;
      try {
        const record = readRawToolResult({ dir, toolCallId: id, access, tighten: false });
        const retryable = recoveryRetryable(record, dir, id);
        const cached = record?.ok
          ? { ...record, recovered: true, aclVerified: false }
          : { ...record, ...(retryable ? { retryable: true } : {}), recovered: true, aclVerified: false };
        this.rawSeen.set(mapKey, cached);
        if (!cached.ok) {
          const event = session?.eventAt?.(session?.surface?.nodes?.find?.((seq) => {
            const candidate = session.eventAt?.(seq);
            return candidate?.type === "tool/result" && candidate.data?.message?.toolCallId === id;
          }));
          if (event) this.noteCaptureResult(session, event, cached);
          if (retryable) this.captureRecoveryHolds.set(session?.id || DEFAULT_KEY, this.captureRecoveryFingerprint(session));
        }
        progressed ||= Boolean(record?.ok);
      } catch (error) {
        noteShadowWarning(this.ctx?.logger, error);
        const failed = { ok: false, reason: "unwritable", toolCallId: id, retryable: true, recovered: true, aclVerified: false };
        this.rawSeen.set(mapKey, failed);
        const event = session?.eventAt?.(session?.surface?.nodes?.find?.((seq) => {
          const candidate = session.eventAt?.(seq);
          return candidate?.type === "tool/result" && candidate.data?.message?.toolCallId === id;
        }));
        if (event) this.noteCaptureResult(session, event, failed);
        this.captureRecoveryHolds.set(session?.id || DEFAULT_KEY, this.captureRecoveryFingerprint(session));
      }
      processed += 1;
    }
    return { nextIndex: index, done: index >= ids.length, progressed };
  }

  captureSession(session) {
    if (this.standDown?.()) return new Set();
    const key = session?.id || DEFAULT_KEY;
    const events = session?.snapshotEvents?.() || [];
    const fingerprint = this.captureRecoveryFingerprint(session, events);
    if (this.captureRecoveryHolds.get(key) === fingerprint) {
      this.captureRecoveryHolds.delete(key);
      return new Set();
    }
    return this.captureNew(session, events, this.settingsFor({ session }));
  }

  captureRecoveryFingerprint(session, events = null) {
    const snapshot = events || session?.snapshotEvents?.() || [];
    const nodes = session?.surface?.nodes || [];
    return `${snapshot.length}:${snapshot.at(-1)?.seq ?? -1}|${nodes.length}:${nodes.at(-1) ?? -1}`;
  }

  surfaceToolIds(session) {
    const ids = [];
    for (const seq of session?.surface?.nodes || []) {
      const event = session.eventAt?.(seq);
      if (event?.type !== "tool/result") continue;
      const id = event.data?.message?.toolCallId;
      if (id) ids.push(id);
    }
    return ids;
  }

  rawVerifiedSet(session) {
    const ids = new Set();
    const dir = sessionDir(shadowDirectory(), session?.id || DEFAULT_KEY);
    const visibleIds = this.surfaceToolIds(session);
    const recoveredNeedsAcl = visibleIds.filter((id) => {
      const cached = this.rawSeen.get(this.rawKey(session, id));
      return cached?.ok && cached.recovered === true && cached.aclVerified !== true;
    });
    if (recoveredNeedsAcl.length > RECOVERY_ACL_REAUTH_LIMIT) return ids;
    for (const id of visibleIds) {
      const cached = this.rawSeen.get(this.rawKey(session, id));
      if (!cached?.ok || cached.aclVerified !== true && cached.recovered !== true) continue;
      try {
        const needsAcl = cached.recovered === true && cached.aclVerified !== true;
        const stored = readRawToolResult({ dir, toolCallId: id, tighten: needsAcl });
        if (stored.ok && stored.path === cached.path && stored.sha256 === cached.sha256 && stored.bytes === cached.bytes) {
          ids.add(id);
          if (needsAcl) this.rawSeen.set(this.rawKey(session, id), { ...stored, recovered: false, aclVerified: true });
        }
      } catch (error) {
        noteShadowWarning(this.ctx?.logger, error);
      }
    }
    return ids;
  }

  ensurePruneGuard() {
    if (this.standDown?.()) return;
    if (this.pruneGuarded) return;
    let pruner;
    try {
      pruner = this.ctx.get("toolResultPruner");
    } catch {
      return;
    }
    if (!pruner?.pruneSession) return;
    pruner.__spineEngine = this;
    if (pruner.pruneSession.__spineGuarded) {
      this.pruneGuarded = true;
      return;
    }
    const original = pruner.pruneSession.bind(pruner);
    function guarded(session) {
      const engine = pruner.__spineEngine;
      try {
        if (engine.standDown?.()) return;
        engine.captureSession(session);
        return runPruneAfterCapture(engine.surfaceToolIds(session), engine.rawVerifiedSet(session), () => original(session));
      } catch (error) {
        engine.ctx.logger?.warn?.(`spine: prune skipped: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    guarded.__spineGuarded = true;
    pruner.pruneSession = guarded;
    this.pruneGuarded = true;
  }

  restoreRawMessages(messages, key) {
    return (messages || []).map((message) => {
      const id = message?.toolCallId || message?.message?.toolCallId;
      if (!id) return message;
      return restoreToolText(message, this.rawSeen.get(`${key}\0${id}`));
    });
  }

  warnShadowFull(key, shadow, used, cap) {
    const id = key || DEFAULT_KEY;
    if (this.shadowFullWarned.has(id)) return;
    this.shadowFullWarned.add(id);
    this.ctx.logger?.warn?.(`spine: shadow ${shadow} 已用 ${used}，上限 ${cap}。删不掉旧备份，这一刀不切。`);
  }

  warnShadowOversize(key, cap) {
    const id = key || DEFAULT_KEY;
    if (this.shadowFullWarned.has(`oversize:${id}`)) return;
    this.shadowFullWarned.add(`oversize:${id}`);
    this.ctx.logger?.warn?.(`spine: 这一份备份超过上限 ${cap}，已写下，其他可删备份已清。`);
  }

  saveShadow(
    messages,
    required,
    shadowFile,
    warnKey = DEFAULT_KEY,
    protectPaths = [],
    access = {},
    rotationIO = {},
  ) {
    if (this.standDown?.()) return { ok: false, reason: "stand-down" };
    return saveShadowImpl.call(
      this,
      messages,
      required,
      shadowFile,
      warnKey,
      protectPaths,
      access,
      rotationIO,
    );
  }

  async saveShadowAsync(
    messages,
    required,
    shadowFile,
    warnKey = DEFAULT_KEY,
    protectPaths = [],
    access = {},
    rotationIO = {},
  ) {
    if (this.standDown?.()) return { ok: false, reason: "stand-down" };
    if (!access.runner && (access.platform ?? process.platform) === "win32" && shadowAccessFused()) {
      const error = new Error("spine: shadow permission already failed; backup refused");
      error.code = "ESHADOWACCESS";
      throw error;
    }
    const injected = Object.values(access || {}).some((value) => typeof value === "function") ||
      Object.values(rotationIO || {}).some((value) => typeof value === "function");
    if (injected || process.env.NODE_TEST_CONTEXT) {
      return this.saveShadow(messages, required, shadowFile, warnKey, protectPaths, access, rotationIO);
    }
    const shadow = shadowDirectory();
    const file = shadowFilePath(shadowFile, warnKey);
    const body = shadowFileBody(warnKey, shadowBody(messages));
    const cap = shadowMaxBytes();
    const result = await runShadowWorker({
      shadow,
      file,
      body,
      required,
      protectPaths,
      sessionKey: warnKey,
      cap,
      access,
      rotationIO,
    });
    if (!result?.ok) {
      if (result?.reason === "scan-incomplete" || result?.reason === "invalid-measurement") {
        this.ctx.logger?.warn?.(result.reason === "scan-incomplete"
          ? "spine: shadow capacity scan is incomplete; backup refused; leaving the span"
          : "spine: shadow capacity measurement is invalid; backup refused; leaving the span");
      } else if (result?.rotation) {
        this.warnShadowFull(warnKey, shadow, result.rotation.used, cap);
      }
      return result;
    }
    if (result.rotation?.deleted > 0) {
      this.ctx.logger?.info?.(
        `spine: shadow 轮换 删除 ${result.rotation.deleted} 个文件，` +
        `腾出 ${result.rotation.freed} 字节，` +
        `用量 ${result.rotation.used + Buffer.byteLength(body)}/${cap}`,
      );
    }
    if (result.rotation?.oversize) this.warnShadowOversize(warnKey, cap);
    return result;
  }

  async summarize(input, agent, signal) {
    if (!compactionEnabled(sessionKey(agent))) return this.summarizeOfficial(input, agent, signal);
    const decision = takeLocalCut(input?.liveCompact);
    const state = this.stateFor(agent);
    state.approvedCard = null;
    if (decision.kind === "refuse") throw new Error(decision.reason);
    if (decision.kind === "local") {
      const card = input?.liveCompact?.card;
      if (card?.needsBackup && !card.shadowFile) throw new Error("spine: omit refused; backup path missing");
      const restored = this.restoreRawMessages(input.messages, state.key);
      if (card?.shadowFile) {
        const protectRawPaths = [...new Set([...(state.cardRawPaths || []), ...(card?.rawPaths || [])])];
        await this.saveShadowAsync(restored, true, card.shadowFile, state.key, protectRawPaths);
        if (card?.needsBackup && !existsSync(card.shadowFile)) throw new Error("spine: shadow backup was not written");
      } else if (!backupClaimOk(restored)) {
        throw new Error("spine: pruned span has no local backup; refusing log-only recall");
      }
      const text = card?.shadowFile && !backupClaimOk(restored)
        ? withoutFullBackupClaim(decision.text, card.shadowFile)
        : decision.text;
      const block = { type: "text", text };
      return { summary: [block], provider: "local", model: "spine-extract", rawOutput: [block] };
    }
    try {
      const officialShadowFile = freshShadowFile("official", state.key);
      await this.saveShadowAsync(
        this.restoreRawMessages(input.messages, state.key),
        false,
        officialShadowFile,
        state.key,
        state.cardRawPaths || [],
      );
      state.lastCardPath = officialShadowFile;
    } catch (error) {
      if (
        error?.code === "ESHADOWACCESS" ||
        error?.code === "ESHADOWCLEANUP"
      ) {
        noteShadowWarning(this.ctx?.logger, error);
      }
    }
    const joined = input.messages.map(messageText).join("\n\n");
    if (process.env.SPINE_THUNDER !== "1") return this.summarizeOfficial(input, agent, signal);
    const next = joined;
    const mode = decideThunder({
      previous: state.lastPrefix || "",
      next,
      modelKind: process.env.SPINE_THUNDER_MODEL === "27b" ? "27b" : "flash",
      prefixTokens: state.lastPrefixTokens || 0,
    });
    if (mode === "attach") return this.summarizeOfficial(input, agent, signal);
    const users = input.messages.filter((message) => (message?.role ?? message?.message?.role) === "user");
    const taskLine = messageText(users.at(-1) || input.messages.at(-1)).slice(0, 500);
    const trunk = buildCard(joined, "", input.messages.map((message) => ({
      role: message?.role ?? message?.message?.role,
      text: messageText(message),
    })));
    const facts = [...(trunk.hardFacts || []), ...(trunk.missingFacts || [])];
    const slim = buildSendLess({ taskLine, uncovered: trunk.uncovered, facts });
    return this.summarizeOfficial({
      ...input,
      messages: [{ role: "user", content: [{ type: "text", text: slim }] }],
    }, agent, signal, { reference: false });
  }

  async summarizeOfficial(input, agent, signal, { reference = true } = {}) {
    const active = compactionEnabled(sessionKey(agent));
    const settings = this.settingsFor(agent);
    const script = active && Number(settings.officialScript) > 0;
    const replay = input?.cacheReplay && Array.isArray(input.cacheReplay.messages) ? input.cacheReplay : null;
    this.recordDecision(this.stateFor(agent), {
      phase: "official-summary",
      result: "started",
      summarizer: script ? "script" : "model",
      ...(replay ? { cacheReplay: true, spanMessages: Array.isArray(input.messages) ? input.messages.length : 0, replayMessages: replay.messages.length } : {}),
    });
    if (script) return this.summarizeOfficialScript(input, agent, signal);
    let notes = "";
    if (active && reference && Array.isArray(input?.messages) && input.messages.length) {
      notes = buildModelReference(input.messages, { ranked: Number(settings.scriptEngine) > 0 }) || "";
    }
    let handed = input;
    if (replay) {
      const messages = [...replay.messages];
      if (notes) messages.push({ role: "user", content: [{ type: "text", text: notes }] });
      messages.push({ role: "user", content: [{ type: "text", text: replay.directive }] });
      handed = { ...input, messages, ...(replay.tools === undefined ? {} : { tools: replay.tools }) };
      delete handed.cacheReplay;
    } else if (notes) {
      handed = { ...input, messages: [...input.messages, { role: "user", content: [{ type: "text", text: notes }] }] };
    }
    const result = await super.summarize(handed, agent, signal);
    const summaryUsage = normalizeSummaryUsage(result?.usage);
    const blocks = Array.isArray(result?.summary) ? result.summary : [];
    const usable = blocks.some((block) => {
      if (typeof block === "string") return block.trim().length > 0;
      if (!block || typeof block !== "object") return false;
      if (typeof block.text === "string" && block.text.trim()) return true;
      return Array.isArray(block.content) && block.content.some((part) => typeof part?.text === "string" && part.text.trim());
    });
    if (!usable) {
      this.recordDecision(this.stateFor(agent), { phase: "official-summary", result: "empty" });
      this.ctx.logger?.warn?.("spine: official summarizer returned no usable summary; leaving the span untouched");
      throw new Error("spine: official summarizer returned no usable summary");
    }
    this.recordDecision(this.stateFor(agent), {
      phase: "official-summary",
      result: "usable",
      ...(summaryUsage ? { summaryUsage } : {}),
    });
    return result;
  }

  async summarizeOfficialScript(input, agent, signal) {
    signal?.throwIfAborted();
    const state = this.stateFor(agent);
    const messages = Array.isArray(input?.messages) ? input.messages : [];
    if (!messages.length) {
      this.recordDecision(state, { phase: "official-summary", result: "empty", summarizer: "script" });
      throw new Error("spine: local script summarizer got no messages; leaving the span untouched");
    }
    const spans = messages.map((message) => ({
      role: message?.role ?? message?.message?.role,
      text: messageText(message),
      ...(Number.isInteger(message?.seq) ? { seq: message.seq } : {}),
      ...(Number.isFinite(message?.time) ? { time: message.time } : {}),
      ...(Number.isInteger(message?.callSeq) ? { callSeq: message.callSeq } : {}),
      ...(Number.isInteger(message?.turn) ? { turn: message.turn } : {}),
      ...(message?.isError === true ? { isError: true } : {}),
      ...(typeof message?.toolCallId === "string" && message.toolCallId ? { toolCallId: message.toolCallId } : {}),
    }));
    const joined = messages.map(messageText).join("\n");
    if (!joined.trim()) {
      this.recordDecision(state, { phase: "official-summary", result: "empty", summarizer: "script" });
      throw new Error("spine: local script summarizer returned no usable summary");
    }
    let card;
    try {
      card = buildCard(joined, "", spans, {
        keepBudget: scriptKeepBudget(joined),
        ranked: Number(this.settingsFor(agent).scriptEngine) > 0,
      });
    } catch (error) {
      this.recordDecision(state, { phase: "official-summary", result: "failed", summarizer: "script" });
      throw new Error("spine: local script summarizer could not build a card: " + String(error?.message ?? error));
    }
    if (!card || card.ok !== true) {
      this.recordDecision(state, {
        phase: "official-summary",
        result: "card-incomplete",
        summarizer: "script",
        spanChars: joined.length,
        missing: Array.isArray(card?.missing) ? card.missing.length : 0,
        hardCount: Array.isArray(card?.hardLines) ? card.hardLines.length : 0,
      });
      this.ctx.logger?.warn?.("spine: local script summarizer produced an incomplete card; leaving the span untouched");
      throw new Error("spine: local script summarizer produced an incomplete card");
    }
    const text = typeof card.text === "string" ? card.text : "";
    if (!text.trim()) {
      this.recordDecision(state, { phase: "official-summary", result: "empty", summarizer: "script" });
      throw new Error("spine: local script summarizer returned no usable summary");
    }
    if (text.length >= joined.length) {
      this.recordDecision(state, { phase: "official-summary", result: "not-smaller", summarizer: "script" });
      throw new Error(`spine: local script summary is not smaller than the shadowed content (${text.length} >= ${joined.length})`);
    }
    this.recordDecision(state, {
      phase: "official-summary",
      result: "usable",
      summarizer: "script",
      spanChars: joined.length,
      cardChars: text.length,
      hardCount: card.hardCount ?? (Array.isArray(card.hardLines) ? card.hardLines.length : 0),
      missing: Array.isArray(card.missing) ? card.missing.length : 0,
      degraded: card.degraded === true,
    });
    const block = { type: "text", text };
    return { summary: [block], provider: "local", model: "spine-extract", rawOutput: [block] };
  }
}

function scriptKeepBudget(spanText) {
  const chars = String(spanText || "").length;
  if (!chars) return undefined;
  return Math.min(20000, Math.max(8000, Math.round(chars * 0.4)));
}
