import { existsSync, readFileSync, statSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { STOCK_ENGINE } from "./adapter.js";
import { traceGate, withEngineConfig } from "./gate.js";

export const OURS = "dsh-live-compact-x";

const isPlainObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

function readValue(value) {
  if (value && typeof value === "object" && typeof value.get === "function") {
    try { return value.get(); } catch { return undefined; }
  }
  return value;
}

export function selectorAllows(config, id) {
  const value = readValue(config && config.takeoverPresets);
  if (value === undefined || value === null) return true;
  if (typeof value === "boolean") return value;
  if (Array.isArray(value)) return value.includes(id);
  return Boolean(value);
}

export function presetSwitchFile() {
  return process.env.SPINE_PRESET_SWITCH_FILE
    || join(process.env.DSH_HOME || join(homedir(), ".dsh"), "spine-preset-switch.json");
}

let switchCache = { file: "", key: "", off: new Set() };

function readSwitchOff() {
  try {
    const file = presetSwitchFile();
    if (!existsSync(file)) return new Set();
    const stat = statSync(file, { bigint: true });
    const key = `${stat.mtimeNs}:${stat.size}`;
    if (switchCache.file === file && switchCache.key === key) return switchCache.off;
    let parsed = null;
    try { parsed = JSON.parse(readFileSync(file, "utf8")); } catch { parsed = null; }
    const list = parsed && Array.isArray(parsed.off) ? parsed.off : [];
    const off = new Set(list.filter((id) => typeof id === "string" && id.trim()).map((id) => id.trim()));
    switchCache = { file, key, off };
    return off;
  } catch {
    return new Set();
  }
}

export function isPresetDisabled(id) {
  return readSwitchOff().has(String(id || "").trim());
}

export async function setPresetDisabled(id, off) {
  const key = String(id || "").trim();
  if (!key) throw new Error("缺少预设 id");
  const next = new Set(readSwitchOff());
  if (off) next.add(key); else next.delete(key);
  const file = presetSwitchFile();
  const body = JSON.stringify({ version: 1, off: [...next].sort() }, null, 2) + "\n";
  const temp = file + ".tmp-" + process.pid + "-" + Date.now();
  await writeFile(temp, body, { mode: 0o600 });
  await rename(temp, file);
  switchCache = { file: "", key: "", off: next };
  return [...next].sort();
}

function entryName(entry) {
  if (typeof entry === "string") return entry.trim();
  if (!isPlainObject(entry)) return "";
  return typeof entry.name === "string" ? entry.name.trim() : "";
}

function childList(entry) {
  if (!isPlainObject(entry)) return null;
  if (Array.isArray(entry.config)) return entry.config;
  if (Array.isArray(entry.plugins)) return entry.plugins;
  return null;
}

function collectEngines(plugins) {
  const found = [];
  const visit = (list, inRealm) => {
    if (!Array.isArray(list)) return;
    for (const entry of list) {
      const name = entryName(entry);
      if (name === STOCK_ENGINE || name === OURS) found.push({ name, isolated: inRealm });
      const kids = childList(entry);
      if (!kids) continue;
      const realm = inRealm || (isPlainObject(entry) && entry.isolate && entry.isolate.compaction === true);
      visit(kids, realm);
    }
  };
  visit(plugins, false);
  return found;
}

export function inspectDefinition(definition) {
  const id = String((definition && definition.id) || "");
  const plugins = Array.isArray(definition && definition.plugins) ? definition.plugins : [];
  const engines = collectEngines(plugins);
  const ours = engines.filter((item) => item.name === OURS).length;
  const stock = engines.filter((item) => item.name === STOCK_ENGINE).length;
  return {
    id,
    name: String((definition && definition.name) || ""),
    engines: engines.map((item) => (item.name === OURS ? "ours" : "stock")),
    isolated: engines.some((item) => item.isolated),
    hasCompaction: engines.length > 0,
    effective: ours > 0 && stock === 0,
  };
}

function swapEntries(entry, from, to, run) {
  if (typeof entry === "string") {
    if (entry.trim() !== from) return entry;
    run.swapped += 1;
    return to === OURS
      ? { name: OURS, config: withEngineConfig({}, run.rootConfig) }
      : { name: STOCK_ENGINE };
  }
  if (!isPlainObject(entry)) return entry;
  if (entryName(entry) === from) {
    run.swapped += 1;
    return to === OURS
      ? { ...entry, name: OURS, config: withEngineConfig(entry, run.rootConfig) }
      : { id: entry.id === undefined ? undefined : entry.id, name: STOCK_ENGINE };
  }
  const next = { ...entry };
  if (Array.isArray(entry.config)) next.config = entry.config.map((item) => swapEntries(item, from, to, run));
  else if (Array.isArray(entry.plugins)) next.plugins = entry.plugins.map((item) => swapEntries(item, from, to, run));
  if (next.id === undefined) delete next.id;
  return next;
}

function swapDefinition(definition, from, to, rootConfig) {
  if (!isPlainObject(definition) || !Array.isArray(definition.plugins)) {
    return { changed: false, definition, swapped: 0 };
  }
  const run = { swapped: 0, rootConfig };
  const plugins = definition.plugins.map((entry) => swapEntries(entry, from, to, run));
  if (!run.swapped) return { changed: false, definition, swapped: 0 };
  return { changed: true, definition: { ...definition, plugins }, swapped: run.swapped };
}

export function rewriteDefinition(definition, rootConfig = {}) {
  return swapDefinition(definition, STOCK_ENGINE, OURS, rootConfig);
}

export function restockDefinition(definition, rootConfig = {}) {
  return swapDefinition(definition, OURS, STOCK_ENGINE, rootConfig);
}

export function applyPresetPolicy(definition, config = {}) {
  const id = String((definition && definition.id) || "");
  if (id && isPresetDisabled(id)) {
    const back = restockDefinition(definition, config);
    return { ...back, off: true };
  }
  if (id && !selectorAllows(config, id)) return { changed: false, definition, swapped: 0, off: false };
  return { ...rewriteDefinition(definition, config), off: false };
}

function definitionsOf(registry) {
  const map = registry && registry.definitions;
  if (!map || typeof map.entries !== "function") return [];
  const out = [];
  for (const [, record] of map.entries()) {
    const definition = record && record.config;
    if (isPlainObject(definition)) out.push({ id: String(definition.id || ""), definition, record });
  }
  return out;
}

let live = null;

function remember(registry, config) {
  if (!live || live.registry !== registry) live = { registry, config: {}, wrapped: false, last: null };
  if (config) live.config = config;
  return live;
}

export function installPresetTakeover(ctx, config = {}) {
  if (!ctx || typeof ctx.inject !== "function") return false;
  try {
    ctx.inject(["agentPresets"], (sctx) => {
      const registry = (() => {
        try { return sctx.agentPresets || sctx.get("agentPresets"); } catch { return null; }
      })();
      if (!registry || typeof registry.register !== "function") return;
      const slot = remember(registry, config);
      if (!slot.wrapped) {
        const original = registry.register.bind(registry);
        registry.register = (definition) => {
          try {
            const id = String((definition && definition.id) || "");
            const next = applyPresetPolicy(definition, slot.config);
            if (!next.changed) return original(definition);
            traceGate({ phase: next.off ? "preset-off" : "preset-register", id, swapped: next.swapped });
            return original(next.definition);
          } catch {
            return original(definition);
          }
        };
        slot.wrapped = true;
        traceGate({ phase: "preset-hook", installed: true });
      }
      Promise.resolve().then(() => repairRegistered(registry, slot.config, "startup"))
        .catch((error) => traceGate({ phase: "preset-repair", error: String((error && error.message) || error) }));
    });
    return true;
  } catch (error) {
    traceGate({ phase: "preset-hook", installed: false, reason: String((error && error.message) || error) });
    return false;
  }
}

async function replaceDefinition(registry, id, definition, record) {
  const current = registry.definitions && registry.definitions.get && registry.definitions.get(id);
  if (current !== record) throw new Error("预设已被重新注册，跳过");
  registry.definitions.delete(id);
  const generation = record.generation;
  if (generation) {
    generation.retired = true;
    try { if (typeof registry.collect === "function") await registry.collect(generation); } catch {}
  }
  try { await record.ready; } catch {}
  await registry.register(definition);
}

export async function repairRegistered(registry, config = {}, origin = "manual") {
  const report = { origin, checked: 0, patched: [], skipped: [], failed: [], unavailable: false };
  const entries = definitionsOf(registry);
  if (!entries.length && !(registry && registry.definitions)) { report.unavailable = true; return report; }
  for (const { id, definition, record } of entries) {
    report.checked += 1;
    const next = applyPresetPolicy(definition, config);
    if (!next.changed) {
      if (!inspectDefinition(definition).effective) report.skipped.push(id);
      continue;
    }
    try {
      await replaceDefinition(registry, id, next.definition, record);
      report.patched.push({ id, name: inspectDefinition(next.definition).name, swapped: next.swapped, off: Boolean(next.off) });
      traceGate({ phase: "preset-repair", id, swapped: next.swapped, off: Boolean(next.off), ok: true });
    } catch (error) {
      const message = String((error && error.message) || error);
      report.failed.push({ id, message });
      traceGate({ phase: "preset-repair", id, ok: false, error: message });
    }
  }
  if (live) live.last = report;
  return report;
}

export function presetTakeoverStatus() {
  const registry = live && live.registry;
  const base = {
    available: Boolean(registry),
    wrapped: Boolean(live && live.wrapped),
    checkedAt: new Date().toISOString(),
    presets: [],
    last: (live && live.last) || null,
  };
  if (!registry) {
    base.reason = "宿主没有预设注册表（0.3.0 才有），或者插件还没加载完";
    return base;
  }
  base.presets = definitionsOf(registry)
    .map(({ id, definition }) => {
      const status = inspectDefinition(definition);
      const order = Number(definition && definition.order);
      return {
        id: status.id || id,
        name: status.name,
        order: Number.isFinite(order) ? order : 9999,
        effective: status.effective,
        hasCompaction: status.hasCompaction,
        engines: status.engines,
        isolated: status.isolated,
        off: isPresetDisabled(status.id || id),
      };
    })
    .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  return base;
}

export async function repairPresetTakeover() {
  if (!live || !live.registry) {
    return { checked: 0, patched: [], skipped: [], failed: [], unavailable: true, origin: "manual" };
  }
  return repairRegistered(live.registry, live.config, "manual");
}

export async function togglePresetTakeover(id, on) {
  const registry = live && live.registry;
  if (!registry) throw new Error("预设注册表还不可用");
  const wanted = String(id || "").trim();
  const record = registry.definitions && registry.definitions.get && registry.definitions.get(wanted);
  if (!record) throw new Error("找不到这个预设：" + wanted);
  const before = isPresetDisabled(wanted);
  await setPresetDisabled(wanted, !on);
  try {
    const next = applyPresetPolicy(record.config, live.config);
    if (next.changed) await replaceDefinition(registry, wanted, next.definition, record);
    traceGate({ phase: "preset-toggle", id: wanted, on: Boolean(on), changed: next.changed });
    return { id: wanted, on: Boolean(on), changed: next.changed };
  } catch (error) {
    try { await setPresetDisabled(wanted, before); } catch {}
    throw error;
  }
}

export function resetPresetTakeover() {
  live = null;
  switchCache = { file: "", key: "", off: new Set() };
}
