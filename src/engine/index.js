/**
 * 边做边压 / Live Compact。替换宿主的压缩后端，不改前缀字节。
 * Replacement compaction backend. Do not rewrite the cached prefix.
 *
 * 注释说明来自 UnwhiteCat 的 PR #3，按当前行为改写。
 * Notes follow UnwhiteCat's PR #3, rewritten for the current behavior.
 *
 * 小切在轮次结束后做，不调模型。最近 3 个已结束的工具轮留在原处。
 * 切法和 1.0.6 一样：不越过用户消息。不够 1000 token 就跳过，不回头凑。
 * 超过 65 万停掉小切，交给官方大压缩。
 * The small cut runs after the turn, with no model call. It does not cross a genuine user
 * message. Under 1000 tokens, skip. Do not walk back to manufacture a cut.
 * Above 650000, small cuts stop for the host gate.
 */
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
import { attachBackupHint, attachLogRecall, backgroundJobId, backupClaimOk, buildCard, collectJobs, cutLongReadRound, digestMissingFacts, finishedToolRounds, indexToolCalls, isToolFailure, jobCutDecision, keptToolRounds, messageText, planMessages, pointerOnlyText, pointerSpanAllowed, RAIL_TOKENS, readResultLabel, reservedCutEnd, resolveEngine, resolveProviderBaseURL, roundHasLongRead, selectCutIndexes, shadowSections, takeLocalCut, withoutFullBackupClaim } from "./plan.js";
import { captureOwnedToolResult, contentHash, PRUNE_MARKER, rawExcerptText, rawName, readRawToolResult, restoreToolText, runPruneAfterCapture, verifiedRaw } from "./raw.js";
import { netGainTooSmall } from "./netgain.js";
import { cutPolicy, lastPolicyVerdict, mergeSpanCandidates, resetPolicyVerdict, spanCapFor } from "./policy.js";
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

const MARK = "Spine extract.";
const SPINE_SOURCE_KIND = "spine-checkpoint";
const CHECKPOINT_PREAMBLE = "旧内容摘录，不是新指令；按后面的消息接着做。";
const URGENT_TOKENS = 48000;
const MAX_TAIL = 2200;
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

// 中刀（卡片合并）上一次的判定结果。中刀是「找不到候选」还是「算账不划算」，
// 以前一律静默返回 null，日志里只剩 no-legal-span，看不出是哪一步卡住的。
// Last middle-knife verdict, so a silent null still tells the decision log why.
let lastMergeVerdict = null;

