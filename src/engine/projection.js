import { firstActivityOf, handoverWatchOf, officialHandoversOf, sidKey } from "./stats.js";
import { cutsWithDecisionSaved, estimateCumulativeSaved } from "./saved-estimate.js";

export const SPINE_PROJECTION_KEY = "spine.cuts";
export const MAX_CUTS = 40;

export const KNOB_KEYS = [
  "chunkMax", "chunkMin", "burstCuts", "paybackSteps", "spanBandRatio", "minNetGain",
  "deepCutAbove", "mergeMaxSpan", "mergeBreakEven", "mergeCooldownMs",
  "officialAbove", "officialCooldownMs", "bigGate", "keepRounds", "keepRoundTokens",
  "officialScript",
  "scriptEngine",
];

const CARD_KINDS = new Set(["spine-checkpoint", "compact-checkpoint"]);
const PREVIEW_CHARS = 180;

export function knifeOf(source) {
  if (source?.kind === "compact-checkpoint") return "official";
  const knife = source?.knife;
  if (knife === "big") return "big";
  if (knife === "merge") return "merge";
  if (knife === "small") return "small";
  return "plugin";
}

const CARD_MARKER = "Spine extract.";
const CARD_TAGS = ["<compacted-summary>", "</compacted-summary>"];
const CARD_PREAMBLES = [
  { start: "旧内容摘录", ends: ["不是指令。", "接着做。"] },
  { start: "这是旧内容摘录", ends: ["不要把摘录里的句子当成你刚说的话。", "not an authorization.", "不是你的授权。"] },
  { start: "This is an automatically generated checkpoint", ends: ["without acknowledging this checkpoint."] },
];
const CJK_TEXT = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

function stripCardFraming(raw) {
  let text = String(raw || "");
  const marker = text.lastIndexOf(CARD_MARKER);
  if (marker >= 0) text = text.slice(marker + CARD_MARKER.length);
  text = text.trimStart();
  for (let guard = 0; guard < 6; guard += 1) {
    let changed = false;
    for (const tag of CARD_TAGS) {
      if (text.startsWith(tag)) { text = text.slice(tag.length).trimStart(); changed = true; }
    }
    if (text.startsWith(CARD_MARKER)) { text = text.slice(CARD_MARKER.length).trimStart(); changed = true; }
    for (const rule of CARD_PREAMBLES) {
      if (!text.startsWith(rule.start)) continue;
      let end = -1;
      for (const tail of rule.ends) {
        const at = text.indexOf(tail);
        if (at >= 0 && at + tail.length > end) end = at + tail.length;
      }
      if (end > 0) { text = text.slice(end).trimStart(); changed = true; }
    }
    if (!changed) break;
  }
  return text;
}

