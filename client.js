window.__ModuleLoader__.load({
  id: "dsh-live-compact-x",
  factory(require) {
    const React = require("react");
    const { SettingsFormModel, settingsNumberField, SettingsForm, SettingsValueField } = require("@deepseek-ai/dsh-client-ui-primitives");
    const h = React.createElement;
    const LANG_KEY = "dsh-live-compact-x:lang";
    const readStoredLang = () => { try { const v = globalThis.localStorage?.getItem(LANG_KEY); return v === "zh" || v === "en" ? v : null; } catch { return null; } };
    const langStore = {
      override: readStoredLang(), hostActive: "zh", listeners: new Set(),
      effective() { return this.override || (this.hostActive === "en" ? "en" : "zh"); },
      setOverride(v) { this.override = v; try { globalThis.localStorage?.setItem(LANG_KEY, v); } catch {} this.emit(); },
      setHostActive(v) { const next = v === "en" ? "en" : "zh"; if (this.hostActive === next) return; this.hostActive = next; if (!this.override) this.emit(); },
      subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
      emit() { for (const fn of [...this.listeners]) { try { fn(); } catch {} } },
    };
    function textFor(lang, key, params, hostT) {
      const dict = lang === "en" ? en : zh;
      let out = dict[key];
      if (out === undefined) out = lang === "en" ? zh[key] : en[key];
      if (out === undefined) return typeof hostT === "function" ? hostT(key, params) : key;
      if (params && typeof out === "string") out = out.replace(/\{(\w+)\}/g, (m, n) => n in params ? String(params[n]) : m);
      return out;
    }
    function usePluginLang() {
      const [lang, setLang] = React.useState(() => langStore.effective());
      React.useEffect(() => langStore.subscribe(() => setLang(langStore.effective())), []);
      return lang;
    }
    const NS_CANDIDATES = ["compaction-spine-x", "compaction-spine"];
    const NS = NS_CANDIDATES[0];
    const GROUPS = [
      { id: "basic", keys: ["minTokens", "pointerTokens", "keepRounds"] },
      {
        id: "advanced",
        keys: [
          "chunkMin", "chunkMax", "keepRoundTokens", "bigGate", "cooldownMs",
          "thresholdRatio", "headroomTokens", "retainTokens",
        ],
      },
    ];
    const KEYS = GROUPS.flatMap((group) => group.keys);
    const PRESET_FIELD = {
      field: "takeoverPresets",
      format: (value) => Array.isArray(value) ? JSON.stringify(value) : String(value),
      parse: (text) => {
        const raw = String(text ?? "").trim();
        if (raw === "true" || raw === "false") return { kind: "set", value: raw === "true" };
        if (raw.startsWith("[")) {
          try {
            const value = JSON.parse(raw);
            if (Array.isArray(value) && value.every((id) => typeof id === "string" && id.length > 0)) {
              return { kind: "set", value };
            }
          } catch {}
        }
        return { kind: "set", value: raw };
      },
    };
    const LABELS = {
      minTokens: ["起切 token 数", "默认 20000"],
      pointerTokens: ["大结果只留指针", "超大的工具结果只留一行指针"],
      keepRounds: ["保留原文轮数", "至少 1 轮，默认 3"],
      chunkMin: ["一刀最小 token", "默认 1000"],
      chunkMax: ["一刀最大 token", "默认 32000"],
      keepRoundTokens: ["收尾停止线", "默认 32000；抬到不低于一刀上限，且不顶进中刀线"],
      bigGate: ["绝对停切线", "默认 650000；不会低于大刀线（大刀线抬高时跟着抬）"],
      cooldownMs: ["官方压缩后冷却", "0 = 只跳过一次"],
      thresholdRatio: ["官方大压缩触发比例", "默认 0.8"],
      headroomTokens: ["官方大压缩预留", "默认 65536"],
      retainTokens: ["官方大压缩保留", "默认 8192"],
      compactionRetries: ["官方大压缩重试", "默认 0"],
      minNetGain: ["净收益门槛", "切掉−卡片 不到这个数就不切"],
      burstCuts: ["一次连切", "收尾时最多连切几刀"],
      deepCutAbove: ["中刀启用线", "上下文超过它才试中刀；小刀先试，小刀不划算时由中刀合并老卡片；可拖范围跟着收尾线和大刀线走（至少相隔一刀上限）"],
      mergeMaxSpan: ["中刀窗口", "一刀上限 × 它（默认 4 = 128k）；超过中刀到大刀线之间的距离会自动收窄"],
      mergeBreakEven: ["中刀回本倍数", "一次性重算 / 净赚 超过它就不切"],
      mergeCooldownMs: ["中刀冷却", "两刀中刀之间的最小间隔"],
      officialAbove: ["大刀启用线", "超过它就用大刀压回线的 60%：保留切点之前的前缀缓存，只重写新卡和最近几轮；下限跟着中刀线走，大刀线会自动把停切线抬齐"],
      officialCooldownMs: ["大刀冷却", "两次大刀的最小间隔"],
      officialScript: ["大刀归纳器", "0 = 当前模型写摘要（本地提取供参考），1 = 只用本地脚本卡片"],
      scriptEngine: ["本地脚本版本", "1 = 按价值密度选行并去重，0 = 按原文顺序先到先得"],
      paybackSteps: ["小刀回本步数", "切完要重算一次，靠之后每一步省下的缓存钱回本；超过这个步数就不切（1 步 = 一次模型请求）"],
      spanBandRatio: ["动态刀长比例", "单刀上限 = 上下文 × 它"],
      keepRounds: ["保留原文轮数", "最近几轮留原文"],
      keepRoundTokens: ["收尾停止线", "降到这个 token 就不切；不得低于一刀上限，也不顶进中刀线"],
      bigGate: ["绝对停切线", "超过即不再小切；不会低于大刀线（大刀线抬高时跟着抬）"],
      chunkMax: ["一刀上限", "小刀一次最多切多少"],
      chunkMin: ["一刀下限", "不够就不切"],
    };
    const LABELS_EN = {
      minTokens: ["Initial cut tokens", "Default 20000"],
      pointerTokens: ["Large results: pointer only", "For huge tool results keep just a one-line pointer"],
      keepRounds: ["Rounds kept raw", "At least 1 round; default 3"],
      chunkMin: ["Min tokens per cut", "Default 8000"],
      chunkMax: ["Max tokens per cut", "Default 32000"],
      keepRoundTokens: ["Stop line", "Default 48000; not below one max cut and not above the merge line"],
      bigGate: ["Hard stop line", "Default 650000; never below the big-knife line"],
      cooldownMs: ["Official compaction cooldown", "0 = skip one pass only"],
      thresholdRatio: ["Official compaction threshold", "Default 0.8"],
      headroomTokens: ["Official compaction headroom", "Default 65536"],
      retainTokens: ["Official compaction retention", "Default 8192"],
      compactionRetries: ["Official compaction retries", "Default 0"],
      minNetGain: ["Net-gain floor", "Skip unless removed minus card tokens reaches this"],
      burstCuts: ["Cuts per pass", "Max small/merge cuts at turn end"],
      deepCutAbove: ["Merge-knife line", "Tries a zero-model card merge above this when small cuts do not pay off; range follows the stop/big lines"],
      mergeMaxSpan: ["Merge window", "Max cut x this (default 4 = 128k); shrinks to fit before the big line"],
      mergeBreakEven: ["Merge payback multiple", "Skip when one rewrite exceeds net gain x this"],
      mergeCooldownMs: ["Merge cooldown", "Min interval between two merge cuts"],
      officialAbove: ["Big-knife line", "Above it the big cut (tail cut) rewrites only a card plus recent rounds down to 60% of the line, keeping the prefix cache; lower bound follows merge/stop lines"],
      officialCooldownMs: ["Big-knife cooldown", "Min interval between two big cuts"],
      officialScript: ["Big-knife summarizer", "0 = current model (with local facts reference), 1 = local script card only"],
      scriptEngine: ["Local script version", "1 = value-density selection with de-dupe, 0 = first come first kept"],
      paybackSteps: ["Small-cut payback steps", "One rewrite must pay back within this many steps (1 step = one model request)"],
      spanBandRatio: ["Dynamic cut length", "Max cut = context x this ratio"],
    };
    const labelOf = (name, t) => (typeof t === "function" && t("spine.isEnglish") === "1" && LABELS_EN[name]) || LABELS[name] || [name, ""];
    const KNOB_META = {
      minTokens: { min: 5000, max: 200000, usual: [20000, 60000], step: 1000 },
      pointerTokens: { min: 0, max: 64000, usual: [16000, 32000], step: 1000, zero: "spine.zeroPointer" },
      keepRounds: { min: 1, max: 10, usual: [2, 5], step: 1 },
      chunkMin: { min: 8000, max: 20000, usual: [8000, 12000], step: 100 },
      chunkMax: { min: 8000, max: 128000, usual: [16000, 48000], step: 1000 },
      keepRoundTokens: { min: 32000, max: 200000, usual: [48000, 96000], step: 1000 },
      bigGate: { min: 100000, max: 1000000, usual: [400000, 650000], step: 50000 },
      cooldownMs: { min: 0, max: 600000, usual: [0, 600000], step: 10000 },
      minNetGain: { min: 500, max: 50000, usual: [2000, 8000], step: 500, off: true, onValue: 8000 },
      burstCuts: { min: 1, max: 10, usual: [1, 4], step: 1 },
      deepCutAbove: { min: 100000, max: 650000, usual: [120000, 250000], step: 10000, off: true, onValue: 120000 },
      mergeMaxSpan: { min: 1, max: 16, usual: [3, 6], step: 1 },
      mergeBreakEven: { min: 1, max: 10, usual: [2, 4], step: 1 },
      mergeCooldownMs: { min: 60000, max: 3600000, usual: [300000, 1200000], step: 60000 },
      officialAbove: { min: 200000, max: 650000, usual: [200000, 450000], step: 10000, off: true, onValue: 270000 },
      officialCooldownMs: { min: 60000, max: 7200000, usual: [600000, 3600000], step: 60000 },
      paybackSteps: { min: 1, max: 30, usual: [4, 20], step: 1, off: true, onValue: 8 },
      spanBandRatio: { min: 0.01, max: 0.5, usual: [0.02, 0.12], step: 0.01, off: true, onValue: 0.06 },
    };
    function normalizeKnifeLines(input) {
      const values = { ...(input || {}) };
      const put = (name, value) => {
        if (Number(values[name]) === value) return;
        values[name] = value;
      };
      const C = Math.max(0, Number(values.chunkMax) || 0);
      if ((Number(values.chunkMin) || 0) > C) put("chunkMin", C);
      if ((Number(values.keepRoundTokens) || 0) < C) put("keepRoundTokens", C);
      const stop = Math.max(Number(values.keepRoundTokens) || 0, C);
      const minTokens = Number(values.minTokens) || 0;
      let mid = (Number(values.deepCutAbove) || 0) > 0 ? Number(values.deepCutAbove) : 0;
      let big = (Number(values.officialAbove) || 0) > 0 ? Number(values.officialAbove) : 0;
      let gate = Number(values.bigGate) || 0;
      if (mid > 0) {
        const floor = Math.max(stop + C, minTokens);
        if (mid < floor) { mid = floor; put("deepCutAbove", mid); }
      }
      if (big > 0) {
        const floor = Math.max((mid > 0 ? mid : stop) + C, minTokens);
        if (big < floor) { big = floor; put("officialAbove", big); }
      }
      if (big > 0) {
        if (gate < big) { gate = big; put("bigGate", gate); }
      } else if (mid > 0) {
        if (gate < mid + C) { gate = mid + C; put("bigGate", gate); }
      }
      if (mid > 0) {
        const ceiling = big > 0 ? big : gate;
        const room = Math.max(0, ceiling - mid);
        const span = Number(values.mergeMaxSpan) || 0;
        const maxSpan = Math.max(1, Math.floor(room / Math.max(1, C)));
        if (span > maxSpan) put("mergeMaxSpan", maxSpan);
      }
      return values;
    }
    const KNIFE_LINE_KEYS = ["chunkMin", "chunkMax", "keepRoundTokens", "deepCutAbove", "officialAbove", "bigGate", "mergeMaxSpan"];
    const PRESETS = [
      {
        id: "recommended",
        label: "spine.presetRecommended",
        hint: "spine.presetRecommendedHint",
        values: {
          minTokens: 48000, keepRounds: 3, keepRoundTokens: 48000,
          chunkMin: 8000, chunkMax: 32000,
          burstCuts: 2, minNetGain: 8000, paybackSteps: 8, spanBandRatio: 0.06,
          officialAbove: 270000, officialCooldownMs: 1200000, bigGate: 650000,
          deepCutAbove: 120000, mergeMaxSpan: 4, mergeBreakEven: 2, mergeCooldownMs: 300000,
        },
      },
      {
        id: "smallFirst",
        label: "spine.presetSmallFirst",
        hint: "spine.presetSmallFirstHint",
        values: {
          minTokens: 20000, keepRounds: 3, keepRoundTokens: 48000, chunkMin: 8000, chunkMax: 32000,
          burstCuts: 4, minNetGain: 2000, paybackSteps: 4, spanBandRatio: 0,
          officialAbove: 600000, bigGate: 650000,
          deepCutAbove: 200000, mergeMaxSpan: 4, mergeBreakEven: 2, mergeCooldownMs: 300000,
        },
      },
      {
        id: "midFirst",
        label: "spine.presetMidFirst",
        hint: "spine.presetMidFirstHint",
        values: {
          minTokens: 48000, keepRounds: 3, keepRoundTokens: 48000, chunkMin: 8000, chunkMax: 32000,
          burstCuts: 1, minNetGain: 8000, paybackSteps: 12, spanBandRatio: 0.06,
          officialAbove: 400000, officialCooldownMs: 1200000, bigGate: 650000,
          deepCutAbove: 100000, mergeMaxSpan: 6, mergeBreakEven: 2, mergeCooldownMs: 180000,
        },
      },
      {
        id: "bigFirst",
        label: "spine.presetBigFirst",
        hint: "spine.presetBigFirstHint",
        values: {
          minTokens: 30000, keepRounds: 3, keepRoundTokens: 48000, chunkMin: 8000, chunkMax: 32000,
          burstCuts: 1, minNetGain: 4000, paybackSteps: 10, spanBandRatio: 0.04,
          officialAbove: 200000, bigGate: 650000,
          deepCutAbove: 120000, mergeMaxSpan: 2, mergeBreakEven: 2, mergeCooldownMs: 300000,
        },
      },
    ];
    const SETTINGS_BRIDGE = "api/dsh-live-compact-x-settings";
    const bridgeUrl = () => {
      try { return new URL(SETTINGS_BRIDGE, document.baseURI).toString(); }
      catch { return "/" + SETTINGS_BRIDGE; }
    };
    const postBridge = async (op, body) => {
      const response = await fetch(bridgeUrl(), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op, ...(body || {}) }),
        credentials: "same-origin",
      });
      const payload = await response.json().catch(() => null);
      if (!payload || typeof payload !== "object") {
        throw new Error("宿主返回了无法解析的响应（HTTP " + response.status + "）");
      }
      return payload;
    };
    function createSettingsStore() {
      let snapshot = {
        status: "idle", error: "", effective: {}, defaults: {}, overrides: {}, fixed: {}, file: "",
        draft: {}, saving: false, savedAt: 0, saveError: "",
        doc: null, docLoading: false, docError: "", docLang: "",
        sw: null, swSaving: false, swSavedAt: 0, swError: "", sid: "",
        presets: null, presetSaving: false, presetError: "",
        diagLoading: false, diagText: "", diagUrl: "", diagError: "",
        news: null, newsLoading: false, newsError: "", newsLang: "",
        custom: null,
      };
      const listeners = new Set();
      const publish = (patch) => {
        snapshot = { ...snapshot, ...patch };
        for (const fn of [...listeners]) { try { fn(); } catch {} }
      };
      const store = {
        getSnapshot: () => snapshot,
        subscribe(fn) { listeners.add(fn); return () => { listeners.delete(fn); }; },
        dirty(name) { return Object.prototype.hasOwnProperty.call(snapshot.draft, name); },
        async load(sid) {
          const key = typeof sid === "string" ? sid : "";
          if (snapshot.status === "loading") return;
          if (snapshot.status === "ready" && snapshot.sid === key) return;
          publish({ status: "loading", error: "", sid: key, draft: {}, custom: null });
          try {
            const payload = await postBridge("describe", { op: "describe", sid: key });
            if (!payload.ok) throw new Error(payload.message || payload.code || "配置通道不可用");
            const { switch: sw, ...rest } = payload.value || {};
            publish({ status: "ready", error: "", ...rest, sw: sw || null, sid: key });
          } catch (error) {
            publish({ status: "unavailable", error: String(error && error.message ? error.message : error) });
          }
        },
        edit(name, text) {
          const draft = { ...snapshot.draft, [name]: String(text) };
          publish({ draft, custom: { ...(snapshot.custom || {}), ...draft }, saveError: "" });
        },
        reset(name) {
          const recommended = (PRESETS.find((preset) => preset.id === "recommended") || {}).values || {};
          if (Object.prototype.hasOwnProperty.call(recommended, name)) {
            const draft = { ...snapshot.draft, [name]: String(recommended[name]) };
            publish({ draft, custom: { ...(snapshot.custom || {}), ...draft }, saveError: "" });
            return;
          }
          if (Object.prototype.hasOwnProperty.call(snapshot.draft, name)) {
            const draft = { ...snapshot.draft };
            delete draft[name];
            publish({ draft, saveError: "" });
          }
        },
        setMany(values) {
          const next = { ...snapshot.draft };
          for (const [name, value] of Object.entries(values || {})) next[name] = String(value);
          publish({ draft: next, saveError: "" });
        },
        discard() { publish({ draft: {}, saveError: "" }); },
        applyCustom() {
          const custom = snapshot.custom;
          if (!custom || !Object.keys(custom).length) return false;
          publish({ draft: { ...custom }, saveError: "" });
          return true;
        },
        async persist(patch) {
          if (snapshot.saving) return false;
          const keys = Object.keys(patch || {});
          if (!keys.length) return false;
          publish({ saving: true, saveError: "" });
          try {
            const payload = await postBridge("save", { op: "save", patch });
            if (!payload.ok) throw new Error(payload.message || payload.code || "保存失败");
            const { switch: sw, ...rest } = payload.value || {};
            publish({ status: "ready", saving: false, error: "", savedAt: rest.savedAt || Date.now(), ...rest, sw: sw || snapshot.sw, draft: {}, custom: null });
            return true;
          } catch (error) {
            publish({ saving: false, saveError: String(error && error.message ? error.message : error) });
            return false;
          }
        },
        async save() {
          const patch = {};
          for (const [name, value] of Object.entries(snapshot.draft)) patch[name] = value === null ? null : value;
          return store.persist(patch);
        },
        async saveNow(values) { return store.persist({ ...values }); },
        async setSwitch(scope, enabled, sid) {
          if (snapshot.swSaving) return false;
          publish({ swSaving: true, swError: "" });
          try {
            const payload = await postBridge("switch", { op: "switch", scope, enabled, sid });
            if (!payload.ok) throw new Error(payload.message || payload.code || "切换失败");
            publish({ swSaving: false, sw: payload.value.switch || snapshot.sw, swSavedAt: payload.value.savedAt || Date.now(), swError: "" });
            return true;
          } catch (error) {
            publish({ swSaving: false, swError: String(error && error.message ? error.message : error) });
            return false;
          }
        },
        async preset(op, body) {
          if (snapshot.presetSaving) return false;
          publish({ presetSaving: true, presetError: "" });
          try {
            const payload = await postBridge(op, { op, ...body, sid: snapshot.sid });
            if (!payload.ok) throw new Error(payload.message || payload.code || "档位操作失败");
            const { switch: sw, ...rest } = payload.value || {};
            publish({ status: "ready", presetSaving: false, error: "", ...rest, sw: sw || snapshot.sw, draft: {} });
            return true;
          } catch (error) {
            publish({ presetSaving: false, presetError: String(error && error.message ? error.message : error) });
            return false;
          }
        },
        savePreset(scope, name) {
          const draft = snapshot.draft || {};
          const values = { ...(snapshot.effective || {}), ...draft };
          return store.preset("preset-save", { scope, name, values });
        },
        applyPreset(scope, id) { return store.preset("preset-apply", { scope, id: id || "" }); },
        deletePreset(scope, id) { return store.preset("preset-delete", { scope, id }); },
        async diag(sid) {
          if (snapshot.diagLoading) return false;
          publish({ diagLoading: true, diagError: "" });
          try {
            const payload = await postBridge("diag", { op: "diag", sid: sid || snapshot.sid });
            if (!payload.ok) throw new Error(payload.message || payload.code || "诊断不可用");
            const value = payload.value || {};
            publish({ diagLoading: false, diagText: value.text || "", diagUrl: value.url || "", diagError: "" });
            copyText(value.text || "");
            return true;
          } catch (error) {
            publish({ diagLoading: false, diagError: String(error && error.message ? error.message : error) });
            return false;
          }
        },
        async loadNews(lang) {
          const language = lang === "en" ? "en" : "zh";
          if (snapshot.newsLoading) return;
          if (snapshot.news && snapshot.newsLang === language) return;
          publish({ newsLoading: true, newsError: "", newsLang: language });
          try {
            const payload = await postBridge("whatsnew", { op: "whatsnew", lang: language });
            if (!payload.ok) throw new Error(payload.message || payload.code || "读不到更新日志");
            publish({ newsLoading: false, news: payload.value || { entries: [] } });
          } catch (error) {
            publish({ newsLoading: false, newsError: String(error && error.message ? error.message : error) });
          }
        },
        async openDoc(which, lang) {
          const language = lang === "en" ? "en" : "zh";
          if (snapshot.doc && snapshot.doc.which === which && snapshot.docLang === language) {
            publish({ doc: null, docError: "", docLang: "" });
            return;
          }
          publish({ docLoading: true, docError: "" });
          try {
            const payload = await postBridge("doc", { op: "doc", which, lang: language });
            if (!payload.ok) throw new Error(payload.message || payload.code || "读不到文档");
            publish({ docLoading: false, doc: { which, ...payload.value }, docLang: language });
          } catch (error) {
            publish({ docLoading: false, docError: String(error && error.message ? error.message : error) });
          }
        },
        refreshDocLang(lang) {
          const language = lang === "en" ? "en" : "zh";
          if (!snapshot.doc || !snapshot.doc.which || snapshot.docLang === language) return;
          const which = snapshot.doc.which;
          publish({ doc: null, docError: "", docLang: "" });
          return store.openDoc(which, language);
        },
      };
      return store;
    }
    const zh = {
      takeoverPresets: "预设内替换压缩引擎",
      takeoverHint: "DSH 的预设各自带一行官方压缩。开启后，那一行会换成本插件；预设里的提示词、工具、技能等其它项一项都不改。保存后对新加载的预设生效；已有会话要重建才会用到。",
      takeoverArrayHint: "也可以只对列出的预设生效：填 JSON 数组，例如 [\"standard\"]；true / false 同样可用。",
      takeoverCheck: "各预设用哪套压缩",
      takeoverCheckHint: "每个预设右边一个开关：勾上就是用本插件压缩，取消就换回官方。只换压缩那一行，预设的提示词、工具、技能都不动。",
      takeoverCheckRun: "重新检测",
      takeoverCheckBusy: "检测中…",
      takeoverCheckFix: "换成这个插件",
      takeoverCheckOk: "本插件",
      takeoverCheckMiss: "官方压缩",
      takeoverCheckEmpty: "还没有读到任何预设。",
      takeoverCheckOffline: "这一版宿主还不提供预设列表，这一栏可以忽略。",
      takeoverCheckFixed: "已换过来",
      takeoverCheckNothing: "全部都是本插件在压缩，不用动。",
      takeoverToggleHint: "点一下切换：开 = 这个预设用本插件压缩，关 = 换回官方压缩",
      takeoverOnText: "本插件压缩",
      takeoverOffText: "官方压缩",
      takeoverOffNote: "已切回官方压缩",
      takeoverHeldNote: "手动关掉的保持不动",
      summary: "20000 起切、3 轮留原文、650000 停",
      "tab.spine": "压缩",
      "spine.saved": "累计切掉",
      "spine.savedHint": "替换掉的 token",
      "spine.cumSaved": "累计净省",
      "spine.cumSavedHint": "估算 · 已扣摘要与重算",
      "spine.cumSavedFormula": "累计净省（估，等价未命中输入 token）≈ Σ 每刀 [（切前 − 切后）× 之后模型请求步数 × 该模型缓存读倍数 − 切后额外未命中 × (1 − 缓存读倍数) − 摘要调用成本]。按当前模型价目折算（未命中输入 1×、缓存读、缓存写、输出分别计价）；拿不到价格时默认回退：缓存读 0.1×、缓存写 1×、输出 4×。有真实 usage 就用真实值，不是账单金额。",
      "spine.cumSavedFormulaDynamic": "累计净省（估，等价未命中输入 token）≈ Σ 每刀 [（切前 − 切后）× 之后模型请求步数 × 缓存读 {cr} − 切后额外未命中 × (1 − {cr}) − 摘要成本]。当前模型 {model}（未命中输入 1×）：缓存读 {cr}、缓存写 {cw}、输出 {out}；来源：{source}。摘要成本有真实 usage 按未命中输入×1 + 缓存读×{cr} + 缓存写×{cw} + 输出×{out} 分项计；无 usage 的历史大刀按「前缀+切段×缓存读 {cr} + 新卡×输出 {out}」估算。真实用量 {usage} 刀、估算 {estimated} 刀；不是账单金额。",
      "spine.cumSavedFormulaMixed": "累计净省（估，等价未命中输入 token）≈ Σ 每刀 [（切前 − 切后）× 之后模型请求步数 × 该刀模型缓存读倍数 − 切后额外未命中 × (1 − 缓存读倍数) − 该刀模型价目下的摘要成本]。本会话用到多个模型，各刀按自己的模型价目分别算：{models}。真实 usage 优先；不是账单金额。",
      "spine.cumSavedFormulaAgg": "累计净省（估，等价未命中输入 token）≈ 各会话分别按各自模型价目估算：Σ 每刀 [（切前 − 切后）× 之后模型请求步数 × 该刀模型缓存读倍数 − 切后额外未命中 × (1 − 缓存读倍数) − 摘要成本（未命中输入、缓存读、缓存写、输出分别计价）]。未知模型默认回退：缓存读 0.1×、缓存写 1×、输出 4×。真实 usage 优先；不是账单金额。",
      "spine.priceSource.billing": "本机账单回归",
      "spine.priceSource.priceList": "模型价目",
      "spine.priceSource.fallback": "未知模型默认回退",
      "spine.unknownModel": "未知模型",
      "spine.count": "切刀数",
      "spine.mine": "我方卡片",
      "spine.official": "官方卡片",
      "spine.average": "平均",
      "spine.biggest": "最大一刀",
      "spine.topKnife": "最多刀法",
      "spine.last": "最近一刀",
      "spine.none": "还没有",
      "spine.tokensShort": "tokens",
      "spine.cutsUnit": "刀",
      "spine.composition": "压缩构成",
      "spine.byKind": "按类型",
      "spine.byTime": "按时间",
      "spine.avgPerCut": "平均每刀",
      "spine.avgPerCutHint": "累计切掉 ÷ 刀数",
      "spine.timeline": "切点时间线",
      "spine.empty": "还没有切开过任何内容。上下文变大后，小刀会先在这里记一笔。",
      "spine.unavailable": "宿主没有提供压缩统计（插件未接管，或宿主版本较旧）。",
      "spine.error": "面板渲染出错：",
      "spine.kindMine": "小刀",
      "spine.kindOfficial": "官方",
      "spine.files": "备份文件",
      "spine.filesShort": "文件",
      "spine.noFiles": "这一刀没有留备份文件。",
      "spine.copy": "复制",
      "spine.copyDir": "复制目录",
      "spine.open": "打开",
      "spine.reveal": "所在位置",
      "spine.openOk": "已打开",
      "spine.openFail": "打不开，路径已复制",
      "spine.preview": "预览",
      "spine.previewLoading": "正在读…",
      "spine.previewTruncated": "只显示前 4 万字，完整内容看文件。",
      "spine.previewFailed": "读不到：",
      "spine.copyPath": "复制路径",
      "spine.cfgLoading": "正在连配置通道…",
      "spine.cfgDown": "配置通道不通：",
      "spine.cfgReady": "配置通道就绪",
      "spine.savedAt": "已保存",
      "spine.saveFailed": "保存失败：",
      "spine.draftPending": "草稿还没保存",
      "spine.cfgFixed": "这一项被 profile 配置固定，改文件不生效",
      "spine.fixedTag": "固定",
      "spine.cfgFallback": "现在走宿主设置表单；重启 DSH 后切换成文件直写",
      "spine.hostRefused": "宿主没有受理这次写入",
      "spine.settingsFile": "设置文件",
      "spine.cfgChannel": "配置通道",
      "spine.channelFile": "文件直写",
      "spine.channelDown": "不通",
      "spine.reloadPage": "刷新",
      "spine.switchSession": "本会话压缩",
      "spine.switchAll": "全部会话压缩",
      "spine.switchHint": "关掉后这个范围里不再用小刀 / 中刀 / 大刀（含自己的批尾切）；下一回合生效，重启也记得",
      "spine.switchFailed": "切换失败：",
      "spine.on": "开",
      "spine.offShort": "关",
      "spine.reloadHint": "重新加载这个页面（桌面端 Ctrl+R 没绑，F12 开发者工具里也能刷）",
      "spine.languageSwitch": "切换语言（中文 / English）",
      "spine.isEnglish": "0",

      "spine.previewEnglish": "官方摘要原文是英文，面板不转述；正文看聊天里那张卡。",
      "spine.missing": "文件不在",
      "spine.knobs": "刀把",
      "spine.cutPoint": "切点",
      "spine.presetRecommended": "推荐档",
      "spine.presetRecommendedHint": "小刀 4.8 万起、净收益 8000、8 步回本；中刀 12 万起兜底；过 27 万用大刀压回约 16 万",
      "spine.presetCustom": "自定义档",
      "spine.presetAdd": "存为预设",
      "spine.presetAddHint": "把现在这套值存成一个自定义档，可以只给本会话、本工作区或全部会话用",
      "spine.presetFormTitle": "存成自定义档",
      "spine.presetNamePlaceholder": "档名，例如：夜间省流",
      "spine.presetScopeSession": "本会话",
      "spine.presetScopeWorkspace": "本工作区",
      "spine.presetScopeAll": "全部会话",
      "spine.presetScopeSessionHint": "只在这一条会话里用这套值，别的会话不受影响",
      "spine.presetScopeWorkspaceHint": "这个工作区里的所有会话都用这套值",
      "spine.presetScopeAllHint": "所有会话都用这套值（换工作区也带着）",
      "spine.presetWorkspaceUnknown": "当前工作区没认出来：工作区档暂时存不了，先选本会话或全部会话",
      "spine.presetSave": "存成新档",
      "spine.presetCancel": "取消",
      "spine.presetDelete": "删除这个档",
      "spine.presetDeleteAgain": "再点一次删除",
      "spine.presetClear": "取消套用",
      "spine.presetLayer": "当前生效",
      "spine.presetSaveTarget": "保存写回",
      "spine.presetFailed": "档位操作失败：",
      "spine.presetChipHint": "点一下套用，再点一下取消；",
      "spine.presetTagSession": "会话",
      "spine.presetTagWorkspace": "工作区",
      "spine.presetTagAll": "全部",
      "spine.knobsHint": "点开调刀把，改完点保存才生效",
      "spine.readOnly": "当前配置只读",
      "spine.dirLabel": "备份目录",
      "spine.colKind": "类型",
      "spine.colTokens": "切掉",
      "spine.colSeq": "事件号",
      "spine.colModel": "模型",
      "spine.colTime": "时间",
      "spine.colFiles": "文件",
      discard: "放弃修改",
      basic: "常用",
      advanced: "高级设置",
      save: "保存",
      saving: "保存中…",
      invalid: "请填有效数字；留空清除覆盖，使用环境变量或默认值。",
      unavailable: "当前配置不可写",
      saveFailed: "保存失败，修改已保留，请检查后重试。",
      overridden: "已覆盖",
      reset: "恢复默认",
      unavailableHost: "宿主没有提供这一项配置",
      "spine.scopeSession": "本会话",
      "spine.scopeAll": "全部会话",
      "spine.scopeSessionHint": "只看这一条会话切过什么",
      "spine.scopeAllHint": "按决策日志汇总所有会话 · 统计于",
      "spine.scopeHintNow": "本会话累计",
      "spine.scopeHintAll": "全部会话累计",
      "spine.scopeWorkspace": "当前工作区",
      "spine.scopeWorkspaceHint": "当前工作区的会话汇总 · 统计于",
      "spine.scopeHintWorkspace": "当前工作区累计",
      "spine.contextTitle": "上下文与缓存",
      "spine.contextSub": "整段会话 · {turns} 轮 {steps} 步",
      "spine.contextUsed": "上下文已用",
      "spine.contextSystem": "系统提示词",
      "spine.contextTools": "工具定义",
      "spine.contextMessages": "对话消息",
      "spine.contextNoData": "还没有上下文用量 — 这轮对话产生模型请求后，这里会显示窗口占用和缓存。",
      "spine.contextNoWindow": "模型窗口未知",
      "spine.contextApprox": "近似构成，不是计费数",
      "spine.cacheHit": "缓存命中",
      "spine.cacheHitHint": "整段会话累计 · 缓存读 ÷ 提示词",
      "spine.cacheRead": "缓存读",
      "spine.cacheUncached": "未命中输入",
      "spine.cacheWrite": "缓存写",
      "spine.cacheOutput": "输出",
      "spine.cacheEmpty": "暂无缓存数据",
      "spine.heatTitle": "活跃度",
      "spine.heatSub": "近 12 周每日用量 · {n} 天有记录",
      "spine.heatEmpty": "暂无活跃数据 — 会话产生模型请求后，这里会显示每日用量",
      "spine.heatLess": "少",
      "spine.heatMore": "多",
      "spine.heatTip": "{day} · {tokens} token · {requests} 次请求",
      "spine.heatTipCuts": "{day} · {tokens} token · {requests} 次请求 · 切了 {cuts} 刀",
      "spine.sessionsTitle": "会话排行",
      "spine.sessionsSub": "按切掉的 token 排 · 前 {n} 个",
      "spine.sessionsNone": "这个范围里还没有切过刀的会话。",
      "spine.untitled": "（无标题）",
      "spine.workspacesTitle": "工作区分布",
      "spine.workspacesSub": "{n} 个工作区",
      "spine.workspacesNone": "暂无工作区数据",
      "spine.unknownWorkspace": "未识别工作区",
      "spine.cutSessionsHint": "有压缩记录 {n} 个",
      "spine.loadingInsights": "正在汇总这个范围的会话…",
      "spine.insightsError": "汇总读不到：",
      "spine.insightsNeedsRestart": "工作区汇总要新版主程序：重启宿主后再看。",
      "spine.retry": "重试",
      "spine.sessionCuts": "{n} 刀",
      "spine.sessionCache": "缓存 {n}",
      "spine.workspaceSessions": "{n} 个会话",
      "spine.workspaceSaved": "切掉 {n}",
      "spine.weekday.0": "日",
      "spine.weekday.1": "一",
      "spine.weekday.2": "二",
      "spine.weekday.3": "三",
      "spine.weekday.4": "四",
      "spine.weekday.5": "五",
      "spine.weekday.6": "六",
      "spine.month.1": "1月",
      "spine.month.2": "2月",
      "spine.month.3": "3月",
      "spine.month.4": "4月",
      "spine.month.5": "5月",
      "spine.month.6": "6月",
      "spine.month.7": "7月",
      "spine.month.8": "8月",
      "spine.month.9": "9月",
      "spine.month.10": "10月",
      "spine.month.11": "11月",
      "spine.month.12": "12月",
      "spine.knifeSmall": "小刀",
      "spine.knifeMerge": "中刀",
      "spine.knifeBig": "大刀",
      "spine.knifeManual": "手动",
      "spine.knifeOfficial": "官方",
      "spine.knifePlugin": "旧卡片",
      "spine.knifeShortSmall": "小刀",
      "spine.knifeShortMerge": "中刀",
      "spine.knifeShortBig": "大刀",
      "spine.knifeShortOfficial": "官方",
      "spine.knifeShortPlugin": "旧卡",
      "spine.knifeBigHint": "本插件自己的大刀：切尾巴、保留前缀缓存（当前模型或本地脚本归纳）",
      "spine.knifeManualHint": "你自己按的压缩，既不是插件的刀，也不是宿主自动触发",
      "spine.knifeOfficialHint": "宿主自动触发的整段压缩（现在只在压力或溢出时兜底）",
      "spine.knifeStats": "刀法统计",
      "spine.colKnife": "刀法",
      "spine.colCount": "刀数",
      "spine.colSaved": "切掉",
      "spine.colShare": "占比",
      "spine.colAvg": "平均",
      "spine.knifeNote": "小刀、中刀、大刀都是本插件自己切的：大刀切尾巴、保留切点之前的前缀缓存，可用当前模型或本地脚本归纳；手动 = 你自己敲的 /compact；官方 = 宿主自动触发的整段压缩；旧卡片 = 早期没记刀名的卡。这个面板只做统计，压缩请直接在对话里发 /compact。",
      "spine.experimental": "实验性",
      "spine.lineClashHint": "中刀永远轮不到：中刀启用线必须低于大刀启用线，把中刀调低或大刀调高。当前",
      "spine.lineAutoHint": "刀线已自动咬合：",
      "spine.enableMid": "启用中刀（合并整张卡片）",
      "spine.groupSmallHint": "抢在官方压缩之前先切尾巴，一行内容都不丢。",
      "spine.groupMidHint": "小刀先试；小刀回本过不了时，把连续的老卡片并成一张本地卡（零模型）。中刀线、大刀线之间自动各留一刀上限，不会撞线。",
      "spine.groupBigHint": "大刀是自己切尾巴：过了线，保留切点之前的前缀缓存，只重写新卡和最近几轮（压回线的五分之三）。摘要谁写都行：当前模型（本地硬事实供参考）或零模型调用的本地脚本。启用线会自动和中刀线、停切线咬合。",
      "spine.scriptChoiceTitle": "大刀怎么归纳",
      "spine.groupScript": "本地脚本",
      "spine.groupScriptHint": "小刀、中刀、大刀的本地卡片都按这个版本生成。选优版不是改刀法，是改「预算里留哪几行」。",
      "spine.engineTitle": "本地脚本版本",
      "spine.engineStable": "稳定版",
      "spine.engineStableHint": "按原文顺序先到先得：结果可预期，但预算一满就丢后段的行。",
      "spine.engineExplore": "选优版",
      "spine.engineExploreHint": "按价值密度选行并去重：同样的预算优先保住报错、关键数字和你最后说的约束，同一段报错只留一条。",
      "spine.scriptModel": "当前模型",
      "spine.scriptLocal": "本地脚本",
      "spine.scriptModelHint": "用你当前正在用的模型给大刀切出来的那一段写摘要（不是 DeepSeek 官方账号的模型）：更连贯、更会取舍，会多发一次模型请求、有 LLM 成本；写前附一份本地算法抽出的硬事实参考。切片仍是我们做：前缀原样保留。",
      "spine.cutPointAdjust": "调整旋钮（展开后改值、保存）",
      "spine.openKnobs": "调整旋钮",
      "spine.subBack": "返回",
      "spine.moreInfo": "更多信息",
      "spine.diagTitle": "提交问题日志",
      "spine.diagCopy": "复制脱敏诊断",
      "spine.diagIssue": "去 GitHub 提 issue",
      "spine.diagHint": "诊断只读本机日志，附上全部切割参数、刀法统计与本地脚本卡片指标；已自动抹掉家目录、用户名、会话 id、token 与绝对路径，只有数字，不含聊天正文。复制后可自行删改再贴。",
      "spine.diagLoading": "收集中…",
      "spine.scriptLocalHint": "用本地脚本给大刀切出来的那一段出卡片：零模型调用、可按事件号回读核对；归纳能力弱于模型，卡片不完整时拒绝这一刀，不会偷偷改用模型。切片同样保留切点之前的前缀缓存。",
      "spine.scriptActive": "当前",
      "spine.scriptDraft": "改了要保存才生效",
      "spine.docs": "文档与出处",
      "spine.docsDesc": "版本、README、更新日志与仓库地址，就地预览或复制",
      "spine.docsHint": "点开看文档，或复制路径",
      "spine.docsReadme": "README",
      "spine.docsChangelog": "更新记录",
      "spine.newsEntry": "更新日志",
      "spine.newsTitle": "本版更新",
      "spine.newsHint": "",
      "spine.newsDismiss": "知道了",
      "spine.newsToggle": "点开看本版更新",
      "spine.newsOpen": "收起本版更新",
      "spine.newsUnavailable": "更新日志读不到，显示的是包内自带要点",
      "spine.newsCross": "这次是跨版本升级，下面几版都算新内容",
      "spine.newsHistory": "历史版本",
      "spine.newsHistoryHide": "收起历史版本",
      "spine.docsRepo": "仓库",
      "spine.docsIssues": "反馈",
      "spine.version": "版本",
      "spine.sponsorTag": "赞助",
      "spine.sponsorFold": "折叠",
      "spine.sponsorFoldHint": "收起赞助卡，版本更新前记住折叠状态",
      "spine.sponsorVerticalName": "腾讯云",
      "spine.sponsorExpandHint": "展开腾讯云赞助",
      "spine.sponsorOpenHint": "打开腾讯云新用户活动（赞助链接）",
      "spine.sponsorPre": "新用户低至",
      "spine.sponsorUnit": "元/年",
      "spine.sponsorChip1": "买1年送3个月",
      "spine.sponsorChip2": "3780元券包",
      "spine.sponsorCta": "去看看 ↗",
      "spine.updateAvailableHint": "发现新版本 v{v}，点击前往查看更新",
      "spine.debug": "调试信息",
      "spine.debugDesc": "目录、设置文件、刀法计数；报问题可一键复制脱敏诊断",
      "spine.debugHint": "默认收起",
      "spine.debugSid": "会话 ID",
      "spine.debugCounts": "计数",
      "spine.debugSettings": "生效设置",
      "spine.copyJson": "复制 JSON",
      "spine.copyCounts": "复制计数 JSON",
      "spine.copySettings": "复制设置 JSON",
      "spine.sessions": "会话数",
      "spine.sessionsHint": "有切刀记录的会话",
      "spine.since": "最早记录",
      "spine.generated": "统计于",
      "spine.attempts": "尝试",
      "spine.skipped": "跳过",
      "spine.failed": "失败",
      "spine.allEmpty": "还没有任何会话切过内容。",
      "spine.rangeLabel": "范围",
      "spine.usualLabel": "常用",
      "spine.zeroOff": "0 = 关",
      "spine.zeroPointer": "0 = 跟随一刀上限",
      "spine.presetSmallFirst": "小刀优先",
      "spine.presetSmallFirstHint": "小刀多切、中刀 20 万起兜底、大刀推迟到 60 万：细节更连续，上下文会更大",
      "spine.presetMidFirst": "中刀优先",
      "spine.presetMidFirstHint": "小刀克制、中刀 10 万起主动合并老卡、大刀 40 万兜底：优先用零模型合并压上下文",
      "spine.presetBigFirst": "大刀优先",
      "spine.presetBigFirstHint": "小刀克制、中刀 12 万起到 20 万、过 20 万就用大刀压回 12 万：上下文更小，细节靠摘要",
      "spine.presetDraftHint": "预设只填草稿，点保存才生效",
      "spine.expandRest": "展开其余",
      "spine.onlyRecent": "只看最近",
      "spine.enable": "启用",
      "spine.offState": "关",
      "spine.toggleHint": "勾上才生效；取消勾选 = 关",
      "spine.midWarnTitle": "中刀还没验收",
      "spine.midWarnBody": "它会把连续的老卡片并成一张，一次性重算几十 k 上下文。实测在真实会话里 16 次尝试全被拦下，一次都没落地；开了可能变慢，也可能切出更大的卡片。不建议日常开。",
      "spine.midWarnAck": "我明白风险，仍然要开启",
      "spine.midConfirm": "确认开启",
      "spine.midCancel": "先不改",
      "spine.valueOut": "当前值超出滑块范围，拖动会落回范围内",
      "spine.presetEntry": "预设接管",
      "spine.presetEntryHint": "看每个预设在用哪套压缩引擎",
    };
    const en = {
      takeoverPresets: "Replace the compaction engine in presets",
      takeoverHint: "Enter true/false, or a JSON array such as [\"standard\"] to limit this. When on, that row is replaced with this plugin; everything else in the preset stays untouched. Applies to presets loaded after saving; recreate existing sessions to pick it up.",
      takeoverArrayHint: "JSON array of preset IDs to limit this to, for example [\"standard\"]; true and false also work.",
      takeoverCheck: "Which engine each preset uses",
      takeoverCheckHint: "Each preset has a switch on the right: checked means this plugin compacts, unchecked means the official engine. Only that one row changes; the prompt, tools and skills stay as they are.",
      takeoverCheckRun: "Check again",
      takeoverCheckBusy: "Checking...",
      takeoverCheckFix: "Swap to this plugin",
      takeoverCheckOk: "This plugin",
      takeoverCheckMiss: "Official",
      takeoverCheckEmpty: "No presets were found yet.",
      takeoverCheckOffline: "This host version does not list presets; you can ignore this block.",
      takeoverCheckFixed: "Presets swapped",
      takeoverCheckNothing: "Every preset already uses this plugin.",
      takeoverToggleHint: "Click to switch: on = this preset uses this plugin, off = back to the official engine",
      takeoverOnText: "This plugin",
      takeoverOffText: "Official",
      takeoverOffNote: "Switched back to the official compaction",
      takeoverHeldNote: "Left off by hand",
      summary: "cuts at 20000, keeps 3 rounds, stops at 650000",
      "tab.spine": "Compaction",
      "spine.saved": "Cut so far",
      "spine.savedHint": "replaced tokens",
      "spine.cumSaved": "Net saved (est.)",
      "spine.cumSavedHint": "after summaries + misses",
      "spine.cumSavedFormula": "Net saved (est., uncached-input-equivalent tokens) ≈ Σ per cut [(before − after) × later model requests × the model's cache-read ratio − post-cut extra misses × (1 − cache-read ratio) − summary cost]. Priced per current model (uncached input 1×; cache read, cache write, output priced separately); unknown models fall back to cache read 0.1×, cache write 1×, output 4×. Real usage wins when logged; not a bill.",
      "spine.cumSavedFormulaDynamic": "Net saved (est., uncached-input-equivalent tokens) ≈ Σ per cut [(before − after) × later model requests × cache read {cr} − post-cut extra misses × (1 − {cr}) − summary cost]. Current model {model} (uncached input 1×): cache read {cr}×, cache write {cw}×, output {out}×; source: {source}. Summary cost with real usage = uncached input×1 + cache read×{cr} + cache write×{cw} + output×{out}; old cuts without usage are estimated as (prefix + span)×cache read {cr} + new card×output {out}. Real usage cuts {usage}, estimated cuts {estimated}; not a bill.",
      "spine.cumSavedFormulaMixed": "Net saved (est., uncached-input-equivalent tokens) ≈ Σ per cut [(before − after) × later model requests × that cut's model cache-read ratio − post-cut extra misses × (1 − cache-read ratio) − summary cost at that model's prices]. Several models were used in this session; each cut is priced with its own model: {models}. Real usage wins; not a bill.",
      "spine.cumSavedFormulaAgg": "Net saved (est., uncached-input-equivalent tokens) ≈ each session priced with its own model: Σ per cut [(before − after) × later model requests × that cut's model cache-read ratio − post-cut extra misses × (1 − cache-read ratio) − summary cost (uncached input, cache read, cache write and output priced separately)]. Unknown models fall back to cache read 0.1×, cache write 1×, output 4×. Real usage wins; not a bill.",
      "spine.priceSource.billing": "local billing regression",
      "spine.priceSource.priceList": "model price list",
      "spine.priceSource.fallback": "unknown-model fallback",
      "spine.unknownModel": "unknown model",
      "spine.count": "Cuts",
      "spine.mine": "Our cards",
      "spine.official": "Official cards",
      "spine.average": "avg",
      "spine.biggest": "Largest cut",
      "spine.topKnife": "Top knife",
      "spine.last": "Last cut",
      "spine.none": "none yet",
      "spine.tokensShort": "tokens",
      "spine.cutsUnit": "cuts",
      "spine.composition": "Composition",
      "spine.byKind": "By kind",
      "spine.byTime": "By time",
      "spine.avgPerCut": "Avg per cut",
      "spine.avgPerCutHint": "total cut ÷ cuts",
      "spine.timeline": "Cut timeline",
      "spine.empty": "Nothing has been cut yet. Once the context grows, the first cut appears here.",
      "spine.unavailable": "The host does not serve compaction stats (plugin not active, or an older host).",
      "spine.error": "Panel render failed: ",
      "spine.kindMine": "knife",
      "spine.kindOfficial": "official",
      "spine.files": "Backup files",
      "spine.filesShort": "files",
      "spine.noFiles": "This cut kept no backup file.",
      "spine.copy": "Copy",
      "spine.copyDir": "Copy folder",
      "spine.open": "Open",
      "spine.reveal": "Reveal",
      "spine.openOk": "Opened",
      "spine.openFail": "Cannot open; path copied",
      "spine.preview": "Preview",
      "spine.previewLoading": "Reading…",
      "spine.previewTruncated": "Showing the first 40k characters; open the file for the rest.",
      "spine.previewFailed": "Cannot read: ",
      "spine.copyPath": "Copy path",
      "spine.cfgLoading": "Connecting to the settings channel…",
      "spine.cfgDown": "Settings channel unavailable: ",
      "spine.cfgReady": "Settings channel ready",
      "spine.savedAt": "Saved",
      "spine.saveFailed": "Save failed: ",
      "spine.draftPending": "Draft not saved yet",
      "spine.cfgFixed": "This field is pinned by the profile config; editing the file has no effect",
      "spine.fixedTag": "pinned",
      "spine.cfgFallback": "using the host settings form; restart DSH to switch to direct file writes",
      "spine.hostRefused": "the host rejected this write",
      "spine.settingsFile": "Settings file",
      "spine.cfgChannel": "Settings channel",
      "spine.channelFile": "direct file write",
      "spine.channelDown": "down",
      "spine.reloadPage": "Reload",
      "spine.switchSession": "This session",
      "spine.switchAll": "All sessions",
      "spine.switchHint": "Turned off, this scope stops using the small/merge/big cuts and stops asking for official compaction; applies next turn and survives restarts",
      "spine.switchFailed": "Switch failed: ",
      "spine.on": "on",
      "spine.offShort": "off",
      "spine.reloadHint": "Reload this page (Desktop does not bind Ctrl+R)",
      "spine.languageSwitch": "Switch language (中文 / English)",
      "spine.isEnglish": "1",

      "spine.previewEnglish": "Official summaries are English; read the card in the chat.",
      "spine.missing": "Missing",
      "spine.knobs": "Knobs",
      "spine.cutPoint": "Cut points",
      "spine.presetRecommended": "Recommended",
      "spine.presetRecommendedHint": "Small cuts from 48k (net gain 8000, 8 cost steps); merge from 120k as fallback; big cut at 270k back to ~162k",
      "spine.presetCustom": "Custom",
      "spine.presetAdd": "Save preset",
      "spine.presetAddHint": "Save the current values as a custom preset for this session, this workspace, or all sessions",
      "spine.presetFormTitle": "Save as custom preset",
      "spine.presetNamePlaceholder": "Name, e.g. night mode",
      "spine.presetScopeSession": "This session",
      "spine.presetScopeWorkspace": "This workspace",
      "spine.presetScopeAll": "All sessions",
      "spine.presetScopeSessionHint": "Only this session uses these values; other sessions stay untouched",
      "spine.presetScopeWorkspaceHint": "Every session in this workspace uses these values",
      "spine.presetScopeAllHint": "Every session uses these values",
      "spine.presetWorkspaceUnknown": "Workspace not recognised, so workspace presets are unavailable; pick this session or all sessions",
      "spine.presetSave": "Save preset",
      "spine.presetCancel": "Cancel",
      "spine.presetDelete": "Delete this preset",
      "spine.presetDeleteAgain": "Click again to delete",
      "spine.presetClear": "Clear",
      "spine.presetLayer": "Active",
      "spine.presetSaveTarget": "Save writes to",
      "spine.presetFailed": "Preset failed: ",
      "spine.presetChipHint": "Click to apply, click again to clear;",
      "spine.presetTagSession": "session",
      "spine.presetTagWorkspace": "workspace",
      "spine.presetTagAll": "all",
      "spine.knobsHint": "Expand to tune, then save",
      "spine.readOnly": "Configuration is read-only",
      "spine.dirLabel": "Backup folder",
      "spine.colKind": "kind",
      "spine.colTokens": "cut",
      "spine.colSeq": "seq",
      "spine.colModel": "model",
      "spine.colTime": "time",
      "spine.colFiles": "files",
      discard: "Discard",
      basic: "Common",
      advanced: "Advanced",
      save: "Save",
      saving: "Saving…",
      invalid: "Enter a valid number; leave blank to use the environment or default.",
      unavailable: "Configuration is not writable",
      saveFailed: "Save failed; your edits have been kept.",
      overridden: "Overridden",
      reset: "Reset to default",
      unavailableHost: "The host does not serve this namespace",
      "spine.scopeSession": "This session",
      "spine.scopeAll": "All sessions",
      "spine.scopeSessionHint": "What this session cut",
      "spine.scopeAllHint": "Aggregated from the decision log · as of",
      "spine.scopeHintNow": "This session",
      "spine.scopeHintAll": "All sessions",
      "spine.scopeWorkspace": "This workspace",
      "spine.scopeWorkspaceHint": "Sessions in this workspace · as of",
      "spine.scopeHintWorkspace": "This workspace",
      "spine.contextTitle": "Context & cache",
      "spine.contextSub": "Whole session · {turns} turns {steps} steps",
      "spine.contextUsed": "Context used",
      "spine.contextSystem": "System prompt",
      "spine.contextTools": "Tool definitions",
      "spine.contextMessages": "Conversation",
      "spine.contextNoData": "No context usage yet — window occupancy and cache appear after a model request.",
      "spine.contextNoWindow": "Context window unknown",
      "spine.contextApprox": "Approximate composition, not billed",
      "spine.cacheHit": "Cache hit",
      "spine.cacheHitHint": "Whole session · cache read ÷ prompt",
      "spine.cacheRead": "Cache read",
      "spine.cacheUncached": "Uncached input",
      "spine.cacheWrite": "Cache write",
      "spine.cacheOutput": "Output",
      "spine.cacheEmpty": "No cache data yet",
      "spine.heatTitle": "Activity",
      "spine.heatSub": "Last 12 weeks · {n} active days",
      "spine.heatEmpty": "No activity yet — daily usage appears after model requests",
      "spine.heatLess": "Less",
      "spine.heatMore": "More",
      "spine.heatTip": "{day} · {tokens} tokens · {requests} requests",
      "spine.heatTipCuts": "{day} · {tokens} tokens · {requests} requests · {cuts} cuts",
      "spine.sessionsTitle": "Sessions",
      "spine.sessionsSub": "Ranked by tokens cut · top {n}",
      "spine.sessionsNone": "No sessions with cuts in this scope yet.",
      "spine.untitled": "(untitled)",
      "spine.workspacesTitle": "Workspaces",
      "spine.workspacesSub": "{n} workspaces",
      "spine.workspacesNone": "No workspace data yet",
      "spine.unknownWorkspace": "Unknown workspace",
      "spine.cutSessionsHint": "{n} with cuts",
      "spine.loadingInsights": "Summing up sessions in this scope…",
      "spine.insightsError": "Could not read the summary: ",
      "spine.insightsNeedsRestart": "Workspace summary needs the updated host — restart DeepSeek Harness to see it.",
      "spine.retry": "Retry",
      "spine.sessionCuts": "{n} cuts",
      "spine.sessionCache": "cache {n}",
      "spine.workspaceSessions": "{n} sessions",
      "spine.workspaceSaved": "cut {n}",
      "spine.weekday.0": "Sun",
      "spine.weekday.1": "Mon",
      "spine.weekday.2": "Tue",
      "spine.weekday.3": "Wed",
      "spine.weekday.4": "Thu",
      "spine.weekday.5": "Fri",
      "spine.weekday.6": "Sat",
      "spine.month.1": "Jan",
      "spine.month.2": "Feb",
      "spine.month.3": "Mar",
      "spine.month.4": "Apr",
      "spine.month.5": "May",
      "spine.month.6": "Jun",
      "spine.month.7": "Jul",
      "spine.month.8": "Aug",
      "spine.month.9": "Sep",
      "spine.month.10": "Oct",
      "spine.month.11": "Nov",
      "spine.month.12": "Dec",
      "spine.knifeSmall": "Small cut",
      "spine.knifeMerge": "Merge cut",
      "spine.knifeBig": "Big cut",
      "spine.knifeManual": "Manual",
      "spine.knifeOfficial": "Official",
      "spine.knifePlugin": "Legacy card",
      "spine.knifeShortSmall": "small",
      "spine.knifeShortMerge": "merge",
      "spine.knifeShortBig": "big",
      "spine.knifeShortOfficial": "official",
      "spine.knifeShortPlugin": "legacy",
      "spine.knifeBigHint": "Our own big cut: cuts the tail and keeps the prefix cache (summarised by your current model or a local script)",
      "spine.scriptChoiceTitle": "How the big cut summarizes",
      "spine.groupScript": "Local script",
      "spine.groupScriptHint": "Every local card (small, merge, big cut) follows this version. It changes which lines survive the budget, not the knives.",
      "spine.engineTitle": "Local script version",
      "spine.engineStable": "Stable",
      "spine.engineStableHint": "First come, first kept: predictable, but later lines get dropped once the budget fills.",
      "spine.engineExplore": "Best-kept",
      "spine.engineExploreHint": "Value-density selection with de-duplication: the same budget favours failures, key numbers and your latest constraints; near-duplicate errors appear once.",
      "spine.scriptModel": "Current model",
      "spine.scriptLocal": "Local script",
      "spine.scriptModelHint": "The model you are currently using summarises just the span the big cut selected (not a DeepSeek official-account model). More coherent and selective, but makes one extra LLM request and gets a local hard-facts reference; the prefix stays untouched.",
      "spine.cutPointAdjust": "Adjust knobs (expand to edit and save)",
      "spine.openKnobs": "Adjust knobs",
      "spine.subBack": "Back",
      "spine.moreInfo": "More",
      "spine.diagTitle": "Report a problem",
      "spine.diagCopy": "Copy sanitized diagnostics",
      "spine.diagIssue": "Open a GitHub issue",
      "spine.diagHint": "Diagnostics include every cutting parameter, per-knife stats and local-script card metrics, all sanitized: home directory, user name, session ids, tokens and absolute paths are stripped. Edit before posting.",
      "spine.diagLoading": "Collecting…",
      "spine.scriptLocalHint": "A local script builds the card for the span the big cut selected: zero model calls, seq-based recall. Less semantic; an incomplete card is refused and never falls back to the model silently. The prefix before the cut stays cached.",
      "spine.scriptActive": "Active",
      "spine.scriptDraft": "Saved only after you save",
      "spine.knifeManualHint": "You ran /compact yourself: neither a plugin cut nor host auto-compaction",
      "spine.knifeOfficialHint": "Native full compaction triggered by the host itself (now only an emergency fallback)",
      "spine.knifeStats": "Knife stats",
      "spine.colKnife": "knife",
      "spine.colCount": "cuts",
      "spine.colSaved": "cut",
      "spine.colShare": "share",
      "spine.colAvg": "avg",
      "spine.knifeNote": "Small, merge, and big cuts are all ours: the big cut takes the tail and keeps the prefix cache, summarised by your current model or a local script. Manual = a /compact you ran yourself; official = native full compaction; legacy = early cards without a knife label.",
      "spine.experimental": "experimental",
      "spine.lineClashHint": "The merge cut never gets a turn: it must start below the big-knife line — lower it or raise the big-knife line. Current",
      "spine.lineAutoHint": "Knife lines auto-fitted:",
      "spine.enableMid": "Enable the merge cut (joins whole cards)",
      "spine.groupSmallHint": "Cuts the tail before official compaction, dropping nothing.",
      "spine.groupMidHint": "Small cuts try first; when they do not pay back, joins consecutive old cards into one local zero-model card. The merge, big-knife and stop lines keep one whole max cut of space between them, so they cannot clash.",
      "spine.groupBigHint": "The big cut is ours: once past the line it keeps the prefix cache and rewrites only a new card plus recent rounds (down to 60% of the line). Your current model (with a local hard-facts reference) or a zero-LLM local script writes the summary. Its line locks to the merge and stop lines.",
      "spine.docs": "Docs",
      "spine.docsDesc": "Version, README, changelog and repo links, in place",
      "spine.docsHint": "open or copy a path",
      "spine.docsReadme": "README",
      "spine.docsChangelog": "Changelog",
      "spine.newsEntry": "Changelog",
      "spine.newsTitle": "What's new",
      "spine.newsHint": "",
      "spine.newsDismiss": "Got it",
      "spine.newsToggle": "open what's new",
      "spine.newsOpen": "hide what's new",
      "spine.newsUnavailable": "changelog unreadable; showing the digest bundled in the client",
      "spine.newsCross": "Several versions behind: every entry below is new",
      "spine.newsHistory": "Older versions",
      "spine.newsHistoryHide": "Hide older versions",
      "spine.docsRepo": "Repo",
      "spine.docsIssues": "Issues",
      "spine.version": "Version",
      "spine.sponsorTag": "Sponsor",
      "spine.sponsorFold": "Collapse",
      "spine.sponsorFoldHint": "Collapse sponsor card; stays collapsed until the plugin version updates",
      "spine.sponsorVerticalName": "",
      "spine.sponsorExpandHint": "Expand Tencent Cloud sponsor",
      "spine.sponsorOpenHint": "Open Tencent Cloud new-user offer (sponsored link)",
      "spine.sponsorPre": "New users from",
      "spine.sponsorUnit": "CNY/yr",
      "spine.sponsorChip1": "Buy 1 yr get 3 mo",
      "spine.sponsorChip2": "¥3780 coupons",
      "spine.sponsorCta": "View ↗",
      "spine.updateAvailableHint": "New version v{v} available — click to view update",
      "spine.debug": "Debug info",
      "spine.debugDesc": "Paths, settings file and knife counters; copy a sanitized report",
      "spine.debugHint": "collapsed by default",
      "spine.debugSid": "Session ID",
      "spine.debugCounts": "Counters",
      "spine.debugSettings": "Effective settings",
      "spine.copyJson": "Copy JSON",
      "spine.copyCounts": "Copy counter JSON",
      "spine.copySettings": "Copy settings JSON",
      "spine.sessions": "Sessions",
      "spine.sessionsHint": "sessions with cuts",
      "spine.since": "Since",
      "spine.generated": "as of",
      "spine.attempts": "Attempts",
      "spine.skipped": "skipped",
      "spine.failed": "failed",
      "spine.allEmpty": "No session has cut anything yet.",
      "spine.rangeLabel": "range",
      "spine.usualLabel": "typical",
      "spine.zeroOff": "0 = off",
      "spine.zeroPointer": "0 = follow the knife cap",
      "spine.presetSmallFirst": "Small first",
      "spine.presetSmallFirstHint": "More small cuts, merge from 200k as fallback, big cut delayed to 600k: more continuity, bigger context",
      "spine.presetMidFirst": "Merge first",
      "spine.presetMidFirstHint": "Restrained small cuts, merge from 100k, big cut at 400k: prefer zero-model card merges to hold context down",
      "spine.presetBigFirst": "Big first",
      "spine.presetBigFirstHint": "Restrained small cuts, merge 120k–200k, big cut at 200k back to 120k: lower context, details via summary",
      "spine.presetDraftHint": "Presets only fill the draft; save to apply",
      "spine.expandRest": "Show the other",
      "spine.onlyRecent": "Only the newest",
      "spine.enable": "on",
      "spine.offState": "off",
      "spine.toggleHint": "Check to use it; uncheck to turn it off",
      "spine.midWarnTitle": "The merge cut is unproven",
      "spine.midWarnBody": "It joins consecutive old cards into one and recomputes tens of thousands of tokens at once. In real sessions all 16 attempts were blocked and it never fired; it can slow turns down or produce a bigger card. Not recommended for daily use.",
      "spine.midWarnAck": "I understand the risk and still want it on",
      "spine.midConfirm": "Turn on",
      "spine.midCancel": "Not now",
      "spine.valueOut": "The current value is outside the slider range; dragging clamps it",
      "spine.presetEntry": "Presets",
      "spine.presetEntryHint": "See which compaction engine each preset uses",
    };

    const SPINE_KEY = "spine.cuts";
    const SPINE_CSS = [
      ".sp-root{box-sizing:border-box;height:100%;min-height:0;flex:1 1 auto;overflow-y:auto;padding:12px 14px 24px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.5;--sp-tint:color-mix(in srgb,var(--dsw-alias-label-primary) 5%,transparent);--sp-tint-2:color-mix(in srgb,var(--dsw-alias-label-primary) 9%,transparent)}",
      "[data-conversation-scroll]:has([data-spine-cover])>[data-composer-seat]{display:none!important}",
      "body:not([data-ds-dark-theme]) .sp-root{--sp-scrim:rgba(15,17,21,.18);--sp-seam:rgba(15,17,21,.22);--sp-dot-ring:rgba(255,255,255,.55);--sp-dot-shade:rgba(15,17,21,.18);--sp-dot-drop:rgba(15,17,21,.22)}",
      "body[data-ds-dark-theme] .sp-root{--sp-dot-ring:rgba(255,255,255,.28);--sp-dot-shade:rgba(0,0,0,.4);--sp-dot-drop:rgba(0,0,0,.5)}",
      ".sp-topbar{display:flex;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:nowrap}",
      ".sp-topbar>*{flex:none}",
      ".sp-scope{display:inline-flex;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;overflow:hidden;background:var(--dsw-alias-bg-layer-2)}",
      ".sp-docrow>.sp-path{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:block}",
      ".sp-scope-btn{font:inherit;font-size:12px;padding:3px 13px;border:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}",
      ".sp-scope-btn[data-on='1']{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);font-weight:600}",
      ".sp-topbar-sub{margin-left:auto;min-width:0;flex:1 1 0;text-align:right;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}",
      ".sp-topbar-reload{flex:none;font-size:11px;padding:2px 8px}",
".sp-lang-btn{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;padding:0;margin:0;flex:none;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer}",
      ".sp-lang-btn:hover{background:var(--sp-tint,var(--dsw-alias-bg-layer-2))}",
      ".sp-version{flex:none;font-size:11px;font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l1);border-radius:999px;background:transparent;cursor:pointer;font-family:inherit;padding:1px 8px;background:var(--dsw-alias-bg-layer-2)}",
      ".sp-master{display:inline-flex;align-items:center;gap:6px;font-size:11px;color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;padding:2px 10px;background:var(--dsw-alias-bg-layer-2);cursor:pointer;user-select:none}",
      ".sp-master-on{color:var(--dsw-alias-label-primary)}",
      ".sp-master:not(.sp-master-on){border-color:var(--dsw-alias-state-warning-primary,var(--dsw-alias-border-l1))}",
      ".sp-master-state{font-weight:600;font-variant-numeric:tabular-nums}",
      ".sp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(106px,1fr));gap:6px;margin-bottom:8px}",
      ".sp-kpi{background:var(--sp-tint,var(--dsw-alias-bg-layer-1));border:1px solid var(--dsw-alias-border-l2);border-radius:9px;padding:6px 9px;min-width:0}",
      ".sp-kpi-label{font-size:11px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".sp-kpi-value{font-size:19px;font-weight:600;font-variant-numeric:tabular-nums;margin-top:1px;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".sp-kpi{container-type:inline-size}",
      "@container (max-width:150px){.sp-kpi-value{font-size:15px}}",
      "@container (max-width:120px){.sp-kpi-value{font-size:13px;letter-spacing:-.02em}}",
      ".sp-kpi-hint{font-size:11px;line-height:1.35;color:var(--dsw-alias-label-secondary);margin-top:1px;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow-wrap:anywhere}",
      ".sp-card{background:var(--sp-tint,var(--dsw-alias-bg-layer-1));border:1px solid var(--dsw-alias-border-l2);border-radius:10px;padding:8px 10px;margin-bottom:8px}",
      ".sp-tk-entry{font-size:11px;padding:2px 9px}",
      ".sp-tk-entry-on{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);font-weight:600}",
      ".sp-tk-card{background:color-mix(in srgb,var(--dsw-alias-label-primary) 4%,transparent);border:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 10%,transparent);border-radius:14px;padding:8px 16px}",
      ".sp-details[data-sub='presets'][open] .sp-tk-card{border:0;background:transparent;border-radius:0;padding:0}",
      ".sp-tk-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:2px 0}",
      ".sp-tk-head strong{font-size:11px;font-weight:600;letter-spacing:.08em;color:var(--dsw-alias-label-secondary)}",
      ".sp-tk-head .sp-btn{font-size:11px;padding:2px 10px}",
      ".sp-tk-actions{margin-left:auto;display:flex;align-items:center;gap:8px}",
      ".sp-tk-hint{margin:2px 0 4px;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary)}",
      ".sp-tk-note{margin:4px 0;font-size:12px;line-height:1.45;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}",
      ".sp-tk-note[data-bad='1']{color:var(--dsw-alias-state-danger-primary,var(--dsw-alias-state-warning-primary))}",
      ".sp-tk-note[data-ok='1']{color:var(--dsw-alias-state-success-primary,var(--dsw-alias-label-primary))}",
      ".sp-tk-list{display:flex;flex-direction:column}",
      ".sp-tk-row{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid color-mix(in srgb,var(--dsw-alias-label-primary) 8%,transparent)}",
      ".sp-tk-row:last-child{border-bottom:0}",
      ".sp-tk-meta{flex:1 1 auto;min-width:0}",
      ".sp-tk-meta b{display:block;font-size:13px;font-weight:600;line-height:1.45;color:var(--dsw-alias-label-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".sp-tk-id{display:block;font-size:11px;line-height:1.4;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".sp-tk-state{flex:0 0 auto;font-size:11px;color:var(--dsw-alias-label-secondary);transition:color .24s ease}",
      ".sp-tk-row-on .sp-tk-state{color:var(--dsw-alias-label-primary)}",
      ".sp-tgl{flex:0 0 auto;position:relative;width:44px;height:26px;border:0;padding:0;border-radius:999px;cursor:pointer;background:color-mix(in srgb,var(--dsw-alias-label-primary) 14%,transparent);transition:background .26s ease,transform .12s ease}",
      ".sp-tgl::after{content:'';position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:var(--dsw-alias-bg-layer-1);box-shadow:0 1px 3px color-mix(in srgb,var(--dsw-alias-label-primary) 30%,transparent);transition:transform .3s cubic-bezier(.34,1.56,.64,1),background .26s ease}",
      ".sp-tgl-on{background:var(--dsw-alias-button-primary-fill)}",
      ".sp-tgl-on::after{transform:translateX(18px)}",
      ".sp-tgl:active{transform:scale(.96)}",
      ".sp-tgl:focus-visible{outline:2px solid color-mix(in srgb,var(--dsw-alias-button-primary-fill) 45%,transparent);outline-offset:3px}",
      ".sp-detail>.sp-sub-close{align-self:start;justify-self:start;width:auto}",
      "@media (prefers-reduced-motion:reduce){.sp-tgl,.sp-tgl::after,.sp-tk-state{transition:none}}",
      ".sp-duo{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,0.85fr);gap:8px;margin-bottom:8px;align-items:stretch}",
      ".sp-duo>.sp-card{margin-bottom:0}",
      ".sp-duo-col{display:grid;gap:8px;align-content:stretch;min-width:0}",
      ".sp-duo-col.sp-duo-fill{grid-template-rows:auto 1fr}",
      ".sp-entry-row{display:grid;grid-template-rows:1fr 1fr;gap:8px;align-self:stretch}",
      ".sp-card-open{display:block;width:100%;font:inherit;text-align:left;color:inherit;cursor:pointer}",
      ".sp-card-open:hover{background:var(--dsw-alias-interactive-bg-hover)}",
      ".sp-knobs-open{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:8px;font-size:11px;color:var(--dsw-alias-label-secondary)}",
      ".sp-entry-card{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;font:inherit;color:var(--dsw-alias-label-primary);text-align:left;cursor:pointer;margin-bottom:0;padding:10px 12px}",
      ".sp-entry-mini{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;height:100%;font:inherit;font-size:12px;color:var(--dsw-alias-label-primary);text-align:left;cursor:pointer;padding:8px 11px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--sp-tint,var(--dsw-alias-bg-layer-2));transition:border-color .12s ease,background .12s ease}",
      ".sp-entry-mini:hover{border-color:var(--dsw-alias-label-secondary);background:var(--sp-tint-2,var(--dsw-alias-interactive-bg-hover))}",
      ".sp-entry-mini:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#6F9FE8);outline-offset:1px}",
      ".sp-entry-bar{flex:0 0 auto;width:3px;align-self:stretch;border-radius:2px;background:var(--sp-entry-accent,var(--dsw-alias-label-secondary));opacity:.85}",
      ".sp-entry-mini[data-tone='debug']{--sp-entry-accent:#E0A35E}",
      ".sp-entry-mini[data-tone='docs']{--sp-entry-accent:#6F9FE8}",
      ".sp-entry-text{display:flex;flex-direction:column;gap:3px;min-width:0;flex:1 1 auto}",
      ".sp-entry-desc{font-size:11px;line-height:1.45;color:var(--dsw-alias-label-secondary)}",

      ".sp-entry-card:hover{background:var(--dsw-alias-interactive-bg-hover)}",
      ".sp-entry-card:disabled{opacity:.55;cursor:default}",
      ".sp-duo-col>.sp-card{margin-bottom:0}",
      ".sp-details[data-sub][open]{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:82;width:min(860px,calc(100vw - 40px));max-height:min(82vh,820px);overflow:auto;margin:0;padding:12px 14px 14px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);border-radius:12px;box-shadow:0 18px 44px rgba(0,0,0,.34)}",
      ".sp-sub-close{display:inline-flex;align-items:center;gap:6px;margin:2px 0 8px}",
      ".sp-sub-scrim{position:fixed;inset:0;z-index:81;background:var(--sp-scrim,rgba(0,0,0,.32))}",
      ".sp-modal-only:not([open]){display:none}",
      ".sp-entries{display:grid;gap:6px}",
      ".sp-entry{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;padding:6px 9px}",
      ".sp-entry-name{font-size:12px;color:var(--dsw-alias-label-primary)}",
      ".sp-entry-hint{font-size:11px;color:var(--dsw-alias-label-secondary)}",
      ".sp-strategy{font-size:11px;line-height:1.65;color:var(--dsw-alias-label-secondary);margin:2px 0 6px}",
      ".sp-knobs-summary{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--dsw-alias-label-secondary);cursor:pointer;list-style:none;padding:2px 0}",
      ".sp-knobs-summary::-webkit-details-marker{display:none}",
      "@media (max-width:760px){.sp-duo{grid-template-columns:1fr}}",
      ".sp-card-title{display:flex;align-items:center;gap:8px;font-weight:600;margin-bottom:6px}",
      ".sp-card-sub{margin-left:auto;font-weight:400;font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}",
      ".sp-bar{display:flex;gap:2px;height:22px;border-radius:6px;overflow:hidden;background:var(--dsw-alias-bg-layer-2)}",
      ".sp-seg-toggle{display:inline-flex;border:1px solid var(--dsw-alias-border-l2);border-radius:7px;overflow:hidden;background:var(--sp-tint,var(--dsw-alias-bg-layer-2));margin-left:10px}",
      ".sp-seg-btn{font:inherit;font-size:11px;line-height:1;padding:3px 9px;border:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;white-space:nowrap}",
      ".sp-seg-btn:hover{color:var(--dsw-alias-label-primary)}",
      ".sp-seg-btn-on{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-label-primary-foreground);font-weight:600}",
      ".sp-seg-btn-on:hover{color:var(--dsw-alias-label-primary-foreground)}",
      ".sp-seg{height:100%;min-width:2px}",
      ".sp-bar-cut{gap:0}",
      ".sp-bar-cut .sp-seg{flex-shrink:1;box-shadow:inset -1px 0 0 var(--sp-seam,rgba(0,0,0,.45))}",
      ".sp-bar-cut .sp-seg:last-child{box-shadow:none}",
      ".sp-bar-cut .sp-seg-first{margin-left:2px}",
      ".sp-seg:hover{opacity:.72}",
      ".sp-legend{display:flex;flex-wrap:wrap;gap:12px 16px;font-size:11px;color:var(--dsw-alias-label-secondary);margin-top:8px;font-variant-numeric:tabular-nums}",
      ".sp-dot{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px;vertical-align:middle;box-shadow:inset 0 1px 0 var(--sp-dot-ring,rgba(255,255,255,.45)),inset 0 -1px 0 var(--sp-dot-shade,rgba(0,0,0,.22)),0 1px 2px var(--sp-dot-drop,rgba(15,17,21,.28))}",
      ".sp-thead,.sp-trow{display:grid;grid-template-columns:1fr 58px 78px 58px 66px;gap:8px;align-items:center;padding:4px 6px}",
      ".sp-thead{font-size:11px;letter-spacing:.02em;text-transform:uppercase;color:var(--dsw-alias-label-secondary);border-bottom:1px solid var(--dsw-alias-border-l2);margin-bottom:2px}",
      ".sp-trow{font-size:12.5px;border-radius:6px}",
      ".sp-trow:hover{background:var(--dsw-alias-interactive-bg-hover)}",
      ".sp-trow-off{opacity:.55}",
      ".sp-knife{display:flex;align-items:center;min-width:0}",
      ".sp-head{display:grid;grid-template-columns:16px 74px 88px 56px 1fr 92px 26px 12px;gap:10px;padding:0 6px 4px;font-size:11px;letter-spacing:.02em;text-transform:uppercase;color:var(--dsw-alias-label-secondary)}",
      ".sp-row{display:grid;grid-template-columns:16px 74px 88px 56px 1fr 92px 26px 12px;gap:10px;align-items:center;padding:1px 6px;border-radius:6px;font-size:11.5px;line-height:1.6}",
      ".sp-cell-time{white-space:nowrap;font-variant-numeric:tabular-nums}",
      ".sp-scroll-tall{max-height:420px;overflow-y:auto;overscroll-behavior:contain}",
      ".sp-tl-more{display:flex;justify-content:center;margin-top:6px}",
      ".sp-head>span,.sp-row>span,.sp-trow>span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".sp-row:hover{background:var(--dsw-alias-interactive-bg-hover)}",
      ".sp-badge{font-size:11px;line-height:18px;padding:0 7px;border-radius:999px;border:1px solid;text-align:center;white-space:nowrap;font-weight:600;background:color-mix(in srgb,currentColor 14%,transparent)}",
      ".sp-mono{font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-variant-numeric:tabular-nums}",
      ".sp-num{text-align:right;font-variant-numeric:tabular-nums}",
      ".sp-dim{color:var(--dsw-alias-label-secondary)}",
      ".sp-details summary{list-style:none;cursor:pointer}",
      ".sp-chev{display:inline-block;width:12px;flex:0 0 auto;text-align:center;font-size:11px;line-height:1;color:var(--dsw-alias-label-secondary);transition:transform .12s ease}",
      ".sp-details[open]>summary .sp-chev{transform:rotate(90deg)}",
      ".sp-details summary:hover .sp-chev{color:var(--dsw-alias-label-primary)}",
      ".sp-dbg-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary);margin-top:6px}",
      ".sp-dbg-line{font-size:11.5px;margin:2px 0 0}",
      ".sp-dbg-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:2px 14px;font-size:11px}",
      ".sp-dbg-row{display:flex;justify-content:space-between;gap:8px;padding:1px 0;border-bottom:1px dashed var(--dsw-alias-border-l2)}",
      ".sp-dbg-row>span:first-child{color:var(--dsw-alias-label-secondary)}",
      ".sp-dbg-row>span:last-child{font-variant-numeric:tabular-nums}",
      ".sp-details summary::-webkit-details-marker{display:none}",
      ".sp-detail{display:grid;gap:6px;padding:6px 8px 8px;border-top:1px dashed var(--dsw-alias-border-l2)}",
      ".sp-preview{margin:0;font-size:11.5px;line-height:1.6;color:var(--dsw-alias-label-secondary);max-height:104px;overflow:hidden}",
      ".sp-files{margin:0;padding:0;list-style:none;display:grid;gap:3px;max-height:132px;overflow:auto}",
      ".sp-files li{display:flex;align-items:center;gap:8px}",
      ".sp-btn{font:inherit;font-size:11px;padding:2px 9px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);cursor:pointer;white-space:nowrap}",
      ".sp-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}",
      ".sp-btn-primary{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);border-color:transparent}",
      ".sp-btn:disabled{opacity:.45;cursor:not-allowed}",
      ".sp-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(228px,1fr));gap:10px 14px}",
      ".sp-knob-groups{border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}",
      ".sp-group{margin-bottom:0}",
      ".sp-group+.sp-group{border-top:1px solid var(--dsw-alias-border-l2)}",
      ".sp-group-title{display:flex;align-items:center;gap:8px;font-size:12.5px;font-weight:700;color:var(--dsw-alias-label-primary);margin-bottom:0;letter-spacing:.01em}",
      ".sp-group-head{width:100%;padding:9px 12px;border:0;background:transparent;font:inherit;font-size:12.5px;font-weight:700;color:var(--dsw-alias-label-primary);text-align:left;cursor:pointer;transition:background .15s ease}",
      ".sp-group-head:hover{background:var(--dsw-alias-interactive-bg-hover)}",
      ".sp-group-head:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary,#6F9FE8);outline-offset:-2px}",
      ".sp-group-on>.sp-group-head{background:color-mix(in srgb,var(--dsw-alias-state-business-primary,#6F9FE8) 5%,transparent)}",
      ".sp-group-name{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".sp-group-meta{margin-left:auto;min-width:0;font-size:11px;font-weight:400;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:right}",
      ".sp-group-chev{width:11px;height:11px;flex:0 0 auto;margin-left:2px;color:var(--dsw-alias-label-secondary);transition:transform .25s ease,color .15s ease}",
      ".sp-group-head:hover .sp-group-chev{color:var(--dsw-alias-label-primary)}",
      ".sp-group-on .sp-group-chev{transform:rotate(90deg);color:var(--dsw-alias-state-business-primary,#6F9FE8)}",
      ".sp-group-body{display:grid;grid-template-rows:0fr;opacity:0;overflow:hidden;transition:grid-template-rows .3s ease,opacity .25s ease}",
      ".sp-group-clip{overflow:hidden;min-height:0}",
      ".sp-group-inner{padding:2px 12px 12px;font-size:11px;line-height:1.7;color:var(--dsw-alias-label-secondary)}",
      ".sp-group-open{grid-template-rows:1fr;opacity:1}",
      "@media (prefers-reduced-motion:reduce){.sp-group-head,.sp-group-chev,.sp-group-body{transition:none}}",
      "@media (max-width:520px){.sp-group-head{padding:8px 10px}.sp-group-inner{padding:2px 10px 10px}.sp-group-meta{max-width:46%}}",
      ".sp-switch{display:flex;align-items:center;gap:7px;font-size:11.5px;color:var(--dsw-alias-label-secondary);margin-bottom:8px}",
      ".sp-field{display:flex;flex-direction:column;gap:4px;min-width:0}",
      ".sp-field-head{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}",
      ".sp-tag{font-size:10.5px;padding:0 5px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);white-space:nowrap}",
      ".sp-tag-warn{border-color:var(--dsw-alias-state-warning-primary,#C88A2E);color:var(--dsw-alias-state-warning-primary,#C88A2E)}",
      ".sp-field-row{display:flex;align-items:center;gap:6px}",
      ".sp-input{font:inherit;font-size:12px;width:100%;box-sizing:border-box;padding:3px 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}",
      ".sp-input:focus{border-color:var(--dsw-alias-state-business-primary);outline:none}",
      ".sp-input:disabled{opacity:.5}",
      ".sp-field-hint{font-size:11px;line-height:1.5;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}",
      ".sp-empty{color:var(--dsw-alias-label-secondary);text-align:center;padding:14px 0;font-size:12px}",
      ".sp-foot{display:flex;align-items:center;gap:8px;font-size:11px;color:var(--dsw-alias-label-secondary);margin-top:8px;flex-wrap:wrap}",
      ".sp-dot-sep{opacity:.45}",
      ".sp-path{font-family:var(--ds-font-family-code,ui-monospace,Menlo,monospace);font-size:11px;color:var(--dsw-alias-label-secondary);word-break:break-all}",
      ".sp-docrow{display:grid;grid-template-columns:76px minmax(0,1fr) auto;gap:8px;align-items:center;padding:3px 0;border-bottom:1px dashed var(--dsw-alias-border-l2)}",
      ".sp-docrow:last-child{border-bottom:0}",
      ".sp-docactions{display:inline-flex;align-items:center;gap:6px;justify-self:end}",
      ".sp-docnote{grid-column:1/-1;font-size:11px;line-height:1.45;color:var(--dsw-alias-label-secondary)}",
      ".sp-docmiss{border-color:var(--dsw-alias-state-warning-primary,var(--dsw-alias-border-l2));color:var(--dsw-alias-state-warning-primary,var(--dsw-alias-label-secondary))}",
      ".sp-doclabel{font-size:11px;color:var(--dsw-alias-label-secondary)}",
      ".sp-docpre{grid-column:1/-1;max-height:260px;overflow:auto;margin:4px 0 6px;padding:8px 10px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);border:.5px solid var(--dsw-alias-border-l2)}",
      ".sp-docpre>pre{margin:0;font:inherit;font-size:11px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--dsw-alias-label-secondary)}",
      ".sp-channel{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin:2px 0 10px;font-size:11px;line-height:1.5;color:var(--dsw-alias-label-secondary)}",
      ".sp-channel-label{color:var(--dsw-alias-label-tertiary,var(--dsw-alias-label-secondary));flex:none}",
      ".sp-channel-text{overflow-wrap:anywhere}",
      ".sp-channel-bad{color:var(--dsw-alias-state-warning-primary,#C88A2E)}",
      ".sp-val{font-size:11px;color:var(--dsw-alias-label-primary)}",
      ".sp-doclink{color:var(--dsw-alias-state-business-primary);text-decoration:none}",
      ".sp-detail-row{display:grid;grid-template-columns:88px 1fr auto;gap:8px;align-items:center;font-size:11.5px}",
      ".sp-preset{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:10px}",
      ".sp-field-head>span:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".sp-value{margin-left:auto;font-size:12.5px;font-weight:700;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums;white-space:nowrap}",
      ".sp-value-out{color:var(--dsw-alias-state-warning-primary,#C88A2E)}",
      ".sp-value-off{color:var(--dsw-alias-label-secondary);font-weight:400}",
      ".sp-mini{display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--dsw-alias-label-secondary);cursor:pointer;user-select:none;flex:0 0 auto}",
      ".sp-mini input{margin:0}",
      ".sp-mini-on{color:var(--dsw-alias-label-primary)}",
      ".sp-range{flex:1 1 auto;width:100%;height:14px;margin:0;padding:0;background:transparent;cursor:pointer;accent-color:var(--dsw-alias-state-business-primary,#6F9FE8)}",
      ".sp-range:disabled{opacity:.45;cursor:not-allowed}",
      ".sp-range-ends{display:flex;justify-content:space-between;font-size:10.5px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;margin-top:-2px;opacity:.8}",
      ".sp-preset-row{gap:5px}",
      ".sp-preset-hint{font-size:11px;color:var(--dsw-alias-label-secondary);margin-right:auto}",
      ".sp-btn-plus{font-weight:700;min-width:26px;justify-content:center;padding:2px 6px}",
      ".sp-btn-mini{font-size:10px;padding:1px 6px}",
      ".sp-preset-custom{margin-top:-4px}",
      ".sp-chip{display:inline-flex;align-items:center;border:1px solid var(--dsw-alias-border-l2);border-radius:999px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}",
      ".sp-chip-on{border-color:transparent;background:var(--dsw-alias-button-primary-fill)}",
      ".sp-chip-on .sp-chip-btn,.sp-chip-on .sp-chip-tag{color:var(--dsw-alias-label-primary-foreground);opacity:1}",
      ".sp-chip-on .sp-chip-x{color:var(--dsw-alias-label-primary-foreground);opacity:.75}",
      ".sp-chip-ask{border-color:var(--dsw-alias-state-warning-primary,#C88A2E)}",
      ".sp-chip-btn{font:inherit;font-size:11px;display:inline-flex;align-items:center;gap:5px;padding:2px 4px 2px 9px;border:0;background:transparent;color:var(--dsw-alias-label-primary);cursor:pointer;white-space:nowrap}",
      ".sp-chip-btn:disabled{opacity:.45;cursor:not-allowed}",
      ".sp-chip-name{max-width:120px;overflow:hidden;text-overflow:ellipsis}",
      ".sp-chip-tag{font-size:10px;opacity:.7}",
      ".sp-chip-x{font:inherit;font-size:12px;line-height:1;padding:1px 6px 3px;border:0;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer}",
      ".sp-chip-x:hover{color:var(--dsw-alias-state-warning-primary,#C88A2E)}",
      ".sp-preset-active{display:flex;align-items:center;gap:8px;font-size:11px;color:var(--dsw-alias-label-secondary);margin-bottom:10px;padding:4px 8px;border-radius:6px;background:var(--dsw-alias-bg-layer-2)}",
      ".sp-preset-active>span{margin-right:auto}",
      ".sp-preset-form{display:flex;flex-direction:column;gap:8px;padding:10px;margin-bottom:10px;border:1px dashed var(--dsw-alias-border-l2);border-radius:8px}",
      ".sp-form-title{font-size:11px;font-weight:600;color:var(--dsw-alias-label-primary)}",
      ".sp-scope-row{display:flex;gap:6px;flex-wrap:wrap}",
      ".sp-preset-form .sp-preset{margin-bottom:0}",
      ".sp-field-range{font-size:10.5px;line-height:1.45;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;overflow-wrap:anywhere;opacity:.8}",
      ".sp-choice{margin-bottom:10px}",
      ".sp-choice-row{display:flex;gap:6px;flex-wrap:wrap;margin:4px 0 2px}",
      ".sp-choice-on{border-color:var(--dsw-alias-state-business-primary,#4C8DF6);color:var(--dsw-alias-state-business-primary,#4C8DF6);font-weight:600}",
      ".sp-choice-hint{font-size:11.5px;line-height:1.6;color:var(--dsw-alias-label-secondary);padding:6px 8px;background:var(--dsw-alias-bg-layer-2);border-radius:6px;margin-top:4px}",
      ".sp-choice-now{font-size:11.5px;color:var(--dsw-alias-label-secondary);margin-top:4px}",
      ".sp-choice-now b{color:var(--dsw-alias-label-primary);font-weight:600}",
      ".sp-warn{margin:6px 0 10px;padding:8px 10px;border-radius:8px;border:1px solid var(--dsw-alias-state-warning-primary,#C88A2E);background:rgba(200,138,46,.08)}",
      ".sp-warn-title{font-size:12px;font-weight:600;color:var(--dsw-alias-state-warning-primary,#C88A2E);margin-bottom:4px}",
      ".sp-warn-body{font-size:11px;line-height:1.55;color:var(--dsw-alias-label-secondary);margin-bottom:6px}",
      ".sp-warn-actions{display:flex;align-items:center;gap:6px}",
      ".sp-note{margin-top:8px;padding-top:7px;border-top:1px dashed var(--dsw-alias-border-l2);font-size:11.5px;line-height:1.65;color:var(--dsw-alias-label-secondary)}",
      ".sp-news-scrim{position:fixed;inset:0;z-index:59;background:transparent}",
      ".sp-news-layer{position:fixed;top:64px;right:24px;z-index:60;width:min(780px,calc(100vw - 48px));pointer-events:none}",
      ".sp-news{border-color:var(--dsw-alias-state-info-primary,#4C8DF6);padding:14px 16px;margin:0;pointer-events:auto;background:var(--dsw-alias-bg-layer-1);box-shadow:0 12px 32px rgba(0,0,0,.32)}",
      ".sp-news-top{display:flex;align-items:baseline;gap:8px;margin-bottom:8px;flex-wrap:wrap}",
      ".sp-news-title-main{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary)}",
      ".sp-news-ok{flex:none;font-size:11px;padding:2px 9px;margin-left:auto}",
      ".sp-news-history{margin-top:10px;font-size:11px;padding:3px 10px;color:var(--dsw-alias-label-secondary)}",
      ".sp-news-body{max-height:min(66vh,640px);overflow-y:auto;overscroll-behavior:contain;padding-right:6px;scrollbar-width:thin}",
      ".sp-news-body::-webkit-scrollbar{width:8px}",
      ".sp-news-body::-webkit-scrollbar-thumb{background:var(--dsw-alias-border-l2);border-radius:4px}",
      ".sp-news-body::-webkit-scrollbar-thumb:hover{background:var(--dsw-alias-label-secondary)}",
      ".sp-news-item{padding:10px 0 2px;border-top:1px dashed var(--dsw-alias-border-l2)}",
      ".sp-news-item.sp-news-first{border-top:0;padding-top:0}",
      ".sp-news-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}",
      ".sp-news-ver{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}",
      ".sp-news-date{font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}",
      ".sp-news-title{margin-top:2px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}",
      ".sp-news-list{margin:5px 0 0;padding-left:18px;font-size:12px;line-height:1.7;color:var(--dsw-alias-label-secondary)}",
      ".sp-news-list li{margin-bottom:4px}",
      ".sp-news-entry{flex:none;font-size:11px;padding:2px 10px}",
      ".sp-news-entry-on{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-state-info-primary,#4C8DF6)}",
      ".sp-doc-trunc{grid-column:1/-1;font-size:11px;color:var(--dsw-alias-label-secondary);padding:2px 0 4px}",
      ".sp-doc-body{grid-column:1/-1;margin-top:6px;max-height:46vh;overflow:auto;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:10px 12px;background:var(--dsw-alias-bg-layer-2)}",
      ".sp-doc-h1{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary);margin:14px 0 6px}",
      ".sp-doc-h1:first-child{margin-top:0}",
      ".sp-doc-h2{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary);margin:10px 0 4px}",
      ".sp-doc-p{margin:0 0 6px;font-size:11.5px;line-height:1.7;color:var(--dsw-alias-label-secondary)}",
      ".sp-doc-ul{margin:0 0 8px;padding-left:18px;font-size:11.5px;line-height:1.7;color:var(--dsw-alias-label-secondary)}",
      ".sp-doc-ul li{margin-bottom:3px}",
      ".sp-ctx .sp-card-title{margin-bottom:8px}",
      ".sp-ctx-body{display:flex;flex-direction:column;gap:10px}",
      ".sp-ctx-row{display:flex;align-items:center;gap:14px;flex-wrap:wrap}",
      ".sp-ctx-gauge{display:flex;flex-direction:column;align-items:center;gap:3px;flex:none;min-width:64px}",
      ".sp-ring-wrap{position:relative;display:inline-flex;align-items:center;justify-content:center;width:46px;height:46px}",
      ".sp-ring{display:block}",
      ".sp-ring-track{stroke:var(--dsw-alias-border-l2)}",
      ".sp-ring-fill{stroke:var(--dsw-alias-state-business-primary,var(--dsw-alias-label-primary))}",
      ".sp-ring-num{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary)}",
      ".sp-ctx-gauge-label{font-size:10.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap}",
      ".sp-ctx-main{flex:1 1 220px;min-width:0;display:flex;flex-direction:column;gap:5px}",
      ".sp-ctx-fig{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}",
      ".sp-ctx-bar{height:10px;border-radius:999px;background:var(--dsw-alias-bg-layer-2)}",
      ".sp-legend-tight{margin-top:0;gap:6px 12px;font-size:10.5px}",
      ".sp-ctx-sep{border-top:1px dashed var(--dsw-alias-border-l2)}",
      ".sp-cache{display:flex;flex-direction:column;gap:6px}",
      ".sp-cache-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}",
      ".sp-cache-label{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary)}",
      ".sp-cache-num{font-size:22px;font-weight:600;font-variant-numeric:tabular-nums;letter-spacing:-.01em;color:var(--dsw-alias-label-primary)}",
      ".sp-cache-sub{font-size:10.5px;color:var(--dsw-alias-label-secondary)}",
      ".sp-cache-bar{height:10px;border-radius:999px;background:var(--dsw-alias-bg-layer-2)}",
      ".sp-cache-read{background:var(--dsw-alias-state-success-primary,#2f9e6e)}",
      ".sp-cache-miss{background:var(--dsw-alias-state-warn-primary,#d08b2f)}",
      ".sp-cache-write{background:var(--dsw-alias-state-business-primary,#4b8bea)}",
      ".sp-cache-detail{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:11px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}",
      ".sp-cache-item{white-space:nowrap}",
      ".sp-cache-item b{font-weight:600;color:var(--dsw-alias-label-primary)}",
      ".sp-cache-dot{display:inline-block;width:7px;height:7px;border-radius:2px;margin-right:5px;vertical-align:middle}",
      ".sp-cache-dot-read{background:var(--dsw-alias-state-success-primary,#2f9e6e)}",
      ".sp-cache-dot-miss{background:var(--dsw-alias-state-warn-primary,#d08b2f)}",
      ".sp-cache-dot-write{background:var(--dsw-alias-state-business-primary,#4b8bea)}",
      ".sp-cache-dot-out{background:var(--dsw-alias-label-secondary)}",
      ".sp-heat-wrap{display:flex;flex-direction:column;gap:6px}",
      ".sp-heat{display:flex;gap:8px;align-items:flex-start;overflow-x:auto;padding-bottom:2px}",
      ".sp-heat-wds,.sp-heat-col{padding-top:18px}",
      ".sp-heat-wds{display:flex;flex-direction:column;gap:3px;flex:none}",
      ".sp-heat-wd{height:20px;display:flex;align-items:center;justify-content:center;font-size:10px;color:var(--dsw-alias-label-secondary);white-space:nowrap}",
      ".sp-heat-cols{display:flex;gap:3px}",
      ".sp-heat-col{display:flex;flex-direction:column;gap:3px;position:relative;flex:none}",
      ".sp-heat-mon{position:absolute;top:0;left:0;font-size:10px;line-height:16px;color:var(--dsw-alias-label-secondary);white-space:nowrap}",
      ".sp-heat-cell{box-sizing:border-box;width:20px;height:20px;border-radius:20%;background:var(--dsw-alias-bg-layer-2);display:inline-block;flex:none}",
      ".sp-heat-0{background:color-mix(in srgb,var(--dsw-alias-label-secondary) 16%,transparent)}",
      ".sp-heat-1{background:color-mix(in srgb,var(--color-blue-500,var(--dsw-alias-state-business-primary,#4c8dff)) 28%,transparent)}",
      ".sp-heat-2{background:color-mix(in srgb,var(--color-blue-500,var(--dsw-alias-state-business-primary,#4c8dff)) 50%,transparent)}",
      ".sp-heat-3{background:color-mix(in srgb,var(--color-blue-500,var(--dsw-alias-state-business-primary,#4c8dff)) 72%,transparent)}",
      ".sp-heat-4{background:color-mix(in srgb,var(--color-blue-500,var(--dsw-alias-state-business-primary,#4c8dff)) 92%,transparent)}",
      ".sp-heat-future{background:transparent}",
      ".sp-heat-legend{display:flex;align-items:center;justify-content:flex-end;gap:2px;font-size:10px;color:var(--dsw-alias-label-secondary)}",
      ".sp-heat-legend .sp-heat-cell{width:10px;height:10px}",
      ".sp-heat-key{margin:0 2px}",
      ".sp-rank{display:flex;flex-direction:column;gap:2px}",
      ".sp-rank-row{display:grid;grid-template-columns:18px minmax(0,1fr) auto;align-items:center;gap:8px;padding:5px 0;border-bottom:1px dashed var(--dsw-alias-border-l2)}",
      ".sp-rank-row:last-child{border-bottom:0}",
      ".sp-rank-n{font-size:10.5px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;text-align:right}",
      ".sp-rank-main{min-width:0}",
      ".sp-rank-title{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".sp-rank-meta{font-size:10.5px;color:var(--dsw-alias-label-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".sp-rank-saved{font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary)}",
      ".sp-rank-bar{grid-column:2 / -1;display:block;height:2px;border-radius:2px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}",
      ".sp-rank-bar>span{display:block;height:100%;background:var(--dsw-alias-state-business-primary,#4c8dff);opacity:.55;border-radius:2px}",
      ".sp-ws-list{display:flex;flex-direction:column;gap:4px}",
      ".sp-ws-row{display:flex;flex-direction:column;gap:2px;padding:3px 0}",
      ".sp-ws-head{display:flex;align-items:baseline;gap:8px;min-width:0}",
      ".sp-ws-name{font-size:12px;font-weight:600;color:var(--dsw-alias-label-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:32%}",
      ".sp-ws-meta{font-size:10.5px;color:var(--dsw-alias-label-secondary);flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".sp-ws-saved{font-size:12px;font-weight:600;font-variant-numeric:tabular-nums}",
      ".sp-ws-bar{height:3px;border-radius:2px;background:var(--dsw-alias-bg-layer-2);overflow:hidden}",
      ".sp-ws-bar>span{display:block;height:100%;background:var(--dsw-alias-state-success-primary,#2f9e6e);opacity:.55;border-radius:2px}",
      ".sp-agg-duo{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(0,0.65fr);gap:8px;align-items:stretch;margin-bottom:8px}",
      ".sp-agg-duo>.sp-card{margin-bottom:0}",
      ".sp-insights-state{padding:22px 12px}",
      "@media (max-width:900px){.sp-agg-duo{grid-template-columns:1fr}}",
      ".sp-ctx{box-shadow:0 4px 14px rgba(31,41,55,.08),0 1px 3px rgba(31,41,55,.05)}",
      "body[data-ds-dark-theme] .sp-root .sp-ctx{box-shadow:0 4px 16px rgba(0,0,0,.34),0 1px 3px rgba(0,0,0,.26)}",
      ".sp-ctx-sponsor{display:grid;grid-template-columns:minmax(0,1fr) 204px;column-gap:12px;align-items:stretch;margin-bottom:8px}",
      ".sp-ctx-sponsor>.sp-card{margin-bottom:0}",
      ".sp-ctx-sponsor-folded{grid-template-columns:minmax(0,1fr) 36px;align-items:stretch}",
      "@media (max-width:760px){.sp-ctx-sponsor{grid-template-columns:1fr}}",
      ".sp-root .sp-sponsor{position:relative;display:flex;flex-direction:column;align-items:center;text-align:center;padding:8px 12px 10px;overflow:hidden;background:linear-gradient(160deg,#f8fbff 0%,#eef5ff 100%);border-color:rgba(0,110,255,.2);box-shadow:0 6px 18px rgba(31,56,120,.11),0 1px 4px rgba(31,56,120,.06);transition:box-shadow .15s ease,border-color .15s ease}",
      ".sp-root .sp-sponsor:hover{border-color:rgba(0,110,255,.36);box-shadow:0 8px 24px rgba(31,56,120,.16),0 2px 6px rgba(31,56,120,.08)}",
      "body[data-ds-dark-theme] .sp-root .sp-sponsor{background:linear-gradient(160deg,rgba(0,110,255,.17) 0%,rgba(30,32,38,.97) 70%);border-color:rgba(76,136,255,.28);box-shadow:0 6px 20px rgba(0,0,0,.44),0 1px 4px rgba(0,0,0,.3)}",
      "body[data-ds-dark-theme] .sp-root .sp-sponsor:hover{border-color:rgba(76,136,255,.44);box-shadow:0 10px 28px rgba(0,0,0,.52),0 2px 6px rgba(0,0,0,.36)}",
      ".sp-sponsor-top{width:100%;display:flex;align-items:center;justify-content:space-between;line-height:1;margin-bottom:4px}",
      ".sp-sponsor-tag{font-size:10px;color:var(--dsw-alias-label-tertiary);letter-spacing:.04em}",
      ".sp-sponsor-fold{border:0;background:transparent;padding:0 2px;font-size:10px;line-height:14px;color:var(--dsw-alias-label-tertiary);cursor:pointer;font-family:inherit;opacity:.85}",
      ".sp-sponsor-fold:hover{color:var(--dsw-alias-label-primary);opacity:1}",
      ".sp-sponsor-link{display:flex;flex-direction:column;align-items:center;flex:1;width:100%;text-decoration:none;color:inherit;cursor:pointer}",
      ".sp-tc-word{fill:#1f2329}",
      "body[data-ds-dark-theme] .sp-root .sp-tc-word{fill:#e8eaed}",
      ".sp-sponsor-logo{height:28px;width:auto;display:block;margin:2px 0 9px}",
      ".sp-sponsor-vmark{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;margin:auto}",
      ".sp-sponsor-cloud-only{width:23px;height:auto;display:block}",
      ".sp-sponsor-vname{display:flex;flex-direction:column;align-items:center;font-size:12px;line-height:1.45;font-weight:600;color:#1f2329}",
      "body[data-ds-dark-theme] .sp-root .sp-sponsor-vname{color:#e8eaed}",
      ".sp-root .sp-sponsor-mini{justify-content:center;align-items:center;padding:8px 0;width:100%;font:inherit;cursor:pointer}",
      "@media (max-width:760px){.sp-ctx-sponsor-folded{grid-template-columns:1fr}.sp-sponsor-vmark{flex-direction:row;gap:8px}}",
      ".sp-sponsor-price-row{display:flex;align-items:baseline;justify-content:center;gap:4px;margin-bottom:6px}",
      ".sp-sponsor-price-pre{font-size:11px;color:var(--dsw-alias-label-secondary)}",
      ".sp-sponsor-price-num{font-size:21px;font-weight:700;color:#006eff;line-height:1;letter-spacing:-.02em;font-variant-numeric:tabular-nums}",
      "body[data-ds-dark-theme] .sp-root .sp-sponsor-price-num{color:#4c9aff}",
      ".sp-sponsor-price-unit{font-size:11px;font-weight:500;color:#006eff}",
      "body[data-ds-dark-theme] .sp-root .sp-sponsor-price-unit{color:#4c9aff}",
      ".sp-sponsor-chips{display:flex;justify-content:center;gap:4px;flex-wrap:nowrap;margin-bottom:9px;white-space:nowrap}",
      ".sp-sponsor-chip{font-size:10px;line-height:1;padding:3.5px 5px;border-radius:4px;color:#2b5cb8;background:rgba(0,110,255,.09);font-weight:500}",
      "body[data-ds-dark-theme] .sp-root .sp-sponsor-chip{color:#8cc0ff;background:rgba(76,136,255,.16)}",
      ".sp-sponsor-cta{margin-top:auto;width:100%;display:inline-flex;align-items:center;justify-content:center;gap:3px;background:#006eff;color:#fff;font-size:11px;font-weight:500;line-height:1;padding:7px 0;border-radius:6px;box-shadow:0 2px 6px rgba(0,110,255,.22)}",
      ".sp-sponsor:hover .sp-sponsor-cta{background:#005ce6}",
      ".sp-update-badge{flex:none;display:inline-flex;align-items:center;gap:3px;font-size:11px;font-weight:600;line-height:1;padding:3px 7px;border-radius:999px;text-decoration:none;font-variant-numeric:tabular-nums;color:var(--dsw-alias-state-success-primary,#2f9e6e);background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#2f9e6e) 12%,transparent);border:1px solid color-mix(in srgb,var(--dsw-alias-state-success-primary,#2f9e6e) 30%,transparent);cursor:pointer}",
      ".sp-update-badge:hover{background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#2f9e6e) 20%,transparent)}"
    ].join("\n");
    const KNIFE_ORDER = ["small", "merge", "big", "manual", "official", "plugin"];
    const CJK_TEXT = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

    const KNIFE_COLOR = {
      small: "#6F9FE8", merge: "#9B7BE8", big: "#E0A35E",
      manual: "#D869B4", official: "#8A8F98", plugin: "#5FB8A6",
    };
    const KNIFE_LABEL = {
      small: "spine.knifeSmall", merge: "spine.knifeMerge", big: "spine.knifeBig",
      manual: "spine.knifeManual", official: "spine.knifeOfficial", plugin: "spine.knifePlugin",
    };
    const KNIFE_SHORT = {
      small: "spine.knifeSmall", merge: "spine.knifeMerge", big: "spine.knifeShortBig",
      manual: "spine.knifeManual", official: "spine.knifeShortOfficial", plugin: "spine.knifeShortPlugin",
    };
    const OURS = ["small", "merge", "big", "plugin"];
    const EMPTY_KINDS = { small: 0, merge: 0, plugin: 0, big: 0, official: 0, manual: 0 };
    const SEP = String.fromCharCode(92);
    const MID_ON = 120000;
    const TL_PREVIEW = 10;
    const KNOB_GROUPS = [
      {
        id: "small",
        title: "spine.knifeSmall",
        hint: "spine.groupSmallHint",
        collapsible: true,
        keys: ["chunkMax", "chunkMin", "burstCuts", "paybackSteps", "spanBandRatio", "minNetGain"],
      },
      {
        id: "mid",
        title: "spine.knifeMerge",
        hint: "spine.groupMidHint",
        collapsible: true,
        keys: ["deepCutAbove", "mergeMaxSpan", "mergeBreakEven", "mergeCooldownMs"],
      },
      {
        id: "big",
        title: "spine.knifeBig",
        hint: "spine.groupBigHint",
        collapsible: true,
        choice: "officialScript",
        keys: ["officialAbove", "officialCooldownMs", "bigGate", "keepRounds", "keepRoundTokens"],
      },
      {
        id: "script",
        title: "spine.groupScript",
        hint: "spine.groupScriptHint",
        collapsible: true,
        choice: "scriptEngine",
        keys: [],
      },
    ];

    function resetScroll(node) {
      let el = node;
      let depth = 0;
      while (el && depth < 6) {
        try {
          const style = typeof getComputedStyle === "function" ? getComputedStyle(el) : null;
          const overflowY = style ? String(style.overflowY || "") : "";
          if ((overflowY === "auto" || overflowY === "scroll") && el.scrollTop !== 0) el.scrollTop = 0;
        } catch {}
        el = el.parentElement;
        depth += 1;
      }
    }

    function rootRef(node) {
      if (node) resetScroll(node);
    }

    function num(value) {
      const n = Number(value);
      return Number.isFinite(n) ? n : 0;
    }

    function fmtTokens(value) {
      const n = Number(value) || 0;
      if (Math.abs(n) >= 1000000000) return (n / 1000000000).toFixed(2) + "B";
      if (Math.abs(n) >= 1000000) return (n / 1000000).toFixed(2) + "M";
      if (n >= 1000) return (n >= 100000 ? String(Math.round(n / 1000)) : (n / 1000).toFixed(1)) + "k";
      return String(Math.round(n));
    }

    function fmtKnobValue(name, value) {
      const n = Number(value) || 0;
      if (String(name).endsWith("Ms")) {
        if (!n) return "0";
        if (n < 60000) return Math.round(n / 1000) + "s";
        if (n < 3600000) return Math.round(n / 60000) + "min";
        return (n / 3600000).toFixed(n % 3600000 ? 1 : 0) + "h";
      }
      if (name === "spanBandRatio") return n ? (n * 100).toFixed(n < 0.1 ? 1 : 0) + "%" : "0";
      return fmtTokens(n);
    }

    function knobRange(t, name, metaOverride) {
      const meta = metaOverride || KNOB_META[name];
      if (!meta) return "";
      const span = (from, to) => fmtKnobValue(name, from) + "–" + fmtKnobValue(name, to);
      let text = t("spine.rangeLabel") + " " + span(meta.min, meta.max)
        + " · " + t("spine.usualLabel") + " " + span(meta.usual[0], meta.usual[1]);
      if (meta.zero) text += " · " + t(meta.zero);
      return text;
    }

    function fmtClock(ms) {
      const n = Number(ms) || 0;
      if (!n) return "—";
      const d = new Date(n);
      const two = (v) => String(v).padStart(2, "0");
      return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate())
        + " " + two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds());
    }

    function fmtStamp(ms) {
      const n = Number(ms) || 0;
      if (!n) return "—";
      const d = new Date(n);
      const two = (v) => String(v).padStart(2, "0");
      return two(d.getMonth() + 1) + "-" + two(d.getDate())
        + " " + two(d.getHours()) + ":" + two(d.getMinutes());
    }

    function fmtRowTime(ms) {
      const n = Number(ms) || 0;
      if (!n) return "—";
      const d = new Date(n);
      const two = (v) => String(v).padStart(2, "0");
      return two(d.getMonth() + 1) + "-" + two(d.getDate())
        + " " + two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds());
    }

    function copyText(text) {
      try {
        if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) void navigator.clipboard.writeText(text);
      } catch {}
    }

    function shortPath(value) {
      const text = String(value || "");
      if (!text) return "";
      const sep = text.indexOf("\\") >= 0 ? "\\" : "/";
      const parts = text.split(sep).filter(Boolean);
      if (parts.length <= 4) return text;
      return "…" + sep + parts.slice(-3).join(sep);
    }

    let bridgeCtx = null;

    function setBridgeCtx(ctx) {
      bridgeCtx = ctx || null;
    }

    function openHostPath(path, action) {
      return Promise.resolve().then(() => {
        const target = String(path || "");
        if (!target) return { ok: false, reason: "empty" };
        let remote = null;
        try {
          remote = bridgeCtx && typeof bridgeCtx.get === "function" ? bridgeCtx.get("remote") : null;
        } catch {
          remote = null;
        }
        const session = remote && remote.session;
        if (!session || typeof session.openWorkspacePath !== "function") return { ok: false, reason: "no-remote" };
        const request = action === "reveal" ? { path: target, action: "reveal" } : { path: target };
        return Promise.resolve(session.openWorkspacePath(request)).then(
          (result) => {
            const ok = !!(result && (result.ok === true || result.opened === true));
            return ok ? { ok: true, reason: "" } : { ok: false, reason: "refused" };
          },
          () => ({ ok: false, reason: "rejected" }),
        );
      }).catch(() => ({ ok: false, reason: "threw" }));
    }

    function kindOfCut(cut) {
      const kind = String(cut?.kind || "");
      if (KNIFE_ORDER.indexOf(kind) >= 0) return kind;
      if (kind === "spine") return "small";
      if (kind === "official") return "official";
      return "plugin";
    }

    function summarizeCuts(cuts) {
      const list = Array.isArray(cuts) ? cuts : [];
      const byKind = {};
      for (const kind of KNIFE_ORDER) byKind[kind] = { cuts: 0, saved: 0 };
      let total = 0;
      let files = 0;
      let biggest = null;
      for (const cut of list) {
        const kind = kindOfCut(cut);
        const tokens = num(cut.tokens);
        byKind[kind].cuts += 1;
        byKind[kind].saved += tokens;
        total += tokens;
        if (Array.isArray(cut.rawNames)) files += cut.rawNames.length;
        if (!biggest || num(biggest.tokens) < tokens) biggest = cut;
      }
      const mine = OURS.reduce((sum, kind) => sum + byKind[kind].cuts, 0);
      const mineSaved = OURS.reduce((sum, kind) => sum + byKind[kind].saved, 0);
      return {
        count: list.length,
        total,
        byKind,
        average: list.length ? Math.round(total / list.length) : 0,
        biggest,
        files,
        first: list.length ? list[0] : null,
        last: list.length ? list[list.length - 1] : null,
        spineCount: mine,
        spineTokens: mineSaved,
        officialCount: byKind.official.cuts,
        officialTokens: byKind.official.saved,
      };
    }

    const KNIFE_ONE_CHAR = { small: "小", merge: "中", big: "大" };
    function knifeBreakdown(counters, t) {
      const parts = [];
      for (const kind of ["small", "merge", "big"]) {
        const count = num(counters && counters[kind]);
        if (count <= 0) continue;
        parts.push(KNIFE_ONE_CHAR[kind] + " " + count);
      }
      if (!parts.length) return t ? t("spine.none") : "—";
      return parts.join(" · ");
    }

    function knifeBreakdownLong(counters, t) {
      const names = { small: "spine.knifeSmall", merge: "spine.knifeMerge", big: "spine.knifeBig" };
      const parts = [];
      for (const kind of ["small", "merge", "big"]) {
        const count = num(counters && counters[kind]);
        if (count <= 0) continue;
        parts.push((t ? t(names[kind]) : kind) + " " + count);
      }
      if (!parts.length) return t ? t("spine.none") : "—";
      return parts.join(" / ");
    }

    function barSegments(cuts) {
      const list = (Array.isArray(cuts) ? cuts : []).filter((cut) => num(cut.tokens) > 0);
      const total = list.reduce((sum, cut) => sum + num(cut.tokens), 0);
      if (!total) return [];
      return list.map((cut) => ({
        cut,
        width: Math.max(1.5, (num(cut.tokens) / total) * 100),
        share: num(cut.tokens) / total,
        color: KNIFE_COLOR[kindOfCut(cut)] || "var(--dsw-alias-label-secondary)",
      }));
    }

    function cutBars(cuts) {
      const list = (Array.isArray(cuts) ? cuts : []).filter((cut) => num(cut.tokens) > 0);
      if (!list.length) return [];
      const out = [];
      for (const kind of KNIFE_ORDER) {
        const mine = list.filter((cut) => kindOfCut(cut) === kind);
        mine.forEach((cut, index) => out.push({
          cut,
          kind,
          grow: num(cut.tokens),
          color: KNIFE_COLOR[kind] || "var(--dsw-alias-label-secondary)",
          first: index === 0 && out.length > 0,
        }));
      }
      return out;
    }

    function cutBarsByTime(cuts) {
      const list = (Array.isArray(cuts) ? cuts : []).filter((cut) => num(cut.tokens) > 0);
      if (!list.length) return [];
      const timed = list.filter((cut) => num(cut.time) > 0).sort((a, b) => num(a.time) - num(b.time));
      const untimed = list.filter((cut) => !(num(cut.time) > 0));
      return [...timed, ...untimed].map((cut, index) => {
        const kind = kindOfCut(cut);
        return {
          cut,
          kind,
          grow: num(cut.tokens),
          color: KNIFE_COLOR[kind] || "var(--dsw-alias-label-secondary)",
          first: index > 0,
        };
      });
    }

    function kindBars(rows) {
      const list = (Array.isArray(rows) ? rows : []).filter((row) => num(row.saved) > 0);
      const total = list.reduce((sum, row) => sum + num(row.saved), 0);
      if (!total) return [];
      return list.map((row) => ({
        row,
        width: Math.max(1.5, (num(row.saved) / total) * 100),
        share: num(row.saved) / total,
        color: row.color || "var(--dsw-alias-label-secondary)",
      }));
    }

    function shareText(part, whole) {
      const total = num(whole);
      if (!total) return "—";
      const ratio = (num(part) / total) * 100;
      if (ratio >= 10) return ratio.toFixed(0) + "%";
      return (ratio >= 1 ? ratio.toFixed(1) : ratio.toFixed(2)) + "%";
    }

    function Kpi(props) {
      const value = String(props.value ?? "");
      const style = {};
      if (props.accent) style.color = "var(--dsw-alias-state-business-primary)";
      else if (props.color) style.color = props.color;
      return h("div", { className: "sp-kpi", "data-kpi": props.kpi || undefined },
        h("div", { className: "sp-kpi-label" }, props.label),
        h("div", { className: "sp-kpi-value", style, title: props.title || undefined }, value),
        props.hint ? h("div", { className: "sp-kpi-hint" }, props.hint) : null);
    }

    function KnobInput(props) {
      const { t, name, label, hint, range, meta, disabled, overridden, fixed, value, onEdit, onReset, onToggle } = props;
      const lo = Number(meta && meta.min);
      const hi = Number(meta && meta.max);
      const gapped = Number.isFinite(lo) && Number.isFinite(hi) && hi >= lo;
      const step = meta && Number(meta.step) > 0 ? Number(meta.step) : 1;
      const raw = Number(value);
      const isOff = Boolean(meta && meta.off) && !(Number.isFinite(raw) && raw > 0);
      const showToggle = Boolean(meta && meta.off && !meta.noToggle);
      const outside = !isOff && Number.isFinite(raw) && gapped && (raw < lo || raw > hi);
      const start = gapped ? Math.min(hi, Math.max(lo, Number.isFinite(raw) ? raw : lo)) : (Number.isFinite(raw) ? raw : 0);
      const [pos, setPos] = React.useState(start);
      const lastExternal = React.useRef(start);
      React.useEffect(() => {
        if (start === lastExternal.current) return;
        lastExternal.current = start;
        setPos(start);
      }, [start]);
      const shown = Number.isFinite(pos) ? pos : start;
      return h("div", { className: "sp-field" },
        h("div", { className: "sp-field-head" },
          h("span", { className: "sp-field-title", title: label }, label),
          showToggle
            ? h("label", { className: "sp-mini" + (isOff ? "" : " sp-mini-on"), title: t("spine.toggleHint") },
              h("input", {
                type: "checkbox",
                "data-knob": name,
                "aria-label": label,
                checked: !isOff,
                disabled,
                onChange: (event) => onToggle?.(Boolean(event.target.checked)),
              }),
              h("span", null, t("spine.enable")))
            : null,
          overridden ? h("span", { className: "sp-tag" }, t("overridden")) : null,
          fixed ? h("span", { className: "sp-tag sp-tag-warn", title: t("spine.cfgFixed") }, t("spine.fixedTag")) : null,
          h("span", {
            className: "sp-value" + (outside ? " sp-value-out" : "") + (isOff ? " sp-value-off" : ""),
            title: outside ? t("spine.valueOut") : "",
          }, isOff ? t("spine.offState") : fmtKnobValue(name, outside ? raw : shown))),
        h("div", { className: "sp-field-row" },
          h("input", {
            className: "sp-range",
            type: "range",
            "data-knob": name,
            min: String(gapped ? lo : 0),
            max: String(gapped ? hi : 100),
            step: String(step),
            value: String(isOff ? (gapped ? lo : 0) : shown),
            disabled: Boolean(disabled) || isOff,
            onChange: (event) => {
              const next = Number(event.target.value);
              if (!Number.isFinite(next)) return;
              setPos(next);
              onEdit(String(next));
            },
          }),
          overridden ? h("button", { className: "sp-btn", disabled, onClick: onReset }, t("reset")) : null),
        h("div", { className: "sp-range-ends" },
          h("span", null, gapped ? fmtKnobValue(name, lo) : ""),
          h("span", null, gapped ? fmtKnobValue(name, hi) : "")),
        hint ? h("div", { className: "sp-field-hint" }, hint) : null,
        range ? h("div", { className: "sp-field-range" }, range) : null);
    }

    function Chevron(props) {
      return h("span", {
        className: "sp-chev" + (props.className ? " " + props.className : ""),
        "aria-hidden": "true",
      }, "▸");
    }

    function KnifeBadge(props) {
      const kind = props.kind;
      const full = props.t(KNIFE_LABEL[kind] || "spine.knifePlugin");
      return h("span", {
        className: "sp-badge",
        style: { color: KNIFE_COLOR[kind] || "inherit", borderColor: KNIFE_COLOR[kind] || "currentColor" },
        title: props.title || full,
      }, props.t(KNIFE_SHORT[kind] || KNIFE_LABEL[kind] || "spine.knifePlugin"));
    }

    function CutRow(props) {
      const { cut, t, dir, index } = props;
      const kind = kindOfCut(cut);
      const files = Array.isArray(cut.rawNames) ? cut.rawNames : [];
      const preview = String(cut.preview || "");
      const previewText = CJK_TEXT.test(preview) ? preview : "";
      const englishOnly = !previewText && (kind === "official" || kind === "big");
      const sep = String(dir || "").includes(SEP) ? SEP : "/";
      const range = cut.start && cut.end ? cut.start + "→" + cut.end : "—";
      return h("details", { className: "sp-details" },
        h("summary", { className: "sp-row" },
          h("span", { className: "sp-dim sp-num" }, String(index)),
          h(KnifeBadge, { kind, t }),
          h("span", { className: "sp-dim sp-mono" }, range),
          h("span", { className: "sp-num sp-mono" }, fmtTokens(cut.tokens)),
          h("span", { className: "sp-dim", title: cut.model || cut.provider || "" }, cut.model || cut.provider || "—"),
          h("span", {
            className: "sp-dim sp-num sp-cell-time",
            title: fmtClock(cut.time),
          }, fmtRowTime(cut.time)),
          h("span", { className: "sp-num sp-dim" }, files.length ? String(files.length) : "—"),
          h(Chevron, { className: "sp-chev-row" })),
        h("div", { className: "sp-detail" },
          previewText
            ? h("p", { className: "sp-preview" }, previewText)
            : englishOnly ? h("p", { className: "sp-preview sp-dim" }, t("spine.previewEnglish")) : null,
          files.length
            ? h("ul", { className: "sp-files" }, files.map((name) => h("li", { key: name },
              h("code", { className: "sp-path", style: { flex: "1 1 auto" } }, name),
              h("button", { className: "sp-btn", onClick: () => copyText(dir ? dir + sep + name : name) }, t("spine.copy")))))
            : h("div", { className: "sp-dim" }, t("spine.noFiles"))));
    }

    function KnifeTable(props) {
      const { t, rows, total } = props;
      return h("div", null,
        h("div", { className: "sp-thead" },
          h("span", null, t("spine.colKnife")),
          h("span", { className: "sp-num" }, t("spine.colCount")),
          h("span", { className: "sp-num" }, t("spine.colSaved")),
          h("span", { className: "sp-num" }, t("spine.colShare")),
          h("span", { className: "sp-num" }, t("spine.colAvg"))),
        rows.map((row) => h("div", {
          key: row.kind,
          className: "sp-trow" + (row.cuts ? "" : " sp-trow-off"),
        },
          h("span", { className: "sp-knife" },
            h("span", { className: "sp-dot", style: { background: row.color } }),
            t(row.labelKey),
            row.experimental ? h("span", { className: "sp-tag sp-tag-warn", style: { marginLeft: "6px" } }, t("spine.experimental")) : null),
          h("span", { className: "sp-num sp-mono" }, String(row.cuts)),
          h("span", { className: "sp-num sp-mono" }, fmtTokens(row.saved)),
          h("span", { className: "sp-num sp-mono" }, shareText(row.saved, total)),
          h("span", { className: "sp-num sp-mono" }, row.cuts ? fmtTokens(Math.round(row.saved / row.cuts)) : "—"))));
    }

    function renderDocBody(text) {
      const lines = String(text || "").split(/\r?\n/);
      const out = [];
      let list = null;
      let key = 0;
      const flush = () => { if (list) { out.push(h("ul", { className: "sp-doc-ul", key: "ul" + (key++) }, list)); list = null; } };
      for (const raw of lines) {
        const line = String(raw).replace(/\*\*/g, "").replace(/`/g, "").trimEnd();
        const trimmed = line.trim();
        if (!trimmed) { flush(); continue; }
        const head = /^(#{1,6})\s+(.*)$/.exec(trimmed);
        if (head) {
          flush();
          out.push(h("div", {
            className: head[1].length <= 1 ? "sp-doc-h1" : "sp-doc-h2",
            key: "h" + (key++),
          }, head[2]));
          continue;
        }
        const bullet = /^[-*]\s+(.*)$/.exec(trimmed);
        if (bullet) {
          if (!list) list = [];
          list.push(h("li", { key: "li" + (key++) }, bullet[1]));
          continue;
        }
        flush();
        out.push(h("p", { className: "sp-doc-p", key: "p" + (key++) }, trimmed));
      }
      flush();
      return out.length ? out : [h("p", { className: "sp-doc-p", key: "empty" }, "")];
    }

    function DocRow(props) {
      const { t, label, value, href, exists, which, preview, onPreview, loading } = props;
      if (!value) return null;
      const missing = which ? exists === false : false;
      const shown = which ? shortPath(value) : value;
      const body = href
        ? h("a", { className: "sp-path sp-doclink", href, target: "_blank", rel: "noreferrer", title: value }, shown)
        : h("code", { className: "sp-path", title: value }, shown);
      const buttons = [];
      if (which) {
        buttons.push(h("button", {
          key: "preview",
          className: "sp-btn",
          disabled: missing || loading,
          onClick: () => onPreview && onPreview(which),
        }, loading ? t("spine.previewLoading") : t("spine.preview")));
        buttons.push(h("button", { key: "copy", className: "sp-btn", onClick: () => copyText(value) }, t("spine.copyPath")));
      } else if (href) {
        buttons.push(h("button", { key: "copy", className: "sp-btn", onClick: () => copyText(value) }, t("spine.copy")));
      }
      const open = preview && preview.which === which ? preview : null;
      return h("div", { className: "sp-docrow" },
        h("span", { className: "sp-doclabel" }, label),
        body,
        h("span", { className: "sp-docactions" }, buttons),
        missing ? h("span", { className: "sp-docnote sp-docmiss" }, t("spine.missing")) : null,
        open && open.text
          ? h("div", { className: "sp-doc-body", "data-doc-body": which || "", key: "body" }, renderDocBody(open.text))
          : null,
        open && open.truncated
          ? h("div", { className: "sp-docnote sp-doc-trunc", key: "trunc" }, t("spine.previewTruncated"))
          : null);
    }
    const NEWS_SEEN_KEY = "spine.news-seen";
    const SPONSOR_URL = "https://curl.qcloud.com/komZsJZZ";
    const SPONSOR_FOLD_KEY = "spine.sponsor-folded";
    const TENCENT_CLOUD_PATHS = [
      "M23.9467 16.3742C23.455 16.8612 22.5766 17.4146 21.1361 17.4628C20.4699 17.4859 19.6918 17.4879 19.336 17.4879C18.9474 17.4879 15.5207 17.4879 11.5936 17.4879C14.4109 14.7515 16.8677 12.3652 17.1463 12.0943C17.4018 11.8465 17.9765 11.2969 18.4711 10.8505C19.5587 9.87085 20.5373 9.67416 21.2306 9.68091C22.3153 9.69151 23.3026 10.1341 24.0074 10.8495C25.5154 12.3922 25.4797 14.8566 23.9467 16.3742ZM25.8008 9.09468C24.6438 7.91453 23.0317 7.17114 21.2393 7.17114C19.6898 7.17114 18.3554 7.7053 17.1907 8.65405C16.6826 9.06769 16.1503 9.56231 15.4802 10.2131C15.1476 10.5361 5.49902 19.8983 5.49902 19.8983C6.00522 19.9706 6.70039 19.9919 7.32036 19.9957C7.90176 19.9996 18.9879 19.9986 19.4517 19.9986C20.386 19.9986 20.9934 19.9976 21.6462 19.9494C23.1435 19.8405 24.558 19.2909 25.7015 18.1676C28.2412 15.6752 28.2797 11.6276 25.8008 9.09468Z",
      "M10.2362 8.49324C9.10232 7.64476 7.8325 7.17038 6.39298 7.17231C4.60056 7.17231 2.98749 7.91569 1.83047 9.09585C-0.647472 11.6278 -0.608905 15.6754 1.92978 18.1688C2.94892 19.1696 4.18404 19.7144 5.50111 19.8985L7.9858 17.4881C7.58374 17.4862 7.00716 17.4813 6.49614 17.464C5.05566 17.4148 4.17729 16.8623 3.68556 16.3754C2.15251 14.8578 2.11683 12.3933 3.62481 10.8507C4.32963 10.1352 5.31695 9.69268 6.40165 9.68207C7.0814 9.67918 8.00412 9.87684 9.0464 10.7407C9.54392 11.1534 10.6489 12.1243 11.1339 12.5621C11.1589 12.5843 11.1878 12.5862 11.2168 12.563L12.9272 10.894C12.9571 10.8651 12.9552 10.8266 12.9263 10.8005C12.1048 10.0562 10.9391 9.01582 10.2362 8.49324Z",
      "M21.9204 5.72332C20.7402 2.38918 17.5623 -6.10352e-05 13.8232 -6.10352e-05C9.53546 -6.10352e-05 5.98149 3.15281 5.33838 7.26118C5.68356 7.20333 6.03741 7.17248 6.39898 7.17248C6.90228 7.17152 7.38437 7.23033 7.84814 7.34218C7.85682 7.3441 7.86646 7.34507 7.87514 7.347C8.45654 4.57401 10.9075 2.51356 13.8232 2.51356C16.251 2.51356 18.3818 3.97815 19.3421 6.05403C19.3576 6.08681 19.3826 6.09742 19.4087 6.09067C20.1308 5.89205 20.9967 5.77635 21.8336 5.83805C21.9155 5.84384 21.9474 5.79756 21.9204 5.72332Z",
    ];
    const TENCENT_WORD_PATHS = [
      "M59.1939 3.38031H51.0408V4.56047H53.4956V8.86168H50.6831V10.0418H53.4956V17.2549H54.7934V10.0418H57.8961V17.1035H60.3471V15.9233H59.1939V3.38031ZM54.7934 8.86168V4.56047H57.8961V8.86168H54.7934Z",
      "M43.0102 13.9554H36.5781V15.1356H43.0102V13.9554Z",
      "M32.1916 11.7715C32.1916 13.9168 32.0181 15.5453 31.6613 16.9877C31.6237 17.1218 31.6642 17.1574 31.7346 17.1574C31.7587 17.1574 32.7171 17.1574 32.9176 17.1574C33.313 15.1751 33.3641 13.5312 33.3708 12.3375H35.0244V16.0052H33.85C33.7931 16.0052 33.7488 16.0429 33.7787 16.1238L34.1017 17.1844H36.2016V3.41016H32.1916V11.7715ZM33.3708 11.2759V8.45282H35.0234V11.2759H33.3708ZM35.0234 4.59031V7.39126H33.3708V4.59031H35.0234Z",
      "M43.4666 8.19264H45.0507V7.13108H40.4352C40.5741 6.79169 40.6994 6.42819 40.8141 6.03384H44.7615V4.97131H43.6054C43.7983 4.31567 44.0249 3.54143 44.0384 3.49612C44.0615 3.41802 44.02 3.38716 43.9689 3.38716H42.9643L42.4986 4.97131H41.0793C41.2114 4.35713 41.3271 3.67738 41.4322 2.91471C41.4447 2.82601 41.3965 2.80865 41.3377 2.80865C41.2904 2.80865 40.5133 2.80865 40.1942 2.80865C40.0775 3.61953 39.9551 4.31856 39.7989 4.97131H39.1027L38.637 3.38716H37.6323C37.5812 3.38716 37.5398 3.41802 37.5629 3.49612C37.5764 3.54047 37.803 4.31471 37.9958 4.97131H36.8697V6.03288H39.499C39.392 6.36841 39.2348 6.76276 39.067 7.13011H36.5804V8.19168H38.448C37.695 9.26095 36.8899 9.75269 36.5688 9.94938C36.5688 10.0998 36.5688 11.1295 36.5688 11.1642C36.5688 11.225 36.6171 11.2906 36.8089 11.1816C37.158 10.9839 37.5311 10.7593 37.9081 10.4806H42.3019L42.2652 12.0706H38.7961L38.8491 11.1199C38.8491 11.0784 38.8192 11.0485 38.7768 11.0485C38.7113 11.0485 37.6671 11.0485 37.6671 11.0485L37.5552 13.0608C37.5552 13.1023 37.5851 13.1321 37.6275 13.1321C37.6931 13.1321 43.6122 13.1321 43.6122 13.1321V16.0035H40.9144C40.8575 16.0035 40.8132 16.0411 40.8431 16.1221L41.1661 17.1827H44.909V12.0715H43.4435L43.4917 10.0072C44.0393 10.5163 44.5957 10.8962 45.1009 11.1826C45.2928 11.2915 45.341 11.2269 45.341 11.1652C45.341 11.1305 45.341 10.1008 45.341 9.95034C45.0228 9.75365 44.2196 9.26095 43.4666 8.19264ZM42.0223 8.19264C42.3048 8.65738 42.6094 9.0633 42.9228 9.41908H39.0613C39.3611 9.07294 39.6513 8.66991 39.9213 8.19264H42.0223Z",
      "M51.8627 13.1345C51.8405 13.1509 50.7403 13.9849 49.6749 14.7929V7.12286H46.6426V8.42065H48.3858V15.7687C47.9703 16.083 47.6887 16.297 47.6887 16.297L48.4003 17.2381L51.9793 14.5258C51.9793 14.5258 51.9793 13.2232 51.9793 13.1895C51.9793 13.1259 51.9089 13.0989 51.8627 13.1345Z",
      "M48.5582 5.96155C48.5582 5.96155 49.9447 5.96155 49.9765 5.96155C50.0392 5.96155 50.0652 5.89309 50.0373 5.85066C50.0113 5.81113 48.2487 3.11914 48.2487 3.11914C48.2487 3.11914 46.8844 3.11914 46.8304 3.11914C46.7764 3.11914 46.7379 3.18085 46.7677 3.22616C46.7967 3.27148 48.5582 5.96155 48.5582 5.96155Z",
      "M73.3304 3.69592H63.0889V4.99371H73.3304V3.69592Z",
      "M66.8093 9.89734H74.7782V8.59955H61.6519V9.89734H65.2936C64.5415 11.872 62.6536 16.8288 62.6411 16.8645C62.6209 16.9224 62.6585 16.9648 62.7076 16.9648C62.7395 16.9648 74.003 16.9648 74.029 16.9648C74.0821 16.9648 74.1129 16.9118 74.0946 16.8616C74.083 16.8308 72.4063 12.4235 72.4063 12.4235C72.4063 12.4235 71.0507 12.4235 70.9967 12.4235C70.9427 12.4235 70.9109 12.4756 70.9292 12.5218C70.9466 12.5691 72.1238 15.667 72.1238 15.667H64.6167L66.8093 9.89734Z",
    ];
    function isNewerVersion(latest, current) {
      const l = String(latest || "").trim().replace(/^v/i, "");
      const c = String(current || "").trim().replace(/^v/i, "");
      const semver = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
      if (!semver.test(l) || !semver.test(c)) return false;
      const lp = l.split("-")[0].split(".").map(Number);
      const cp = c.split("-")[0].split(".").map(Number);
      for (let i = 0; i < 3; i += 1) { if (lp[i] !== cp[i]) return lp[i] > cp[i]; }
      const lPre = l.includes("-") ? l.split("-")[1].split("+")[0] : "";
      const cPre = c.includes("-") ? c.split("-")[1].split("+")[0] : "";
      if (cPre && !lPre) return true;
      if (lPre && cPre) return lPre.localeCompare(cPre, "en", { numeric: true }) > 0;
      return false;
    }
    // 折叠记忆：记住「哪个版本折叠过」，同版本保持折叠；插件更新到新版本自动展开。
    function readSponsorFolded(currentVersion, storage) {
      try {
        const st = storage || globalThis.localStorage;
        if (!st || typeof st.getItem !== "function") return false;
        const raw = st.getItem(SPONSOR_FOLD_KEY);
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.folded !== true) return false;
        const cv = String(currentVersion || "").trim();
        return cv ? String(parsed.version || "") === cv : true;
      } catch { return false; }
    }
    function writeSponsorFolded(folded, currentVersion, storage) {
      try {
        const st = storage || globalThis.localStorage;
        if (st && typeof st.setItem === "function") {
          st.setItem(SPONSOR_FOLD_KEY, JSON.stringify({ folded: Boolean(folded), version: String(currentVersion || "").trim() }));
        }
      } catch {}
    }
    let updateCheckOnce = null;
    // 每次打开 DSH（GUI 页面加载）只检索一次更新；重挂载/切页签共享同一个结果。
    function requestUpdateCheckOnce() {
      if (updateCheckOnce) return updateCheckOnce;
      updateCheckOnce = postBridge("update-check", { op: "update-check" })
        .then((payload) => (payload && payload.ok === true && payload.value ? payload.value : null))
        .catch(() => null);
      return updateCheckOnce;
    }
    const CLIENT_NEWS = [
      {
        version: "1.6.7",
        date: "2026-12-20",
        title: "升级后旧配置与自定义档不再被新版默认盖住",
        titleEn: "Upgrades no longer overwrite old settings and custom presets",
        bullets: [
          "整份没改过的旧推荐档快照会自动跟新版推荐档更新。",
          "改过的旧自定义档和旧配置整套原样保留，故意设的低下限（比如 1K）不会被抬回默认值。",
          "新版保存的档会记下当时的默认基线：以后没动过的项跟新版走，自己改过的值始终保留。",
          "旧设置键名会自动合并；读取时不改磁盘，下次在面板里保存才写入新格式。",
        ],
        bulletsEn: [
          "An untouched old Recommended preset automatically follows the new version's Recommended preset.",
          "Edited old custom presets and old settings are kept as is — a low floor you chose (e.g. 1K) is not raised back to the default.",
          "Presets saved by the new version record their default baseline: untouched items follow new versions, edited values stay.",
          "Old setting keys are merged automatically; reading never writes the disk, the new format is saved only on the next panel save.",
        ],
      },
      {
        version: "1.6.6",
        date: "2026-12-20",
        title: "压缩更可靠，界面文字与排版修好",
        titleEn: "More reliable compaction; UI text and layout fixed",
        bullets: [
          "对话变长后压不动、反复失败的问题修好了；重开会话也不会再报错或从列表消失。",
          "压缩只改会话尾部：前面内容原样保留，最近几轮不动，旧内容收成摘要卡，缓存继续命中。",
          "原文确实找不到时会在卡片里说明，不会卡在同一刀上空转。",
          "语言按钮只切换本插件文字；中文页签恢复为「压缩」，全部会话的刷新回到第一行。",
          "1.6.0～1.6.3 有会话重载缺陷，已废弃不要安装；1.6.4/1.6.5 未发布，内容并入本版。",
        ],
        bulletsEn: [
          "Fixed failing or stalling compaction in long conversations; reopening a session no longer errors or drops it from the list.",
          "Compaction only changes the session tail: earlier content stays, recent rounds are untouched, old content becomes a summary card, the cache keeps hitting.",
          "When original text truly can't be found, the card says so instead of spinning on the same cut.",
          "The language button now switches only this plugin's text; the Chinese tab is called \"Compaction\" again, and All-sessions refresh is back on the first row.",
          "1.6.0–1.6.3 have a session-reload defect and are deprecated; 1.6.4/1.6.5 were never published, merged into this version.",
        ],
      },
      {
        version: "1.6.3",
        date: "2026-12-19",
        title: "已废弃，请勿安装（内容并入 1.6.6）",
        titleEn: "Deprecated, do not install (merged into 1.6.6)",
        bullets: [
          "这个版本在回合中压缩时会把会话记录写坏，重开会话可能报错甚至从列表消失。",
          "请改用 1.6.6 或稳定版 1.5.1；这里的修复已并入 1.6.6。",
        ],
        bulletsEn: [
          "This version corrupted session records when compacting mid-turn; reopened sessions could error or vanish from the list.",
          "Use 1.6.6 or stable 1.5.1 instead; the fixes here are all in 1.6.6.",
        ],
      },
      {
        version: "1.6.0",
        date: "2026-12-19",
        title: "缓存账、大刀改成保前缀的批尾切、面板加了上下文与热力图",
        titleEn: "Cache accounting, prefix-preserving big cut, context & heatmap views",
        bullets: [
          "上一刀切完会拿下一步的真实用量对账，整段掉缓存就暂停这条会话的小刀十分钟；还加了缓存前缀保护和按缓存价算的回本公式。",
          "一刀下限抬到 8000；推荐档按全部会话重调：小刀 4.8 万起、净收益 8000、8 步回本，中刀关掉，过 27 万用大刀压回约 16 万。",
          "大刀改成自己的批尾切：保留前缀缓存，只重写新卡和最近几轮；可选当前模型或本地脚本，官方整段只兜底。",
          "面板能看上下文和缓存了：占用环、缓存命中与明细；顶栏分本会话、当前工作区、全部会话，后两个加热力图、排行和工作区分布；六类刀法都算进统计。",
          "手动压缩和插件大刀分开记账，面板不再把旧刀算到刚压的这一刀上；调完旋钮点「存为预设」存整套值并直接生效；恢复默认回推荐值不会清零。面板支持中英文，右上角地球图标可切换。",
        ],
        bulletsEn: [
          "After a cut the next step checks real usage; if the whole cache drops, small cuts pause for ten minutes; added prefix protection and a cache-price payback formula.",
          "Cut floor raised to 8000; recommended retuned across sessions: small from 48k, net gain 8000, 8-step payback; medium off; above 270k big cut back to ~160k.",
          "Big cut is our own batch-tail cut: keep the prefix cache, rewrite only new card + recent rounds; current model or local script, official full only as fallback.",
          "Panel shows context & cache: usage ring, hit rate & details; header scopes session/workspace/all, the latter two add heatmap, ranking, workspace list; six knife types counted.",
          "Manual compaction and plugin big cuts are booked separately; presets store the whole value set and apply; reset to defaults won't zero everything; bilingual panel with a globe toggle.",
        ],
      },
      {
        version: "1.5.1",
        date: "2026-12-18",
        title: "修中刀那一段的字叠在一起",
        titleEn: "Fix overlapping text in the medium-cut section",
        bullets: [
          "1.5.0 给预设开关加的滑块碰上了旧的名字，把「调整旋钮」里中刀那一段的字挤成了一团。",
          "现在两套样式各用各的名字，勾选标签和滑块都恢复正常。",
        ],
        bulletsEn: [
          "The preset toggle slider added in 1.5.0 used an old class name and collided with the knob panel's checkbox labels, squeezing the medium-cut text into a pile.",
          "Both styles now use their own names; checkbox labels and sliders render normally again.",
        ],
      },
      {
        version: "1.5.0",
        date: "2026-12-14",
        title: "0.3.0 下压缩重新生效，自定义预设也一起换过来",
        titleEn: "Compaction works again under 0.3.0; custom presets swapped too",
        bullets: [
          "DSH 0.3.0 换了结构，压缩挪进每个预设自己的隔离区，旧办法够不到，被动压缩停了两周。",
          "现在覆盖五个内置预设，把预设里的官方压缩换成本插件，其余不动。",
          "自己建或别的插件装的预设以前管不到，现在也会一起换成本插件；压缩页总开关右边新增「预设接管」，每行一个开关，想关也能单独关。",
          "重启后实测：预设里加载的已经是本插件，并且真的裁了一刀，省下约 6 千 token。",
          "支持范围放宽到 0.4.0，免得官方发正式版时被拒绝加载。",
        ],
        bulletsEn: [
          "DSH 0.3.0 redesign moved compaction into each preset's isolation zone; the old approach couldn't reach it and passive compaction was dead for two weeks.",
          "Now covers five built-in presets, swapping official compaction for this plugin and leaving the rest untouched.",
          "User/third-party presets were previously out of reach; now they are swapped too; a new Preset takeover toggle list appears beside the master switch.",
          "After restart, a real session showed the plugin engine loaded and one cut run, saving about 6k tokens.",
          "Supported range widened to 0.4.0 so the official release won't refuse loading.",
        ],
      },
      {
        version: "1.4.8",
        date: "2026-12-03",
        title: "修启动报错，压缩构成能按时间看",
        titleEn: "Startup crash fixed; time view for compaction composition",
        bullets: [
          "修好了一个启动报错：同时开两个预设时，预设那一层以前每次启动都会失败。",
          "压缩构成多了一个「按时间」看法，能看出哪一段切得最密。",
          "「我方卡片」下面改成小 28 · 大 11 这种写法，没切过的刀不再写出来。",
          "格子变窄时数字会自动小一档，说明文字最多折两行，不再被省略号吃掉半句。",
        ],
        bulletsEn: [
          "Fixed a startup error: with two presets enabled, the preset layer failed on every start.",
          "Compaction composition gained a \"by time\" view showing where cuts are densest.",
          "\"Our cards\" now reads like Small 28 · Big 11; knife types with no cuts aren't shown.",
          "Numbers step down one size in narrow cells and hints wrap at two lines instead of being cut off.",
        ],
      },
      {
        version: "1.4.7",
        date: "2026-11-27",
        title: "日间模式看清了，手动单独成类，入口写了用途",
        titleEn: "Day mode is readable; manual is its own type; entry labels explain purpose",
        bullets: [
          "日间模式下的小字以前几乎看不见（KPI 提示、旋钮说明、表头），现在都调深、调大了一档。",
          "「手动压缩」这一类改叫「手动」，并单独占一种颜色，不再和「旧卡片」撞成一个色。",
          "面板里不再有压缩按钮：压缩请在对话里发 /compact，这个面板只负责统计。",
          "调试信息、文档与出处各多了一句说明，点进去之前就知道里面有什么。",
          "「最近一刀」的时间不再被省略号截断，完整时间鼠标停一下就能看到。",
        ],
        bulletsEn: [
          "Small text in day mode used to be almost invisible (KPI hints, knob notes, headers) — now darker and one size larger.",
          "\"Manual compaction\" is now \"Manual\" with its own color, no longer sharing the color of old cards.",
          "There is no compact button in the panel: use /compact in chat; this panel is stats only.",
          "Debug and Docs entries have a one-line purpose so you know what's inside before clicking.",
          "\"Latest cut\" time is no longer truncated; hover to see the full time.",
        ],
      },
      {
        version: "1.4.6",
        date: "2026-11-27",
        title: "刀法归属修正，面板重排，新增手动压缩",
        titleEn: "Knife attribution fixed, panel reordered, manual compaction added",
        bullets: [
          "刀法归属修好了：手动 /compact 和宿主自己触发的压缩不再被记成大刀。",
          "面板重排：左边刀法统计，右边切点、手动压缩、调试、文档四块，底边对齐。",
          "切点、文档、调试改成浮层二级界面：点空白、按 Esc 或点返回都能收，关掉页面不抖动。",
          "新增「手动压缩」按钮，直接发宿主自带的 /compact。",
          "去掉重复的「调整旋钮」按钮，也删掉了写给自己看的说明文字。",
        ],
        bulletsEn: [
          "Knife attribution fixed: manual /compact and host-triggered compaction are no longer counted as big cuts.",
          "Panel reordered: knife stats on the left; cut points, manual compact, debug and docs on the right, bottom-aligned.",
          "Cut points, docs and debug became overlay subviews: click outside, press Esc or Back to close; the page doesn't jump.",
          "Added a Manual compaction button that sends the host's own /compact.",
          "Removed the duplicate Tune knobs button and notes written for ourselves.",
        ],
      },
      {
        version: "1.4.0",
        date: "2026-11-26",
        title: "本地脚本可选版本，中刀归队，反馈能带参数",
        titleEn: "Two local script versions; medium cut back in queue; feedback can include parameters",
        bullets: [
          "本地脚本分「选优版」和「稳定版」两个版本，默认用选优版；小刀、中刀、大刀共用这一个开关。",
          "选优版优先保住报错、路径、命令和你最后说的约束，同一段报错只留一条。",
          "同样预算实测：丢掉的关键事实从 7 条降到 3 条，保住的有用行从 47 条升到 52 条。",
          "稳定版就是以前的按顺序留行，想要「每次同一张卡」就切回去。",
          "中刀组默认收起了；中刀和大刀的启用线互相咬住，存反了会直接提醒「中刀永远轮不到」。",
          "「官方模型」改叫「当前模型」，避免误会成 DeepSeek 官方账号的模型。",
          "反馈按钮能带全部切割参数和刀法统计，仍然只有数字，不带一句聊天正文。",
        ],
        bulletsEn: [
          "Local script has Ranked and Stable versions, Ranked by default; small, medium and big cuts share the switch.",
          "Ranked prioritises errors, paths, commands and your last constraints; each repeated error keeps one line.",
          "With the same budget, lost key facts drop from 7 to 3 and kept useful lines rise from 47 to 52.",
          "Stable is the old keep-in-order behavior; pick it for \"same input, same card\" predictability.",
          "Medium group is collapsed by default; medium and big enable lines interlock and a bad save warns \"medium will never run\".",
          "\"Official model\" renamed to \"current model\" to avoid confusion with DeepSeek official-account models.",
          "Feedback can attach all cut parameters and knife statistics; still numbers only, no chat text.",
        ],
      },
      {
        version: "1.3.32",
        date: "2026-11-26",
        title: "更新日志：右上角一点就开，浮在面板上方",
        titleEn: "Changelog: one click at top right, floats above the panel",
        bullets: [
          "顶栏右上角新增「更新日志」按钮，就在版本号左边；点开浮在面板上层，下面的统计不动，点浮层外面即收起。",
          "内容按「版本号 → 一句话标题 → 几条要点」排，从新到旧可上下滚，一屏能读完一整版。",
          "以前按钮点了像没反应、或者读不到记录就整块消失的毛病，一并修好了；现在面板自带要点，最少也看得到改了什么。",
        ],
        bulletsEn: [
          "New Changelog button at the top right beside the version; opens above the panel, stats below stay put; click outside to close.",
          "Entries show version → one-line title → bullets, newest first, scrollable; a whole release fits one screen.",
          "Fixed the button seeming dead or content vanishing when unreadable; bundled highlights always show what changed.",
        ],
      },
      {
        version: "1.3.27",
        date: "2026-11-26",
        title: "更新日志挪到右上角，排版改成给人读的",
        titleEn: "Changelog moved to top right, written for humans",
        bullets: [
          "顶栏右上角、版本号左边多了一个「更新日志」按钮，点开随时能看，再点收起。",
          "每一版按「版本号 → 一句话标题 → 几条要点」排，不再是挤成一团的原文。",
        ],
        bulletsEn: [
          "New Changelog button at the top right beside the version; open any time, click again to close.",
          "Each release shows version → one-line title → bullets instead of a wall of raw text.",
        ],
      },
      {
        version: "1.3.26",
        date: "2026-11-26",
        title: "更新日志不会再整块消失",
        titleEn: "Changelog no longer vanishes",
        bullets: [
          "以前读不到更新记录时，这块内容会凭空不见；现在面板自带一份要点，最少也能看到改了什么。",
        ],
        bulletsEn: [
          "When old notes couldn't be read the section used to disappear; the panel now bundles highlights so you can always see what changed.",
        ],
      },
      {
        version: "1.3.25",
        date: "2026-11-26",
        title: "安装提示改成正确的装法",
        titleEn: "Install hint points to the right thing",
        bullets: [
          "以前给出的安装地址现在打开是网页，照它装会报错；现在直接给 npm 包名。",
        ],
        bulletsEn: [
          "The old install address opened a web page; following it errored. Now it gives the npm package name directly.",
        ],
      },
      {
        version: "1.3.24",
        date: "2026-11-26",
        title: "收尾停止线下限抬高，不再和小刀撞车",
        titleEn: "Tail-stop floor raised so it doesn't collide with small cuts",
        bullets: [
          "「收尾停止线」最低从 8k 抬到 32k，必须比一刀切掉的量更大，否则等于把一刀拆成两刀。",
          "常用区间改为 48k–96k；推荐档、小刀优先、大刀优先三个预设都同步改好。",
          "实现文件重新分组到 src/ 下，根目录只留宿主直接找的文件。",
        ],
        bulletsEn: [
          "\"Tail stop line\" minimum raised from 8k to 32k; it must exceed one cut's size or a cut gets split in two.",
          "Common range is now 48k–96k; Recommended, Small-cut first and Big-cut first all updated.",
          "Implementation files regrouped under src/; only host-looked-up files stay at the root.",
        ],
      },
      {
        version: "1.3.23",
        date: "2026-11-25",
        title: "面板里可以直接报问题",
        titleEn: "Report problems straight from the panel",
        bullets: [
          "调试卡新增「复制脱敏诊断」与「去 GitHub 提 issue」，诊断会自动抹掉家目录、会话 id 和密钥。",
          "大刀的说明文字改对了：它既可以用当前模型，也可以切成本地脚本。",
        ],
        bulletsEn: [
          "Debug card adds Copy redacted diagnostics and Open GitHub issue; diagnostics strip home dir, session id and keys.",
          "Big-cut explanation fixed: it can use the current model or be switched to the local script.",
        ],
      },
      {
        version: "1.3.22",
        date: "2026-11-25",
        title: "修好了「插件起不来、压缩全停」",
        titleEn: "Fixed \"plugin won't start, all compaction off\"",
        bullets: [
          "新版 Cordis（4.0.0-rc.12）下插件会直接报错退出，而官方压缩已被关掉，等于整条会话没有压缩。已修复。",
          "许可证文件改成标准 MIT，仓库页不再显示「无法识别」。",
        ],
        bulletsEn: [
          "Under new Cordis (4.0.0-rc.12) the plugin exited with an error while official compaction was already off, leaving sessions uncompacted. Fixed.",
          "License is now standard MIT; the repo page no longer shows \"unrecognized\".",
        ],
      },
      {
        version: "1.3.20",
        date: "2026-11-24",
        title: "大刀可选当前模型或本地脚本",
        titleEn: "Big cut can use current model or local script",
        bullets: [
          "大刀默认用当前模型归纳，也可以在面板里切成零模型调用的本地脚本，不花钱。",
          "卡片和面板的时间都改成年月日完整显示，跨天不再只剩时分秒。",
          "顶栏右上角开始显示版本号。",
        ],
        bulletsEn: [
          "Big cut synthesises with the current model by default; switch to a zero-model local script in the panel for free.",
          "Cards and panel times show full dates, no longer time-only when crossing days.",
          "The top right header now shows the version.",
        ],
      },
      {
        version: "1.3.19",
        date: "2026-11-24",
        title: "真·零副本：不再为每一刀留一份全文备份",
        titleEn: "Truly zero-copy: no more full-text backup per cut",
        bullets: [
          "以前每切一刀都在磁盘留一份原文副本，现在默认不写，只记事件号，需要时从会话日志按号回读。",
          "卡片上会写明原文在会话日志的哪个事件号，不再含糊。",
        ],
        bulletsEn: [
          "Previously every cut left an original-text copy on disk; now it's off by default, only event numbers are recorded and text is read back from the session log.",
          "Cards state which session-log event number holds the original text, no ambiguity.",
        ],
      },
    ];
    function versionRank(version) {
      return String(version || "").split(".").map((part) => Number(part) || 0);
    }
    function compareVersion(a, b) {
      const left = versionRank(a);
      const right = versionRank(b);
      for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
        const diff = (right[i] || 0) - (left[i] || 0); // 降序：新的在前
        if (diff) return diff;
      }
      return 0;
    }
    function mergeNews(hostEntries, digest) {
      const known = new Set(digest.map((entry) => entry.version));
      const fresh = (Array.isArray(hostEntries) ? hostEntries : [])
        .filter((entry) => entry && entry.version && !known.has(entry.version));
      const merged = [...fresh, ...digest].filter((entry) => entry && entry.version);
      return merged.sort((a, b) => compareVersion(a.version, b.version));
    }

    function readSeenVersion() {
      try { return String(globalThis.localStorage?.getItem(NEWS_SEEN_KEY) || ""); } catch { return ""; }
    }
    function writeSeenVersion(version) {
      try { globalThis.localStorage?.setItem(NEWS_SEEN_KEY, String(version || "")); } catch {}
    }

    function newsShouldAuto(version) {
      const current = String(version || "").trim();
      if (!current) return false;
      return readSeenVersion() !== current;
    }

    function NewsCard(props) {
      const { t, news, version, open, onClose, source, historyOpen, onToggleHistory, lang } = props;
      const entries = news && Array.isArray(news.entries) ? news.entries : [];
      if (!open || !entries.length) return null;
      const useEn = lang === "en";
      const sorted = entries.slice().sort((a, b) => compareVersion(a.version, b.version));
      const shown = historyOpen ? sorted.slice(0, 12) : sorted.slice(0, 1);
      const current = String(version || (sorted[0] && sorted[0].version) || "");
      return h("div", { className: "sp-card sp-news", "data-news": current, "data-news-source": source || "host" },
        h("div", { className: "sp-news-top" },
          h("span", { className: "sp-news-title-main" }, t("spine.newsTitle")),
          h("button", {
            className: "sp-btn sp-news-ok",
            "data-news-ok": "1",
            onClick: () => onClose && onClose(current),
          }, t("spine.newsDismiss"))),
        h("div", { className: "sp-news-body" }, shown.map((entry, index) => h("section", {
          className: "sp-news-item" + (index === 0 ? " sp-news-first" : ""),
          key: entry.version,
        },
          h("div", { className: "sp-news-head" },
            h("span", { className: "sp-news-ver" }, "v" + entry.version),
            entry.date ? h("span", { className: "sp-news-date" }, entry.date) : null),
          (useEn ? entry.titleEn || entry.title : entry.title)
            ? h("div", { className: "sp-news-title" }, useEn ? entry.titleEn || entry.title : entry.title) : null,
          (useEn && Array.isArray(entry.bulletsEn) && entry.bulletsEn.length ? entry.bulletsEn : entry.bullets)
          && (useEn && Array.isArray(entry.bulletsEn) && entry.bulletsEn.length ? entry.bulletsEn : entry.bullets).length
            ? h("ul", { className: "sp-news-list" }, (useEn && Array.isArray(entry.bulletsEn) && entry.bulletsEn.length ? entry.bulletsEn : entry.bullets).slice(0, 8).map((text, i) => h("li", { key: i }, text)))
            : null,
          null))),
        sorted.length > 1
          ? h("button", {
            className: "sp-btn sp-news-history",
            "data-news-history": historyOpen ? "hide" : "show",
            onClick: () => onToggleHistory && onToggleHistory(),
          }, (historyOpen ? t("spine.newsHistoryHide") : t("spine.newsHistory")) + "（" + sorted.length + "）")
          : null);
    }

    function tencentLogoSvg(className) {
      return h("svg", { className, viewBox: "0 0 75 20", width: 75, height: 20, "aria-hidden": "true" },
        TENCENT_CLOUD_PATHS.map((d, i) => h("path", { key: "c" + i, d, fill: "#006eff" })),
        TENCENT_WORD_PATHS.map((d, i) => h("path", { key: "w" + i, d, className: "sp-tc-word" })));
    }

    function tencentCloudIconSvg(className) {
      return h("svg", { className, viewBox: "0 0 28 20", width: 28, height: 20, "aria-hidden": "true" },
        TENCENT_CLOUD_PATHS.map((d, i) => h("path", { key: "c" + i, d, fill: "#006eff" })));
    }

    function SponsorCard(props) {
      const { t, folded, onToggleFold } = props;
      if (folded) {
        return h("button", {
          type: "button", className: "sp-card sp-sponsor sp-sponsor-mini", "data-sponsor": "folded", "data-sponsor-expand": "1",
          onClick: () => onToggleFold && onToggleFold(), title: t("spine.sponsorExpandHint"), "aria-label": t("spine.sponsorExpandHint"),
        },
          h("span", { className: "sp-sponsor-vmark" },
            tencentCloudIconSvg("sp-sponsor-cloud-only"),
            h("span", { className: "sp-sponsor-vname", "aria-hidden": "true" },
              Array.from(String(t("spine.sponsorVerticalName") || "")).slice(0, 4).map((ch, i) => h("span", { key: "ch" + i }, ch)))));
      }
      return h("div", { className: "sp-card sp-sponsor", "data-sponsor": "open" },
        h("div", { className: "sp-sponsor-top" },
          h("span", { className: "sp-sponsor-tag" }, t("spine.sponsorTag")),
          h("button", {
            type: "button", className: "sp-sponsor-fold", "data-sponsor-fold": "1",
            onClick: () => onToggleFold && onToggleFold(), title: t("spine.sponsorFoldHint"),
          }, t("spine.sponsorFold"))),
        h("a", {
          className: "sp-sponsor-link", href: SPONSOR_URL, target: "_blank", rel: "noopener noreferrer sponsored",
          title: t("spine.sponsorOpenHint"),
        },
          tencentLogoSvg("sp-sponsor-logo"),
          h("div", { className: "sp-sponsor-price-row" },
            h("span", { className: "sp-sponsor-price-pre" }, t("spine.sponsorPre")),
            h("span", { className: "sp-sponsor-price-num" }, "68"),
            h("span", { className: "sp-sponsor-price-unit" }, t("spine.sponsorUnit"))),
          h("div", { className: "sp-sponsor-chips" },
            h("span", { className: "sp-sponsor-chip" }, t("spine.sponsorChip1")),
            h("span", { className: "sp-sponsor-chip" }, t("spine.sponsorChip2"))),
          h("span", { className: "sp-sponsor-cta" }, t("spine.sponsorCta"))));
    }

    function UpdateBadge(props) {
      const { t, info } = props;
      if (!info || info.hasUpdate !== true || !info.latest) return null;
      const ver = String(info.latest).replace(/^v/i, "");
      return h("a", {
        className: "sp-update-badge", "data-update-badge": "1",
        href: info.url || "https://github.com/Raysnows/dsh-live-compact-x/releases/latest",
        target: "_blank", rel: "noopener noreferrer",
        title: t("spine.updateAvailableHint", { v: ver }),
      },
        h("svg", { width: 11, height: 11, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" },
          h("path", { d: "M8 12.5V3.5M8 3.5L4.25 7.25M8 3.5l3.75 3.75", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" })),
        h("span", { className: "sp-update-ver" }, "v" + ver));
    }

    function renderPanel(props, state, scope, bump, setScope, mid, ui) {
      const t = props.t;
      const model = props.model;
      const actions = props.actions || {};
      const cfg = (ui && ui.cfg) || null;
      const store = (ui && ui.store) || null;
      const panelLang = ui && ui.lang === "en" ? "en" : "zh";
      const shell = model && typeof model.shell === "function"
        ? (() => { try { return model.shell() || {}; } catch { return null; } })()
        : null;
      const all = scope === "all";
      const workspaceScope = scope === "workspace";
      const aggregated = all || workspaceScope;
      const sidForDiag = state && typeof state.sid === "string" ? state.sid : "";
      const timelineAll = Boolean(ui && ui.timelineAll);
      const global = (state && state.global) || {};
      const sessionCuts = Array.isArray(state && state.cuts) ? state.cuts : [];
      const settings = (state && state.settings) || {};
      const rawCurrentOf = (name) => {
        if (cfg) {
          const own = cfg.draft[name];
          if (own !== undefined && own !== null) return String(own);
          const effective = Number(cfg.effective[name]);
          if (cfg.effective[name] !== undefined && Number.isFinite(effective)) return String(effective);
        }
        const field = model && typeof model.field === "function"
          ? (() => { try { return model.field(name) || {}; } catch { return {}; } })()
          : {};
        const staged = field && field.text !== undefined && field.text !== null ? String(field.text) : "";
        if (staged !== "") return staged;
        const resolved = Number(settings[name]);
        return Number.isFinite(resolved) ? String(resolved) : "";
      };
      const lineValueOf = (name) => {
        const n = Number(rawCurrentOf(name));
        return Number.isFinite(n) ? n : 0;
      };
      const previewKnives = normalizeKnifeLines({
        chunkMin: lineValueOf("chunkMin"), chunkMax: lineValueOf("chunkMax"),
        keepRoundTokens: lineValueOf("keepRoundTokens"), minTokens: lineValueOf("minTokens"),
        deepCutAbove: lineValueOf("deepCutAbove"), officialAbove: lineValueOf("officialAbove"),
        bigGate: lineValueOf("bigGate"), mergeMaxSpan: lineValueOf("mergeMaxSpan"),
      });
      const currentOf = (name) => KNIFE_LINE_KEYS.includes(name)
        ? String(previewKnives[name])
        : rawCurrentOf(name);

      const boundedMeta = (name) => {
        const base = KNOB_META[name];
        if (!base) return base;
        const p = previewKnives;
        const C = Number(p.chunkMax) || 0;
        const stop = Math.max(Number(p.keepRoundTokens) || 0, C);
        const midOn = Number(p.deepCutAbove) > 0;
        const bigOn = Number(p.officialAbove) > 0;
        const minT = Number(p.minTokens) || 0;
        const out = { ...base };
        if (name === "chunkMin") {
          out.max = Math.min(base.max, C);
        } else if (name === "keepRoundTokens") {
          out.min = Math.max(base.min, C);
        } else if (name === "deepCutAbove") {
          out.min = Math.max(base.min, stop + C, minT);
          out.max = Math.min(base.max, (bigOn ? Number(p.officialAbove) : Number(p.bigGate)) - C);
        } else if (name === "officialAbove") {
          out.min = Math.max(base.min, (midOn ? Number(p.deepCutAbove) : stop) + C, minT);
          out.max = Math.min(base.max, Number(p.bigGate) || base.max);
        } else if (name === "bigGate") {
          if (bigOn) out.min = Math.max(base.min, Number(p.officialAbove));
          else if (midOn) out.min = Math.max(base.min, Number(p.deepCutAbove) + C);
        } else if (name === "mergeMaxSpan" && midOn) {
          const ceiling = bigOn ? Number(p.officialAbove) : Number(p.bigGate);
          const room = Math.max(0, ceiling - Number(p.deepCutAbove));
          out.max = Math.max(1, Math.min(base.max, Math.floor(room / Math.max(1, C))));
        }
        if (!(out.max > out.min)) out.max = out.min;
        if (Array.isArray(out.usual)) {
          out.usual = out.usual.map((v) => Math.max(out.min, Math.min(out.max, v)));
        }
        return out;
      };
      const midEnabled = Number(previewKnives.deepCutAbove) > 0;
      const bigEnabled = Number(previewKnives.officialAbove) > 0;
      const knifeLineClash = midEnabled && bigEnabled && Number(previewKnives.deepCutAbove) >= Number(previewKnives.officialAbove);
      const knifeAutoFixes = KNIFE_LINE_KEYS
        .filter((name) => Math.abs(lineValueOf(name) - Number(previewKnives[name] || 0)) > 1e-9);
      const docs = (state && state.docs) || {};
      const allKnives = global.knives || {};
      const insightsState = (ui && ui.insights) || null;
      const ins = insightsState && insightsState.data && insightsState.data.scope === scope ? insightsState.data : null;
      const legacyAll = all ? {
        scope: "all", generatedAt: global.generatedAt || 0, since: global.since || 0,
        workspace: null,
        totals: { sessions: num(global.sessions), cutSessions: num(global.sessions), cuts: 0, saved: 0,
          prompt: 0, cacheRead: 0, cacheWrite: 0, uncachedInput: 0, output: 0, cacheHit: null, turns: 0, steps: 0 },
        knives: allKnives, attempts: global.attempts || {},
        heatmap: [], sessions: [], workspaces: [],
      } : null;
      const agg = aggregated ? (ins || legacyAll) : null;
      const aggTotals = (agg && agg.totals) || {};
      const subtitle = aggregated
        ? (all ? t("spine.scopeAllHint") : t("spine.scopeWorkspaceHint"))
          + (agg && agg.generatedAt ? " " + fmtClock(agg.generatedAt) : "")
          + (workspaceScope && agg && agg.workspace && agg.workspace.name ? " · " + agg.workspace.name : "")
          + (all && agg && agg.workspaces && agg.workspaces.length ? " · " + t("spine.workspacesSub", { n: agg.workspaces.length }) : "")
        : t("spine.scopeSessionHint");
      const versionValue = String(docs.version ?? "").trim().replace(/^v/i, "");
      const sponsorFoldedNow = ui && typeof ui.sponsorFolded === "boolean" ? ui.sponsorFolded : readSponsorFolded(versionValue);
      const bridgeNews = cfg && cfg.news && Array.isArray(cfg.news.entries) ? cfg.news.entries : [];
      const panelNews = {
        entries: mergeNews(bridgeNews, CLIENT_NEWS),
        source: bridgeNews.length ? "host" : "embedded",
      };
      const swState = (cfg && cfg.sw) || null;
      const switchReady = Boolean(store && cfg && cfg.status === "ready");
      const masterOn = swState ? Boolean(all ? swState.global : swState.session) : true;
      const masterBusy = Boolean(cfg && (cfg.swSaving || cfg.saving));
      const masterSwitch = h("label", {
        className: "sp-master" + (masterOn ? " sp-master-on" : ""),
        title: t("spine.switchHint"),
      },
        h("input", {
          type: "checkbox",
          "data-master": all ? "all" : "session",
          checked: masterOn,
          disabled: !switchReady || masterBusy,
          onChange: (event) => {
            const next = Boolean(event.target.checked);
            if (store) void store.setSwitch(all ? "all" : "session", next, state && state.sid);
          },
        }),
        h("span", { className: "sp-master-label" }, t(all ? "spine.switchAll" : "spine.switchSession")),
        h("span", { className: "sp-master-state" }, masterOn ? t("spine.on") : t("spine.offShort")));
      const topbar = h("div", { className: "sp-topbar" },
        h("div", { className: "sp-scope" },
          [["session", "spine.scopeSession"], ["workspace", "spine.scopeWorkspace"], ["all", "spine.scopeAll"]].map(([key, label]) => h("button", {
            key,
            className: "sp-scope-btn",
            "data-scope": key,
            "data-on": scope === key ? "1" : "0",
            "aria-pressed": scope === key ? "true" : "false",
            onClick: () => setScope(key),
          }, t(label)))),
        swState && !workspaceScope ? masterSwitch : null,
        h("button", {
          type: "button",
          className: "sp-btn sp-tk-entry" + (ui && ui.subView === "presets" ? " sp-tk-entry-on" : ""),
          "data-preset-open": "1",
          title: t("spine.presetEntryHint"),
          onClick: () => ui && ui.openSub && ui.openSub("presets"),
        }, t("spine.presetEntry")),
        h("span", { className: "sp-topbar-sub" }, subtitle),
        versionValue
          ? h("button", {
            type: "button",
            className: "sp-btn sp-news-entry" + (ui && ui.newsOpen ? " sp-news-entry-on" : ""),
            "data-news-open": "1",
            "aria-expanded": ui && ui.newsOpen ? "true" : "false",
            title: t(ui && ui.newsOpen ? "spine.newsOpen" : "spine.newsToggle"),
            onClick: () => ui && ui.toggleNews && ui.toggleNews(),
          }, t("spine.newsEntry"))
          : null,
        versionValue
          ? h("button", {
            type: "button",
            className: "sp-version",
            "data-version": versionValue,
            "data-news-toggle": "1",
            "aria-expanded": ui && ui.newsOpen ? "true" : "false",
            title: t("spine.version") + " " + versionValue + " · " + t(ui && ui.newsOpen ? "spine.newsOpen" : "spine.newsToggle"),
            onClick: () => ui && ui.toggleNews && ui.toggleNews(),
          }, "v" + versionValue)
          : null,
        versionValue && ui && ui.updateInfo
          ? h(UpdateBadge, { key: "update-badge", t, info: ui.updateInfo })
          : null,
        ui && typeof ui.toggleLanguage === "function"
          ? h("button", {
            type: "button",
            className: "sp-lang-btn",
            "data-lang-switch": "1",
            title: t("spine.languageSwitch"),
            "aria-label": t("spine.languageSwitch"),
            onClick: () => ui.toggleLanguage(),
          }, h("svg", { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
            h("circle", { cx: 12, cy: 12, r: 9 }),
            h("path", { d: "M3 12h18" }),
            h("path", { d: "M12 3c2.8 2.5 4.2 5.5 4.2 9s-1.4 6.5-4.2 9c-2.8-2.5-4.2-5.5-4.2-9S9.2 5.5 12 3z" })))
          : null,
        h("button", {
          className: "sp-btn sp-topbar-reload",
          title: t("spine.reloadHint"),
          onClick: () => { try { globalThis.location?.reload?.(); } catch {} },
        }, t("spine.reloadPage")));
      if (!state) {
        return h("div", { className: "sp-root", ref: rootRef, "data-spine-cover": "", "data-conversation-composer-overlay": "" }, topbar,
          h("div", { className: "sp-empty" }, t("spine.unavailable")));
      }
      if (aggregated && !agg) {
        const failed = insightsState && insightsState.status === "error";
        const rawError = (insightsState && insightsState.error) || "";
        const needsRestart = /unknown op/i.test(rawError);
        return h("div", { className: "sp-root", ref: rootRef, "data-spine-cover": "", "data-conversation-composer-overlay": "" },
          topbar,
          h("div", { className: "sp-card sp-insights-state" },
            h("div", { className: "sp-empty" }, failed ? (needsRestart ? t("spine.insightsNeedsRestart") : t("spine.insightsError") + " " + rawError) : t("spine.loadingInsights")),
            failed && ui && typeof ui.reloadInsights === "function"
              ? h("button", { className: "sp-btn", onClick: () => ui.reloadInsights() }, t("spine.retry"))
              : null));
      }
      const derived = summarizeCuts(sessionCuts);
      const hasCounters = Boolean(state.kinds || state.savedBy);
      const counterKinds = hasCounters
        ? { ...EMPTY_KINDS, ...(state.kinds || {}) }
        : {
          small: derived.byKind.small.cuts, merge: derived.byKind.merge.cuts,
          big: derived.byKind.big.cuts, manual: derived.byKind.manual.cuts,
          plugin: derived.byKind.plugin.cuts, official: derived.byKind.official.cuts,
        };
      const savedBy = hasCounters
        ? { ...EMPTY_KINDS, ...(state.savedBy || {}) }
        : {
          small: derived.byKind.small.saved, merge: derived.byKind.merge.saved,
          big: derived.byKind.big.saved, manual: derived.byKind.manual.saved,
          plugin: derived.byKind.plugin.saved, official: derived.byKind.official.saved,
        };
      const rows = KNIFE_ORDER
        .map((kind) => {
          const stat = aggregated
            ? { cuts: num(agg && agg.knives && agg.knives[kind] && agg.knives[kind].cuts), saved: num(agg && agg.knives && agg.knives[kind] && agg.knives[kind].saved) }
            : { cuts: num(counterKinds[kind]), saved: num(savedBy[kind]) };
          return {
            kind,
            color: KNIFE_COLOR[kind],
            labelKey: KNIFE_LABEL[kind],
            cuts: stat.cuts,
            saved: stat.saved,
          };
        });
      const totalSaved = rows.reduce((sum, row) => sum + row.saved, 0);
      const totalCuts = rows.reduce((sum, row) => sum + row.cuts, 0);
      const bars = kindBars(rows);
      const slices = aggregated ? [] : cutBars(sessionCuts);
      const topKnife = rows.reduce((best, row) => (row.saved > best.saved ? row : best), { saved: 0, kind: "", cuts: 0 });
      const biggestCut = sessionCuts.reduce(
        (best, cut) => (num(cut.tokens) > num(best && best.tokens) ? cut : best),
        null,
      );
      const lastCut = sessionCuts.length ? sessionCuts[sessionCuts.length - 1] : null;
      const attempts = aggregated ? ((agg && agg.attempts) || {}) : (global.attempts || {});
      const avgPerCut = totalCuts ? Math.round(totalSaved / totalCuts) : 0;
      const mineCuts = OURS.reduce((sum, kind) => sum + num(counterKinds[kind]), 0);
      const aggCacheHit = Number(aggTotals.cacheHit);
      const hasAggCache = aggTotals.cacheHit !== null && aggTotals.cacheHit !== undefined
        && Number.isFinite(aggCacheHit) && num(aggTotals.prompt) > 0;
      const earliestSessionAt = ((agg && agg.sessions) || []).reduce((earliest, session) => {
        const at = num(session && session.createdAt);
        return at && (!earliest || at < earliest) ? at : earliest;
      }, 0);
      const sinceAt = num(agg && agg.since) || num(aggTotals.since) || earliestSessionAt;
      const cumSaved = aggregated ? num(aggTotals.cumulativeSaved) : num(state && state.cumulativeSaved);
      const fmtRatio = (value) => {
        const n = Number(value);
        if (!Number.isFinite(n)) return "?";
        return String(Math.round(n * 10000) / 10000);
      };
      const priceSourceLabel = (profile) => {
        const key = "spine.priceSource." + ((profile && profile.sourceKey) || "fallback");
        const source = t(key);
        const detail = profile && profile.sourceDetail ? String(profile.sourceDetail) : "";
        return source === key ? (detail || source) : (detail ? source + " · " + detail : source);
      };
      const cumTitle = (() => {
        if (aggregated) return t("spine.cumSavedFormulaAgg");
        const pricing = state && state.pricing && Array.isArray(state.pricing.models) ? state.pricing.models : null;
        if (!pricing || !pricing.length) return t("spine.cumSavedFormula");
        const fmtModel = (p) => {
          const name = p.model || t("spine.unknownModel");
          return (p.provider ? p.provider + "/" : "") + name + " 缓存读" + fmtRatio(p.cacheRead) + "×/缓存写" + fmtRatio(p.cacheWrite) + "×/输出" + fmtRatio(p.output) + "×";
        };
        const ratios = new Set(pricing.map((p) => fmtRatio(p.cacheRead) + "/" + fmtRatio(p.cacheWrite) + "/" + fmtRatio(p.output)));
        if (ratios.size === 1) {
          const p = pricing[0];
          return t("spine.cumSavedFormulaDynamic", {
            cr: fmtRatio(p.cacheRead), cw: fmtRatio(p.cacheWrite), out: fmtRatio(p.output),
            model: (p.provider ? p.provider + "/" : "") + (p.model || t("spine.unknownModel")),
            source: priceSourceLabel(p),
            usage: num(state.pricing.usageSummaryCuts), estimated: num(state.pricing.estimatedSummaryCuts),
          });
        }
        return t("spine.cumSavedFormulaMixed", { models: pricing.map(fmtModel).join("；") });
      })();
      const savedKpi = h(Kpi, { key: "saved", kpi: "saved", label: t("spine.saved"), value: fmtTokens(totalSaved), hint: t("spine.savedHint"), accent: true });
      const cumKpi = h(Kpi, {
        key: "cumSaved", kpi: "cumSaved",
        label: t("spine.cumSaved"),
        value: cumSaved > 0 ? fmtTokens(cumSaved) : "—",
        hint: t("spine.cumSavedHint"),
        title: cumTitle,
      });
      const countKpi = h(Kpi, {
        key: "count", kpi: "count",
        label: t("spine.count"), value: String(totalCuts),
        hint: t("spine.average") + " " + fmtTokens(totalCuts ? Math.round(totalSaved / totalCuts) : 0),
      });
      const kpis = aggregated
        ? [
          savedKpi,
          cumKpi,
          countKpi,
          h(Kpi, { key: "sessions", kpi: "sessions", label: t("spine.sessions"), value: String(num(aggTotals.sessions)), hint: t("spine.cutSessionsHint", { n: num(aggTotals.cutSessions) }) }),
          h(Kpi, { key: "cache", kpi: "cache", label: t("spine.cacheHit"), value: hasAggCache ? pctText(aggCacheHit) : "—", hint: t("spine.cacheHitHint") }),
          h(Kpi, { key: "top", kpi: "top", label: t("spine.topKnife"), value: topKnife.kind ? t(KNIFE_SHORT[topKnife.kind]) : "—", hint: topKnife.kind ? fmtTokens(topKnife.saved) + " · " + shareText(topKnife.saved, totalSaved) : t("spine.none") }),
          h(Kpi, { key: "since", kpi: "since", label: t("spine.since"), value: sinceAt ? fmtDate(sinceAt) : "—", hint: t("spine.generated") + " " + fmtClock(agg && agg.generatedAt) }),
        ]
        : [
          savedKpi,
          cumKpi,
          countKpi,
          h(Kpi, {
            key: "mine", kpi: "mine",
            label: t("spine.mine"),
            value: String(OURS.reduce((sum, kind) => sum + num(counterKinds[kind]), 0)),
            hint: knifeBreakdown(counterKinds, t),
            title: knifeBreakdownLong(counterKinds, t),
          }),
          h(Kpi, { key: "official", kpi: "official", label: t("spine.official"), value: String(num(counterKinds.official)), hint: fmtTokens(savedBy.official) + " " + t("spine.tokensShort") }),
          h(Kpi, {
            key: "biggest", kpi: "biggest",
            label: t("spine.biggest"),
            value: biggestCut ? fmtTokens(biggestCut.tokens) : "—",
            hint: biggestCut ? t(KNIFE_LABEL[kindOfCut(biggestCut)]) : t("spine.none"),
          }),
          h(Kpi, {
            key: "avg", kpi: "avg",
            label: t("spine.avgPerCut"),
            value: avgPerCut ? fmtTokens(avgPerCut) : "—",
            hint: t("spine.avgPerCutHint"),
          }),
          h(Kpi, {
            key: "last", kpi: "last",
            label: t("spine.last"),
            value: lastCut ? fmtStamp(lastCut.time) : "—",
            title: lastCut ? fmtClock(lastCut.time) : undefined,
            hint: lastCut ? fmtTokens(lastCut.tokens) + " · " + t(KNIFE_LABEL[kindOfCut(lastCut)]) : t("spine.none"),
          }),
        ];
      const compByTime = Boolean(ui && ui.compMode === "time");
      const shownSlices = !slices.length ? [] : compByTime ? cutBarsByTime(sessionCuts) : slices;
      const canSwitch = !aggregated && sessionCuts.length > 1;
      const compSwitch = canSwitch
        ? h("span", { className: "sp-seg-toggle", "data-comp-mode": compByTime ? "time" : "kind" },
          h("button", {
            type: "button",
            className: "sp-seg-btn" + (compByTime ? "" : " sp-seg-btn-on"),
            "data-comp-kind": "1",
            "aria-pressed": compByTime ? "false" : "true",
            onClick: () => ui && ui.setCompMode && ui.setCompMode("kind"),
          }, t("spine.byKind")),
          h("button", {
            type: "button",
            className: "sp-seg-btn" + (compByTime ? " sp-seg-btn-on" : ""),
            "data-comp-time": "1",
            "aria-pressed": compByTime ? "true" : "false",
            onClick: () => ui && ui.setCompMode && ui.setCompMode("time"),
          }, t("spine.byTime")))
        : null;
      const composition = h("div", { className: "sp-card" },
        h("div", { className: "sp-card-title" }, t("spine.composition"), compSwitch,
          h("span", { className: "sp-card-sub" }, fmtTokens(totalSaved) + " " + t("spine.tokensShort") + " · " + String(totalCuts) + " " + t("spine.cutsUnit"))),
        shownSlices.length
          ? h("div", { className: "sp-bar sp-bar-cut" }, shownSlices.map((seg, index) => h("div", {
            key: "cut-seg-" + index,
            className: seg.first ? "sp-seg sp-seg-first" : "sp-seg",
            style: { flexGrow: String(seg.grow), flexBasis: "0", background: seg.color },
            title: t(KNIFE_LABEL[seg.kind]) + " −" + fmtTokens(seg.cut.tokens)
              + " (" + shareText(seg.cut.tokens, totalSaved) + ")"
              + " · " + (seg.cut.start && seg.cut.end ? seg.cut.start + "→" + seg.cut.end : "—")
              + " · " + fmtClock(seg.cut.time),
          })))
          : bars.length
            ? h("div", { className: "sp-bar" }, bars.map((seg, index) => h("div", {
              key: seg.row.kind + "-" + index,
              className: "sp-seg",
              style: { width: seg.width + "%", background: seg.color },
              title: t(seg.row.labelKey) + " −" + fmtTokens(seg.row.saved) + " (" + shareText(seg.row.saved, totalSaved) + ")",
            })))
            : h("div", { className: "sp-empty" }, aggregated ? t("spine.allEmpty") : t("spine.empty")),
        bars.length
          ? h("div", { className: "sp-legend" }, bars.map((seg) => h("span", { key: "lg-" + seg.row.kind },
            h("span", { className: "sp-dot", style: { background: seg.color } }),
            t(seg.row.labelKey), " ", fmtTokens(seg.row.saved), " ", shareText(seg.row.saved, totalSaved))))
          : null);
      const statsCard = h("div", { className: "sp-card" },
        h("div", { className: "sp-card-title" }, t("spine.knifeStats"),
          h("span", { className: "sp-card-sub" }, aggregated ? (all ? t("spine.scopeHintAll") : t("spine.scopeHintWorkspace")) : t("spine.scopeHintNow"))),
        h(KnifeTable, { t, rows, total: totalSaved }),
        aggregated ? null : h("div", { className: "sp-note" }, t("spine.knifeNote")),
        aggregated
          ? h("div", { className: "sp-foot" },
            h("span", null, t("spine.attempts") + " " + String(num(attempts.cut))),
            h("span", { className: "sp-dot-sep" }, "·"),
            h("span", null, t("spine.skipped") + " " + String(num(attempts.cutSkip)) + " / " + String(num(attempts.mergeSkip))),
            h("span", { className: "sp-dot-sep" }, "·"),
            h("span", null, t("spine.official") + " " + String(num(attempts.official))),
            h("span", { className: "sp-dot-sep" }, "·"),
            h("span", null, t("spine.failed") + " " + String(num(attempts.failed))))
          : null);
      const newestFirst = sessionCuts.map((cut, index) => ({ cut, index: index + 1 })).reverse();
      const hiddenCuts = Math.max(0, newestFirst.length - TL_PREVIEW);
      const shownCuts = timelineAll ? newestFirst : newestFirst.slice(0, TL_PREVIEW);
      const timelineCard = !aggregated && sessionCuts.length
        ? h("div", { className: "sp-card" },
          h("div", { className: "sp-card-title" }, t("spine.timeline"),
            h("span", { className: "sp-card-sub" }, fmtTokens(totalSaved) + " · " + String(sessionCuts.length) + " " + t("spine.cutsUnit"))),
          h("div", { className: "sp-head" },
            h("span", null, "#"),
            h("span", null, t("spine.colKind")),
            h("span", null, t("spine.colSeq")),
            h("span", { className: "sp-num" }, t("spine.colTokens")),
            h("span", null, t("spine.colModel")),
            h("span", { className: "sp-num sp-cell-time" }, t("spine.colTime")),
            h("span", { className: "sp-num" }, t("spine.colFiles")),
            h("span", null, "")),
          h("div", { className: "sp-scroll" + (timelineAll ? " sp-scroll-tall" : "") },
            shownCuts.map((row) => h(CutRow, { key: row.cut.id + "-" + row.index, cut: row.cut, index: row.index, t, dir: state.shadowDir }))),
          hiddenCuts
            ? h("div", { className: "sp-tl-more" },
              h("button", {
                className: "sp-btn",
                onClick: () => ui?.toggleTimeline?.(),
              }, timelineAll
                ? t("spine.onlyRecent") + " " + TL_PREVIEW + " " + t("spine.cutsUnit")
                : t("spine.expandRest") + " " + hiddenCuts + " " + t("spine.cutsUnit")))
            : null)
        : null;
      const host = (ui && ui.host) || {};
      const rawUsage = host.usage;
      const hostUsage = rawUsage && Number.isFinite(Number(rawUsage.uncachedInputTokens)) ? {
        uncachedInput: num(rawUsage.uncachedInputTokens),
        output: num(rawUsage.outputTokens),
        cacheRead: num(rawUsage.cacheReadTokens),
        cacheWrite: num(rawUsage.cacheWriteTokens),
      } : null;
      if (hostUsage) hostUsage.prompt = hostUsage.uncachedInput + hostUsage.cacheRead + hostUsage.cacheWrite;
      const finiteValue = (value) => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
      const rawPressure = host.pressure && typeof host.pressure === "object" ? host.pressure : null;
      const pressure = rawPressure && (finiteValue(rawPressure.projectedTokens) || finiteValue(rawPressure.pressureTokens) || finiteValue(rawPressure.contextWindow)) ? rawPressure : null;
      const usedContext = pressure
        ? (finiteValue(pressure.projectedTokens) ? Number(pressure.projectedTokens)
          : finiteValue(pressure.pressureTokens) ? Number(pressure.pressureTokens) : null)
        : null;
      const contextWindow = pressure ? num(pressure.contextWindow) : 0;
      const contextPercent = usedContext !== null && contextWindow > 0 ? Math.min(100, Math.round((usedContext / contextWindow) * 100)) : null;
      const rawBreak = host.breakdown;
      const breakdown = rawBreak && finiteValue(rawBreak.systemTokens) && finiteValue(rawBreak.toolsTokens) && finiteValue(rawBreak.messageTokens) ? {
        system: num(rawBreak.systemTokens), tools: num(rawBreak.toolsTokens), messages: num(rawBreak.messageTokens),
      } : null;
      const breakdownTotal = breakdown ? breakdown.system + breakdown.tools + breakdown.messages : 0;
      const statsInfo = host.stats && finiteValue(host.stats.steps) && finiteValue(host.stats.turns) ? { turns: num(host.stats.turns), steps: num(host.stats.steps) } : null;
      const contextRows = breakdown ? [
        { key: "system", label: "spine.contextSystem", value: breakdown.system, color: "var(--dsw-alias-chart-system)" },
        { key: "tools", label: "spine.contextTools", value: breakdown.tools, color: "var(--dsw-alias-chart-tools)" },
        { key: "messages", label: "spine.contextMessages", value: breakdown.messages, color: "var(--dsw-alias-chart-messages)" },
      ] : [];
      const hasContextData = Boolean(hostUsage || pressure || breakdown);
      const contextCard = h("div", { className: "sp-card sp-ctx", "data-ctx": "1" },
        h("div", { className: "sp-card-title" }, t("spine.contextTitle"),
          h("span", { className: "sp-card-sub" }, statsInfo ? t("spine.contextSub", statsInfo) : t("spine.scopeHintNow"))),
        hasContextData ? h("div", { className: "sp-ctx-body" },
          h("div", { className: "sp-ctx-row" },
            h("div", { className: "sp-ctx-gauge" },
              h("div", { className: "sp-ring-wrap" },
                h(ContextRing, { percent: contextPercent || 0, size: 46, stroke: 4 }),
                h("span", { className: "sp-ring-num" }, contextPercent === null ? "—" : contextPercent + "%")),
              h("span", { className: "sp-ctx-gauge-label" }, t("spine.contextUsed"))),
            h("div", { className: "sp-ctx-main" },
              h("div", { className: "sp-ctx-fig" },
                contextPercent === null ? t("spine.contextNoWindow") : "~" + fmtTokens(usedContext) + " / " + fmtTokens(contextWindow)),
              breakdown && breakdownTotal > 0
                ? h("div", { className: "sp-bar sp-ctx-bar" }, contextRows.map((row) => h("div", {
                  key: row.key, className: "sp-seg",
                  style: { width: ((contextPercent === null ? 100 : contextPercent) * row.value / breakdownTotal) + "%", background: row.color },
                  title: t(row.label) + " " + fmtTokens(row.value),
                })))
                : null,
              breakdown && breakdownTotal > 0
                ? h("div", { className: "sp-legend sp-legend-tight" }, contextRows.map((row) => h("span", { key: row.key },
                  h("span", { className: "sp-dot", style: { background: row.color } }),
                  t(row.label), " ", fmtTokens(row.value), " ", shareText(row.value, breakdownTotal))))
                : null)),
          h("div", { className: "sp-ctx-sep" }),
          cacheBlock(t, hostUsage || {}))
          : h("div", { className: "sp-empty" }, t("spine.contextNoData")));

      const aggUsage = {
        prompt: num(aggTotals.prompt), cacheRead: num(aggTotals.cacheRead), cacheWrite: num(aggTotals.cacheWrite),
        uncachedInput: num(aggTotals.uncachedInput), output: num(aggTotals.output),
      };
      const aggCacheCard = aggregated
        ? h("div", { className: "sp-card sp-agg-cache" },
          h("div", { className: "sp-card-title" }, t("spine.cacheHit"),
            h("span", { className: "sp-card-sub" }, t("spine.cacheHitHint"))),
          cacheBlock(t, aggUsage, true))
        : null;
      const heatCard = aggregated ? heatmapCard(t, agg, (ui && ui.now) || Date.now()) : null;
      const rankCard = aggregated ? sessionsRankCard(t, agg, all) : null;
      const wsCard = all ? workspacesCard(t, agg) : null;

      const shellWritable = Boolean(shell) && shell.writable !== false;
      const writable = cfg && cfg.status === "ready" ? true : shellWritable;
      const saving = Boolean((cfg && cfg.saving) || (shell && shell.saving));
      const bridged = Boolean(store && cfg && cfg.status === "ready");
      const CHOICE_TABLE = {
        officialScript: {
          title: "spine.scriptChoiceTitle",
          options: [
            { value: 0, label: "spine.scriptModel", hint: "spine.scriptModelHint", key: "model" },
            { value: 1, label: "spine.scriptLocal", hint: "spine.scriptLocalHint", key: "local" },
          ],
        },
        scriptEngine: {
          title: "spine.engineTitle",
          fallback: 1,
          options: [
            { value: 0, label: "spine.engineStable", hint: "spine.engineStableHint", key: "stable" },
            { value: 1, label: "spine.engineExplore", hint: "spine.engineExploreHint", key: "explore" },
          ],
        },
      };

      const choiceGroup = (name) => {
        const table = CHOICE_TABLE[name] || CHOICE_TABLE.officialScript;
        const title = t(table.title);
        const now = currentOf(name);
        const raw = now === undefined || now === null || now === "" ? table.fallback : Number(now);
        const picked = Number(raw) > 0 ? 1 : 0;
        const fixed = Boolean(cfg && cfg.fixed && Object.prototype.hasOwnProperty.call(cfg.fixed, name));
        const field = model && typeof model.field === "function"
          ? (() => { try { return model.field(name) || {}; } catch { return {}; } })()
          : {};
        const dirty = Boolean(cfg && (cfg.draft && Object.prototype.hasOwnProperty.call(cfg.draft, name)
          || (store && typeof store.dirty === "function" && store.dirty(name))))
          || Boolean(field.overridden);
        const options = table.options.map((option) => ({
          value: option.value,
          label: t(option.label),
          hint: t(option.hint),
          key: option.key,
        }));
        return h("div", { className: "sp-field sp-choice" },
          h("div", { className: "sp-field-head" },
            h("span", { className: "sp-field-title" }, title),
            dirty ? h("span", { className: "sp-tag" }, t("spine.scriptDraft")) : null,
            fixed ? h("span", { className: "sp-tag sp-tag-warn", title: t("spine.cfgFixed") }, t("spine.fixedTag")) : null),
          h("div", { className: "sp-choice-row" }, options.map((option) => h("button", {
            key: option.key,
            type: "button",
            className: "sp-btn sp-choice-btn" + (picked === option.value ? " sp-choice-on" : ""),
            "data-choice": name,
            "data-value": String(option.value),
            title: option.hint,
            disabled: !writable || saving,
            onClick: () => {
              if (bridged) store.edit(name, String(option.value));
              else actions.edit?.(name, String(option.value));
              bump();
            },
          }, option.label))),
          h("div", { className: "sp-choice-hint" }, options[picked].hint),
          h("div", { className: "sp-choice-now" },
            t("spine.scriptActive") + " · ",
            h("b", null, options[picked].label)));
      };
      const knob = (name) => {
        const label = labelOf(name, t);
        const field = model && typeof model.field === "function"
          ? (() => { try { return model.field(name) || {}; } catch { return {}; } })()
          : {};
        const fixed = Boolean(cfg && cfg.fixed && Object.prototype.hasOwnProperty.call(cfg.fixed, name));
        return h(KnobInput, {
          key: name,
          t,
          name,
          label: label[0],
          hint: label[1],
          range: knobRange(t, name, boundedMeta(name)),
          meta: boundedMeta(name),
          disabled: !writable || saving,
          overridden: (Boolean(cfg && store && store.dirty(name))) || Boolean(field.overridden),
          fixed,
          value: currentOf(name),
          onEdit: (text) => {
            if (bridged) store.edit(name, text);
            else actions.edit?.(name, text);
            bump();
          },
          onReset: () => {
            if (bridged) store.reset(name);
            else actions.resetField?.(name);
            bump();
          },
          onToggle: (checked) => {
            const meta = boundedMeta(name) || {};
            const next = checked ? String(meta.onValue ?? meta.min) : "0";
            if (bridged) store.edit(name, next);
            else actions.edit?.(name, next);
            bump();
          },
        });
      };
      const valuesOfPreset = (preset) => preset.values || null;
      const matchesPreset = (preset) => {
        const values = valuesOfPreset(preset);
        if (!values) return false;
        return Object.keys(values).every((name) => {
          const want = Number(values[name]);
          const now = Number(currentOf(name));
          return Number.isFinite(want) && Number.isFinite(now) && Math.abs(now - want) < 1e-9;
        });
      };
      const applyPreset = (preset) => {
        const values = valuesOfPreset(preset) || {};
        if (bridged) store.setMany(values);
        else for (const key of Object.keys(values)) actions.edit?.(key, String(values[key]));
        bump();
      };
      const presetCustom = () => {
        const restored = bridged && typeof store.applyCustom === "function" ? store.applyCustom() : false;
        if (!restored) {
          if (bridged) store.discard();
          else actions.discard?.();
        }
        bump();
      };
      const activePreset = (PRESETS.find((preset) => matchesPreset(preset)) || {}).id || "custom";
      const activeLabel = t(((PRESETS.find((preset) => preset.id === activePreset) || {}).label) || "spine.presetCustom");
      const draftCount = cfg ? Object.keys(cfg.draft).length : 0;
      const channelText = (() => {
        if (!cfg) return t("spine.cfgDown") + t("spine.channelFile");
        if (cfg.status === "unavailable") {
          const where = shell && shell.failed ? t("spine.saveFailed") + t("spine.hostRefused") : t("spine.cfgFallback");
          return t("spine.cfgDown") + (cfg.error || t("spine.channelDown")) + " · " + where;
        }
        if (cfg.status === "idle" || cfg.status === "loading") return t("spine.cfgLoading");
        if (cfg.saveError) return t("spine.saveFailed") + cfg.saveError;
        if (cfg.saving) return t("saving");
        if (cfg.savedAt) return t("spine.savedAt") + " " + fmtClock(cfg.savedAt);
        if (draftCount) return t("spine.draftPending") + " (" + draftCount + ")";
        return t("spine.cfgReady");
      })();
      const channelLine = h("div", {
        className: "sp-channel" + (cfg && cfg.status === "unavailable" ? " sp-channel-bad" : "") + (cfg && cfg.saveError ? " sp-channel-bad" : ""),
        title: cfg && cfg.file ? cfg.file : "",
      },
        h("span", { className: "sp-channel-label" }, t("spine.cfgChannel")),
        h("span", { className: "sp-channel-text" }, channelText));
      const presetsInfo = (cfg && cfg.presets) || null;
      const presetRows = [];
      if (presetsInfo && presetsInfo.scopes) {
        for (const key of ["session", "workspace", "all"]) {
          const bucket = presetsInfo.scopes[key] || { active: "", items: [] };
          for (const item of bucket.items || []) {
            presetRows.push({ scope: key, item, active: bucket.active === item.id });
          }
        }
      }
      const layer = (presetsInfo && presetsInfo.layer) || null;
      const workspaceKnown = Boolean(presetsInfo && presetsInfo.workspaceKnown);
      const scopeTag = (key) => t(key === "session" ? "spine.presetTagSession" : key === "workspace" ? "spine.presetTagWorkspace" : "spine.presetTagAll");
      const scopeName = (key) => t(key === "session" ? "spine.presetScopeSession" : key === "workspace" ? "spine.presetScopeWorkspace" : "spine.presetScopeAll");
      const scopeHint = (key) => t(key === "session" ? "spine.presetScopeSessionHint" : key === "workspace" ? "spine.presetScopeWorkspaceHint" : "spine.presetScopeAllHint");
      const presetUi = (ui && ui.preset) || {};
      const presetReady = Boolean(store && cfg && cfg.status === "ready");
      const presetBusy = Boolean((cfg && cfg.presetSaving) || saving);
      const submitPreset = () => {
        if (!store) return;
        const name = String(presetUi.name || "").trim();
        if (!name) return;
        void store.savePreset(presetUi.scope || "session", name).then((ok) => { if (ok) presetUi.close?.(); });
      };
      const cutPointSub = layer ? scopeTag(layer.scope) + "「" + layer.name + "」" : activeLabel;
      const presetRow = h("div", { className: "sp-preset sp-preset-row" },
        PRESETS.map((preset) => h("button", {
          key: preset.id,
          className: "sp-btn" + (activePreset === preset.id && !layer ? " sp-btn-primary" : ""),
          title: t(preset.hint),
          disabled: !writable || saving,
          onClick: () => applyPreset(preset),
        }, t(preset.label))),
        h("button", {
          className: "sp-btn" + (activePreset === "custom" && !layer ? " sp-btn-primary" : ""),
          disabled: !writable || saving,
          onClick: presetCustom,
        }, t("spine.presetCustom")),
        presetsInfo
          ? h("button", {
            className: "sp-btn sp-btn-plus",
            "data-preset-add": "1",
            title: t("spine.presetAddHint"),
            disabled: !presetReady || presetBusy,
            onClick: () => presetUi.open?.(),
          }, t("spine.presetAdd"))
          : null);
      const customRow = presetRows.length
        ? h("div", { className: "sp-preset sp-preset-row sp-preset-custom" },
          presetRows.map((row) => h("span", {
            key: row.scope + ":" + row.item.id,
            className: "sp-chip" + (row.active ? " sp-chip-on" : "") + (presetUi.confirm === row.item.id ? " sp-chip-ask" : ""),
            "data-preset-chip": row.scope,
          },
            h("button", {
              className: "sp-chip-btn",
              title: t("spine.presetChipHint") + " " + row.item.name,
              disabled: !presetReady || presetBusy,
              onClick: () => {
                if (!store) return;
                void store.applyPreset(row.scope, row.active ? "" : row.item.id);
                bump();
              },
            },
              h("span", { className: "sp-chip-name" }, row.item.name),
              h("span", { className: "sp-chip-tag" }, scopeTag(row.scope))),
            h("button", {
              className: "sp-chip-x",
              "data-preset-del": row.item.id,
              title: presetUi.confirm === row.item.id ? t("spine.presetDeleteAgain") : t("spine.presetDelete"),
              disabled: !presetReady || presetBusy,
              onClick: () => {
                if (!store) return;
                if (presetUi.confirm !== row.item.id) { presetUi.setConfirm?.(row.item.id); return; }
                presetUi.setConfirm?.("");
                void store.deletePreset(row.scope, row.item.id);
                bump();
              },
            }, "×"))))
        : null;
      const presetForm = presetUi.form && presetsInfo
        ? h("div", { className: "sp-preset-form" },
          h("div", { className: "sp-form-title" }, t("spine.presetFormTitle")),
          h("input", {
            className: "sp-input",
            "data-preset-name": "1",
            value: presetUi.name || "",
            placeholder: t("spine.presetNamePlaceholder"),
            maxLength: 24,
            onChange: (event) => presetUi.setName?.(event.target.value),
          }),
          h("div", { className: "sp-scope-row" },
            ["session", "workspace", "all"].map((key) => h("button", {
              key,
              "data-preset-scope": key,
              className: "sp-btn" + ((presetUi.scope || "session") === key ? " sp-btn-primary" : ""),
              title: scopeHint(key),
              disabled: key === "workspace" && !workspaceKnown,
              onClick: () => presetUi.setScope?.(key),
            }, scopeName(key)))),
          h("div", { className: "sp-preset-hint" }, workspaceKnown ? "" : t("spine.presetWorkspaceUnknown")),
          h("div", { className: "sp-preset" },
            h("button", {
              className: "sp-btn sp-btn-primary",
              disabled: !presetReady || presetBusy || !String(presetUi.name || "").trim(),
              onClick: submitPreset,
            }, t("spine.presetSave")),
            h("button", { className: "sp-btn", onClick: () => presetUi.close?.() }, t("spine.presetCancel"))))
        : null;
      const activeRow = layer
        ? h("div", { className: "sp-preset-active" },
          h("span", null, t("spine.presetLayer") + "：" + scopeName(layer.scope) + "「" + layer.name + "」"),
          h("button", {
            className: "sp-btn sp-btn-mini",
            disabled: !presetReady || presetBusy,
            onClick: () => { if (store) void store.applyPreset(layer.scope, ""); bump(); },
          }, t("spine.presetClear")))
        : null;
      const strategyBits = [
        [labelOf("chunkMax", t)[0], fmtKnobValue("chunkMax", Number(settings.chunkMax) || 0)],
        [labelOf("paybackSteps", t)[0], fmtKnobValue("paybackSteps", Number(settings.paybackSteps) || 0)],
        [labelOf("spanBandRatio", t)[0], fmtKnobValue("spanBandRatio", Number(settings.spanBandRatio) || 0)],
        [labelOf("officialAbove", t)[0], Number(settings.officialAbove) > 0 ? fmtKnobValue("officialAbove", Number(settings.officialAbove)) : t("spine.offState")],
        [labelOf("deepCutAbove", t)[0], Number(settings.deepCutAbove) > 0 ? fmtKnobValue("deepCutAbove", Number(settings.deepCutAbove)) : t("spine.offState")],
      ].map(([label, value]) => label + " " + value).join(" · ");
      const openKnobGroup = ui && typeof ui.knobGroup === "string" ? ui.knobGroup : "";
      const knobGroupMeta = (id) => {
        const off = (value) => (Number(value) || 0) > 0;
        if (id === "small") {
          const payback = Number(currentOf("paybackSteps")) || 0;
          return labelOf("chunkMax", t)[0] + " " + fmtKnobValue("chunkMax", lineValueOf("chunkMax"))
            + " · " + labelOf("paybackSteps", t)[0] + " " + (payback > 0 ? fmtKnobValue("paybackSteps", payback) : t("spine.offState"));
        }
        if (id === "mid") {
          const deep = Number(currentOf("deepCutAbove")) || 0;
          const span = Number(currentOf("mergeMaxSpan")) || 0;
          return labelOf("deepCutAbove", t)[0] + " " + (deep > 0 ? fmtKnobValue("deepCutAbove", deep) : t("spine.offState"))
            + (deep > 0 ? " · " + labelOf("mergeMaxSpan", t)[0] + " " + fmtKnobValue("mergeMaxSpan", span) : "");
        }
        if (id === "big") {
          const official = Number(currentOf("officialAbove")) || 0;
          const gate = Number(currentOf("bigGate")) || 0;
          return labelOf("officialAbove", t)[0] + " " + (official > 0 ? fmtKnobValue("officialAbove", official) : t("spine.offState"))
            + (official > 0 ? " · " + labelOf("bigGate", t)[0] + " " + fmtKnobValue("bigGate", gate) : "");
        }
        const script = Number(currentOf("scriptEngine")) || 0;
        return labelOf("scriptEngine", t)[0] + " " + t(script > 0 ? "spine.engineExplore" : "spine.engineStable");
      };
      const knobsCard = h("button", {
        className: "sp-card sp-knobs-card sp-card-open",
        "data-sub-open": "knobs",
        onClick: () => ui && ui.openSub && ui.openSub("knobs"),
      },
        h("div", { className: "sp-card-title" }, t("spine.cutPoint"),
          h("span", { className: "sp-card-sub" }, cutPointSub)),
        h("div", { className: "sp-strategy", "data-strategy": "1" }, strategyBits),
        h("span", { className: "sp-knobs-open" }, t("spine.openKnobs"), h(Chevron)));
      const knobsPage = h("details", {
        className: "sp-details sp-card sp-modal-only",
        "data-sub": "knobs",
        open: Boolean(ui && ui.subView === "knobs"),
      },
        h("summary", {
          className: "sp-card-title",
          onClick: (event) => { event.preventDefault(); ui && ui.openSub && ui.openSub("knobs"); },
        }, t("spine.openKnobs"), h(Chevron)),
        h("div", { className: "sp-detail" },
          h("button", {
            className: "sp-btn sp-sub-close",
            "data-sub-close": "1",
            onClick: () => ui && ui.closeSub && ui.closeSub(),
          }, t("spine.subBack")),
        presetRow,
        customRow,
        activeRow,
        presetForm,
        cfg && cfg.presetError ? h("div", { className: "sp-channel sp-channel-bad" }, t("spine.presetFailed") + cfg.presetError) : null,
        h("div", { className: "sp-preset" },
          h("span", { className: "sp-preset-hint" }, layer
            ? t("spine.presetSaveTarget") + " " + scopeName(layer.scope) + "「" + layer.name + "」"
            : writable ? t("spine.presetDraftHint") : t("spine.readOnly")),
          h("button", {
            className: "sp-btn sp-btn-primary",
            disabled: !writable || saving,
            onClick: () => {
              if (bridged) { void store.save(); return; }
              actions.save?.();
              bump();
            },
          }, saving ? t("saving") : t("save")),
          h("button", {
            className: "sp-btn",
            disabled: saving,
            onClick: () => {
              if (bridged) { store.discard(); return; }
              actions.discard?.();
              bump();
            },
          }, t("discard"))),
        channelLine,
        knifeAutoFixes.length
          ? h("div", { className: "sp-field-hint", "data-knife-auto": "1" },
            t("spine.lineAutoHint") + " " + knifeAutoFixes.map((name) =>
              labelOf(name, t)[0] + " " + fmtKnobValue(name, lineValueOf(name)) + " → " + fmtKnobValue(name, previewKnives[name])).join("；"))
          : null,
        h("div", { className: "sp-knob-groups", "data-knob-groups": "1" },
          KNOB_GROUPS.map((group) => {
            const open = openKnobGroup === group.id;
            const clash = knifeLineClash && (group.id === "mid" || group.id === "big")
              ? h("div", { className: "sp-warn", "data-knife-clash": "1" },
                h("div", { className: "sp-warn-body" },
                  t("spine.lineClashHint")
                  + " " + fmtTokens(Number(settings.deepCutAbove) || 0)
                  + " ≥ " + fmtTokens(Number(settings.officialAbove) || 0)))
              : null;
            return h("div", { key: group.id, className: "sp-group" + (open ? " sp-group-on" : ""), "data-group": group.id },
              h("button", {
                type: "button",
                className: "sp-group-title sp-group-head",
                "data-group-toggle": group.id,
                "aria-expanded": open ? "true" : "false",
                "aria-controls": "sp-group-" + group.id,
                onClick: () => { if (ui && typeof ui.toggleKnobGroup === "function") ui.toggleKnobGroup(group.id); },
              },
                h("span", { className: "sp-group-name" }, t(group.title)),
                h("span", { className: "sp-group-meta" }, knobGroupMeta(group.id)),
                h("svg", {
                  className: "sp-group-chev", width: 11, height: 11, viewBox: "0 0 12 12", fill: "none", "aria-hidden": "true",
                }, h("path", {
                  d: "M4.6 3 L7.4 6 L4.6 9", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round",
                }))),
              h("div", {
                id: "sp-group-" + group.id,
                className: "sp-group-body" + (open ? " sp-group-open" : ""),
                "data-group-body": group.id,
                "aria-hidden": open ? "false" : "true",
                inert: open ? undefined : "",
              },
                h("div", { className: "sp-group-clip" },
                  h("div", { className: "sp-group-inner" },
                    group.hint ? h("div", { className: "sp-field-hint", style: { marginBottom: "8px" } }, t(group.hint)) : null,
                    group.choice ? choiceGroup(group.choice) : null,
                    clash,
                    group.keys.length ? h("div", { className: "sp-fields" }, group.keys.map(knob)) : null))));
          }))));
      const entryCard = (sub, labelKey, descKey) => h("button", {
        className: "sp-entry-mini",
        "data-sub-open": sub,
        "data-tone": sub,
        onClick: () => ui && ui.openSub && ui.openSub(sub),
      },
        h("span", { className: "sp-entry-bar", "aria-hidden": "true" }),
        h("span", { className: "sp-entry-text" },
          h("span", { className: "sp-entry-name" }, t(labelKey)),
          descKey ? h("span", { className: "sp-entry-desc" }, t(descKey)) : null),
        h(Chevron));

      const docsEnglish = panelLang === "en";
      const docsReadmePath = docsEnglish && docs.readmeEn ? docs.readmeEn : docs.readme;
      const docsReadmeExists = docsEnglish && docs.readmeEn ? docs.readmeEnExists !== false : docs.readmeExists !== false;
      const docsChangelogPath = docsEnglish && docs.changelogEn ? docs.changelogEn : docs.changelog;
      const docsChangelogExists = docsEnglish && docs.changelogEn ? docs.changelogEnExists !== false : docs.changelogExists !== false;
      const docsCard = h("details", {
        className: "sp-details sp-card sp-modal-only",
        "data-sub": "docs",
        open: Boolean(ui && ui.subView === "docs"),
        onToggle: (event) => { if (!event.currentTarget.open && ui && ui.closeSub) ui.closeSub(); },
      },
        h("summary", {
          className: "sp-card-title",
          onClick: (event) => { event.preventDefault(); ui && ui.openSub && ui.openSub("docs"); },
        }, t("spine.docs"), h(Chevron)),
        h("div", { className: "sp-detail" },
          h("button", {
            className: "sp-btn sp-sub-close",
            "data-sub-close": "1",
            onClick: () => ui && ui.closeSub && ui.closeSub(),
          }, t("spine.subBack")),
          h(DocRow, {
            t, label: t("spine.docsReadme"), value: docsReadmePath, which: "readme",
            exists: docsReadmeExists, preview: cfg && cfg.doc, loading: Boolean(cfg && cfg.docLoading),
            onPreview: (which) => { void store?.openDoc?.(which, panelLang); },
          }),
          cfg && cfg.newsError
            ? h("div", { className: "sp-docnote sp-docmiss" }, t("spine.newsUnavailable") + " · " + cfg.newsError)
            : null,
          h(DocRow, {
            t, label: t("spine.docsChangelog"), value: docsChangelogPath, which: "changelog",
            exists: docsChangelogExists, preview: cfg && cfg.doc, loading: Boolean(cfg && cfg.docLoading),
            onPreview: (which) => { void store?.openDoc?.(which, panelLang); },
          }),
          h(DocRow, { t, label: t("spine.docsRepo"), value: docs.repo, href: docs.repo }),
          h(DocRow, { t, label: t("spine.docsIssues"), value: docs.issues, href: docs.issues }),
          h(DocRow, { t, label: t("spine.version"), value: docs.version })));
      const debugCard = h("details", {
        className: "sp-details sp-card sp-modal-only",
        "data-sub": "debug",
        open: Boolean(ui && ui.subView === "debug"),
        onToggle: (event) => { if (!event.currentTarget.open && ui && ui.closeSub) ui.closeSub(); },
      },
        h("summary", {
          className: "sp-card-title",
          onClick: (event) => { event.preventDefault(); ui && ui.openSub && ui.openSub("debug"); },
        }, t("spine.debug"), h(Chevron)),
        h("div", { className: "sp-detail" },
          h("button", {
            className: "sp-btn sp-sub-close",
            "data-sub-close": "1",
            onClick: () => ui && ui.closeSub && ui.closeSub(),
          }, t("spine.subBack")),
          h("div", { className: "sp-detail-row" },
            h("span", { className: "sp-dim" }, t("spine.dirLabel")),
            h("code", { className: "sp-path", title: state.shadowDir || "" }, shortPath(state.shadowDir || "—")),
            h("button", { className: "sp-btn", onClick: () => copyText(state.shadowDir || "") }, t("spine.copyDir"))),
          h("div", { className: "sp-detail-row" },
            h("span", { className: "sp-dim" }, t("spine.debugSid")),
            h("code", { className: "sp-path" }, state.sid || "—"),
            h("span", null)),
          h("div", { className: "sp-detail-row" },
            h("span", { className: "sp-dim" }, t("spine.settingsFile")),
            h("code", { className: "sp-path", title: (cfg && cfg.file) || "" }, shortPath((cfg && cfg.file) || "—")),
            h("button", { className: "sp-btn", onClick: () => copyText((cfg && cfg.file) || "") }, t("spine.copyPath"))),
          h("div", { className: "sp-detail-row" },
            h("span", { className: "sp-dim" }, t("spine.cfgChannel")),
            h("span", { className: "sp-val" }, cfg
              ? (cfg.status === "unavailable" ? t("spine.channelDown") + " · " + (cfg.error || "") : t("spine.channelFile") + " · " + cfg.status)
              : t("spine.channelDown")),
            h("span", null)),
          h("div", { className: "sp-dbg-head" },
            h("span", null, t("spine.debugCounts")),
            h("button", {
              className: "sp-btn",
              onClick: () => copyText(JSON.stringify({ kinds: counterKinds, savedBy })),
            }, t("spine.copyCounts"))),
          h("div", { className: "sp-dbg-line" }, KNIFE_ORDER.map((kind) =>
            t(KNIFE_LABEL[kind]) + " " + String(num(counterKinds[kind]))).join(" · ")),
          h("div", { className: "sp-dbg-head" },
            h("span", null, t("spine.debugSettings")),
            h("button", { className: "sp-btn", onClick: () => copyText(JSON.stringify(settings)) }, t("spine.copySettings"))),
          h("div", { className: "sp-dbg-grid" }, Object.keys(settings).length
            ? Object.keys(settings).map((name) => {
              const off = Boolean((KNOB_META[name] || {}).off) && !(Number(settings[name]) > 0);
              return h("div", { key: name, className: "sp-dbg-row" },
                h("span", null, labelOf(name, t)[0]),
                h("span", null, off ? t("spine.offState") : fmtKnobValue(name, settings[name])));
            })
            : h("div", { className: "sp-dim" }, "—")),
          h("div", { className: "sp-dbg-head" },
            h("span", null, t("spine.diagTitle")),
            h("button", {
              className: "sp-btn",
              "data-diag": "copy",
              disabled: Boolean(cfg && cfg.diagLoading),
              onClick: () => { if (store) void store.diag(sidForDiag); },
            }, cfg && cfg.diagLoading ? t("spine.diagLoading") : t("spine.diagCopy")),
            h("button", {
              className: "sp-btn",
              "data-diag": "issue",
              disabled: !(cfg && cfg.diagUrl) || Boolean(cfg && cfg.diagLoading),
              onClick: () => { if (cfg && cfg.diagUrl) window.open(cfg.diagUrl, "_blank", "noopener"); },
            }, t("spine.diagIssue"))),
          h("div", { className: "sp-field-hint" }, t("spine.diagHint")),
          cfg && cfg.diagError ? h("div", { className: "sp-channel sp-channel-bad" }, cfg.diagError) : null));
      const presetsCard = h("details", {
        className: "sp-details sp-card sp-modal-only",
        "data-sub": "presets",
        open: Boolean(ui && ui.subView === "presets"),
        onToggle: (event) => { if (!event.currentTarget.open && ui && ui.closeSub) ui.closeSub(); },
      },
        h("summary", {
          className: "sp-card-title",
          onClick: (event) => { event.preventDefault(); ui && ui.openSub && ui.openSub("presets"); },
        }, t("takeoverCheck"), h(Chevron)),
        h("div", { className: "sp-detail" },
          h("button", {
            className: "sp-btn sp-sub-close",
            "data-sub-close": "1",
            onClick: () => ui && ui.closeSub && ui.closeSub(),
          }, t("spine.subBack")),
          h(PresetTakeoverCard, { t, hideTitle: true })));
      return h("div", { className: "sp-root", ref: rootRef, "data-spine-cover": "", "data-conversation-composer-overlay": "" },
        topbar,
        ui && ui.newsOpen
          ? h("div", {
            className: "sp-news-scrim",
            key: "news-scrim",
            onClick: () => ui && ui.closeNews && ui.closeNews(),
          })
          : null,
        h("div", { className: "sp-news-layer", key: "news-layer" },
          h(NewsCard, {
            t,
            lang: panelLang,
            news: panelNews,
            source: panelNews.source,
            version: versionValue,
            open: Boolean(ui && ui.newsOpen),
            historyOpen: Boolean(ui && ui.newsHistory),
            onToggleHistory: ui && ui.toggleNewsHistory,
            onClose: ui && ui.closeNews,
          })),
        h("div", { className: "sp-grid" }, kpis),
        aggregated
          ? null
          : h("div", { className: "sp-ctx-sponsor" + (sponsorFoldedNow ? " sp-ctx-sponsor-folded" : "") },
            contextCard,
            h(SponsorCard, {
              key: "sponsor",
              t,
              folded: sponsorFoldedNow,
              onToggleFold: ui && ui.onToggleSponsorFold
                ? ui.onToggleSponsorFold
                : () => writeSponsorFolded(!readSponsorFolded(versionValue), versionValue),
            })),
        aggregated ? h("div", { className: "sp-agg-duo" }, heatCard, aggCacheCard) : null,
        composition,
        aggregated
          ? h("div", { className: "sp-duo" },
            h("div", { className: "sp-duo-col" }, statsCard),
            h("div", { className: "sp-duo-col" }, rankCard))
          : h("div", { className: "sp-duo" },
            h("div", { className: "sp-duo-col" }, statsCard),
            h("div", { className: "sp-duo-col sp-duo-fill" },
              knobsCard,
              h("div", { className: "sp-entry-row" },
                entryCard("debug", "spine.debug", "spine.debugDesc"),
                entryCard("docs", "spine.docs", "spine.docsDesc")))),
        aggregated && all ? wsCard : null,
        timelineCard,
        ui && ui.subView
          ? h("div", {
            className: "sp-sub-scrim",
            key: "sub-scrim",
            onClick: () => ui && ui.closeSub && ui.closeSub(),
          })
          : null,
        knobsPage,
        docsCard,
        debugCard,
        presetsCard);
    }

    function fmtDate(ms) {
      const n = Number(ms) || 0;
      if (!n) return "—";
      const d = new Date(n);
      const two = (v) => String(v).padStart(2, "0");
      return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate());
    }

    function readProjection(props) {
      if (typeof props.useProjection !== "function") return undefined;
      try {
        return props.useProjection(SPINE_KEY);
      } catch (error) {
        return { projectionError: String(error && error.message ? error.message : error) };
      }
    }

    function readHostProjection(props, key) {
      if (typeof props.useProjection !== "function") return undefined;
      try { return props.useProjection(key); } catch { return undefined; }
    }

    function pctText(ratio) {
      if (ratio === null || ratio === undefined || ratio === "") return "—";
      const n = Number(ratio);
      if (!Number.isFinite(n)) return "—";
      const p = Math.max(0, Math.min(100, n * 100));
      return (p >= 100 ? p.toFixed(0) : p.toFixed(1)) + "%";
    }

    function ContextRing(props) {
      const size = Number(props && props.size) || 46;
      const stroke = Number(props && props.stroke) || 4;
      const percent = Math.max(0, Math.min(100, Number(props && props.percent) || 0));
      const r = (size - stroke) / 2;
      const circumference = 2 * Math.PI * r;
      return h("svg", { width: size, height: size, viewBox: "0 0 " + size + " " + size, className: "sp-ring", "aria-hidden": "true" },
        h("circle", { cx: size / 2, cy: size / 2, r, fill: "none", strokeWidth: stroke, className: "sp-ring-track" }),
        h("circle", {
          cx: size / 2, cy: size / 2, r, fill: "none", strokeWidth: stroke, className: "sp-ring-fill",
          strokeDasharray: (circumference * percent / 100).toFixed(2) + " " + circumference.toFixed(2),
          transform: "rotate(-90 " + size / 2 + " " + size / 2 + ")",
          strokeLinecap: "round",
        }));
    }

    function cacheBlock(t, usage, bare) {
      const source = usage || {};
      const cacheRead = num(source.cacheRead);
      const cacheWrite = num(source.cacheWrite);
      const uncached = num(source.uncachedInput);
      const output = num(source.output);
      const prompt = num(source.prompt) || (cacheRead + cacheWrite + uncached);
      const hit = prompt > 0 ? Math.min(1, cacheRead / prompt) : null;
      const share = (value) => (prompt > 0 ? Math.max(0, (value / prompt) * 100) : 0);
      const item = (labelKey, value, cls) => h("span", { className: "sp-cache-item", key: labelKey },
        h("span", { className: "sp-cache-dot " + cls }),
        h("span", { className: "sp-cache-item-label" }, t(labelKey)), " ",
        h("b", null, fmtTokens(value)));
      return h("div", { className: "sp-cache" },
        h("div", { className: "sp-cache-head" },
          bare ? null : h("span", { className: "sp-cache-label" }, t("spine.cacheHit")),
          h("span", { className: "sp-cache-num" }, hit === null ? "—" : pctText(hit)),
          bare ? null : h("span", { className: "sp-cache-sub" }, t("spine.cacheHitHint"))),
        hit === null
          ? h("div", { className: "sp-empty" }, t("spine.cacheEmpty"))
          : h("div", { className: "sp-bar sp-cache-bar" },
            h("div", { className: "sp-seg sp-cache-read", style: { width: share(cacheRead) + "%" }, title: t("spine.cacheRead") + " " + fmtTokens(cacheRead) }),
            h("div", { className: "sp-seg sp-cache-miss", style: { width: share(uncached) + "%" }, title: t("spine.cacheUncached") + " " + fmtTokens(uncached) }),
            h("div", { className: "sp-seg sp-cache-write", style: { width: share(cacheWrite) + "%" }, title: t("spine.cacheWrite") + " " + fmtTokens(cacheWrite) })),
        h("div", { className: "sp-cache-detail" },
          item("spine.cacheRead", cacheRead, "sp-cache-dot-read"),
          item("spine.cacheUncached", uncached, "sp-cache-dot-miss"),
          item("spine.cacheWrite", cacheWrite, "sp-cache-dot-write"),
          item("spine.cacheOutput", output, "sp-cache-dot-out")));
    }

    function dayKeyOfDate(d) {
      const two = (v) => String(v).padStart(2, "0");
      return d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate());
    }

    function heatWeeks(heatmap, now, weeks) {
      const byDay = new Map();
      for (const d of heatmap || []) if (d && d.day) byDay.set(d.day, d);
      const base = new Date(now || Date.now());
      const today = new Date(base.getFullYear(), base.getMonth(), base.getDate());
      const endOfWeek = new Date(today); endOfWeek.setDate(today.getDate() + (6 - today.getDay()));
      const start = new Date(endOfWeek); start.setDate(endOfWeek.getDate() - (weeks * 7 - 1));
      const cols = [];
      for (let w = 0; w < weeks; w += 1) {
        const col = [];
        for (let i = 0; i < 7; i += 1) {
          const d = new Date(start); d.setDate(start.getDate() + w * 7 + i);
          const key = dayKeyOfDate(d);
          col.push({ key, future: d > today, entry: byDay.get(key) || null });
        }
        cols.push(col);
      }
      return cols;
    }

    function heatmapCard(t, agg, now) {
      const days = (agg && agg.heatmap) || [];
      const weeks = 12;
      const cols = heatWeeks(days, now, weeks);
      const entries = days.filter((d) => num(d.tokens) > 0 || num(d.cuts) > 0);
      let max = 0;
      let active = 0;
      for (const d of entries) { max = Math.max(max, num(d.tokens)); if (num(d.tokens) > 0) active += 1; }
      const level = (value) => {
        if (!(value > 0) || !(max > 0)) return 0;
        const r = value / max;
        return r <= 0.25 ? 1 : r <= 0.5 ? 2 : r <= 0.75 ? 3 : 4;
      };
      const wd = { 1: "spine.weekday.1", 3: "spine.weekday.3", 5: "spine.weekday.5" };
      return h("div", { className: "sp-card sp-heat-card" },
        h("div", { className: "sp-card-title" }, t("spine.heatTitle"),
          h("span", { className: "sp-card-sub" }, t("spine.heatSub", { n: active }))),
        entries.length
          ? h("div", { className: "sp-heat-wrap" },
            h("div", { className: "sp-heat", role: "group", "aria-label": t("spine.heatTitle") },
              h("div", { className: "sp-heat-wds", "aria-hidden": "true" },
                [0, 1, 2, 3, 4, 5, 6].map((i) => h("span", { className: "sp-heat-wd", key: i }, wd[i] ? t(wd[i]) : ""))),
              h("div", { className: "sp-heat-cols" }, cols.map((col, index) => {
                const first = col[0].key;
                const last = col[6].key;
                const showMonth = index === 0 || first.slice(0, 7) !== last.slice(0, 7) || first.slice(8, 10) === "01";
                return h("div", { className: "sp-heat-col", key: "wk-" + index },
                  showMonth ? h("span", { className: "sp-heat-mon", "aria-hidden": "true" }, t("spine.month." + Number(last.slice(5, 7)))) : null,
                  col.map((day) => {
                    if (day.future) return h("span", { className: "sp-heat-cell sp-heat-future", key: day.key, "aria-hidden": "true" });
                    const entry = day.entry;
                    const tokens = entry ? num(entry.tokens) : 0;
                    const cuts = entry ? num(entry.cuts) : 0;
                    const requests = entry ? num(entry.requests) : 0;
                    const tip = cuts > 0
                      ? t("spine.heatTipCuts", { day: day.key, tokens: fmtTokens(tokens), requests, cuts })
                      : t("spine.heatTip", { day: day.key, tokens: fmtTokens(tokens), requests });
                    return h("span", { className: "sp-heat-cell sp-heat-" + level(tokens), key: day.key, title: tip });
                  }));
              }))),
            h("div", { className: "sp-heat-legend" },
              h("span", { className: "sp-heat-key" }, t("spine.heatLess")),
              [0, 1, 2, 3, 4].map((i) => h("span", { className: "sp-heat-cell sp-heat-" + i, key: "lg-" + i })),
              h("span", { className: "sp-heat-key" }, t("spine.heatMore"))))
          : h("div", { className: "sp-empty" }, t("spine.heatEmpty")));
    }

    function sessionsRankCard(t, agg, inAll) {
      const list = ((agg && agg.sessions) || []).filter((s) => num(s.saved) > 0 || num(s.cuts) > 0).slice(0, 8);
      const topSaved = list.length ? Math.max(1, num(list[0].saved)) : 1;
      return h("div", { className: "sp-card" },
        h("div", { className: "sp-card-title" }, t("spine.sessionsTitle"),
          h("span", { className: "sp-card-sub" }, t("spine.sessionsSub", { n: list.length }))),
        list.length
          ? h("div", { className: "sp-rank" }, list.map((s, index) => h("div", { className: "sp-rank-row", key: s.sid || ("rank-" + index), title: s.sid || "" },
            h("span", { className: "sp-rank-n" }, String(index + 1)),
            h("div", { className: "sp-rank-main" },
              h("div", { className: "sp-rank-title" }, s.title || t("spine.untitled")),
              h("div", { className: "sp-rank-meta" }, [
                s.cuts ? t("spine.sessionCuts", { n: s.cuts }) : "",
                s.cacheHit !== null && s.cacheHit !== undefined ? t("spine.sessionCache", { n: pctText(s.cacheHit) }) : "",
                s.prompt ? fmtTokens(s.prompt) + " token" : "",
                inAll && s.workspace ? s.workspace : "",
              ].filter(Boolean).join(" · "))),
            h("span", { className: "sp-rank-saved" }, fmtTokens(s.saved)),
            h("span", { className: "sp-rank-bar", "aria-hidden": "true" }, h("span", { style: { width: Math.max(2, Math.round((num(s.saved) / topSaved) * 100)) + "%" } })))))
          : h("div", { className: "sp-empty" }, t("spine.sessionsNone")));
    }

    function workspacesCard(t, agg) {
      const list = (agg && agg.workspaces) || [];
      const maxSaved = list.reduce((m, w) => Math.max(m, num(w.saved)), 0) || 1;
      return h("div", { className: "sp-card" },
        h("div", { className: "sp-card-title" }, t("spine.workspacesTitle"),
          h("span", { className: "sp-card-sub" }, t("spine.workspacesSub", { n: list.length }))),
        list.length
          ? h("div", { className: "sp-ws-list" }, list.map((w, index) => h("div", { className: "sp-ws-row", key: w.cwd || ("ws-" + index), title: w.cwd || "" },
            h("div", { className: "sp-ws-head" },
              h("span", { className: "sp-ws-name" }, w.name || t("spine.unknownWorkspace")),
              h("span", { className: "sp-ws-meta" }, [
                t("spine.workspaceSessions", { n: num(w.sessions) }),
                t("spine.workspaceSaved", { n: fmtTokens(w.saved) }),
                w.cacheHit !== null && w.cacheHit !== undefined ? t("spine.sessionCache", { n: pctText(w.cacheHit) }) : "",
              ].filter(Boolean).join(" · ")),
              h("span", { className: "sp-ws-saved" }, fmtTokens(w.saved))),
            h("div", { className: "sp-ws-bar", "aria-hidden": "true" }, h("span", { style: { width: Math.max(2, Math.round((num(w.saved) / maxSaved) * 100)) + "%" } })))))
          : h("div", { className: "sp-empty" }, t("spine.workspacesNone")));
    }

    function SpinePanel(props) {
      const hostT = props.t;
      const lang = usePluginLang();
      const t = (key, params) => langStore.override ? textFor(lang, key, params, hostT) : hostT(key, params);
      const state = readProjection(props);
      const hostUsage = readHostProjection(props, "tokenUsage");
      const hostPressure = readHostProjection(props, "contextPressure");
      const hostBreakdown = readHostProjection(props, "contextBreakdown");
      const hostStats = readHostProjection(props, "sessionStats");
      const [tick, setTick] = React.useState(0);
      const [scope, setScope] = React.useState("session");
      const [insights, setInsights] = React.useState({ status: "idle", data: null, error: "" });
      const [insightsReload, setInsightsReload] = React.useState(0);
      const [timelineAll, setTimelineAll] = React.useState(false);
      const [compMode, setCompMode] = React.useState("kind");
      const [subView, setSubView] = React.useState(null);
      const [knobGroup, setKnobGroup] = React.useState("");
      React.useEffect(() => {
        if (!subView) return undefined;
        const onKey = (event) => { if (event.key === "Escape") setSubView(null); };
        document.addEventListener("keydown", onKey);
        return () => document.removeEventListener("keydown", onKey);
      }, [subView]);
      const [presetForm, setPresetForm] = React.useState(false);
      const [presetName, setPresetName] = React.useState("");
      const [presetScope, setPresetScope] = React.useState("session");
      const [presetConfirm, setPresetConfirm] = React.useState("");
      const [newsToggle, setNewsToggle] = React.useState(null);
      const [newsHistory, setNewsHistory] = React.useState(false);
      const [, setSponsorTick] = React.useState(0);
      const [updateInfo, setUpdateInfo] = React.useState(null);
      const [store] = React.useState(() => createSettingsStore());
      const cfg = React.useSyncExternalStore(store.subscribe, store.getSnapshot);
      const panelSid = state && typeof state === "object" && typeof state.sid === "string" ? state.sid : "";
      const docsVersion = state && state.docs && typeof state.docs.version === "string"
        ? state.docs.version.trim().replace(/^v/i, "") : "";
      const newsOpen = newsToggle === null ? newsShouldAuto(docsVersion) : Boolean(newsToggle);
      React.useEffect(() => {
        if (typeof document === "undefined" || typeof fetch !== "function") return;
        void store.load(panelSid);
        void store.loadNews(lang);
        void store.refreshDocLang?.(lang);
      }, [store, panelSid, lang]);
      React.useEffect(() => {
        if (typeof document === "undefined" || typeof fetch !== "function") return undefined;
        let alive = true;
        void requestUpdateCheckOnce().then((info) => { if (alive && info) setUpdateInfo(info); });
        return () => { alive = false; };
      }, []);
      React.useEffect(() => {
        if (scope === "session") return undefined;
        if (typeof document === "undefined" || typeof fetch !== "function") return undefined;
        let cancelled = false;
        setInsights((prev) => ({ status: "loading", data: prev.data, error: "" }));
        postBridge("insights", { op: "insights", sid: panelSid, scope })
          .then((payload) => {
            if (cancelled) return;
            if (!payload || payload.ok !== true) throw new Error(payload && payload.message ? payload.message : "统计不可用");
            setInsights({ status: "ready", data: payload.value || null, error: "" });
          })
          .catch((error) => {
            if (cancelled) return;
            setInsights({ status: "error", data: null, error: String(error && error.message ? error.message : error) });
          });
        return () => { cancelled = true; };
      }, [scope, panelSid, insightsReload]);
      try {
        if (state && state.projectionError) throw new Error(state.projectionError);
        return renderPanel({ ...props, t }, state, scope, () => setTick(tick + 1), setScope, null, {
          timelineAll,
          toggleTimeline: () => setTimelineAll((value) => !value),
          compMode,
          setCompMode: (mode) => setCompMode(mode === "time" ? "time" : "kind"),
          subView,
          knobGroup,
          toggleKnobGroup: (id) => setKnobGroup((prev) => (prev === id ? "" : id)),
          openSub: (name) => setSubView(name),
          closeSub: () => setSubView(null),
          newsOpen,
          newsHistory,
          sponsorFolded: readSponsorFolded(docsVersion),
          onToggleSponsorFold: () => {
            writeSponsorFolded(!readSponsorFolded(docsVersion), docsVersion);
            setSponsorTick((v) => v + 1);
          },
          updateInfo,
          toggleNewsHistory: () => setNewsHistory((value) => !value),
          toggleNews: () => { setNewsHistory(false); setNewsToggle(!newsOpen); },
          closeNews: (version) => { writeSeenVersion(version || docsVersion); setNewsToggle(false); },
          cfg,
          store,
          host: { usage: hostUsage, pressure: hostPressure, breakdown: hostBreakdown, stats: hostStats },
          insights,
          reloadInsights: () => setInsightsReload((value) => value + 1),
          toggleLanguage: props.toggleLanguage,
          lang,
          preset: {
            form: presetForm,
            name: presetName,
            scope: presetScope,
            confirm: presetConfirm,
            open: () => { setPresetName(""); setPresetScope("session"); setPresetConfirm(""); setPresetForm(true); },
            close: () => { setPresetForm(false); setPresetConfirm(""); },
            setName: (value) => setPresetName(String(value == null ? "" : value)),
            setScope: (value) => setPresetScope(String(value || "session")),
            setConfirm: (value) => setPresetConfirm(String(value == null ? "" : value)),
          },
        });
      } catch (error) {
        console.error('spine: panel render failed', error);
        return h("div", { className: "sp-root", ref: rootRef, "data-spine-cover": "", "data-conversation-composer-overlay": "" },
          h("div", { className: "sp-card" },
            h("div", { className: "sp-card-title" }, t("spine.knobs")),
            h("div", { className: "sp-empty" }, t("spine.error") + " " + String(error && error.message ? error.message : error))));
      }
    }

    function PresetTakeoverCard(props) {
      const t = props.t;
      const [snap, setSnap] = React.useState({ phase: "idle", data: null, error: "", busy: false, note: "" });
      const useCb = typeof React.useCallback === "function" ? React.useCallback : (fn) => fn;
      const useEff = typeof React.useEffect === "function" ? React.useEffect : () => {};
      const run = useCb(async (op, extra) => {
        if (typeof fetch !== "function") { setSnap({ phase: "offline", data: null, error: "", busy: "", note: "" }); return; }
        setSnap((prev) => ({ ...prev, busy: op, error: "", note: "" }));
        try {
          const payload = await postBridge(op, { op, ...(extra || {}) });
          if (!payload.ok) throw new Error(payload.message || payload.code || "通道不可用");
          const value = payload.value || {};
          const fixed = value.repair && Array.isArray(value.repair.patched) ? value.repair.patched.length : 0;
          const list = Array.isArray(value.presets) ? value.presets : [];
          const held = list.filter((item) => item && item.off).length;
          const note = op === "presets-repair"
            ? (fixed
              ? t("takeoverCheckFixed") + "：" + fixed
              : (held ? t("takeoverHeldNote") + "：" + held : t("takeoverCheckNothing")))
            : op === "presets-toggle"
              ? (extra && extra.enabled === false ? t("takeoverOffNote") : t("takeoverCheckFixed") + "：1")
              : "";
          setSnap({ phase: "ready", data: value, error: "", busy: "", note });
        } catch (error) {
          setSnap({ phase: "error", data: null, error: String(error && error.message ? error.message : error), busy: "", note: "" });
        }
      }, [t]);
      useEff(() => { void run("presets"); }, [run]);
      const data = snap.data || {};
      const presets = Array.isArray(data.presets) ? data.presets : [];
      const missed = presets.filter((item) => !item.effective && !item.off).length;
      const rows = presets.map((item) => {
        const shown = String(item.name || item.id || "");
        const idDiffers = shown.toLowerCase() !== String(item.id || "").toLowerCase();
        return h("div", { className: "sp-tk-row" + (item.effective ? " sp-tk-row-on" : ""), key: item.id, "data-preset": item.id },
          h("div", { className: "sp-tk-meta" },
            h("b", { id: "sp-tk-label-" + item.id }, shown),
            idDiffers ? h("span", { className: "sp-tk-id" }, item.id) : null),
          h("span", { className: "sp-tk-state", "aria-hidden": "true" }, item.effective ? t("takeoverOnText") : t("takeoverOffText")),
          h("button", {
            type: "button",
            className: "sp-tgl" + (item.effective ? " sp-tgl-on" : ""),
            role: "switch",
            "aria-checked": item.effective ? "true" : "false",
            "aria-labelledby": "sp-tk-label-" + item.id,
            "data-preset-toggle": item.id,
            title: t("takeoverToggleHint"),
            disabled: Boolean(snap.busy),
            onClick: () => void run("presets-toggle", { id: item.id, enabled: !item.effective }),
          }));
      });
      return h("div", { className: "sp-tk-card", "data-preset-check": "" },
        h("div", { className: "sp-tk-head" },
          props.hideTitle ? null : h("strong", null, t("takeoverCheck")),
          h("div", { className: "sp-tk-actions" },
            missed > 0
              ? h("button", { type: "button", className: "sp-btn", "data-preset-fix": "1", disabled: Boolean(snap.busy), onClick: () => void run("presets-repair") },
                t("takeoverCheckFix") + " (" + missed + ")")
              : null,
            h("button", { type: "button", className: "sp-btn", "data-preset-run": "1", disabled: Boolean(snap.busy), onClick: () => void run("presets") },
              snap.busy ? t("takeoverCheckBusy") : t("takeoverCheckRun")))),
        h("p", { className: "sp-tk-hint" }, t("takeoverCheckHint")),
        snap.error ? h("p", { className: "sp-tk-note", "data-bad": "1" }, snap.error) : null,
        data.available === false ? h("p", { className: "sp-tk-note" }, t("takeoverCheckOffline")) : null,
        snap.note ? h("p", { className: "sp-tk-note", "data-ok": "1" }, snap.note) : null,
        rows.length
          ? h("div", { className: "sp-tk-list" }, rows)
          : (data.available === false ? null : h("p", { className: "sp-tk-note" }, t("takeoverCheckEmpty"))));
    }

    function SettingsPage(props) {
      const hostT = props.t;
      const lang = usePluginLang();
      const t = (key, params) => langStore.override ? textFor(lang, key, params, hostT) : hostT(key, params);
      const state = props.useLiveCompact((snapshot) => snapshot);
      if (props.view === "summary") return t("summary");
      const section = (group) => group.keys.map((name) => {
        const [label, hint] = labelOf(name, t);
        return h(SettingsValueField, {
          key: name,
          id: `live-compact-${name}`,
          label,
          hint,
          numeric: true,
          disabled: !state.writable || state.saving,
          overriddenLabel: t("overridden"),
          resetLabel: t("reset"),
          invalidLabel: t("invalid"),
          ...state[name],
          onEdit: (text) => props.edit(name, text),
          onReset: () => props.resetField(name),
        });
      });
      return h(SettingsForm, {
        state,
        labels: {
          unavailable: t("unavailableHost"),
          readOnly: t("unavailable"),
          saveFailed: t("saveFailed"),
          save: t("save"),
          saving: t("saving"),
        },
        onSave: props.save,
        onDiscard: props.discard,
      },
      h("h4", null, t("basic")),
      h(SettingsValueField, {
        id: "live-compact-takeoverPresets",
        label: t("takeoverPresets"),
        hint: t("takeoverArrayHint"),
        numeric: false,
        disabled: !state.writable || state.saving,
        overriddenLabel: t("overridden"),
        resetLabel: t("reset"),
        invalidLabel: t("invalid"),
        ...state.takeoverPresets,
        onEdit: (text) => props.edit("takeoverPresets", text),
        onReset: () => props.resetField("takeoverPresets"),
      }),
      h("p", null, t("takeoverHint")),
      section(GROUPS[0]),
      h("details", null,
        h("summary", null, t("advanced")),
        section(GROUPS[1])));
    }

    return {
      inject: ["slots", "locale", "configForms"],
      apply(ctx) {
        setBridgeCtx(ctx);
        const t = ctx.locale.bind("liveCompact");
        ctx.effect(() => ctx.locale.register("liveCompact", { zh, en }), "live-compact: settings dictionary");
        const syncHostLang = () => { try { langStore.setHostActive(ctx.locale.getSnapshot?.().active || ctx.locale.getLocale?.()?.active || "zh"); } catch {} };
        syncHostLang();
        ctx.effect(() => typeof ctx.locale.subscribe === "function" ? ctx.locale.subscribe(syncHostLang) : () => {}, "live-compact: follow host language");
        const fields = [PRESET_FIELD, ...KEYS.map(settingsNumberField)];
        const forms = new Map(NS_CANDIDATES.map((id) => {
          try { return [id, new SettingsFormModel(ctx.configForms.get(id), fields)]; } catch { return [id, null]; }
        }));
        ctx.effect(() => () => {
          for (const store of stores.values()) { try { store?.dispose?.(); } catch {} }
          for (const form of forms.values()) { try { form?.dispose?.(); } catch {} }
        }, "live-compact: form subscriptions");
        let activeId = NS;
        const formFor = (id) => {
          if (!id) return null;
          const cached = forms.get(id);
          if (cached) return cached;
          try {
            const built = new SettingsFormModel(ctx.configForms.get(id), fields);
            forms.set(id, built);
            return built;
          } catch { return null; }
        };
        const activeModel = () => formFor(activeId) || formFor(NS);
        const stores = new Map();
        const storeFor = (form) => {
          if (!form) return null;
          if (!stores.has(form)) {
            stores.set(form, form.bind(() => ({
              ...form.shell(),
              takeoverPresets: form.field("takeoverPresets"),
              ...Object.fromEntries(KEYS.map((name) => [name, form.field(name)])),
            })));
          }
          return stores.get(form);
        };
        const model = {
          shell() { try { return activeModel()?.shell() || {}; } catch { return {}; } },
          field(name) { try { return activeModel()?.field(name) || {}; } catch { return {}; } },
          actions() { try { return activeModel()?.actions() || {}; } catch { return {}; } },
          bind(selector) {
            const form = activeModel();
            if (!form) return () => ({ writable: false, saving: false });
            const bound = form.bind(selector);
            return {
              subscribe: (fn) => bound.subscribe(fn),
              getSnapshot: () => {
                const snapshot = bound.getSnapshot();
                return {
                  ...snapshot,
                  takeoverPresets: form.field("takeoverPresets"),
                  ...Object.fromEntries(KEYS.map((name) => [name, form.field(name)])),
                };
              },
            };
          },
          dispose() {},
        };
        ctx.effect(() => ctx.configForms.whileServed(NS_CANDIDATES, (served) => {
          const hit = served && typeof served.has === "function" ? NS_CANDIDATES.find((id) => served.has(id)) : undefined;
          if (hit) activeId = hit;
          const form = activeModel();
          const store = storeFor(form);
          const off = ctx.slots.inject("plugins.row.config", () => ctx.slots.register(
            {
              name: "plugins.row.config",
              key: "dsh-live-compact-x#compaction-spine-x",
              locale: "liveCompact",
              inject: () => ({
                hooks: store ? { liveCompact: store } : { liveCompact: { subscribe: () => () => {}, getSnapshot: () => ({ writable: false, saving: false }) } },
                ...(form ? form.actions() : {}),
              }),
            },
            SettingsPage,
          ));
          return () => { try { off?.(); } catch {} };
        }), "live-compact: settings page");
        if (typeof styles !== "undefined" && styles?.insert) styles.insert(SPINE_CSS);
        else if (typeof document !== "undefined") {
          const marker = "dsh-live-compact-x#spine-panel";
          if (!document.querySelector("style[data-plugin-css=" + JSON.stringify(marker) + "]")) {
            const styleEl = document.createElement("style");
            styleEl.dataset.plugin = "dsh-live-compact-x";
            styleEl.dataset.pluginCss = marker;
            styleEl.textContent = SPINE_CSS;
            document.head.appendChild(styleEl);
          }
        }
        const toggleLanguage = () => {
          langStore.setOverride(langStore.effective() === "zh" ? "en" : "zh");
        };
        const panelActions = {
          edit: (name, text) => model.actions().edit?.(name, text),
          resetField: (name) => model.actions().resetField?.(name),
          save: () => model.actions().save?.(),
          discard: () => model.actions().discard?.(),
        };
        ctx.effect(() => {
          try {
            ctx.slots.inject("conversation.view", () => ctx.slots.register(
              {
                name: "conversation.view",
                id: "dsh-live-compact-x#cuts",
                order: 25,
                locale: "liveCompact",
                label: () => textFor(langStore.effective(), "tab.spine", undefined, t),
              },
              (props) => h(SpinePanel, { ...props, t, model, actions: panelActions, toggleLanguage }),
            ));
          } catch (error) {
            ctx.logger?.debug?.("spine: cuts panel registration skipped: " + String(error?.message ?? error));
          }
        }, "live-compact: cuts panel");
      },
      __test: {
        summarizeCuts, barSegments, kindBars, kindOfCut, shareText, readProjection,
        fmtTokens, fmtClock, fmtRowTime, fmtStamp, renderPanel, SpinePanel, SPINE_CSS,
        KNIFE_COLOR, KNOB_GROUPS, MID_ON, PRESETS, KNOB_META, knobRange, fmtKnobValue,
        shortPath, DocRow, openHostPath, setBridgeCtx, createSettingsStore, postBridge,
        cutBars, cutBarsByTime, knifeBreakdown, knifeBreakdownLong, CutRow, Chevron, labelOf, LABELS_EN, langStore, textFor,
        NewsCard, readSeenVersion, writeSeenVersion, NEWS_SEEN_KEY, newsShouldAuto, CLIENT_NEWS, mergeNews, compareVersion,
        pctText, heatWeeks, ContextRing, cacheBlock,
        SponsorCard, tencentLogoSvg, tencentCloudIconSvg, readSponsorFolded, writeSponsorFolded, SPONSOR_URL, SPONSOR_FOLD_KEY, isNewerVersion, UpdateBadge,
      },
    };
  },
});
