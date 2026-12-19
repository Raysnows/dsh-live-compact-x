import { existsSync, readFileSync, statSync } from "node:fs";
import { rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

const MAX_DISABLED = 200;
const MAX_SID = 200;

export function switchFilePath() {
  return process.env.SPINE_SWITCH_FILE
    || join(process.env.DSH_HOME || join(homedir(), ".dsh"), "spine-switch.json");
}

function normalize(raw) {
  const value = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const list = Array.isArray(value.disabled) ? value.disabled : [];
  const disabled = [];
  for (const item of list) {
    const sid = typeof item === "string" ? item.trim() : "";
    if (!sid || sid.length > MAX_SID || disabled.includes(sid)) continue;
    disabled.push(sid);
    if (disabled.length >= MAX_DISABLED) break;
  }
  return { enabled: value.enabled !== false, disabled };
}

let cache = { file: "", key: "", value: { enabled: true, disabled: [] } };

function stampOf(file) {
  const stat = statSync(file, { bigint: true });
  return String(stat.mtimeNs) + ":" + String(stat.size);
}

function readFromDisk(file) {
  if (!existsSync(file)) return { enabled: true, disabled: [] };
  const key = stampOf(file);
  if (cache.file === file && cache.key === key) return cache.value;
  let parsed = null;
  try { parsed = JSON.parse(readFileSync(file, "utf8")); } catch { parsed = null; }
  const value = normalize(parsed);
  cache = { file, key, value };
  return value;
}

export function readSwitchState() {
  try {
    return { ...readFromDisk(switchFilePath()) };
  } catch {
    return { enabled: true, disabled: [] };
  }
}

export function compactionEnabled(sid) {
  const state = readSwitchState();
  if (!state.enabled) return false;
  const key = typeof sid === "string" ? sid.trim() : "";
  return !key || !state.disabled.includes(key);
}

async function writeState(next) {
  const file = switchFilePath();
  const body = JSON.stringify({ enabled: next.enabled, disabled: next.disabled }, null, 2) + "\n";
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tmp, body, { mode: 0o600 });
  await rename(tmp, file);
  try {
    cache = { file, key: stampOf(file), value: next };
  } catch {
    cache = { file: "", key: "", value: next };
  }
  return next;
}

export async function setSwitchState(input = {}) {
  const scope = input.scope === "all" ? "all" : input.scope === "session" ? "session" : "";
  if (!scope) throw new Error("未知范围：只支持 session / all");
  if (typeof input.enabled !== "boolean") throw new Error("enabled 必须是 true / false");
  const current = readSwitchState();
  const next = { enabled: current.enabled, disabled: [...current.disabled] };
  if (scope === "all") {
    next.enabled = input.enabled;
  } else {
    const sid = typeof input.sid === "string" ? input.sid.trim() : "";
    if (!sid) throw new Error("缺少会话 ID");
    if (sid.length > MAX_SID) throw new Error("会话 ID 太长");
    next.disabled = next.disabled.filter((item) => item !== sid);
    if (!input.enabled) next.disabled.push(sid);
  }
  return writeState(next);
}

export function switchSnapshot(sid) {
  const state = readSwitchState();
  const key = typeof sid === "string" ? sid.trim() : "";
  return {
    file: switchFilePath(),
    global: state.enabled,
    session: compactionEnabled(key),
    sessionDisabled: Boolean(key) && state.disabled.includes(key),
    disabledCount: state.disabled.length,
  };
}