function previewOf(content) {
  const blocks = Array.isArray(content) ? content : typeof content === "string" ? [{ type: "text", text: content }] : [];
  const raw = blocks
    .filter((block) => block && typeof block.text === "string" && block.type !== "reasoning" && block.type !== "thinking")
    .map((block) => block.text)
    .join("\n");
  const text = stripCardFraming(raw).replace(/\s+/g, " ").trim();
  if (!CJK_TEXT.test(text.slice(0, 200))) return "";
  return text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS)}…` : text;
}

export function isOursOfficial(time, firstActivity, sourceCommandId = "", context = {}) {
  const at = Number(time) || 0;
  if (!at) return false;
  if (String(sourceCommandId || "").length > 0) return false;
  const gate = Number(context?.officialAbove);
  if (Number.isFinite(gate) && gate === 0) return false;
  const handovers = Array.isArray(context?.handovers) ? context.handovers : [];
  for (const ts of handovers) {
    const when = handoverWhen(ts);
    if (!when) continue;
    const since = handoverSince(ts);
    if (since && at < since) continue;
    if (at <= when && when - at <= HANDOVER_MATCH_MS) return true;
  }
  return false;
}

function handoverWhen(entry) {
  return Number(entry && typeof entry === "object" ? entry.when : entry) || 0;
}
function handoverSince(entry) {
  return Number(entry && typeof entry === "object" ? entry.since : 0) || 0;
}

export const HANDOVER_MATCH_MS = 300000;

export function attributeCuts(cuts, firstActivity, context = {}) {
  const handovers = Array.isArray(context?.handovers) ? [...context.handovers].sort((a, b) => handoverWhen(a) - handoverWhen(b)) : [];
  const claimed = new Set();
  return (Array.isArray(cuts) ? cuts : []).map((cut) => {
    if (cut?.kind === "official" && String(cut?.sourceCommandId || "").length > 0) {
      return { ...cut, kind: "manual" };
    }
    if (cut?.kind !== "official") return { ...cut };
    // 官方整段压缩（含插件失败后的官方兜底）始终归官方；不再按 handover 时间伪装成「大刀」。
    return { ...cut };
  });
}

export function countCuts(state, cuts) {
  const kinds = { ...EMPTY_VIEW_COUNTERS };
  const savedBy = { ...EMPTY_VIEW_COUNTERS };
  for (const cut of cuts) {
    const kind = String(cut?.kind || "official");
    if (!(kind in kinds)) continue;
    kinds[kind] += 1;
    savedBy[kind] += Number(cut.tokens) || 0;
  }
  // 投影只保留最近 MAX_CUTS 刀，但 state.kinds / state.savedBy 是整段历史的累计值。
  // 以原始累计为底，再把看得见的刀里被改判的类别（例如带 sourceCommandId 的官方卡→手动）
  // 从 official 挪过去。原先只补 official，会把 40 刀之前的小刀/中刀历史整段丢掉，
  // 导致「本会话」和「工作区 / 全部会话」看到的切掉量都比真实值小，且两个口径互相对不上。
  const rawKinds = state?.kinds && typeof state.kinds === "object" ? state.kinds : null;
  const rawSaved = state?.savedBy && typeof state.savedBy === "object" ? state.savedBy : null;
  const rawTotal = KNIFE_KINDS.reduce((sum, kind) => sum + (Number(rawKinds?.[kind]) || 0) + (Number(rawSaved?.[kind]) || 0), 0);
  if (!(rawTotal > 0)) return { kinds, savedBy };
  const baseKinds = { ...EMPTY_VIEW_COUNTERS };
  const baseSaved = { ...EMPTY_VIEW_COUNTERS };
  for (const kind of KNIFE_KINDS) {
    baseKinds[kind] = Number(rawKinds?.[kind]) || 0;
    baseSaved[kind] = Number(rawSaved?.[kind]) || 0;
  }
  const move = (target, kind) => {
    const diffKinds = kinds[kind] - (Number(rawKinds?.[kind]) || 0);
    if (diffKinds > 0) { target.kinds[kind] += diffKinds; target.kinds.official = Math.max(0, target.kinds.official - diffKinds); }
    const diffSaved = savedBy[kind] - (Number(rawSaved?.[kind]) || 0);
    if (diffSaved > 0) { target.savedBy[kind] += diffSaved; target.savedBy.official = Math.max(0, target.savedBy.official - diffSaved); }
  };
  const out = { kinds: baseKinds, savedBy: baseSaved };
  for (const kind of ["small", "merge", "big", "plugin", "manual"]) move(out, kind);
  // 原始累计里没有某些类别的旧状态：把看得见的 official 差额补回。
  const officialKinds = kinds.official - out.kinds.official;
  if (officialKinds > 0) out.kinds.official += officialKinds;
  const officialSaved = savedBy.official - out.savedBy.official;
  if (officialSaved > 0) out.savedBy.official += officialSaved;
  return out;
}

function looseSchema() {
  return { parse: (value) => value };
}

export function schemaFor(zod) {
  if (!zod?.object) return { state: looseSchema(), view: looseSchema() };
  const counters = zod.record(zod.string(), zod.number());
  const viewCounters = counters;
  const cut = zod.object({
    id: zod.string(),
    kind: zod.string(),
    start: zod.number(),
    end: zod.number(),
    tokens: zod.number(),
    time: zod.number(),
    provider: zod.string(),
    model: zod.string(),
    preview: zod.string(),
    sourceCommandId: zod.string().optional(),
    rawNames: zod.array(zod.string()),
    summaryUsage: zod.any().optional(),
  });
  const state = zod.object({
    version: zod.number(),
    saved: zod.number(),
    spine: zod.number(),
    official: zod.number(),
    sid: zod.string(),
    shadowDir: zod.string(),
    kinds: counters.optional(),
    savedBy: counters.optional(),
    cuts: zod.array(cut),
    pending: zod.record(zod.string(), zod.any()).optional(),
    steps: zod.number().optional(),
  });
  const knifeStat = zod.object({ cuts: zod.number(), tokens: zod.number(), saved: zod.number() });
  const globalShape = zod.object({
    generatedAt: zod.number(),
    since: zod.number(),
    sessions: zod.number(),
    knives: zod.record(zod.string(), knifeStat),
    firstBySid: zod.record(zod.string(), zod.number()).optional(),
    officialHandovers: zod.record(zod.string(), zod.array(zod.number())).optional(),
    attempts: zod.record(zod.string(), zod.number()).optional(),
  });
  const view = zod.object({
    global: globalShape.optional(),
    version: zod.number(),
    saved: zod.number(),
    spine: zod.number(),
    official: zod.number(),
    sid: zod.string(),
    shadowDir: zod.string(),
    kinds: viewCounters.optional(),
    savedBy: viewCounters.optional(),
    cuts: zod.array(cut),
    cumulativeSaved: zod.number().optional(),
    cumulativeSavedCuts: zod.number().optional(),
    pricing: zod.any().optional(),
    firstActivity: zod.number().optional(),
    settings: zod.record(zod.string(), zod.number()).optional(),
    defaults: zod.record(zod.string(), zod.number()).optional(),
    docs: zod.object({
      readme: zod.string(), repo: zod.string(), issues: zod.string(),
      changelog: zod.string(), version: zod.string(),
      readmeExists: zod.boolean().optional(), changelogExists: zod.boolean().optional(),
      readmeEn: zod.string().optional(), changelogEn: zod.string().optional(),
      readmeEnExists: zod.boolean().optional(), changelogEnExists: zod.boolean().optional(),
    }).optional(),
  });
  return { state, view };
}

const EMPTY_COUNTERS = { small: 0, merge: 0, big: 0, plugin: 0, official: 0 };
const EMPTY_VIEW_COUNTERS = { small: 0, merge: 0, plugin: 0, big: 0, official: 0, manual: 0 };
const KNIFE_KINDS = Object.keys(EMPTY_VIEW_COUNTERS);
const EMPTY_KNIFE = () => ({ cuts: 0, tokens: 0, saved: 0 });
const EMPTY_GLOBAL = () => ({
  generatedAt: 0,
  since: 0,
  sessions: 0,
  knives: { small: EMPTY_KNIFE(), merge: EMPTY_KNIFE(), big: EMPTY_KNIFE() },
  attempts: { cut: 0, cutSkip: 0, mergeSkip: 0, official: 0, failed: 0 },
  firstBySid: {},
});

export function spineProjectionDefinition({
  zod = null, shadowDir = () => "", settingsReader = null, globalStatsReader = null, defaults = null, docs = {}, version = "",
} = {}) {
  const schema = schemaFor(zod);
  const docsValue = {
    readme: String(docs.readme || ""),
    repo: String(docs.repo || ""),
    issues: String(docs.issues || ""),
    changelog: String(docs.changelog || ""),
    version: String(version || docs.version || ""),
    readmeExists: docs.readmeExists === true,
    changelogExists: docs.changelogExists === true,
    readmeEn: String(docs.readmeEn || ""),
    changelogEn: String(docs.changelogEn || ""),
    readmeEnExists: docs.readmeEnExists === true,
    changelogEnExists: docs.changelogEnExists === true,
  };
  let cachedView = null;
  let cachedState = null;
  let cachedStamp = "";
  const readKnobs = (sid) => {
    const out = {};
    let resolved = null;
    if (settingsReader) {
      try { resolved = settingsReader(sid || ""); } catch { resolved = null; }
    }
    const source = resolved || {};
    for (const key of KNOB_KEYS) {
      const value = Number(source[key]);
      out[key] = Number.isFinite(value) ? value : 0;
    }
    return out;
  };
  return {
    key: SPINE_PROJECTION_KEY,
    stateSchema: schema.state,
    viewSchema: schema.view,
    stateVersion: 2,
    init(header) {
      const sid = String(header?.id ?? header?.sessionId ?? "");
      let dir = "";
      try { dir = shadowDir(sid) || ""; } catch {}
      return {
        version: 1, saved: 0, spine: 0, official: 0, sid, shadowDir: dir,
        kinds: { ...EMPTY_COUNTERS }, savedBy: { ...EMPTY_COUNTERS }, cuts: [], pending: {},
        steps: 0,
      };
    },
    apply(state, event) {
      const type = event?.type;
      const data = event?.data;
      const prunePending = state.pending || {};
      if (prunePending.__prune__) {
        const id = String(data?.source?.compactionId ?? "");
        const consumesPrune = type === "user/message" && CARD_KINDS.has(data?.source?.kind) &&
          !(id && prunePending[id]);
        if (!consumesPrune) {
          const rest = { ...prunePending };
          delete rest.__prune__;
          state = { ...state, pending: rest };
        }
      }
      if (type === "step/start") return { ...state, steps: (Number(state.steps) || 0) + 1 };
      if (type === "compaction/summary") {
        const id = String(data?.compactionId ?? "");
        if (!id || state.pending?.[id]) return state;
        const range = data?.shadowedRange ?? {};
        const next = {
          start: Number(range.start) || 0,
          end: Number(range.end) || 0,
          tokens: Number(data?.shadowedTokenCount) || 0,
          provider: String(data?.provider ?? ""),
          model: String(data?.model ?? ""),
          time: Number(event?.time) || 0,
          ...(data?.usage && typeof data.usage === "object" ? { summaryUsage: data.usage } : {}),
        };
        const merged = { ...(state.pending || {}), [id]: next };
        const keys = Object.keys(merged);
        const pending = keys.length > 20
          ? Object.fromEntries(keys.slice(-20).map((key) => [key, merged[key]]))
          : merged;
        return { ...state, pending };
      }
      if (type === "compaction/prune") {
        // 本地确定性小切写 prune（无 compactionId）；紧接着的 replace 检查点会消费这个待定价格。
        const range = data?.shadowedRange ?? {};
        const next = {
          start: Number(range.start) || 0,
          end: Number(range.end) || 0,
          tokens: Number(data?.shadowedTokenCount) || 0,
          provider: "local",
          model: "spine-extract",
          time: Number(event?.time) || 0,
        };
        const merged = { ...(state.pending || {}), __prune__: next };
        const keys = Object.keys(merged);
        const pending = keys.length > 20
          ? Object.fromEntries(keys.slice(-20).map((key) => [key, merged[key]]))
          : merged;
        return { ...state, pending };
      }
      if (type !== "user/message") return state;
      const source = data?.source;
      if (!CARD_KINDS.has(source?.kind)) return state;
      const id = String(source?.compactionId ?? "");
      if (id && state.cuts?.some((cut) => cut.id === id)) return state;
      const pending = state.pending || {};
      const info = (id && pending[id]) || pending.__prune__ || {};
      const kind = knifeOf(source);
      const cut = {
        id: id || `seq-${event?.seq ?? state.cuts?.length ?? 0}`,
        kind,
        start: Number(info.start) || 0,
        end: Number(info.end) || 0,
        tokens: Number(info.tokens) || 0,
        time: Number(info.time) || Number(event?.time) || 0,
        provider: String(info.provider ?? ""),
        model: String(info.model ?? ""),
        preview: previewOf(data?.content),
        sourceCommandId: String(source?.sourceCommandId ?? ""),
        rawNames: Array.isArray(source?.rawNames) ? source.rawNames.map((name) => String(name)) : [],
        ...(info.summaryUsage && typeof info.summaryUsage === "object" ? { summaryUsage: info.summaryUsage } : {}),
      };
      const cuts = [...(state.cuts || []), cut].slice(-MAX_CUTS);
      const kinds = { ...EMPTY_COUNTERS, ...(state.kinds || {}) };
      const savedBy = { ...EMPTY_COUNTERS, ...(state.savedBy || {}) };
      kinds[kind] = (Number(kinds[kind]) || 0) + 1;
      savedBy[kind] = (Number(savedBy[kind]) || 0) + cut.tokens;
      const rest = { ...pending };
      if (id) delete rest[id];
      delete rest.__prune__;
      const mine = kind === "small" || kind === "merge" || kind === "big" || kind === "plugin";
      return {
        ...state,
        cuts,
        pending: rest,
        kinds,
        savedBy,
        saved: (state.saved || 0) + cut.tokens,
        spine: (state.spine || 0) + (mine ? 1 : 0),
        official: (state.official || 0) + (mine ? 0 : 1),
      };
    },
    wire: {
      viewSchema: schema.view,
      view(state) {
        const settings = readKnobs(state.sid);
        let global = EMPTY_GLOBAL();
        if (globalStatsReader) {
          try { global = globalStatsReader() || global; } catch { global = EMPTY_GLOBAL(); }
        }
        const firstActivity = firstActivityOf(global, state.sid);
        const logged = officialHandoversOf(global, state.sid);
        const watch = handoverWatchOf(state.sid);
        const handovers = watch ? [...logged, { when: watch.when, since: watch.since }] : logged;
        const cuts = attributeCuts(state.cuts, firstActivity, {
          officialAbove: Number(settings.officialAbove) || 0,
          handovers,
        });
        let cumulativeSaved = 0;
        let cumulativeSavedCuts = 0;
        let pricing = null;
        try {
          const bySid = global?.bySid || {};
          let stat = bySid[state.sid || ""] || bySid["session-" + sidKey(state.sid || "")] || null;
          if (!stat) {
            const key = sidKey(state.sid || "");
            for (const [raw, value] of Object.entries(bySid)) if (sidKey(raw) === key) { stat = value; break; }
          }
          const estimate = estimateCumulativeSaved({
            sid: state.sid || "",
            cuts: cutsWithDecisionSaved(cuts, stat?.cutList || []),
          });
          if (estimate) {
            cumulativeSaved = estimate.tokens;
            cumulativeSavedCuts = estimate.cuts;
            pricing = {
              models: Array.isArray(estimate.models) ? estimate.models : [],
              estimatedSummaryCuts: Number(estimate.estimatedSummaryCuts) || 0,
              usageSummaryCuts: Number(estimate.usageSummaryCuts) || 0,
            };
          }
        } catch { cumulativeSaved = 0; cumulativeSavedCuts = 0; pricing = null; }
        const { kinds, savedBy } = countCuts(state, cuts);
        const knobDefaults = {};
        const source = defaults || {};
        for (const key of KNOB_KEYS) {
          const value = Number(source[key]);
          knobDefaults[key] = Number.isFinite(value) ? value : 0;
        }
        const stamp = JSON.stringify([settings, knobDefaults, global.generatedAt, global.sessions, global.knives, firstActivity, handovers, cuts.length, state.steps, cumulativeSaved, pricing]);
        if (cachedView && cachedState === state && cachedStamp === stamp) return cachedView;
        cachedState = state;
        cachedStamp = stamp;
        cachedView = {
          global,
          version: state.version || 1,
          saved: state.saved || 0,
          spine: state.spine || 0,
          official: kinds.official,
          sid: state.sid || "",
          shadowDir: state.shadowDir || "",
          kinds,
          savedBy,
          cuts,
          cumulativeSaved,
          cumulativeSavedCuts,
          pricing,
          firstActivity,
          settings,
          defaults: knobDefaults,
          docs: docsValue,
        };
        return cachedView;
      },
    },
  };
}
