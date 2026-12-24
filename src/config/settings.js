import { existsSync, readFileSync } from "node:fs";
import { rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { normalizeKnifeLines } from "./knife-lines.js";
import { migrateValues } from "./migrate.js";

export const DEFAULTS = Object.freeze({
  minTokens: 20000, // 轮后小切的起点
  keepRounds: 3, // 原处保留的最近已结束工具轮数
  keepRoundTokens: 32000, // 云端收尾停止线
  pointerTokens: 0, // 0 = 跟随 chunkMax
  chunkMin: 8000, // 一刀下限：低于它就不切（1000 太容易切出打掉大半缓存的小刀）
  chunkMax: 32000, // 一刀上限，等于卡片轨道
  bigGate: 650000, // 绝对停切线

minNetGain: 3000, // 净收益门槛：切掉 - 卡片 < 这个数就不切

burstCuts: 3, // 一次收尾最多连切几刀（小刀；非 drain 会话以前只切一刀）

deepCutAbove: 0, // 出厂默认关闭；推荐档与各预设从 1.7.0 起默认给出中刀线（推荐 120000）

officialAbove: 0, // >0：超过这个 token 数且冷却已过，用大刀（本插件自己的批尾切，保留切点之前的前缀缓存）把对话压回线的 60%（0 = 关）

officialCooldownMs: 1200000, // 两次大刀之间至少隔 20 分钟

mergeBreakEven: 2, // 中刀盈亏平衡上限：一次性重算 / 每轮省下 超过这个倍数就不切

mergeMaxSpan: 4, // 中刀窗口 = chunkMax × 这个倍数（默认 4 = 128000）。0/1 退回旧的 chunkMax 上限

mergeCooldownMs: 300000, // 两刀中刀之间至少隔 5 分钟

paybackSteps: 0, // >0：一刀的一次性重算 > netGain × 这个步数（1 步 = 一次模型请求）就不切（0 = 关，与上游正刀一致）

spanBandRatio: 0, // >0：单刀上限 = 上下文 × 比例，再夹进 chunkMin..chunkMax（0 = 关）

strictHostContext: 0, // 1 = 退回旧行为，把宿主注入的上下文快照也当成用户墙（默认 0：它们不是用户的话）

officialScript: 0, // 大刀怎么归纳：0 = 当前模型写摘要（默认，会走 LLM，附本地硬事实参考），1 = 本地脚本卡片（零模型调用）

  cooldownMs: 0, // 0 = 只用 seq 一次性跳过
  scriptEngine: 1,
});

export const ENV = Object.freeze({
  minTokens: "SPINE_MIN_TOKENS",
  keepRounds: "SPINE_KEEP_ROUNDS",
  keepRoundTokens: "SPINE_KEEP_ROUND_TOKENS",
  pointerTokens: "SPINE_POINTER_TOKENS",
  chunkMin: "SPINE_CHUNK_MIN",
  chunkMax: "SPINE_CHUNK_MAX",
  cooldownMs: "SPINE_COOLDOWN_MS",
  scriptEngine: "SPINE_SCRIPT_ENGINE",

bigGate: "SPINE_BIG_GATE",

minNetGain: "SPINE_MIN_NET_GAIN",

burstCuts: "SPINE_BURST_CUTS",

deepCutAbove: "SPINE_DEEP_CUT_ABOVE",

officialAbove: "SPINE_OFFICIAL_ABOVE",

officialCooldownMs: "SPINE_OFFICIAL_COOLDOWN_MS",

mergeBreakEven: "SPINE_MERGE_BREAK_EVEN",

mergeMaxSpan: "SPINE_MERGE_MAX_SPAN",

mergeCooldownMs: "SPINE_MERGE_COOLDOWN_MS",

paybackSteps: "SPINE_PAYBACK_STEPS",

spanBandRatio: "SPINE_SPAN_BAND_RATIO",

strictHostContext: "SPINE_STRICT_HOST_CONTEXT",

officialScript: "SPINE_OFFICIAL_SCRIPT",
});

const plain = (value) => (value && typeof value === "object" && typeof value.get === "function" ? value.get() : value);

export function configSnapshot(config = {}) {
  return Object.fromEntries(Object.entries(config ?? {}).flatMap(([key, value]) => {
    const current = plain(value);
    return current == null ? [] : [[key, current]];
  }));
}

export const ENGINE_DEFAULTS = Object.freeze({
  auto: true,
  thresholdRatio: 0.8,
  headroomTokens: 65536,
  retainTokens: 8192,
});

const ENGINE_ENV = Object.freeze({
  thresholdRatio: "SPINE_THRESHOLD_RATIO",
  headroomTokens: "SPINE_HEADROOM_TOKENS",
  retainTokens: "SPINE_RETAIN_TOKENS",
});
const PLUGIN_KEYS = new Set(["takeoverPresets", ...Object.keys(DEFAULTS)]);

export function engineConfig(config = {}, env = process.env) {
  const next = {};
  for (const [key, value] of Object.entries(config ?? {})) {
    if (!PLUGIN_KEYS.has(key)) next[key] = plain(value);
  }
  for (const [key, fallback] of Object.entries(ENGINE_DEFAULTS)) {
    if (key === "retainTokens" && next.retainRatio != null) continue;
    const envName = ENGINE_ENV[key];
    if (next[key] == null) next[key] = finite(envName ? env?.[envName] : undefined) ?? fallback;
  }
  // DSH 0.4 的 BasicCompactionConfig 改为白名单校验：旧版压缩调的 compactionRetries 已移除，
  // 原样传给宿主会让 BasicCompactionEngine 构造直接抛 unknown key，连原版兜底也装不上。
  delete next.compactionRetries;
  return next;
}

const finite = (value) => {
  const source = plain(value);
  if (typeof source !== "number" && typeof source !== "string") return undefined;
  if (typeof source === "string" && !source.trim()) return undefined;
  const number = Number(source);
  return Number.isFinite(number) ? number : undefined;
};

export function settingsFilePath() {
  try {
    return process.env.SPINE_SETTINGS_FILE || join(process.env.DSH_HOME || join(homedir(), ".dsh"), "spine-settings.json");
  } catch {
    return "";
  }
}

export function readOverrides() {
  const file = settingsFilePath();
  if (!file || !existsSync(file)) return {};
  try {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
    // 旧版「保存」写的是整套生效值；在内存里按保存基线迁移，新版默认才能生效。
    // 不在这里落盘：用户没点保存就不改文件；下次保存时 writeOverrides 写入迁移后的值。
    return migrateValues(raw).values;
  } catch {
    return {};
  }
}

function fileSettings() {
  return readOverrides();
}

const LEGACY_ALIAS = Object.freeze({
  paybackSteps: { key: "paybackTurns", env: "SPINE_PAYBACK_TURNS" },
});

export function stopLineFor(settings) {
  return Math.max(Number(settings?.keepRoundTokens) || 0, Number(settings?.chunkMax) || 0);
}

export function readSettings(config = {}, env = process.env, layer = null) {
  const file = fileSettings();
  const next = {};
  for (const [key, fallback] of Object.entries(DEFAULTS)) {
    const envName = ENV[key];
    const numeric = (value) => {
      const number = finite(value);
      return key === "keepRounds" && (!Number.isInteger(number) || number < 1) ? undefined : number;
    };
    const alias = LEGACY_ALIAS[key];
    next[key] =
      numeric(config?.[key]) ?? numeric(layer?.[key]) ?? numeric(file?.[key]) ?? numeric(envName ? env?.[envName] : undefined)
      ?? (alias
        ? numeric(config?.[alias.key]) ?? numeric(layer?.[alias.key]) ?? numeric(file?.[alias.key]) ?? numeric(env?.[alias.env])
        : undefined)
      ?? fallback;
  }
  if (!next.pointerTokens) next.pointerTokens = next.chunkMax;
  return Object.freeze(normalizeKnifeLines(next).values);
}

export function configSchema(z, stockSchema) {
  const count = (min) => z.number().step(1).min(min);
  const stockFields = stockSchema?.dict ?? {
    auto: z.boolean(),
    thresholdRatio: z.number(),
    headroomTokens: count(0),
    retainTokens: count(0),
    // DSH 0.4 已移除该键（白名单会拒绝）。保留字段只为读入旧配置，engineConfig 会删掉再传给宿主。
    compactionRetries: count(0),
  };
  return z.object({
    ...Object.fromEntries(Object.entries(stockFields).map(([key, field]) => [
      key, field.meta?.volatile ? field : z(field).volatile(),
    ])),
    takeoverPresets: z.union([z.boolean(), z.array(z.string())]).default(true)
      .description("接管官方预设中的压缩引擎；可填 false 或 preset ID 数组限制接管范围。修改后只影响新加载的预设，已有会话需重建。")
      .volatile(),
    minTokens: count(0)
      .description("轮后小切的起点，上下文到这个 token 数才切一刀。")
      .volatile(),
    keepRounds: count(1)
      .description("最近几个已结束的工具轮留在原文，至少 1 轮，默认 3。")
      .volatile(),
    keepRoundTokens: count(0)
      .description("云端收尾停止线，降到这个 token 数以下就不再切。")
      .volatile(),
    pointerTokens: count(0)
      .description("单个工具结果超过这个 token 数只留指针；0 = 跟随 chunkMax。")
      .volatile(),
    chunkMin: count(0)
      .description("一刀的最小量，不够就不切，避免每轮一张碎卡片。")
      .volatile(),
    chunkMax: count(1)
      .description("一刀的最大量，和卡片轨道同为 32000。")
      .volatile(),
    bigGate: count(1)
      .description("绝对停切线，超过就不再做小切，交给大刀（批尾切）。")
      .volatile(),
    cooldownMs: count(0)
      .description("官方压缩之后跳过小切的时间窗；0 = 只按事件序号跳过一次。")
      .volatile(),
    minNetGain: count(0)
      .description("净收益门槛：切掉的量减去卡片剩余，不到这个数就不切。")
      .volatile(),
    burstCuts: count(1)
      .description("一次收尾最多连切几刀（小刀）。")
      .volatile(),
    deepCutAbove: count(0)
      .description("中刀（卡片合并）启用线：上下文超过这个 token 数才试，小刀先试、不划算时中刀兜底；0 = 关闭。推荐档 120000。")
      .volatile(),
    officialAbove: count(0)
      .description("大刀启用线：超过这个 token 数且冷却已过，用大刀把对话压回线的 60%；切点之前的前缀缓存原样保留，只重写卡片和最近几轮。0 = 关闭。")
      .volatile(),
    officialCooldownMs: count(0)
      .description("两次大刀之间至少隔多少毫秒，默认 20 分钟。")
      .volatile(),
    mergeBreakEven: count(0)
      .description("中刀盈亏上限：一次性重算 / 净收益 超过这个倍数就不切。")
      .volatile(),
    mergeMaxSpan: count(0)
      .description("中刀窗口上限 = chunkMax × 这个倍数（默认 4，即 128000）。中刀要把卡片到切点整段重压，段太长就不出手；0 或 1 退回旧的 chunkMax 上限。")
      .volatile(),
    mergeCooldownMs: count(0)
      .description("两刀中刀之间的最小间隔毫秒。")
      .volatile(),
    paybackSteps: count(0)
      .description("动态限速：一刀的一次性重算超过 净收益×这个步数 就不切；1 步 = 一次模型请求（一轮里通常有几十步）；0 = 关闭（与上游正刀一致）。")
      .volatile(),
    spanBandRatio: count(0)
      .description("动态刀长：单刀上限 = 上下文 × 这个比例，夹在 chunkMin..chunkMax 之间；0 = 关闭。")
      .volatile(),
    strictHostContext: count(0)
      .description("0 = 宿主注入的上下文快照（时间/环境/技能目录）不算用户墙，小刀才切得动；1 = 退回旧行为。")
      .volatile(),
    scriptEngine: count(0).max(1)
      .description("本地脚本的版本：1 = 新版（默认，按价值密度选行 + 去重，同样预算保住更多硬事实）；0 = 稳定版（回到 1.3.32 的按原文顺序先到先得）。小刀、中刀、大刀的本地卡片都走这个开关。")
      .volatile(),
    officialScript: count(0).max(1)
      .description("大刀的批尾切用谁来写摘要：0 = 当前模型（默认，会调模型、有 LLM 成本；指的是你这条会话正在用的模型，不是 DeepSeek 官方账号的模型；写之前会先用本地算法抽出硬事实当参考）；1 = 只用本地脚本卡片（零模型调用，机械摘录）。脚本档坏卡或空文本直接报错，不回退。无论选谁，切片都由本插件做：保留切点之前的前缀，只重写卡片和最近几轮。")
      .volatile(),
  });
}

const WRITE_KEYS = new Set(Object.keys(DEFAULTS));

export function isWritableKey(name) {
  return WRITE_KEYS.has(String(name));
}

export async function writeOverrides(patch = {}) {
  const file = settingsFilePath();
  if (!file) throw new Error("spine: no settings file path");
  const next = { ...readOverrides() };
  const changed = [];
  for (const [key, raw] of Object.entries(patch || {})) {
    if (!WRITE_KEYS.has(key)) throw new Error(`spine: unknown setting "${key}"`);
    if (raw === null || raw === undefined) {
      if (Object.prototype.hasOwnProperty.call(next, key)) { delete next[key]; changed.push(key); }
      continue;
    }
    const number = finite(raw);
    if (number === undefined || !Number.isFinite(number) || number < 0 || number > 1e7) {
      throw new Error(`spine: setting "${key}" must be a finite number between 0 and 10000000`);
    }
    next[key] = key === "keepRounds" ? Math.max(1, Math.round(number)) : number;
    changed.push(key);
  }
  if (!changed.length) return { file, overrides: next };
  const text = JSON.stringify(next, null, 2) + "\n";
  const temp = file + ".tmp";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await writeFile(temp, text, "utf8");
      await rename(temp, file);
      return { file, overrides: next };
    } catch (error) {
      if (attempt === 2) { try { await rm(temp, { force: true }); } catch {} throw error; }
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
  }
  return { file, overrides: next };
}

export function describeSettings(config = {}, layer = null) {
  const overrides = readOverrides();
  const effective = readSettings(config, process.env, layer);
  const fromConfig = configSnapshot(config);
  const fixed = {};
  for (const key of Object.keys(DEFAULTS)) {
    if (fromConfig[key] !== undefined && fromConfig[key] !== null) fixed[key] = fromConfig[key];
  }
  return {
    file: settingsFilePath(),
    effective: { ...effective },
    overrides,
    defaults: { ...DEFAULTS },
    fixed,
  };
}
