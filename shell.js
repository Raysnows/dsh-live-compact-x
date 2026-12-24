import { loadBase, loadCompaction, loadSchema, STOCK_ENGINE } from "./src/engine/adapter.js";
import { configSchema, engineConfig } from "./src/config/settings.js";
import { installPresetGate } from "./src/engine/gate.js";
import { installPresetTakeover } from "./src/engine/preset-registry.js";
import { installSettingsBridge } from "./src/config/bridge.js";
import { installPruneHook } from "./src/recall/prune-hook.js";
import { registerRecallTools } from "./src/recall/tool.js";
import { spineProjectionDefinition } from "./src/engine/projection.js";
import { readGlobalStats } from "./src/engine/stats.js";
import { DEFAULTS, readSettings } from "./src/config/settings.js";
import { presetLayerFor } from "./src/config/presets.js";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { docsFor } from "./src/config/docs.js";
import { shadowDirectory } from "./src/engine/shadow.js";
import { sessionDir } from "./src/engine/shadow.js";
import { defaultV2, v2Enabled } from "./src/recall/store-switch.js";

let Engine = null;
let Stock = null;
let CompactionEngine = null;
let ManualCompactionError = null;
let loadError = null;
let Schema = null;

if (process.env.SPINE_ENGINE_FAIL === "import") {
  loadError = new Error("spine: engine import refused");
} else {
  try {
    const engine = await import("./src/engine/index.js");
    Engine = engine.default;
  } catch (error) {
    loadError = error instanceof Error ? error : new Error(String(error));
  }
}

try {
  const compaction = await loadCompaction();
  CompactionEngine = compaction.CompactionEngine;
  ManualCompactionError = compaction.ManualCompactionError;
} catch (error) {
  loadError ??= error instanceof Error ? error : new Error(String(error));
}

try {
  const stock = await loadBase();
  Stock = stock.BasicCompactionEngine;
} catch (error) {
  if (!loadError) loadError = error instanceof Error ? error : new Error(String(error));
}

try {
  const schema = await loadSchema();
  Schema = configSchema(schema.default, Stock?.Config);
} catch {
  Schema = null;
}

function reasonText(error) {
  return error instanceof Error ? error.message : String(error);
}

export function preflightConfig(config = {}) {
  return engineConfig(config);
}

function compactionRecord(ctx) {
  const key = ctx?.[Symbol.for("cordis.isolate")]?.compaction;
  return key === undefined ? undefined : ctx?.reflect?.store?.[key];
}

function releaseCompaction(ctx, previous) {
  const store = ctx?.reflect?.store;
  const key = ctx?.[Symbol.for("cordis.isolate")]?.compaction;
  const current = compactionRecord(ctx);
  const currentFiber = current?.fiber ?? current?.ctx?.fiber;
  const contextFiber = ctx?.fiber;
  if (!current || current === previous || currentFiber !== contextFiber) return false;
  delete store[key];
  if (contextFiber?.store?.compaction === current) delete contextFiber.store.compaction;
  return true;
}

function detachRootStockCompaction(ctx) {
  const store = ctx?.reflect?.store;
  const current = compactionRecord(ctx);
  const key = ctx?.[Symbol.for("cordis.isolate")]?.compaction;
  const fiber = current?.fiber ?? current?.ctx?.fiber;
  const moduleName = fiber?.entry?.options?.name;
  if (!current || moduleName !== STOCK_ENGINE || fiber === ctx?.fiber) return false;
  if (compactionRecord(ctx) !== current) return false;
  const fiberStore = fiber?.store;
  if (fiberStore?.compaction === current) delete fiberStore.compaction;
  delete store[key];
  return { store, key, current, fiber, fiberStore };
}

function commitRootStockCompaction(replacement) {
  if (!replacement || replacement.committed) return false;
  replacement.committed = true;
  try {
    const pending = replacement.fiber?.dispose?.();
    pending?.catch?.(() => {});
  } catch {}
  return true;
}

function rollbackRootStockCompaction(replacement) {
  if (!replacement || replacement.committed) return false;
  const current = replacement.store?.[replacement.key];
  if (current !== undefined && current !== replacement.current) return false;
  replacement.store[replacement.key] = replacement.current;
  if (replacement.fiberStore && replacement.fiberStore.compaction === undefined) {
    replacement.fiberStore.compaction = replacement.current;
  }
  return true;
}

export function releaseRootStockCompaction(ctx, { deferDispose = false } = {}) {
  const replacement = detachRootStockCompaction(ctx);
  if (!replacement) return false;
  if (deferDispose) {
    replacement.committed = false;
    replacement.commit = () => commitRootStockCompaction(replacement);
    replacement.rollback = () => rollbackRootStockCompaction(replacement);
    return replacement;
  }
  commitRootStockCompaction(replacement);
  return true;
}

const REPO_URL = "https://github.com/Raysnows/dsh-live-compact-x";
const ISSUES_URL = REPO_URL + "/issues";

let latestConfig = null;

function pluginDir() {
  try { return dirname(fileURLToPath(import.meta.url)); } catch { return ""; }
}

function ownVersion(dir) {
  if (!dir) return "";
  try { return String(JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version || ""); } catch { return ""; }
}

let zod = null;
try { zod = (await import("zod")).z; } catch {}