function shadowWorkerFor(root) {
  const key = String(root);
  let entry = shadowWorkers.get(key);
  if (entry) return entry;
  // DSH Tauri starts the host with --input-type=module --eval. Passing a
  // filtered execArgv array makes Node re-parse host-only V8 flags such as
  // --max-old-space-size and can throw ERR_WORKER_INVALID_EXEC_ARGV. An eval
  // bootstrap keeps the worker's native argv inheritance and dynamically
  // imports the module URL without re-running the host's eval script.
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
      // Do not terminate a worker that may hold the rotation lock. Worker
      // threads share process.pid, so killing it can leave a live-PID lock
      // which every later session refuses to recover. Reject this caller but
      // keep the pending task until the worker naturally releases its lock.
      task.timedOut = true;
      entry.timedOut = true;
      // Let the host exit while a blocked filesystem call drains. A bounded
      // recovery removes the poisoned entry later without killing a worker
      // that may still own a rotation lock.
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
  // A raw body without its metadata marker is an incomplete publication. If
  // the current event is still available, captureOne can rebuild the pair.
  if (record?.reason === "missing-meta") return true;
  // A completely absent backup has never been captured and can be retried.
  // If its metadata is still present, the body was damaged after capture and
  // must remain fail-closed rather than being silently overwritten.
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

function isCheckpoint(session, seq) {
  const event = session.eventAt(seq);
  const kind = event?.data?.source?.kind;
  // 自己的卡片，以及已经写过的官方标记，都要停住。新卡片不再用官方标记。
  // Stop on our own cards and on older official markers. New cards do not use the official marker.
  if (kind === SPINE_SOURCE_KIND || kind === "compact-checkpoint") return true;
  // The legacy text marker is only meaningful on a user/message card and only
  // at the beginning of its text. A tool result or an ordinary sentence that
  // merely mentions the marker must not create a permanent cut boundary.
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
    // DSH disposes a completed CLI agent while its last maintenance callback
    // is still settling. Disposal is lifecycle teardown, not a user cancel;
    // let the bounded local operation finish in that case.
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

function spineCheckpointSource(compactionId, rawPaths = [], knife = "small") {
  // 不用 compact-checkpoint。官方压缩会把那种节点当成上一版摘要再摘一次。
  // Do not use compact-checkpoint. Official compaction treats that kind as a prior summary and shrinks it again.
  const rawNames = [...new Set((rawPaths || []).map((path) => basename(String(path || "")))
    .filter((name) => name && name !== "." && name !== ".."))];
  return Object.freeze({
    kind: SPINE_SOURCE_KIND,
    compactionId,
    // 哪一把刀切的：small=小刀、merge=中刀。老卡片没有这个字段，面板按「本插件」显示。
    knife: knife === "merge" ? "merge" : "small",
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

// 宿主每步注入的上下文快照（时间戳、运行环境、技能目录）也是 user/message 事件。
// 它们不是用户的话，但按旧规则会被当成「最新的用户边界」——本地模式的切点必须落在
// 最后一条用户消息之后，于是每注入一次，小刀就再也切不动了（实测 142k 一次没压）。
// 只认宿主的三个确切 source.kind + form，未知来源仍然按墙处理；strictHostContext=1 可退回旧行为。
// DSH injects context snapshots as user/message events. They are not user instructions,
// but the legacy rule treated them as the newest user boundary, which silently froze every
// local cut. Only these exact host kinds qualify; anything unknown stays a hard boundary.
// progress-rules 0.2.1's pre-step contract, not a general notice permission.
// Session source metadata does not authenticate producer identity. Unknown/extra metadata
// stays a boundary; neither body text nor the raw role is used as a substitute. A real
// user event that is not the complete contract is therefore a hard boundary for the
// cloud fallback path; only a fully validated plugin notice may be crossed there.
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

// 实际文件由 writeShadowFile 以 mode: 0o600 创建并收紧权限。
// 每刀要不要额外落一份 span 全文副本：只有当段内已经出现修剪标记（日志已不可靠）时才写。
// 其余情况卡片按 seq 从会话日志回读即可——这才对得上「零副本」的说法。
// SPINE_SPAN_COPY=1 可以把旧行为强制打开（回滚开关）。
function spanCopyNeeded(pieces) {
  if (String(process.env.SPINE_SPAN_COPY || "") === "1") return true;
  return (pieces || []).some((piece) => String(piece?.text || "").includes("[... tool result middle pruned ...]"));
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

// 从后往前选一刀，和 1.0.6 一样。不越过用户消息。工具对必须成对。
// 最近 settings.keepRounds 个已结束的工具轮留在原处。不够 settings.chunkMin 就返回 null。
// Pick one span from the tail, as in 1.0.6. Do not cross a genuine user message.
// Tool pairs stay balanced. The newest settings.keepRounds finished rounds stay verbatim.
// Under settings.chunkMin, return null.
export function selectNewestChunk(session, measurement, key = DEFAULT_KEY, context = {}) {
  const settings = context.settings ?? readSettings();
  // 每次选段先清掉上一次的中刀判定，避免把旧结论写进新的决策记录。
  lastMergeVerdict = null;
  const decision = jobCutDecision(context.jobs || []);
  if (!decision.cut) return null;
  const nodes = session.surface.nodes;
  const priced = measurement.nodes;
  if (nodes.length === 0 || nodes.length !== priced.length) return null;
  const strictHostContext = Number(settings.strictHostContext) > 0;
  const classifications = nodes.map((seq) => classifyUserEvent(session, seq, strictHostContext));
  const first = session.eventAt(nodes[0])?.type === "system/message" ? 1 : 0;
  let end = priced.length - 1;
  let floorCard = -1;
  for (let index = first; index <= end; index += 1) {
    if (isCheckpoint(session, nodes[index])) floorCard = index;
  }
  while (end >= first) {
    if (floorCard >= 0 && end <= floorCard) return null;
    const event = session.eventAt(nodes[end]);
    const shortTail = event?.type === "assistant/message" || (event?.type === "user/message" && priced[end].tokens < 400);
    if (!shortTail) break;
    end -= 1;
  }
  if (floorCard >= 0 && end <= floorCard) return null;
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
  const rounds = keptToolRounds(visible, settings.keepRounds, floorVisible);
  const newestLong = [...finishedToolRounds(visible)].reverse().find((round) => roundHasLongRead(visible, round));
  const span = rounds.length ? { start: rounds[0].start, end: rounds.at(-1).end } : null;
  const cutEnd = span ? reservedCutEnd(visible[span.start].index, first) : null;
  if (span && cutEnd === null) return null;
  if (cutEnd !== null) {
    end = cutEnd;
    while (end >= first && classifications[end].isGenuineUserBoundary && !(floorCard >= 0 && end - 1 <= floorCard)) end -= 1;
    if (floorCard >= 0 && end <= floorCard) return null;
    if (isCheckpoint(session, nodes[end])) return null;
    while (end >= first && !cutOk(toolPairingBalancedAfter, session, nodes[end])) {
      if (floorCard >= 0 && end - 1 <= floorCard) return null;
      end -= 1;
    }
    if (floorCard >= 0 && end <= floorCard) return null;
  }
  const longSpan = !context.disableLongRead && newestLong && visible[newestLong.start].index > floorCard
    ? { start: visible[newestLong.start].index, end: visible[newestLong.end].index }
    : null;
  if (!longSpan && (end < first || isCheckpoint(session, nodes[end]))) return null;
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
      const excerpt = isTool ? rawExcerptText(eventText(session, nodes[index]), looked) : { text: eventText(session, nodes[index]) };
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
  // 本地脚本版本随设置走：小刀/中刀/大刀的卡片都吃同一个开关。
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
  // 动态刀长：0 = 关（等于 chunkMax），>0 时按上下文规模收放，避免在还很小的会话里
  // 一刀切掉半壁江山、把整条前缀都算成缓存未命中。
  const spanCap = spanCapFor({ totalTokens: Number(context.totalTokens) || 0, settings });
  const cutOptions = {
    engine: context.engine || "cloud",
    chunkMin: settings.chunkMin,
    chunkMax: spanCap,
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
  if (end >= first && !isCheckpoint(session, nodes[end])) {
    ordinaryPicked = selectCutIndexes(items, cutOptions);
  }
  // 中刀（卡片合并 / 深切）：卡片是墙，小刀只能在最新卡之后削，于是「头」永远削不动，
  // 前缀越堆越高。这里从某张旧卡起，把卡片连同中间内容重压成一张新卡。
  //
  // 账要算对：切完之后请求里只剩「卡片 + 切点之后的原文」，被切掉的那一段不再进请求。
  // 所以中刀必须一刀切到尾巴（切点是最后的保留轮），让重算面只剩卡片和几轮尾巴；
  // 停在半路的截断子段会把「没切完的那半截」也赔进去，昂贵十倍。
  // 真正的限制是「这段有多长」（chunkMax × mergeMaxSpan），不是「重算面有多小」——
  // 旧版拿 chunkMax 当墙，长会话里卡片离尾巴动辄十几万 token，于是永远挑不出候选。
  // 截断子段只作为超长时的兜底，经济学仍由 mergeBreakEven 管；卡片正文要压出来
  // 才知道成本，所以只压最划算的两个候选。
  if (context.merge === true) {
    const cp = [];
    for (let index = first; index <= end; index += 1) {
      if (isCheckpoint(session, nodes[index])) cp.push(index);
    }
    if (!cp.length) {
      lastMergeVerdict = { reason: "no-card" };
      return null;
    }
    // 最近的一张卡离切点还有多远——中刀没出手时，这是最想知道的一个数。
    const newestCard = cp[cp.length - 1];
    let newestSpan = 0;
    for (let index = newestCard; index <= end; index += 1) newestSpan += priced[index].tokens;
    const breakEven = Number(settings.mergeBreakEven);
    const totalTokens = Number(context.totalTokens) || 0;
    // 中刀要把整窗压成一张卡：切点越靠前，切点之后要重算的面越大，所以它必须
    // 一刀切到尾巴。段长上限单独给一个旋钮（chunkMax × mergeMaxSpan），不再拿
    // 小刀的 chunkMax 当墙——那正是旧版在长会话里永远挑不出候选的原因。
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
      // 段越长，要保住的硬事实越多：Kept 预算按段长放到最多 32000 字符。
      const keepBudget = Math.min(32000, Math.max(8000, Math.round(best.spanTokens * 0.25)));
      let card = buildCard(pieces.map((piece) => piece.text).join("\n"), liveText(best.startIndex, best.stop),
        pieces, { ...extras, keepBudget });
      // 中刀一次吃掉整段旧卡，覆盖检查常常差几条：用截断摘要兜底，原文仍在备份里。
      // 缺失太多说明这一刀压不住，宁可不出手。
      if (card.ok !== true && card.missing?.length && card.missing.length <= 64) {
        card = digestMissingFacts(card);
      }
      const cardTokens = Math.ceil((card.text || "").length / 3.5);
      const saved = best.spanTokens - cardTokens;
      // 切点之后要重算的是「这张新卡 + 段尾剩下的内容」，被切掉的段不再进请求。
      const missTokens = best.rewriteTokens + cardTokens;
      // 中刀会让「切点之后」的缓存重算一次；先算清楚这笔账，不划算就不切。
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
      if (netGainTooSmall(best.spanTokens, card.text, settings.minNetGain)) {
        rejected.push({ ...spanSeq, reason: "netgain", spanTokens: best.spanTokens, cardTokens, saved });
        continue;
      }
      let after = 0;
      for (let index = best.stop + 1; index < priced.length; index += 1) after += priced[index].tokens;
      // 整窗切到尾巴时，切点之后的就全是「原处保留的轮次」；截断子段时还有一段
      // 没切的内容留在后面，那部分必须计入 tailBeyondKept，不能假装它已被保留。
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

    // 1.0.6 selected the newest legal end, then grew the cut left until the
    // 32K rail, a user/checkpoint, an unbalanced tool pair, or an incomplete
    // card stopped it. Returning the first >= CHUNK_MIN phase leaves a tiny
    // 1.9K tail in a long drain and defeats the low-water goal. Restore that
    // core selection rule while keeping the newer source and checkpoint guards.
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
    // 早退：span 本身都不够门槛，净收益必然不够，省掉建卡的开销。
    if (!picked.pointerOnly && tokens < settings.minNetGain) return null;
    const pieces = spanPieces(start, candidateEnd);
    if (picked.pointerOnly && pieces.some((piece) => piece.role === "tool" && isToolFailure(piece.text, piece.isError))) return null;
    let card = picked.pointerOnly
      ? { ok: true, text: pointerOnlyText(pieces), hardLines: [], missing: [], needsBackup: false, rawPaths: [] }
      : buildCard(pieces.map((piece) => piece.text).join("\n"), liveText(start, candidateEnd), pieces, extras);
    if (card.ok !== true) return null;
    // [x.1] 净收益门槛：切掉的 token 必须明显大于这一刀产生的卡片。
    // 指针卡不备份原文，成本近乎为零，所以只对真卡片设门槛。
    if (!picked.pointerOnly && netGainTooSmall(tokens, card.text, settings.minNetGain)) {
      return null;
    }
    // 动态限速（默认关）：这一刀省下的净收益，要能在 paybackTurns 轮内赚回
    // 「切点之后全部重算」的一次性成本，否则宁可不切。小刀常切在中间段，重算面
    // 可能远大于省下的量——只盯 saved 会得出错误的结论。
    if (!picked.pointerOnly) {
      const prefixTokens = priced.slice(0, start).reduce((sum, item) => sum + (item.tokens || 0), 0);
      const verdict = cutPolicy({
        totalTokens: Number(context.totalTokens) || 0,
        spanTokens: tokens,
        cardTokens: Math.ceil((card.text || "").length / 3.5),
        prefixTokens,
        settings,
      });
      if (!verdict.allow) return null;
    }
    if (!cutOk(toolPairingBalancedAfter, session, nodes[candidateEnd])) return null;
    let after = 0;
    for (let index = candidateEnd + 1; index < priced.length; index += 1) after += priced[index].tokens;
    // `keptTokens` must describe retained rounds to the right of the actual
    // cut. A long-read cut can be newer than the ordinary rounds selected above;
    // counting those older rounds made `tailBeyondKept` negative and disabled
    // the tail guard.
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
    // 段内已经出现修剪标记才落 span 副本；否则按 seq 从日志回读。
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

export const BIG_GATE = DEFAULTS.bigGate;
export { isCheckpoint, planMessages, spineCheckpointSource };

// 只换「切哪一段、怎么换成卡片」。官方大门仍由宿主算。
// Changes which span is cut and how it becomes a card. The host still owns the stock gate.
export default class SpineCompactionEngine extends BasicCompactionEngine {
  // Per-session state. One engine instance can serve several agents, so nothing
  // here may live on `this` directly or one agent's card/prefix leaks into another.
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
          // 总开关关着（全部会话 / 本条会话）就什么都不记、不切，连抓取都停。
          if (this.standDown?.() || !compactionEnabled(sessionKey({ session }))) return;
          this.noteEvent(session, event);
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
        if (state.turnEndScheduled) return;
        const events = agent.session.snapshotEvents();
        if (state.turnEndSeq <= state.lastMaintenanceTurnEndSeq && latestTurnCompleted(events)) {
          const completed = latestCompletedTurnEnd(events);
          if (completed && Number.isInteger(completed.seq)) {
            state.turnEndSeq = completed.seq;
            state.turnEndEvent = completed;
          }
        }
        this.startTurnMaintenance(agent, events);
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

  /** 这一回合真正生效的设置：显式 config > 自定义档（会话/工作区/全部）> 文件 > 环境 > 默认。 */
  /**
   * 系统提示词（含技能目录、工具说明、模式说明）是每一轮的固定开销：本机实测约 26k token，
   * 不同会话/不同技能集还会变。把它算进 minTokens / bigGate / officialAbove / 动态刀长，
   * 等于让「该不该切」永远从错的地方起算——会话刚开始就已经「很大」，大刀也来得很晚。
   * 这里按会话现读最后一条 system/message 的估算值，调用方用「总量 − 这条」当对话量。
   */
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
      // A later idle/turn-end can arrive while capture catch-up or a cut is
      // still running. Preserve it unconditionally; comparing only seqs drops
      // same-turn lifecycle notifications in headless runs.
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
      // `turn/end` is the host's persisted turn boundary.  Some CLI agents
      // expose `whenIdle()` but never resolve it after disposal, and DSH does
      // not emit a matching `agent/status=idle`.  Waiting here would hold the
      // de-duplication flag forever and suppress every later turn-end pass.
      // The pre-step barrier still waits for an active maintenance job before
      // the next provider request, so no idle wait is needed on this path.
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
        // Keep a stopping owner's lifecycle barrier until its finally block;
        // otherwise a failed catch-up can overlap the next maintenance job.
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
      // Keep the lifecycle visibly warming until the scheduled retry has
      // completed. Real idle hooks use this state as their await barrier.
      state.pendingMaintenance = true;
      state.warming = true;
      if (state.maintenanceOwner) {
        // A turn-stopping owner is already going to finish this catch-up and
        // run maintenance. Queue the boundary behind that owner instead of
        // replacing its abort controller with a concurrent retry job.
        state.turnEndPending = true;
      } else {
        this.scheduleMaintenanceRetry(task.agent);
      }
    } else if (this.standDown?.() || !latestTurnCompleted(task.agent.session.snapshotEvents?.() || [])) {
      // A catch-up can finish after the next turn has already started. Do not
      // leave the session permanently warming; the next persisted turn/end
      // must be allowed to schedule a fresh maintenance pass.
      if (state.maintenanceOwner) {
        state.turnEndPending = true;
      } else {
        state.pendingMaintenance = false;
        state.warming = false;
      }
    } else if (!state.maintenanceOwner) {
      // A reused catch-up can finish without a retry request after a newer
      // maintenance caller has already dropped its barrier. Do not retain a
      // stale warming flag in that case; an active turn-stopping owner clears
      // its own state in its finally block.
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
      // A completed idle catch-up or a failed-cut retry already established
      // the capture surface. Re-run maintenance without rescanning events.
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
    // Never enter the host's maintenance gate while another session's
    // catch-up is still running. The host may serialize runMaintenance across
    // agents; defer this pass and retry after the catch-up settles instead of
    // making finishTurn wait or holding the global gate.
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
        // DSH disposes a completed CLI agent by aborting maintenance with the
        // lifecycle marker `{ kind: "disposed" }`. A local cut has already
        // started at that point, so let it finish under the bounded timeout;
        // user/host cancellation reasons still abort the operation.
        const op = maintenanceOperationSignal(agentSignal, signal);
        const markCompleted = () => {
          if (!op.aborted && !signal.aborted) maintenanceCompleted = true;
        };
        let measurement = this.ctx.tokenMeter.measure(agent.session);
        // 判定用的是「对话量」：总量减掉每轮都重发的系统提示词（技能目录/工具说明），
        // 这条基线按会话现读，换技能集或换模式会自然跟着变。
        const overhead = this.systemOverheadTokens(agent.session);
        const conversationOf = (measured) => Math.max(0, (Number(measured?.totalTokens) || 0) - overhead);
        const settleTurnBaseline = () => {
          state.turnBase = conversationOf(measurement);
          state.maxTurnGrowth = 0;
        };
        const conversation = conversationOf(measurement);
        if (conversation < settings.minTokens || conversation >= settings.bigGate) {
          // 死区（>= bigGate）：小切停，但大刀还能出手——否则上下文会一直挂在这里不动。
          const gateOfficial = Number(settings.officialAbove) || 0;
          const gateCooldown = Number(settings.officialCooldownMs) || 0;
          const gateLast = Number(state.lastOfficialAt) || 0;
          if (conversation >= settings.bigGate && gateOfficial > 0 && Date.now() - gateLast >= gateCooldown) {
            state.lastOfficialAt = Date.now();
            state.handoverPending = "above-big-gate";
            this.recordDecision(state, { phase: "official-handover", result: "deferred",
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
        // Restored cards establish a baseline; a live card still skips once,
        // even when maintenance or engine construction is delayed.
        if (!op.aborted && skipLiveOfficialCompaction(agent.session)) {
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
        // The pi-ai catalog is loaded asynchronously so ESM-only providers are
        // discoverable. Do not classify the first request as local merely
        // because catalogProviders() was called before the import settled.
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
        // 预测下一轮会过 32000 时收尾；没有增长基线时仍由已有 48000 紧急线接管。
        // Drain a projected request over 32000. Without a growth baseline, the existing 48000 urgent line still takes over.
        const last = conversationOf(measurement);
        const base = state.turnBase ?? last;
        const growth = Math.max(0, last - base);
        state.maxTurnGrowth = Math.max(state.maxTurnGrowth || 0, growth);
        // 收尾停止线不得低于小刀一刀上限（chunkMax）：比一刀还低，等于把同一刀拆成两刀。
        // 面板下限同此规则；这里再兜一次，配置被手改 / 环境变量写歪也不会低于一刀。
        const stopLine = stopLineFor(settings);
        const projected = state.maxTurnGrowth > 0 && last + state.maxTurnGrowth > stopLine;
        const drain = cloud && (projected || last >= URGENT_TOKENS);
        const drainNotes = [];
        let maintenanceFailed = false;
        // 中刀冷却：一次中刀之后 5 分钟内不再合并，避免连续触发缓存重算。
        const mergeWindowOpen = () => {
          const cd = Number(settings.mergeCooldownMs) || 0;
          return Date.now() - (Number(state.lastMergeAt) || 0) >= cd;
        };
        // 小刀 + 大刀：drain 时最多 8 刀；平时按 burstCuts 连切（默认 3）。
        const burst = drain ? 8 : Math.max(1, Number(settings.burstCuts) || 1);
        resetPolicyVerdict();
        for (let pass = 0; pass < burst; pass += 1) {
          const measured = measurement;
          const measuredTotal = conversationOf(measured);
          if (drain && measuredTotal <= stopLine) break;
          // 上下文够大时，后续刀允许跨过早先 user 消息（大刀），单刀上限仍是 chunkMax。
          const deepEligible = !drain && Number(settings.deepCutAbove) > 0 && measuredTotal >= Number(settings.deepCutAbove);
          const passEngine = pass === 0 ? resolved.engine : deepEligible ? "cloud" : resolved.engine;
          const chunk = selectNewestChunk(agent.session, measured, state.key, {
            settings,
            engine: passEngine,
            merge: pass > 0 && deepEligible && mergeWindowOpen(),
            jobs,
            calls,
            rawLookup: (id) => this.rawSeen.get(`${state.key}\0${id}`),
            totalTokens: measuredTotal,
            drain,
          });
          if (chunk === null) {
            // 记清楚是「没有合法段」还是「被动态回本门槛挡下」，否则日志里全是同一个原因。
            const policy = lastPolicyVerdict();
            const policyNote = policy && !policy.allow
              ? { policy: policy.reason, payback: policy.payback, netGain: policy.netGain,
                rewriteTokens: policy.rewriteTokens, spanTokens: policy.spanTokens, cardTokens: policy.cardTokens }
              : {};
            // 小刀没段，但中刀（卡片合并）还没试过。
            if (!drain && pass === 0 && deepEligible && burst > 1 && mergeWindowOpen()) continue;
            // 中刀试过了却没出手：把「哪一步挡住的」写进日志，否则只看到 no-legal-span。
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
                reason: "no-legal-span",
                totalTokens: measured.totalTokens,
                conversationTokens: measuredTotal,
                systemOverhead: overhead,
                drain: true,
                stopLine,
                ...policyNote,
              });
              this.ctx.logger?.warn?.(`spine drain stopped at ${measuredTotal} conversation tokens; no legal span`);
            } else {
              // 大刀：没有可切小段、又高过大压线时，主动请官方摘要压一次。
              const officialAbove = Number(settings.officialAbove) || 0;
              const cooldown = Number(settings.officialCooldownMs) || 0;
              const lastOfficial = Number(state.lastOfficialAt) || 0;
              const due = officialAbove > 0 && measuredTotal >= officialAbove && Date.now() - lastOfficial >= cooldown;
              if (due) {
                state.lastOfficialAt = Date.now();
                state.handoverPending = "no-legal-span-above-line";
                this.recordDecision(state, { phase: "official-handover", result: "deferred",
                  totalTokens: measured.totalTokens, conversationTokens: measuredTotal, systemOverhead: overhead, reason: "no-legal-span-above-line" });
              } else {
                this.recordDecision(state, { phase: "cut-skip", reason: "no-legal-span", totalTokens: measured.totalTokens, conversationTokens: measuredTotal, systemOverhead: overhead, drain: false, ...policyNote });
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
                degraded: chunk.card?.degraded === true,
                degradedFacts: chunk.card?.degradedFacts || 0,
              });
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
      if ((!chunk.merge && start <= floor) || (!chunk.merge && !pointerSpanAllowed(items, start, end, this.engineFor(agent).engine))) {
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
            // ACL success cannot establish a new content identity. Keep the
            // first verified hash even if an external writer replaces both files.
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
        if (!id || !verifiedRaw(raw).ok) {
          const missing = new Error(`spine: raw backup missing before cut: ${id || "unknown"}`);
          missing.retryable = raw == null || raw.retryable === true;
          throw missing;
        }
      }
      // seq/time/turn 一起带上：官方摘要不看它们，但本地脚本归纳要用 seq 写「回读位置」、
      // 用 time 写卡片的「截于」时间戳。少了这两个，脚本卡片就成了没有出处的摘录。
      messages.push({
        role: eventRole(session, seq),
        content: eventContent(session, seq),
        toolCallId: event?.data?.message?.toolCallId || "",
        seq,
        time: Number(event?.time) || 0,
        ...(Number.isInteger(event?.data?.turn) ? { turn: event.data.turn } : {}),
        ...(event?.data?.message?.isError || event?.data?.isError ? { isError: true } : {}),
      });
    }
    const summarized = await this.summarize({ messages, liveCompact: { card: chunk.card } }, agent, signal);
    if (typeof this.stateFor === "function") {
      const state = this.stateFor(agent);
      state.lastCardPath = chunk.card?.shadowFile || "";
      state.cardRawPaths = [...new Set([...(state.cardRawPaths || []), ...(chunk.card?.rawPaths || [])])];
      state.cardRawPathsStructured = true;
    }
    signal?.throwIfAborted();
    if (this.standDown?.()) return false;
    assertCurrentSpan(shadowedSeqs);
    const compactionId = CompactionId(randomUUID());
    const checkpointMessage = createUserMessage({
      content: [
        { type: "text", text: `${CHECKPOINT_PREAMBLE}\n\n` },
        ...summarized.summary,
      ],
      source: spineCheckpointSource(compactionId, chunk.card?.rawPaths || [], chunk.merge ? "merge" : "small"),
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
    const lifecycle = { compactionId, turn: null };
    let started = false;
    let replaced = false;
    let ended = false;
    try {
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
      });
      session.append("user/message", checkpointMessage, {
        surfaceOp: { op: "replace", startSeq: chunk.start, endSeq: chunk.end },
        sourceEventSeqs: [startEvent.seq, summaryEvent.seq, ...shadowedSeqs],
      });
      replaced = true;
      session.append("compaction/end", lifecycle);
      ended = true;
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

  rememberPrefix(agent) {
    const state = this.stateFor(agent);
    try {
      const messages = agent.session.deriveMessages();
      state.lastPrefix = (messages || []).map(messageText).join("\n");
      state.lastPrefixTokens = this.ctx.tokenMeter.measure(agent.session).totalTokens;
    } catch {}
  }

  async compactIfNeeded(agent, trigger, signal) {
    // 入口留痕：区分「根本没被调用」和「调用了但静默返回」。
    // 宿主没有可见 stdout，这条是唯一能拿到的运行时证据；按会话 60 秒一条，避免刷爆文件。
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
      // 大刀：上一轮截尾时排的队，在下一轮 pre-step 里执行——自动压缩事件必须落在 turn 内，
      // 在 finishTurn 里调 compactRegion 会报 "no open turn"。
      if (state.handoverPending) {
        const why = state.handoverPending;
        state.handoverPending = null;
        const before = this.ctx.tokenMeter.measure(agent.session).totalTokens;
        // 官方摘要是一次独立的模型调用，不该被「这一步结束」的信号掐掉（实测被 abort 过）。
        const handoverAbort = new AbortController();
        const handoverTimer = setTimeout(() => handoverAbort.abort(), 180000);
        try {
          const result = await super.compactIfNeeded(agent, "context-overflow", handoverAbort.signal);
          const after = this.ctx.tokenMeter.measure(agent.session).totalTokens;
          this.recordDecision(state, { phase: "official-handover", result: result ? "ran" : "null", before, after, reason: why });
          if (result) return result;
        } catch (error) {
          this.recordDecision(state, { phase: "official-handover", result: "failed", reason: String(error?.message || error), reason_at: why });
          // 失败就地重排：一分钟后下一轮再试，而不是等满 20 分钟冷却。
          state.handoverPending = why;
          const cd = Number(this.settingsFor(agent).officialCooldownMs) || 0;
          state.lastOfficialAt = Date.now() - Math.max(0, cd - 60000);
        } finally {
          clearTimeout(handoverTimer);
        }
      }
      return await super.compactIfNeeded(agent, trigger, owned.signal);
    } finally {
      owned.dispose?.();
    }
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

  // Preserve explicit URL precedence. Only the exact account provider gets
  // its root settings / launch environment sources and a no-address fallback.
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
    // rc.12：root 在 symbol 上；字符串 ctx.root / ctx.parent 会抛错（Proxy 的 get trap）。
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
      // Match launchEnvironmentOf: process env applies only without a snapshot.
      return environment ? environment.get("DEEPSEEK_BASE_URL")?.value ?? "" : process.env.DEEPSEEK_BASE_URL ?? "";
    } catch {
      // Unreadable is not evidence of absence. Keep the decision conservative.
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
      if (String(text).includes(PRUNE_MARKER)) return cached;
      const refused = { ok: false, reason: "duplicate-tool-call-id", toolCallId: id, retryable: false };
      this.rawSeen.set(key, refused);
      return refused;
    }
    if (!cached.ok || !Number.isInteger(cached.bytes) || typeof cached.sha256 !== "string") return cached;
    const text = messageText(event.data?.message);
    if (String(text).includes(PRUNE_MARKER)) return cached;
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
            // The host already discarded the original body. It cannot be
            // reconstructed, but it must not pin the cursor forever; the
            // visible marker remains protected by the raw lookup path.
            progressed = true;
          } else if (record?.retryable && retry === null) {
            retry = seq;
            retryIndex = index;
          } else if (record?.ok === false && !record.retryable && blocked === null) {
            // Never advance a cursor beyond a permanent integrity failure.
            // The failed event must remain visible for a later repair/retry.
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
            // Advance beyond an already-pruned result so later events can be
            // captured on the same catch-up pass.
          } else if (record?.retryable && retry === null) retry = seq;
          else if (record?.ok === false && !record.retryable && blocked === null) blocked = seq;
        }
      }
      next = seq + 1;
      if (blocked !== null) break;
    }
    // Scanning later events is useful, but is not proof of a successful backup.
    // Their completed records stay cached while the first busy result is retried.
    next = retry ?? blocked ?? next;
    this.captureCursor.set(key, next);
    this.writeCaptureCursor(key, next);
    this.recoverVisibleRaw(session);
    return seen;
  }

  captureCursorFile(key) {
    // Include the full key hash: sanitized directory names can alias each other.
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
      // Cursor metadata is outside the payload cap and needs no rotation lock.
      // Secure the parent first so Windows temps inherit its private ACL.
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
        // Recheck both files immediately before prune, retaining the first
        // trusted hash rather than blessing a replacement raw/meta pair.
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
    // Node's test runner can monkey-patch fs bindings in the parent isolate;
    // a worker cannot observe those injected failures. Keep test/fault-injection
    // paths synchronous while production uses the complete off-thread txn.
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
    // 关掉之后不再用我们的刀；宿主真要压的时候交给官方摘要兜底。
    if (!compactionEnabled(sessionKey(agent))) return this.summarizeOfficial(input, agent, signal);
    const decision = takeLocalCut(input?.liveCompact);
    const state = this.stateFor(agent);
    state.approvedCard = null;
    if (decision.kind === "refuse") throw new Error(decision.reason);
    if (decision.kind === "local") {
      const card = input?.liveCompact?.card;
      if (card?.needsBackup && !card.shadowFile) throw new Error("spine: omit refused; backup path missing");
      const restored = this.restoreRawMessages(input.messages, state.key);
      // 没有 shadowFile 就是「这张卡靠日志回读」：绝不能把 undefined 交给 saveShadowAsync，
      // 它会自动造一个 shadow-*.txt，结果只是换了个文件名的假零副本。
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
    }, agent, signal);
  }

  /**
   * 大刀的归纳器：0 = 当前模型摘要（super，用会话当前模型），1 = 本地脚本卡片。
   *
   * 为什么要有脚本这条路：大刀一次吃掉的是几十 k 到几十万 token 的整段，官方摘要
   * 一次就要把这整段再跑一遍模型——最贵的一刀恰好发生在最该省钱的时候。脚本模式
   * 用 plan.js 的 buildCard 从同一份 input.messages 机械摘录，零模型调用。
   *
   * 但它不是「官方摘要的降级版」：摘录会丢语义，所以由用户显式选。选成脚本就
   * 只走脚本——坏卡或空文本直接报错，绝不悄悄回退到模型（那会一边说零成本、
   * 一边偷偷扣钱）。
   */
  async summarizeOfficial(input, agent, signal) {
    // 总开关关掉时，官方压缩必须完全回到宿主行为；不能让 officialScript=1 又把脚本带回来。
    const script = compactionEnabled(sessionKey(agent)) && Number(this.settingsFor(agent).officialScript) > 0;
    this.recordDecision(this.stateFor(agent), {
      phase: "official-summary",
      result: "started",
      summarizer: script ? "script" : "model",
    });
    if (script) return this.summarizeOfficialScript(input, agent, signal);
    const result = await super.summarize(input, agent, signal);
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
    this.recordDecision(this.stateFor(agent), { phase: "official-summary", result: "usable" });
    return result;
  }

  /**
   * 本地脚本归纳：零模型调用，把同一份 input.messages 交给 plan.js 的 buildCard。
   *
   * 分发点（summarizeOfficial）已经选了脚本，这里就不再问第二次：坏卡、空文本
   * 一律抛错，**不回退模型**。回退会让「1 = 零模型调用」变成一句谎话，而且恰好在
   * 用户以为省钱的时候花钱。
   *
   * 返回结构和官方摘要对齐（summary / provider / model / rawOutput），调用方
   * （commitSelectedSpan → createUserMessage）不用区分这两条路。
   */
  async summarizeOfficialScript(input, agent, signal) {
    signal?.throwIfAborted();
    const state = this.stateFor(agent);
    const messages = Array.isArray(input?.messages) ? input.messages : [];
    if (!messages.length) {
      this.recordDecision(state, { phase: "official-summary", result: "empty", summarizer: "script" });
      throw new Error("spine: local script summarizer got no messages; leaving the span untouched");
    }
    // 和官方路径吃同一份 messages：spans 里的 seq/time 用来给卡片打时间戳与回读位置。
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
    // 全空输入不给卡片机会：空段上「卡片比原文短」没有意义，直接按空文本拒绝。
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
      // 把「差在哪」记下来：缺失条数与段长是调 buildCard / Kept 预算的唯一依据，
      // 只在日志里留一句 card-incomplete，收到反馈也不知道该放宽多少。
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
    // 卡片不能比被切的原文还长：调用方（commitSelectedSpan）也会再拦一次，
    // 但在这里拦能给出更准确的原因，而不是让它后面报「summary is not smaller」。
    if (text.length >= joined.length) {
      this.recordDecision(state, { phase: "official-summary", result: "not-smaller", summarizer: "script" });
      throw new Error(`spine: local script summary is not smaller than the shadowed content (${text.length} >= ${joined.length})`);
    }
    // 成功也要留指标：卡片占原文多少、硬事实几条、有没有降级补事实。
    // 这几项是「本地脚本够不够强」的唯一量化证据，反馈日志里必须带上。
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

/**
 * 脚本模式下的 Kept 预算：跟着段长放宽，上限 32000（同 buildCard 的内部上限）。
 * 大刀一口吃掉的整段往往几十 k，用默认 8000 会有一半硬事实装不下、卡直接 ok=false。
 */
function scriptKeepBudget(spanText) {
  const chars = String(spanText || "").length;
  if (!chars) return undefined;
  // 段越长硬事实越多：比例 0.4、上限 40000 字符（约 25k token，仍远小于被切的整段），
  // 让长任务的脚本卡也能逐字保住更多约束与路径。
  return Math.min(40000, Math.max(8000, Math.round(chars * 0.4)));
}