function installCutsProjection(ctx) {
  try {
    const projections = ctx?.get?.("sessionProjections");
    if (!projections?.register) return;
    const here = pluginDir();
    const definition = spineProjectionDefinition({
      zod,
      shadowDir: (sid) => {
        try { return sessionDir(shadowDirectory(), sid || "__default__"); } catch { return ""; }
      },
      settingsReader: (sid) => readSettings(latestConfig || {}, process.env, presetLayerFor(sid || "")),
      globalStatsReader: () => readGlobalStats({ dir: shadowDirectory() }),
      defaults: DEFAULTS,
      docs: docsFor(here, { repo: REPO_URL, issues: ISSUES_URL, version: ownVersion(here) }),
    });
    let handle = null;
    let disposed = false;
    Promise.resolve(projections.register(definition))
      .then((registered) => {
        handle = registered;
        if (disposed) { try { registered?.dispose?.(); } catch {} }
      })
      .catch((error) => ctx?.logger?.debug?.(`spine: cuts projection skipped: ${reasonText(error)}`));
    ctx?.effect?.(() => () => {
      disposed = true;
      try { handle?.dispose?.(); } catch {}
    }, "spine: cuts projection");
  } catch (error) {
    ctx?.logger?.debug?.(`spine: cuts projection unavailable: ${reasonText(error)}`);
  }
}

function installPanelBridge(ctx) {
  try {
    const here = pluginDir();
    installSettingsBridge(ctx, {
      getConfig: () => latestConfig || {},
      docs: docsFor(here, { repo: REPO_URL, issues: ISSUES_URL, version: ownVersion(here) }),
    });
  } catch (error) {
    ctx?.logger?.debug?.("spine: settings bridge skipped: " + String(error?.message ?? error));
  }
}

function visibleTakeover(ctx, reason) {
  const line = `spine: ${MARK}。${reason}`;
  console.error(line);
  ctx?.logger?.warn?.(line);
  try {
    const log = join(process.env.DSH_HOME || join(process.env.USERPROFILE || ".", ".dsh"), "logs", "live-compact-fallback.log");
    mkdirSync(dirname(log), { recursive: true });
    appendFileSync(log, new Date().toISOString() + " " + line + "\n");
  } catch {}
}

const MARK = "本会话未接管";

const UnavailableCompaction = CompactionEngine
  ? class extends CompactionEngine {
    constructor(ctx, reason) {
      super(ctx);
      this.reason = reason;
      ctx.logger?.warn?.(`spine: ${MARK}。压缩没有装上，这一刀没有执行。${reason}`);
    }

    compactIfNeeded() {
      return Promise.reject(new Error(`spine: ${MARK}。压缩没有装上，这一刀没有执行。${this.reason}`));
    }

    compactNow() {
      const message = `spine: ${MARK}。压缩没有装上，这一刀没有执行。${this.reason}`;
      if (ManualCompactionError) return Promise.reject(new ManualCompactionError("summary", message));
      return Promise.reject(new Error(message));
    }
  }
  : null;

export default class LiveCompactEntry {
  static inject = ["llm", "tokenMeter", "sessions", "sessionProjections"];
  static Config = Schema || Stock?.Config || Engine?.Config;

  constructor(ctx, config) {
    try { latestConfig = config || {}; } catch {}
    installCutsProjection(ctx);
    installPanelBridge(ctx);
    try { registerRecallTools(ctx, ctx.get?.("tools")); } catch (error) { ctx?.logger?.debug?.("spine: recall tools skipped: " + String(error?.message ?? error)); }
    installPresetGate(ctx, config);
    try { installPresetTakeover(ctx, config); } catch {}
    if (v2Enabled()) {
      try {
        const backend = defaultV2();
        const attachPruneHook = (targetCtx) => {
          const pruner = targetCtx?.get?.("toolResultPruner");
          if (!pruner) return;
          targetCtx.effect?.(() => installPruneHook(pruner, backend.fallback), "spine v2: prune hook");
        };
        // toolResultPruner 与压缩引擎同组但通常后构造；不能只在构造函数里 ctx.get 一次。
        if (typeof ctx.inject === "function") {
          try { ctx.inject(["toolResultPruner"], attachPruneHook); } catch { attachPruneHook(ctx); }
        } else {
          attachPruneHook(ctx);
        }
      } catch {}
    }
    const previousCompaction = compactionRecord(ctx);
    let cause = loadError;
    let resolvedConfig;
    let skipStock = process.env.SPINE_ENGINE_FAIL === "construct";
    if (skipStock) cause = new Error("spine: constructor refused");
    if (!loadError && !skipStock) {
      try {
        resolvedConfig = preflightConfig(config);
      } catch (error) {
        cause = error instanceof Error ? error : new Error(String(error));
        skipStock = true;
      }
    }
    if (!loadError && !skipStock && Engine) {
      let rootStockReplacement = false;
      try {
        rootStockReplacement = releaseRootStockCompaction(ctx, { deferDispose: true });
        const engine = new Engine(ctx, config, resolvedConfig);
        rootStockReplacement?.commit?.();
        return engine;
      } catch (error) {
        cause = error instanceof Error ? error : new Error(String(error));
        releaseCompaction(ctx, previousCompaction);
        rootStockReplacement?.rollback?.();
        // DSH 0.4 兼容：spine 引擎构造失败时不要连同原版压缩一起放弃，退回 Stock 至少让 /compact 可用
        visibleTakeover(ctx, "spine 引擎构造失败，退回原版压缩：" + reasonText(cause));
      }
    }
    cause ??= new Error("spine: engine missing");
    if (!skipStock && process.env.SPINE_STOCK_FAIL !== "1" && Stock) {
      try {
        visibleTakeover(ctx, `这一轮用原版压缩。${reasonText(cause)}`);
        return new Stock(ctx, engineConfig(config));
      } catch (error) {
        cause = error instanceof Error ? error : new Error(String(error));
        releaseCompaction(ctx, previousCompaction);
      }
    }
    visibleTakeover(ctx, reasonText(cause));
    if (!UnavailableCompaction) throw new Error(`spine: ${MARK}。压缩接口没有装上。${reasonText(cause)}`);
    return new UnavailableCompaction(ctx, reasonText(cause));
  }
}
