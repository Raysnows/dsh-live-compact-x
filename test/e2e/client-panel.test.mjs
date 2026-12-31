/** 浏览器半边：在假加载器里跑起来，验统计、验面板渲染、验注册。 */
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };
const EMPTY_KINDS_FAKE = { small: 0, merge: 0, plugin: 0, big: 0, official: 0, manual: 0 };
const isSecondaryCard = (n) => n && n.type === "details" && String(n.props?.className || "").split(/\s+/).includes("sp-details") && String(n.props?.className || "").split(/\s+/).includes("sp-card");

const inserted = [];
let captured = null;
globalThis.styles = { insert: (css) => inserted.push(css) };
globalThis.window = { __ModuleLoader__: { load: (spec) => { captured = spec; } } };

// React 极简替身：只要能把树建出来就够检查内容
const hooks = [];
const React = {
  createElement(type, props, ...children) {
    const flat = children.length === 1 && Array.isArray(children[0]) ? children[0] : children;
    return { type, props: props || {}, children: flat.flat().filter((c) => c !== null && c !== undefined && c !== false) };
  },
  useState(initial) {
    const slot = { value: typeof initial === "function" ? initial() : initial, sets: 0 };
    hooks.push(slot);
    return [slot.value, (next) => { slot.value = typeof next === "function" ? next(slot.value) : next; slot.sets += 1; }];
  },
  useRef(initial) { return { current: initial }; },
  useEffect(fn) { try { fn(); } catch {} },
  useSyncExternalStore(subscribe, getSnapshot) { void subscribe; return getSnapshot(); },
};

class SettingsFormModel {
  constructor(ledger, fields) { this.ledger = ledger; this.fields = fields; this.saved = 0; this.discarded = 0; this.edits = []; this.overrides = {}; }
  bind(selector) { return () => selector(); }
  shell() { return { writable: true, saving: false }; }
  // 宿主真实的 field() 契约：{ text, overridden, invalid }（没有 value 字段）。
  // 这里同时给 value，是为了让旧断言还能读到字符串。
  field(name) {
    const value = this.overrides[name];
    const text = value === undefined ? "" : String(value);
    return { text, value: text, overridden: value !== undefined, invalid: false };
  }
  actions() {
    return {
      edit: (name, text) => { this.edits.push([name, text]); },
      resetField() {},
      save: () => { this.saved += 1; },
      discard: () => { this.discarded += 1; },
    };
  }
  dispose() {}
}

const requireStub = (name) => {
  if (name === "react") return React;
  if (name === "@deepseek-ai/dsh-client-ui-primitives") {
    return {
      SettingsFormModel,
      settingsNumberField: (name) => ({ name }),
      SettingsForm: (props) => React.createElement("SettingsForm", props),
      SettingsValueField: (props) => React.createElement("SettingsValueField", props),
    };
  }
  throw new Error("unexpected require: " + name);
};

await import(new URL("../../client.js", import.meta.url).href);
ok(captured?.id === "dsh-live-compact-x", "加载器拿到插件 id");
const plugin = captured.factory(requireStub);
const T = plugin.__test;

console.log("1. 加载器契约");
ok(Array.isArray(plugin.inject) && plugin.inject.includes("slots"), "inject 里有 slots：" + plugin.inject.join("/"));
ok(typeof plugin.apply === "function", "有 apply");

console.log("2. 数字格式");
ok(T.fmtTokens(0) === "0" && T.fmtTokens(999) === "999", "小数字原样");
ok(T.fmtTokens(1500) === "1.5k" && T.fmtTokens(32000) === "32.0k", "千级一位小数：" + T.fmtTokens(32000));
ok(T.fmtTokens(150000) === "150k", "十万以上取整：" + T.fmtTokens(150000));
ok(T.fmtTokens(2500000) === "2.50M", "百万级：" + T.fmtTokens(2500000));
ok(T.fmtTokens(999000000) === "999.00M", "接近十亿仍是 M：" + T.fmtTokens(999000000));
ok(T.fmtTokens(12300000000) === "12.30B", "超过 999M 用 B：" + T.fmtTokens(12300000000));
ok(T.fmtClock(0) === "—", "没有时间显示破折号");
ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(T.fmtClock(Date.now())), "时间格式 YYYY-MM-DD HH:mm:ss：" + T.fmtClock(Date.now()));

console.log("3. 刀法归类：老数据不许冒充小刀");
ok(T.kindOfCut({ kind: "small" }) === "small", "小刀认小刀");
ok(T.kindOfCut({ kind: "merge" }) === "merge", "中刀认中刀");
ok(T.kindOfCut({ kind: "official" }) === "official", "官方认官方");
ok(T.kindOfCut({ kind: "plugin" }) === "plugin", "旧卡认旧卡");
ok(T.kindOfCut({ kind: "spine" }) === "small", "1.3.13 之前的 spine 记成小刀");
ok(T.kindOfCut({}) === "plugin" && T.kindOfCut(null) === "plugin", "没有 kind 时不瞎猜，算旧卡");
ok(new Set(["small", "merge", "official", "plugin", "manual", "big"].map((k) => T.KNIFE_COLOR[k])).size === 6, "六种刀法六种颜色（手动不再和旧卡片撞色）");
ok(T.KNIFE_COLOR.manual !== T.KNIFE_COLOR.plugin && T.KNIFE_COLOR.manual !== T.KNIFE_COLOR.official,
  "手动与旧卡片 / 官方配色必须区分开：" + T.KNIFE_COLOR.manual + " vs " + T.KNIFE_COLOR.plugin);

console.log("4. 统计口径");
const cuts = [
  { id: "a", kind: "small", tokens: 4000, start: 10, end: 20, time: 1000, rawNames: ["f1"], model: "m" },
  { id: "b", kind: "official", tokens: 60000, start: 100, end: 900, time: 2000, rawNames: [], model: "m" },
  { id: "c", kind: "small", tokens: 0, start: 0, end: 0, time: 3000, rawNames: ["f2", "f3"], model: "" },
  { id: "d", kind: "merge", tokens: 80000, start: 200, end: 2000, time: 4000, rawNames: [], model: "m" },
  { id: "e", kind: "plugin", tokens: 5000, start: 0, end: 0, time: 5000, rawNames: [], model: "" },
  { id: "f", kind: "big", tokens: 400000, start: 300, end: 3000, time: 6000, rawNames: [], model: "m" },
];
const stats = T.summarizeCuts(cuts);
ok(stats.count === 6 && stats.total === 549000, "刀数与总量 " + stats.total);
ok(stats.byKind.small.cuts === 2 && stats.byKind.small.saved === 4000, "小刀单列 2 刀 / 4000");
ok(stats.byKind.merge.cuts === 1 && stats.byKind.merge.saved === 80000, "中刀单列 1 刀 / 80000");
ok(stats.byKind.official.cuts === 1 && stats.byKind.official.saved === 60000, "官方单列 1 刀 / 60000");
ok(stats.byKind.big.cuts === 1 && stats.byKind.big.saved === 400000, "大刀单列 1 刀 / 400000");
ok(stats.byKind.plugin.cuts === 1 && stats.byKind.plugin.saved === 5000, "旧卡单列 1 刀 / 5000");
ok(stats.spineCount === 5 && stats.spineTokens === 489000, "我方合计 = 小刀+中刀+大刀+旧卡（" + stats.spineTokens + "）");
ok(stats.officialCount === 1 && stats.officialTokens === 60000, "官方单独计");
ok(stats.average === 91500, "平均每刀 " + stats.average);
ok(stats.biggest.id === "f", "最大一刀是大刀 f");
ok(stats.files === 3, "备份文件总数 " + stats.files);
ok(stats.first.id === "a" && stats.last.id === "f", "首尾顺序按时间线");
ok(T.summarizeCuts([]).count === 0 && T.summarizeCuts(null).total === 0, "空输入不抛错");

console.log("5. 构成条");
const segs = T.barSegments(cuts);
ok(segs.length === 5, "0 token 的刀不进构成条");
ok(new Set(segs.map((s) => s.color)).size === 5, "五种刀法在条上颜色可分辨");
ok(Math.abs(segs.reduce((s, x) => s + x.share, 0) - 1) < 1e-9, "占比之和为 1");
ok(segs.every((x) => x.width > 0), "最小可见宽度 > 0");
ok(T.barSegments([{ tokens: 0 }, { tokens: 0 }]).length === 0, "全是 0 时没有构成条");
const kbars = T.kindBars([
  { kind: "small", saved: 50, color: "#1" },
  { kind: "merge", saved: 0, color: "#2" },
  { kind: "big", saved: 50, color: "#3" },
]);
ok(kbars.length === 2 && Math.abs(kbars[0].share - 0.5) < 1e-9, "按刀法汇总的构成条只算有量的");
ok(T.shareText(50, 100) === "50%" && T.shareText(1, 1000) === "0.10%" && T.shareText(0, 0) === "—", "占比文案 " + T.shareText(1, 1000));

console.log("6. 面板渲染（React 替身）");
// 真 React 会在此刻调用函数组件；替身也要展开展开，否则统计只停在壳上。
const walk = (node, visit) => {
  if (node === null || node === undefined || node === false) return;
  if (typeof node === "string" || typeof node === "number") { visit({ kind: "text", value: String(node) }); return; }
  if (Array.isArray(node)) { for (const item of node) walk(item, visit); return; }
  if (typeof node !== "object") return;
  visit({ kind: "node", node });
  if (typeof node.type === "function") { walk(node.type(node.props || {}), visit); return; }
  for (const child of node.children || []) walk(child, visit);
};
const texts = (tree) => { const out = []; walk(tree, (n) => { if (n.kind === "text") out.push(n.value); }); return out.join(" "); };
const fakeState = {
  saved: 549000, spine: 5, official: 1, shadowDir: "C:\\shadow\\s1", sid: "session-1",
  firstActivity: 1650000000000,
  kinds: { small: 2, merge: 1, plugin: 1, big: 1, official: 1 },
  savedBy: { small: 4000, merge: 80000, plugin: 5000, big: 400000, official: 60000 },
  settings: { chunkMax: 32000, chunkMin: 1000, burstCuts: 3, paybackSteps: 8, spanBandRatio: 0.06, minNetGain: 3000, deepCutAbove: 120000, mergeMaxSpan: 4, mergeBreakEven: 2, mergeCooldownMs: 300000, officialAbove: 220000, officialCooldownMs: 1200000, bigGate: 650000, keepRounds: 3, keepRoundTokens: 32000 },
  docs: { readme: "C:/p/README.md", changelog: "C:/p/CHANGELOG.md", repo: "https://example.test/r", issues: "https://example.test/i", version: "1.3.14-x.0" },
  global: {
    generatedAt: 1700000000000, since: 1650000000000, sessions: 7,
    knives: { small: { cuts: 12, tokens: 300000, saved: 260000 }, merge: { cuts: 2, tokens: 80000, saved: 70000 }, big: { cuts: 3, tokens: 900000, saved: 400000 } },
    attempts: { cut: 14, cutSkip: 9, mergeSkip: 4, official: 3, failed: 1 },
    firstBySid: { "session-1": 1650000000000 },
  },
  cuts,
};
const model = new SettingsFormModel({}, []);
const actions = model.actions();
const tree = T.SpinePanel({ t: (key) => key, useProjection: () => fakeState, model, actions });
const text = texts(tree);
ok(text.includes("549k"), "KPI 显示累计切掉：" + text.slice(0, 60));
ok(text.includes("91.5k"), "平均显示成 91.5k（549k / 6 刀）");
ok(text.includes("spine.scopeSession") && text.includes("spine.scopeAll"), "有本会话/全部会话的切换");
ok(text.includes("spine.knifeStats") && text.includes("spine.knifeMerge"), "有按刀法的统计块");
ok(text.includes("spine.docs") && text.includes("C:/p/README.md"), "文档卡显示 README 路径");
ok(text.includes("https://example.test/r"), "文档卡显示仓库地址");
ok(text.includes("1.3.14-x.0"), "文档卡显示版本");
const empty = T.SpinePanel({ t: (key) => key, useProjection: () => undefined });
ok(texts(empty).includes("spine.unavailable"), "没有投影时给提示而不是崩");
ok(!text.includes("SettingsValueField"), "面板不渲染宿主原语组件（它抛错会把槽位打成空白）");
// shell() 抛错时退化成只读，不该把整块面板打空
const throwing = { shell() { throw new Error("boom"); } };
const errTree = T.SpinePanel({ t: (key) => key, useProjection: () => fakeState, model: throwing, actions });
ok(!texts(errTree).includes("spine.error") && texts(errTree).includes("spine.cutPoint"), "shell 抛错时降级成只读，不白屏");
let errSave = null;
walk(errTree, (entry) => { const n = entry.node; if (n && n.props?.className === "sp-btn sp-btn-primary") errSave = n; });
ok(errSave && errSave.props.disabled === true, "降级后保存按钮是禁用的");
// 真出错（状态本身炸了）时给可见提示
const brokenState = { ...fakeState, get settings() { throw new Error("settings exploded"); } };
const broken = T.SpinePanel({ t: (key) => key, useProjection: () => brokenState, model, actions });
ok(texts(broken).includes("spine.error") && texts(broken).includes("settings exploded"), "渲染体抛错时给可见提示而不是空白");
// 投影钩子自己抛错，槽位也不能白
const hookBoom = T.SpinePanel({ t: (key) => key, useProjection: () => { throw new Error("projection gone"); }, model, actions });
ok(texts(hookBoom).includes("spine.error") && texts(hookBoom).includes("projection gone"), "投影钩子抛错也不白屏");

console.log("7. 面板结构：刀法徽标、调试台收起、刀把在后");
let rows = 0; let knobs = 0; let saveBtn = null; let debug = null; let badges = new Set(); let knobTitles = [];
walk(tree, (entry) => {
  const n = entry.node;
  if (!n) return;
  if (n.props?.className === "sp-row") rows += 1;
  if (typeof n.type === "function" && n.type.name === "KnobInput") { knobs += 1; knobTitles.push(n.props.label); }
  if (n.props?.className === "sp-btn sp-btn-primary") saveBtn = n;
  if (isSecondaryCard(n) && String(n.props?.className || "").includes("sp-modal-only") && !String(n.props?.className || "").includes("docs")) debug = n;
  if (n.props?.className === "sp-badge") badges.add(n.props?.style?.color);
});
ok(rows === 6, "时间线六行（" + rows + "）");
ok(knobs === 15, "刀把共 15 个旋钮（" + knobs + "）");
ok(Boolean(saveBtn), "有保存按钮");
ok(debug !== null, "调试信息是一个 details");
ok(debug && debug.props.open === false, "调试台默认不展开");
ok(badges.size === 5, "时间线上五种刀法徽标颜色不同（" + badges.size + "）");
let chevs = 0;
walk(tree, (entry) => {
  const n = entry.node;
  const cls = n && typeof n.props?.className === "string" ? n.props.className.split(" ") : [];
  if (cls.includes("sp-chev")) chevs += 1;
});
ok(chevs >= 10, "可展开的地方都挂 ▸ 图标（3 张卡 + 6 行时间线 + 中刀组 + 更多入口）：" + chevs);
ok(T.SPINE_CSS.includes(".sp-details[open]>summary .sp-chev{transform:rotate(90deg)}"), "展开后图标转 90°");
saveBtn?.props?.onClick?.();
ok(model.saved === 1, "没接配置桥时，保存仍然回落到宿主模型");

// 接上配置桥之后：保存必须真的把草稿交给桥，而不是调宿主的 save()。
let bridgeSaved = 0;
const bridgeStore = {
  save: () => { bridgeSaved += 1; return Promise.resolve(true); },
  discard() {}, edit() {}, reset() {}, setMany() {}, openDoc() {}, dirty: () => true,
};
const bridgeCfg = {
  status: "ready", draft: { minNetGain: "5000" }, effective: { minNetGain: 5000 },
  defaults: {}, fixed: {}, file: "C:/u/.dsh/spine-settings.json",
  saving: false, savedAt: 0, saveError: "", doc: null, docLoading: false,
};
const wiredTree = T.renderPanel({ t: (key) => key, model, actions }, fakeState, "session", () => {}, () => {}, undefined,
  { timelineAll: false, toggleTimeline() {}, cfg: bridgeCfg, store: bridgeStore });
let wiredSave = null;
let wiredKnob = null;
walk(wiredTree, (entry) => {
  if (entry.node?.props?.className === "sp-btn sp-btn-primary") wiredSave = entry.node;
  if (entry.node?.props?.["data-knob"] === "minNetGain" && entry.node?.props?.type === "range") wiredKnob = entry.node;
});
wiredSave?.props?.onClick?.();
ok(bridgeSaved === 1 && model.saved === 1, "接上桥后保存走桥，不再重复调宿主 save()");
ok(texts(wiredTree).includes("spine.cfgChannel"), "旋钮卡里有通道状态行");
ok(texts(wiredTree).includes("spine.draftPending"), "草稿没保存时如实标出来");
ok(wiredKnob && wiredKnob.props.value === "5000", "草稿值直接反映在滑块上（不再等宿主回写）");

const downCfg = { ...bridgeCfg, status: "unavailable", error: "HTTP 404" };
const downTree = T.renderPanel({ t: (key) => key, model, actions }, fakeState, "session", () => {}, () => {}, undefined,
  { timelineAll: false, toggleTimeline() {}, cfg: downCfg, store: bridgeStore });
let downKnob = null;
walk(downTree, (entry) => {
  if (entry.node?.props?.["data-knob"] === "minNetGain" && entry.node?.props?.type === "range") downKnob = entry.node;
});
ok(Boolean(downKnob) && downKnob.props.disabled !== true, "桥没连上时滑块仍可用（退回宿主表单）");
ok(texts(downTree).includes("HTTP 404"), "把桥失败的原因写出来");
ok(texts(downTree).includes("spine.cfgFallback"), "说明现在走的是宿主设置表单");

// 刀把必须是最后一张卡（中刀是实验性功能，放最后）
const sections = [];
walk(tree, (entry) => {
  const n = entry.node;
  if (!n) return;
  if (isSecondaryCard(n)) {
    const head = (n.children || [])[0];
    const label = [];
    if (head) walk(head, (x) => { if (x.kind === "text") label.push(x.value); });
    if (label.length) sections.push(label[0]);
  }
  if (typeof n.type === "string" && String(n.props?.className || "").split(/\s+/).includes("sp-card")) {
    const title = (n.children || []).find((c) => c && c.props && c.props.className === "sp-card-title");
    const label = [];
    if (title) walk(title, (x) => { if (x.kind === "text") label.push(x.value); });
    if (label.length) sections.push(label[0]);
  }
});
const uniqueSections = sections.filter((s, i) => sections.indexOf(s) === i);
// 切点挪到第一屏（刀法统计右边），判据从「倒数第三」改成「在时间线与文档之前」。
ok(uniqueSections.indexOf("spine.cutPoint") < uniqueSections.indexOf("spine.timeline"),
  "切点排在时间线之前（打开就看得到）：" + uniqueSections.join("|"));
ok(uniqueSections.indexOf("spine.timeline") < uniqueSections.indexOf("spine.docs"), "文档与出处排在时间线之后：" + uniqueSections.join("|"));
ok(uniqueSections[uniqueSections.length - 1] === "takeoverCheck" && uniqueSections[uniqueSections.length - 2] === "spine.debug", "预设接管排在调试台之后、最后收起：" + uniqueSections.join("|"));
ok(uniqueSections.filter((sec) => sec === "spine.cutPoint").length === 1, "切点卡只出现一次");
// 收起状态也要有信息：策略行只有一条
{
  let strategy = 0;
  walk(T.renderPanel({ t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() }, fakeState, "session", () => {}, () => {}), ({ kind, node }) => {
    if (kind === "node" && node.props && node.props["data-strategy"] === "1") strategy += 1;
  });
  ok(strategy === 1, "切点卡收起时仍有一行当前策略（" + strategy + "）");
}
// 刀法统计与切点并排：同一块 .sp-duo 里两块卡片，窄屏退成一列。
{
  const duo = [];
  const duoTree = T.renderPanel({ t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() }, fakeState, "session", () => {}, () => {});
  walk(duoTree, ({ kind, node }) => {
    if (kind !== "node" || !node.props) return;
    if (String(node.props.className || "").split(/\s+/).includes("sp-duo")) duo.push(node);
  });
  ok(duo.length === 1, "刀法统计与切点包在同一块并排容器里（" + duo.length + "）");
  const css = String(T.SPINE_CSS);
  ok(css.includes(".sp-duo{display:grid"), "并排容器用 grid");
  ok(css.includes("@media (max-width:760px){.sp-duo{grid-template-columns:1fr}}"), "窄屏退成一列");
  ok(css.includes(".sp-duo>.sp-card{margin-bottom:0}"), "并排里的卡片不再各留一条外边距");
}
// 二级界面：切点 / 文档 / 调试都从入口打开成浮层，收起时不占页面高度。
{
  const openers = [];
  walk(tree, ({ kind, node }) => {
    if (kind === "node" && node.props && node.props["data-sub-open"]) openers.push(node.props["data-sub-open"]);
  });
  // 手动压缩在面板里不再有入口：它只是统计表里的一类刀法。
  ok(openers.slice().sort().join(",") === "debug,docs,knobs", "三个入口（切点 / 调试 / 文档），手动压缩不再是入口：" + openers.join(","));
  const css = String(T.SPINE_CSS);
  ok(css.includes(".sp-details[data-sub][open]{position:fixed"), "打开的二级界面是固定定位浮层（不把页面撑长）");

  const detailsOf = (root, sub) => {
    const out = [];
    walk(root, ({ kind, node }) => {
      if (kind === "node" && node.type === "details" && node.props && node.props["data-sub"] === sub) out.push(node);
    });
    return out;
  };
  const uiBase = { openSub() {}, closeSub() {} };
  const props = { t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() };
  const opened = T.renderPanel(props, fakeState, "session", () => {}, () => {}, null, { ...uiBase, subView: "knobs" });
  ok(detailsOf(opened, "knobs").every((n) => n.props.open === true), "打开「调整旋钮」时切点二级界面展开");
  ok(detailsOf(opened, "docs")[0].props.open === false && detailsOf(opened, "debug")[0].props.open === false, "其它二级界面保持关闭");

  let closed = 0;
  const closable = T.renderPanel(props, fakeState, "session", () => {}, () => {}, null, { ...uiBase, subView: "knobs", closeSub: () => { closed += 1; } });
  let back = null;
  walk(closable, ({ kind, node }) => {
    if (kind === "node" && node.type === "button" && node.props && node.props["data-sub-close"]) back = node;
  });
  ok(Boolean(back), "二级界面里有「返回」按钮");
  back.props.onClick();
  ok(closed === 1, "点返回会收起二级界面（回到一屏）");

  // 点空白处也要能收起：有遮罩，且遮罩点击 = closeSub
  let scrim = null;
  walk(closable, ({ kind, node }) => {
    if (kind === "node" && node.props && String(node.props.className || "").split(/\s+/).includes("sp-sub-scrim")) scrim = node;
  });
  ok(Boolean(scrim), "打开二级界面时有遮罩层");
  let scrimClosed = 0;
  const withScrim = T.renderPanel(props, fakeState, "session", () => {}, () => {}, null, { ...uiBase, subView: "docs", closeSub: () => { scrimClosed += 1; } });
  let scrim2 = null;
  walk(withScrim, ({ kind, node }) => {
    if (kind === "node" && node.props && String(node.props.className || "").split(/\s+/).includes("sp-sub-scrim")) scrim2 = node;
  });
  scrim2.props.onClick();
  ok(scrimClosed === 1, "点空白处（遮罩）会收起浮层");
  ok(String(T.SPINE_CSS).includes(".sp-sub-scrim{position:fixed;inset:0;z-index:81"), "遮罩铺满视口，压在浮层下面");

  // 切点整张卡就是入口：点卡片任何地方都能进浮窗
  let opened2 = 0;
  const controlled = T.renderPanel(props, fakeState, "session", () => {}, () => {}, null, { ...uiBase, subView: null, openSub: () => { opened2 += 1; } });
  let openCard = null;
  walk(controlled, ({ kind, node }) => {
    if (kind === "node" && node.type === "button" && node.props && node.props["data-sub-open"] === "knobs") openCard = node;
  });
  ok(Boolean(openCard), "切点卡本身就是入口");
  ok(String(openCard.props.className).includes("sp-card-open"), "入口是整张卡片，不是一行小按钮");
  openCard.props.onClick();
  ok(opened2 === 1, "点整张切点卡会打开浮窗");
  let dupe = 0;
  walk(controlled, ({ kind, node }) => {
    if (kind === "node" && node.type === "button" && node.props && node.props["data-sub-open"] === "knobs") dupe += 1;
  });
  ok(dupe === 1, "切点只有一个入口（不再额外挂「调整旋钮」按钮）：" + dupe);
}
// 手动压缩：只作为统计表里的一类刀法，面板里不再有压缩按钮、也没有独立页面。
// （用户明确要求：不要在面板里压缩，那一类只要能被统计到就行。）
{
  const props = { t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() };
  const withManual = {
    ...fakeState,
    kinds: { ...EMPTY_KINDS_FAKE, small: 2, manual: 1, official: 1 },
    savedBy: { ...EMPTY_KINDS_FAKE, small: 1000, manual: 500, official: 200 },
  };
  for (const view of [
    { subView: null, openSub() {}, closeSub() {} },
    { subView: "compact", openSub() {}, closeSub() {} },
    { subView: null, openSub() {}, closeSub() {}, compact: { pending: false, ok: false, error: "", run: () => {} } },
  ]) {
    const tree = T.renderPanel(props, withManual, "session", () => {}, () => {}, null, view);
    let runBtn = null;
    let manualPage = 0;
    walk(tree, ({ kind, node }) => {
      if (kind !== "node" || !node.props) return;
      if (node.type === "button" && node.props["data-compact"] === "run") runBtn = node;
      if (node.type === "details" && node.props["data-sub"] === "compact") manualPage += 1;
    });
    ok(!runBtn, "面板里没有压缩按钮（subView=" + view.subView + "）");
    ok(manualPage === 0, "没有手动压缩的二级页面（subView=" + view.subView + "）");
  }
  const textsManual = [];
  walk(T.renderPanel(props, withManual, "session", () => {}, () => {}, null, { subView: null, openSub() {}, closeSub() {} }), ({ kind, value }) => { if (kind === "text") textsManual.push(value); });
  ok(textsManual.includes("spine.knifeManual"), "刀法统计里有「手动」这一行");

  // 统计表六行都是普通行：整行不可点，也没有展开箭头。
  const knifeRows = [];
  walk(T.renderPanel(props, withManual, "session", () => {}, () => {}, null, { subView: null, openSub() {}, closeSub() {} }), ({ kind, node }) => {
    if (kind !== "node" || !node.props) return;
    if (String(node.props.className || "").split(/\s+/).includes("sp-trow")) knifeRows.push(node);
  });
  ok(knifeRows.length === 6, "统计表六行（" + knifeRows.length + "）");
  ok(knifeRows.every((n) => n.type === "div" && !n.props["data-sub-open"]), "没有哪一行是可点的入口");
  ok(knifeRows.every((n) => !JSON.stringify(n.children).includes('"sp-chev"')), "行内没有展开箭头");
  const css = String(T.SPINE_CSS);
  ok(!css.includes("sp-trow-open"), "没有可点行的样式残留");
  ok(!/\n\.sp-compact-run\{/.test("\n" + css), "没有压缩按钮的样式残留");
  ok(!css.includes(".sp-trow{font-size:12.5px;border-radius:6px;cursor:pointer}"), "行不显示手形光标");
}
// 信息密度：卡片内边距与 KPI 间距都收紧过，值写死——改样式时这里会提醒。
ok(String(T.SPINE_CSS).includes("padding:8px 10px"), "卡片内边距收紧到 8px/10px");
ok(String(T.SPINE_CSS).includes(".sp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(106px,1fr));gap:6px;margin-bottom:8px}"), "KPI 单排最小宽度 106px、间距 6px");
// 日间模式：dimmed 在浅色主题下是 rgb(225,229,238)，白底上等于隐形。整份 CSS 不许再出现它。
{
  const css = String(T.SPINE_CSS);
  ok(!/label-dimmed/.test(css), "面板不再用 label-dimmed（日间模式看不清）");
  const hintRule = (css.match(/(?:^|\n)\.sp-field-hint\{[^}]*\}/) || [""])[0];
  ok(hintRule.includes("11px") && hintRule.includes("label-secondary"), "旋钮说明 11px + secondary：" + hintRule);
  // 层次：组标题(12.5/700/primary) > 旋钮名(12/600/primary) = 当前值(12.5/700) > 说明(11) > 范围(10.5/0.8)。
  // 四层全是同一个字号同一档颜色时，用户找不到自己在调哪一项。
  const groupRule = (css.match(/(?:^|\n)\.sp-group-title\{[^}]*\}/) || [""])[0];
  const headRule2 = (css.match(/(?:^|\n)\.sp-field-head\{[^}]*\}/) || [""])[0];
  const valueRule = (css.match(/(?:^|\n)\.sp-value\{[^}]*\}/) || [""])[0];
  const rangeRule = (css.match(/(?:^|\n)\.sp-field-range\{[^}]*\}/) || [""])[0];
  ok(groupRule.includes("font-weight:700") && groupRule.includes("label-primary"), "组标题最重且用主色：" + groupRule.slice(0, 80));
  ok(headRule2.includes("font-weight:600") && headRule2.includes("label-primary"), "旋钮名加粗用主色：" + headRule2.slice(0, 80));
  ok(valueRule.includes("font-weight:700") && parseFloat(valueRule.match(/font-size:([\d.]+)px/)[1]) > parseFloat(hintRule.match(/font-size:([\d.]+)px/)[1]),
    "当前值比说明大，扫一眼就看到数字：" + valueRule.slice(0, 70));
  ok(rangeRule.includes("10.5px") && rangeRule.includes("opacity"), "取值范围最小、最淡，退到最后：" + rangeRule.slice(0, 80));
  const kpiHint = (css.match(/\.sp-kpi-hint\{[^}]*\}/) || [""])[0];
  ok(kpiHint.includes("font-size:11px") && kpiHint.includes("label-secondary"), "KPI 提示 11px + secondary：" + kpiHint);
}
const knobOrder = T.KNOB_GROUPS.map((g) => g.id).join(",");
ok(knobOrder === "small,mid,big,script", "四组按小刀→中刀→大刀→本地脚本排列（" + knobOrder + "）");
const midGroup = T.KNOB_GROUPS.find((g) => g.id === "mid");
ok(Boolean(midGroup) && !midGroup.experimental && !midGroup.enable && midGroup.collapsible === true, "中刀不再是实验性开关，只是普通可折叠组");
ok(midGroup.keys.includes("deepCutAbove") && midGroup.keys.includes("mergeMaxSpan"), "中刀组包含启用线/窗口/回本/冷却四个普通旋钮");
ok(T.KNOB_GROUPS.every((g) => g.collapsible === true), "四组旋钮都可折叠");

console.log("8a. 旋钮分组手风琴：默认收起、只展开一组、箭头转 90°");
{
  const css = String(T.SPINE_CSS);
  ok(css.includes(".sp-group-body{display:grid;grid-template-rows:0fr;opacity:0;overflow:hidden;transition:grid-template-rows .3s ease,opacity .25s ease}"), "折叠体默认 0fr/透明并带 .3s 过渡");
  ok(css.includes(".sp-group-open{grid-template-rows:1fr;opacity:1}"), "展开态 1fr/不透明");
  ok(css.includes(".sp-group-title{") && css.includes("font-weight:700") && css.includes(".sp-group-chev{width:11px;height:11px") && css.includes(".sp-group-on .sp-group-chev{transform:rotate(90deg)"), "组标题 12.5px/700，SVG 箭头 11px，展开转 90°");
  const propsAcc = { t: (key) => key, model, actions };
  const makeUi = (knobGroup, onToggle) => ({ subView: "knobs", openSub() {}, closeSub() {}, knobGroup, toggleKnobGroup: onToggle });
  const collect = (tree) => {
    const heads = []; const bodies = {}; const chevs = [];
    walk(tree, ({ kind, node }) => {
      if (kind !== "node" || !node) return;
      if (node.type === "button" && node.props?.["data-group-toggle"]) heads.push(node);
      if (node.props?.["data-group-body"]) bodies[node.props["data-group-body"]] = node;
      if (node.type === "svg" && node.props?.className === "sp-group-chev") chevs.push(node);
    });
    return { heads, bodies, chevs };
  };
  const closed = collect(T.renderPanel(propsAcc, fakeState, "session", () => {}, () => {}, null, makeUi("", () => {})));
  ok(closed.heads.length === 4 && closed.heads.map((b) => b.props["data-group-toggle"]).join(",") === "small,mid,big,script", "四个组标题都是按钮，顺序小刀→中刀→大刀→本地脚本");
  ok(closed.heads.every((b) => b.props["aria-expanded"] === "false") && Object.values(closed.bodies).every((b) => b.props["aria-hidden"] === "true" && String(b.props.className).includes("sp-group-body") && !String(b.props.className).includes("sp-group-open")), "默认全收起，aria-expanded/aria-hidden 同步");
  ok(closed.chevs.length === 4 && closed.chevs.every((s) => String(s.props.viewBox) === "0 0 12 12"), "每组标题带 12 格 SVG 折角箭头");
  let toggled = "";
  const clickTree = collect(T.renderPanel(propsAcc, fakeState, "session", () => {}, () => {}, null, makeUi("", (id) => { toggled = id; })));
  clickTree.heads[0].props.onClick();
  ok(toggled === "small", "点小刀组标题请求切换该组");
  const openOne = collect(T.renderPanel(propsAcc, fakeState, "session", () => {}, () => {}, null, makeUi("small", () => {})));
  ok(openOne.heads[0].props["aria-expanded"] === "true" && String(openOne.bodies.small.props.className).includes("sp-group-open") && openOne.bodies.small.props["aria-hidden"] === "false", "knobGroup=small 时小刀展开且无障碍状态同步");
  ok(openOne.heads.slice(1).every((b) => b.props["aria-expanded"] === "false") && ["mid", "big", "script"].every((id) => !String(openOne.bodies[id].props.className).includes("sp-group-open")), "同屏仍只展开一组（手风琴）");
  const headerText = texts(openOne.heads[0]);
  ok(headerText.includes("一刀上限") && headerText.includes("32.0k"), "收起时标题行也显示当前关键值：" + headerText.slice(0, 80));
  ok(openOne.heads[1].props["aria-controls"] === "sp-group-mid" && openOne.bodies.mid.props.id === "sp-group-mid", "标题按钮与展开内容通过 aria-controls 关联");
}

console.log("8. 中刀是普通旋钮：直接勾选/关闭，不再弹风险确认");
const midOff = { ...fakeState, settings: { ...fakeState.settings, deepCutAbove: 0 } };
const checkboxes = (tree) => {
  const found = [];
  // 只认面板自己的开关：旋钮那排「启用」勾带 data-knob，属于配置项，不是这里要找的开关。
  walk(tree, (entry) => {
    const n = entry.node;
    if (n && n.type === "input" && n.props?.type === "checkbox" && !n.props["data-knob"]) found.push(n);
  });
  return found;
};
const buttonsOf = (tree, label) => {
  const found = [];
  walk(tree, (entry) => {
    const n = entry.node;
    if (!n || n.type !== "button") return;
    const text = [];
    walk(n, (x) => { if (x.kind === "text") text.push(x.value); });
    if (text.join("") === label) found.push(n);
  });
  return found;
};
{
  const knobBox = (tree) => {
    let hit = null;
    walk(tree, ({ kind, node }) => {
      if (kind === "node" && node?.type === "input" && node.props?.type === "checkbox" && node.props?.["data-knob"] === "deepCutAbove") hit = node;
    });
    return hit;
  };
  const modelA = new SettingsFormModel({}, []);
  const treeA = T.renderPanel({ t: (key) => key, model: modelA, actions: modelA.actions() }, midOff, "session", () => {}, () => {});
  const swA = knobBox(treeA);
  ok(Boolean(swA), "中刀启用线有普通「启用」勾");
  ok(swA.props.checked === false, "deepCutAbove=0 时是关的");
  ok(!texts(treeA).includes("spine.experimental") && !texts(treeA).includes("spine.midWarnBody"), "不再显示实验性标签或风险确认");
  swA.props.onChange({ target: { checked: true } });
  ok(modelA.edits.some(([name, text]) => name === "deepCutAbove" && text === String(T.MID_ON)), "勾上直接写 deepCutAbove=" + T.MID_ON);
  const onState = { ...fakeState, settings: { ...fakeState.settings, deepCutAbove: 120000 } };
  const modelD = new SettingsFormModel({}, []);
  const treeD = T.renderPanel({ t: (key) => key, model: modelD, actions: modelD.actions() }, onState, "session", () => {}, () => {});
  const swD = knobBox(treeD);
  ok(Boolean(swD) && swD.props.checked === true, "deepCutAbove=120000 时开关是开的");
  swD.props.onChange({ target: { checked: false } });
  ok(modelD.edits.some(([name, text]) => name === "deepCutAbove" && text === "0"), "取消勾选直接写 deepCutAbove=0");
}

console.log("9. 全部会话视图");
const setScope = (next) => { hooks.length = 0; };
const allTree = T.renderPanel({ t: (key) => key, model, actions }, fakeState, "all", () => {}, setScope);
const allText = texts(allTree);
ok(allText.includes("spine.scopeAllHint"), "全部会话给出汇总时间提示");
ok(allText.includes("260k"), "小刀 260k 出现在全部会话统计里");
ok(allText.includes("400k"), "大刀 400k 出现在全部会话统计里");
let allRows = 0; let officialRow = false;
walk(allTree, (entry) => {
  const n = entry.node;
  if (!n) return;
  if (n.props?.className === "sp-trow" || (typeof n.props?.className === "string" && n.props.className.startsWith("sp-trow"))) allRows += 1;
  if (n.props?.key === "official") officialRow = true;
});
ok(allRows === 6, "全部会话也列六类刀法六行（" + allRows + "）");
ok(officialRow, "全部会话也列官方这一行");
ok(allText.includes("spine.knifeManual") && allText.includes("spine.knifePlugin"), "全部会话里手动 / 旧卡片的行也在");
ok(allText.includes("spine.sessions") && allText.includes("7"), "显示会话数 7");
ok(allText.includes("spine.attempts"), "显示尝试/跳过统计");
const sessionTree = T.renderPanel({ t: (key) => key, model, actions }, fakeState, "session", () => {}, setScope);
ok(!texts(sessionTree).includes("spine.sessionsHint"), "本会话视图不显示跨会话 KPI");
ok(texts(sessionTree).includes("80.0k"), "本会话视图显示中刀 80.0k");

console.log("9b. 切点卡：预设档 + 参考范围");
{
  let cutCard = null;
  walk(tree, (entry) => {
    const n = entry.node;
    // 旋钮现在在独立的浮层页面里（data-sub=knobs），收起时不占页面。
    if (n && n.type === "details" && n.props && n.props["data-sub"] === "knobs") cutCard = n;
  });
  ok(Boolean(cutCard), "旋钮有独立的浮层页面");
  ok(Boolean(cutCard) && String(cutCard.props.className).includes("sp-modal-only"), "浮层收起时不占页面（sp-modal-only）");
  ok(cutCard && cutCard.props.open === false, "切点浮层默认不展开（按需打开）");
  const inside = (root, label) => {
    const found = [];
    walk(root, (entry) => {
      const n = entry.node;
      if (!n || n.type !== "button") return;
      const text = [];
      walk(n, (x) => { if (x.kind === "text") text.push(x.value); });
      if (text.join("") === label) found.push(n);
    });
    return found;
  };
  const presetLabels = cutCard ? ["spine.presetRecommended", "spine.presetSmallFirst", "spine.presetMidFirst", "spine.presetBigFirst", "spine.presetCustom"] : [];
  ok(presetLabels.filter((label) => inside(cutCard, label).length === 1).length === 5, "五个档位按钮各一个（推荐/小刀优先/中刀优先/大刀优先/自定义）");
  ok(inside(cutCard, "spine.presetDefault").length === 0, "出厂档按钮删掉了（它只会把人一键关光）");
  const stateWithDefaults = { ...fakeState, defaults: { chunkMax: 32000, chunkMin: 1000, burstCuts: 3, paybackSteps: 0, spanBandRatio: 0, minNetGain: 3000, deepCutAbove: 0, mergeMaxSpan: 4, mergeBreakEven: 2, mergeCooldownMs: 300000, officialAbove: 0, officialCooldownMs: 1200000, bigGate: 650000, keepRounds: 3, keepRoundTokens: 32000 } };
  // 推荐档：日常能跑的一套；小刀先试、中刀兜底、大刀压回
  const modelRec = new SettingsFormModel({}, []);
  hooks.length = 0;
  const treeRec = T.renderPanel({ t: (key) => key, model: modelRec, actions: modelRec.actions() }, stateWithDefaults, "session", () => {}, () => {});
  inside(treeRec, "spine.presetRecommended")[0]?.props?.onClick?.();
  const recNames = modelRec.edits.map(([name]) => name);
  ok(modelRec.edits.length === 16, "推荐档填 16 项（小刀/中刀/大刀）：" + modelRec.edits.length);
  ok(modelRec.edits.some(([name, text]) => name === "officialAbove" && text === "270000"), "推荐档 27 万请官方收");
  ok(modelRec.edits.some(([name, text]) => name === "chunkMin" && text === "8000"), "推荐档一刀下限 8000");
  ok(modelRec.edits.some(([name, text]) => name === "officialCooldownMs" && text === "1200000"), "推荐档大刀冷却 20 分钟");
  ok(modelRec.edits.some(([name, text]) => name === "deepCutAbove" && text === "120000"), "推荐档开放中刀：12 万起，小刀不划算时兜底");
  ok(modelRec.edits.some(([name, text]) => name === "mergeMaxSpan" && text === "4") && modelRec.edits.some(([name, text]) => name === "mergeBreakEven" && text === "2") && modelRec.edits.some(([name, text]) => name === "mergeCooldownMs" && text === "300000"), "推荐档带齐中刀窗口/回本/冷却（4× / 2× / 5min）");
  ok(modelRec.edits.some(([name, text]) => name === "minNetGain" && text === "8000"), "推荐档净收益门槛 8000");
  ok(modelRec.edits.some(([name, text]) => name === "burstCuts" && text === "2"), "推荐档一轮最多两刀");
  ok(modelRec.edits.some(([name, text]) => name === "paybackSteps" && text === "8"), "推荐档回本 8 步（挡住十几步才回本的慢刀）");
  ok(modelRec.edits.some(([name, text]) => name === "spanBandRatio" && text === "0.06"), "推荐档刀长按 6%");
  ok(recNames.includes("deepCutAbove") && recNames.includes("mergeMaxSpan") && recNames.includes("mergeBreakEven") && recNames.includes("mergeCooldownMs"), "推荐档对中刀四个旋钮都给出明确值，不继承别的预设");
  // 小刀优先：小刀更激进，中刀后移到 20 万兜底，大刀 60 万
  const model4 = new SettingsFormModel({}, []);
  hooks.length = 0;
  const tree5 = T.renderPanel({ t: (key) => key, model: model4, actions: model4.actions() }, stateWithDefaults, "session", () => {}, () => {});
  inside(tree5, "spine.presetSmallFirst")[0]?.props?.onClick?.();
  const names = model4.edits.map(([name]) => name);
  ok(model4.edits.length === 15, "小刀优先填 15 项（含中刀四旋钮）：" + model4.edits.length);
  ok(model4.edits.some(([name, text]) => name === "officialAbove" && text === "600000"), "小刀优先把大刀推迟到 60 万");
  ok(model4.edits.some(([name, text]) => name === "spanBandRatio" && text === "0"), "小刀优先不按上下文缩刀长（用满 chunkMax）");
  ok(model4.edits.some(([name, text]) => name === "burstCuts" && text === "4"), "小刀优许多切一刀");
  ok(model4.edits.some(([name, text]) => name === "deepCutAbove" && text === "200000"), "小刀优先把中刀后移到 20 万（先让小刀多切）");
  ok(model4.edits.some(([name, text]) => name === "mergeMaxSpan" && text === "4") && model4.edits.some(([name, text]) => name === "mergeBreakEven" && text === "2") && model4.edits.some(([name, text]) => name === "mergeCooldownMs" && text === "300000"), "小刀优先带齐中刀窗口/回本/冷却，不残留别的预设值（" + names.join(",") + "）");
  // 大刀优先：20 万就让官方收
  const model5 = new SettingsFormModel({}, []);
  hooks.length = 0;
  const tree6 = T.renderPanel({ t: (key) => key, model: model5, actions: model5.actions() }, stateWithDefaults, "session", () => {}, () => {});
  inside(tree6, "spine.presetBigFirst")[0]?.props?.onClick?.();
  ok(model5.edits.some(([name, text]) => name === "officialAbove" && text === "200000"), "大刀优先在 20 万就交给官方");
  ok(model5.edits.some(([name, text]) => name === "burstCuts" && text === "1"), "大刀优先一轮只切一刀");
  ok(model5.edits.some(([name, text]) => name === "deepCutAbove" && text === "120000") && model5.edits.some(([name, text]) => name === "mergeMaxSpan" && text === "2"), "大刀优先：中刀只在 12 万–20 万兜底（窗口收到 2），过 20 万交给大刀");
  // 中刀优先：小刀克制，中刀 10 万起主动合并，大刀 40 万兜底
  const model6 = new SettingsFormModel({}, []);
  hooks.length = 0;
  const treeMidPreset = T.renderPanel({ t: (key) => key, model: model6, actions: model6.actions() }, stateWithDefaults, "session", () => {}, () => {});
  inside(treeMidPreset, "spine.presetMidFirst")[0]?.props?.onClick?.();
  ok(model6.edits.length === 16, "中刀优先填 16 项：" + model6.edits.length);
  ok(model6.edits.some(([name, text]) => name === "deepCutAbove" && text === "100000") && model6.edits.some(([name, text]) => name === "mergeMaxSpan" && text === "6") && model6.edits.some(([name, text]) => name === "mergeCooldownMs" && text === "180000"), "中刀优先：10 万起、最多合并 6 窗、冷却 3 分钟");
  ok(model6.edits.some(([name, text]) => name === "officialAbove" && text === "400000") && model6.edits.some(([name, text]) => name === "paybackSteps" && text === "12") && model6.edits.some(([name, text]) => name === "burstCuts" && text === "1"), "中刀优先：大刀推迟到 40 万、小刀回本门槛收到 12 步且一轮一刀");
  // 当前档要高亮：全 0（出厂值）对不上推荐/小刀/大刀，就落回自定义
  hooks.length = 0;
  const tree7 = T.renderPanel({ t: (key) => key, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() }, { ...stateWithDefaults, settings: { ...stateWithDefaults.settings, deepCutAbove: 0, paybackSteps: 0, spanBandRatio: 0, minNetGain: 3000, officialAbove: 0, burstCuts: 3 } }, "session", () => {}, () => {});
  ok(String(inside(tree7, "spine.presetCustom")[0]?.props?.className).includes("sp-btn-primary"), "对不上任何档时高亮自定义");
  // 保存过推荐值之后，打开面板高亮的就是推荐档
  hooks.length = 0;
  const treeRec2 = T.renderPanel({ t: (key) => key, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() }, { ...stateWithDefaults, settings: { ...stateWithDefaults.settings, officialAbove: 270000, officialCooldownMs: 1200000, paybackSteps: 8, spanBandRatio: 0.06, burstCuts: 2, minNetGain: 8000, minTokens: 48000, chunkMin: 8000, chunkMax: 32000, keepRounds: 3, keepRoundTokens: 48000, bigGate: 650000, deepCutAbove: 120000, mergeMaxSpan: 4, mergeBreakEven: 2, mergeCooldownMs: 300000 } }, "session", () => {}, () => {});
  ok(String(inside(treeRec2, "spine.presetRecommended")[0]?.props?.className).includes("sp-btn-primary"), "推荐值保存后高亮推荐档");
}

console.log("9c. 打开就回到最上面");
{
  // 假 DOM：根节点套在一个滚到一半的宿主容器里
  const host = { scrollTop: 900, parentElement: null, style: { overflowY: "auto" } };
  const root = { scrollTop: 400, parentElement: host, style: { overflowY: "auto" } };
  globalThis.getComputedStyle = (el) => ({ overflowY: (el && el.style && el.style.overflowY) || "visible" });
  const ref = tree && tree.props && typeof tree.props.ref === "function" ? tree.props.ref : null;
  ok(typeof ref === "function", "根节点挂了 ref");
  if (ref) {
    ref(root);
    ok(root.scrollTop === 0, "自己的滚动容器归零");
    ok(host.scrollTop === 0, "宿主那个滚动容器也归零（聊天停在底部时不继承）");
    const plain = { scrollTop: 5, parentElement: null, style: { overflowY: "visible" } };
    ref(plain);
    ok(plain.scrollTop === 5, "不可滚动的元素不动它");
    ref(null);
    ok(true, "ref(null) 不抛错");
  }
  delete globalThis.getComputedStyle;
}

console.log("9d. 文档文件可以打开（走宿主 remote，不写死本机路径）");
{
  const BS = String.fromCharCode(92);
  const long = ["C:", "Users", "someone", ".dsh", "profiles", "desktop", "node_modules", "dsh-live-compact-x", "README.md"].join(BS);
  const tail = "…" + BS + ["node_modules", "dsh-live-compact-x", "README.md"].join(BS);
  const collect = (node, pred, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (Array.isArray(node)) { for (const n of node) collect(n, pred, out); return out; }
    if (pred(node)) out.push(node);
    for (const c of node.children || []) collect(c, pred, out);
    return out;
  };
  const labelOf = (n) => (n.children || []).filter((c) => typeof c === "string").join("");

  ok(T.shortPath("C:/p/README.md") === "C:/p/README.md", "短路径原样显示，不硬拆");
  ok(T.shortPath(long) === tail, "长路径只露尾巴：" + T.shortPath(long));
  ok(long.includes("Users" + BS + "someone") && !T.shortPath(long).includes("someone"), "面板上不再暴露本机用户名");

  const copied = [];
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { clipboard: { writeText: (text) => { copied.push(text); } } },
  });

  const previews = [];
  const row = T.DocRow({ t: (key) => key, label: "README", value: long, which: "readme", exists: true, preview: null, onPreview: (which) => previews.push(which) });
  const rowButtons = collect(row, (n) => n.type === "button");
  const previewBtn = rowButtons.find((b) => labelOf(b) === "spine.preview");
  const copyBtn = rowButtons.find((b) => labelOf(b) === "spine.copyPath");
  ok(rowButtons.length === 2 && Boolean(previewBtn) && Boolean(copyBtn), "文件行给预览和复制路径两个按钮（" + rowButtons.length + "）");
  ok(previewBtn?.props?.disabled !== true, "文件在的时候预览可用");
  previewBtn?.props?.onClick?.();
  ok(previews.length === 1 && previews[0] === "readme", "点预览去读 README");
  copied.length = 0;
  copyBtn?.props?.onClick?.();
  ok(copied.length === 1 && copied[0] === long, "复制路径给的是完整路径");
  ok(!rowButtons.some((b) => labelOf(b) === "spine.open"), "不再放注定打不开的「打开」按钮");

  const previewRow = T.DocRow({
    t: (key) => key, label: "README", value: long, which: "readme", exists: true,
    preview: { which: "readme", text: "# Spine", truncated: true }, onPreview() {},
  });
  ok(collect(previewRow, (n) => n.props?.className === "sp-doc-body").length === 1, "预览把正文铺在行下面");
  ok(collect(previewRow, (n) => n.props?.className === "sp-doc-h1").length === 1, "一级标题按标题渲染（不是原文 pre）");
  // 预览容器必须横跨整行，否则会被塞进 76px 的标签列，文字挤成竖条
  ok(T.SPINE_CSS.includes(".sp-doc-body{grid-column:1/-1;"), "预览容器横跨整行（grid-column:1/-1）");
  ok(T.SPINE_CSS.includes("grid-template-columns:76px minmax(0,1fr) auto"), "路径列可压缩，长路径不吃掉按钮");
  const richRow = T.DocRow({
    t: (key) => key, label: "CHANGELOG", value: long, which: "changelog", exists: true,
    preview: { which: "changelog", text: "# 1.0.0\n\n- **第一条** 说明\n- 第二条\n\n正文段落", truncated: false }, onPreview() {},
  });
  ok(collect(richRow, (n) => n.props?.className === "sp-doc-ul").length === 1, "要点攒成一个列表");
  ok(collect(richRow, (n) => n.props?.className === "sp-doc-ul")[0].children.length === 2, "两条要点都在");
  ok(collect(richRow, (n) => n.props?.className === "sp-doc-p").length === 1, "普通段落单独成段");
  const boldText = labelOf(collect(richRow, (n) => n.props?.className === "sp-doc-ul")[0]);
  ok(!boldText.includes("**"), "** 标记在预览里被去掉：" + boldText.slice(0, 40));
  ok(collect(previewRow, (n) => labelOf(n) === "spine.previewTruncated").length === 1, "截断时说明只显示前 4 万字");

  const loadingRow = T.DocRow({ t: (key) => key, label: "README", value: long, which: "readme", exists: true, loading: true, onPreview() {} });
  const loadingBtn = collect(loadingRow, (n) => n.type === "button").find((b) => labelOf(b) === "spine.previewLoading");
  ok(Boolean(loadingBtn) && loadingBtn.props.disabled === true, "读取中按钮禁用并换文案");

  const revealCalls = [];
  T.setBridgeCtx({ get: () => ({ session: { openWorkspacePath: (request) => { revealCalls.push(request); return Promise.resolve({ ok: true }); } } }) });
  await T.openHostPath(long, "reveal");
  ok(revealCalls.length === 1 && revealCalls[0].action === "reveal", "reveal 走 action=reveal");
  T.setBridgeCtx(null);
  const bare = await T.openHostPath(long, "open");
  ok(bare.ok === false && bare.reason === "no-remote", "没有 remote 的宿主如实报打不开：" + bare.reason);

  const missRow = T.DocRow({ t: (key) => key, label: "CHANGELOG", value: long, which: "changelog", exists: false });
  const missPreview = collect(missRow, (n) => n.type === "button").find((b) => labelOf(b) === "spine.preview");
  ok(Boolean(missPreview) && missPreview.props.disabled === true, "文件不在时预览按钮禁用");
  ok(collect(missRow, (n) => labelOf(n) === "spine.missing").length === 1, "文件不在时如实标缺，不假装能看");

  const urlRow = T.DocRow({ t: (key) => key, label: "Repo", value: "https://example.test/r", href: "https://example.test/r" });
  const urlButtons = collect(urlRow, (n) => n.type === "button");
  ok(urlButtons.length === 1 && labelOf(urlButtons[0]) === "spine.copy", "地址行只给复制，链接本身可点");
  ok(collect(urlRow, (n) => n.props?.className === "sp-path sp-doclink").length === 1, "地址行是外链");
}
console.log("9e. 构成条按刀切段，官方英文不进面板");
{
  const slices = T.cutBars(cuts);
  ok(slices.length === 5, "token 大于 0 的每一刀都有自己一段（" + slices.length + "）");
  ok(slices.map((s) => s.kind).join(",") === "small,merge,big,official,plugin", "同一种刀聚在一起：" + slices.map((s) => s.kind).join(","));
  ok(slices.filter((s) => s.first).map((s) => s.kind).join(",") === "merge,big,official,plugin", "每种刀的第一段才留组间距");
  ok(T.cutBars([]).length === 0 && T.cutBars([{ tokens: 0 }]).length === 0, "没有量就不画");
  ok(T.cutBars([{ tokens: 5, kind: "merge" }, { tokens: 9, kind: "small" }]).map((s) => s.kind).join(",") === "small,merge", "顺序按小刀/中刀/大刀排，不按时间乱跳");

  let cutBar = null;
  walk(tree, (entry) => { const n = entry.node; if (n && n.props?.className === "sp-bar sp-bar-cut") cutBar = n; });
  ok(Boolean(cutBar), "本会话用按刀切段的构成条");
  ok(cutBar && cutBar.children.length === 5, "本会话构成条画了 5 段（" + (cutBar && cutBar.children.length) + "）");
  ok(cutBar && String(cutBar.children[0].props.style.flexGrow) === "4000", "段宽按这一刀的 token 撑开");
  ok(cutBar && cutBar.children[0].props.title.includes("4.0k"), "悬停给这一刀的数量：" + (cutBar && cutBar.children[0].props.title));
  ok(cutBar && String(cutBar.children[1].props.className).includes("sp-seg-first"), "换刀处留组间距，看得出切了几刀");
  ok(cutBar && !String(cutBar.children[0].props.className).includes("sp-seg-first"), "第一段不留多余间距");
  ok(T.SPINE_CSS.includes(".sp-bar-cut .sp-seg{flex-shrink:1;box-shadow:inset -1px 0 0"), "刀与刀之间有分割线");

  let kindBar = null;
  walk(allTree, (entry) => { const n = entry.node; if (n && n.props?.className === "sp-bar") kindBar = n; });
  ok(Boolean(kindBar) && kindBar.children.length === 3, "全部会话没有逐刀记录，仍按刀法分段（" + (kindBar && kindBar.children.length) + "）");

  const englishCut = { ...cuts[5], preview: "This is an automatically generated checkpoint condensing an earlier span." };
  const englishText = texts(T.CutRow({ cut: englishCut, t: (key) => key, dir: "", index: 1 }));
  ok(englishText.includes("spine.previewEnglish") && !englishText.includes("automatically generated"), "官方英文摘要换成一句中文说明");
  const chineseCut = { ...cuts[0], preview: "Kept lines 照原句抄出。" };
  const chineseText = texts(T.CutRow({ cut: chineseCut, t: (key) => key, dir: "", index: 2 }));
  ok(chineseText.includes("照原句抄出") && !chineseText.includes("spine.previewEnglish"), "中文预览照常显示");
  const blankText = texts(T.CutRow({ cut: { ...cuts[0], preview: "" }, t: (key) => key, dir: "", index: 3 }));
  ok(!blankText.includes("spine.previewEnglish"), "没有正文的小刀不硬塞英文说明");
}
console.log("9f. 旋钮参考范围：每个刀把都写清楚范围 / 常用");
{
  const groups = T.KNOB_GROUPS.flatMap((g) => g.keys);
  ok(groups.every((name) => T.KNOB_META[name]), "15 个旋钮都有参考范围（" + groups.length + "）");
  ok(T.fmtKnobValue("chunkMax", 32000) === "32.0k", "token 按 k 显示：" + T.fmtKnobValue("chunkMax", 32000));
  ok(T.fmtKnobValue("officialCooldownMs", 1200000) === "20min", "毫秒按分钟显示：" + T.fmtKnobValue("officialCooldownMs", 1200000));
  ok(T.fmtKnobValue("officialCooldownMs", 3600000) === "1h", "整小时不带小数");
  ok(T.fmtKnobValue("spanBandRatio", 0.06) === "6.0%" && T.fmtKnobValue("spanBandRatio", 0) === "0", "比例按百分比显示：" + T.fmtKnobValue("spanBandRatio", 0.06));
  const range = T.knobRange((key) => key, "chunkMax");
  ok(range.includes("spine.rangeLabel") && range.includes("128k") && range.includes("spine.usualLabel") && range.includes("16.0k"), "范围文案带上下限与常用区间：" + range);
  ok(T.knobRange((key) => key, "officialAbove").includes("200k") && !T.knobRange((key) => key, "officialAbove").includes("0–200k"), "大刀启用线不再从 0 起：" + T.knobRange((key) => key, "officialAbove"));
  ok(T.knobRange((key) => key, "pointerTokens").includes("spine.zeroPointer"), "pointerTokens 的 0 另有含义（这个旋钮没上面板）");
  ok(T.knobRange((key) => key, "nope") === "", "没有元数据的旋钮不硬编");
  let ranges = 0;
  walk(tree, (entry) => { const n = entry.node; if (n && n.props?.className === "sp-field-range") ranges += 1; });
  ok(ranges === 15, "面板上 15 个旋钮都印了参考范围（" + ranges + "）");
  const sliders = [];
  walk(tree, (entry) => { const n = entry.node; if (n && n.type === "input" && n.props?.type === "range") sliders.push(n); });
  ok(sliders.length === 15, "15 个旋钮都画成滑块（" + sliders.length + "）");
  const ratio = sliders.find((n) => n.props.max === "0.5");
  ok(ratio && ratio.props.step === "0.01", "比例旋钮按 0.01 步进");
  // 刀线阶梯：上下限跟着别的刀走，不再是一个固定数；拖不出会打架的组合。
  const sliderOf = (list, name) => list.find((n) => n.props && n.props["data-knob"] === name);
  const dragDraft = (overrides) => {
    const m = new SettingsFormModel({}, []);
    m.overrides = overrides;
    hooks.length = 0;
    const tr = T.renderPanel({ t: (key) => key, model: m, actions: m.actions() }, fakeState, "session", () => {}, () => {});
    const sl = [];
    walk(tr, (entry) => { const n = entry.node; if (n && n.type === "input" && n.props?.type === "range") sl.push(n); });
    return { m, tr, sl };
  };
  const bigSlider = sliderOf(sliders, "officialAbove");
  const midSlider = sliderOf(sliders, "deepCutAbove");
  ok(bigSlider && bigSlider.props.max === "650000", "大刀启用线最高 65 万");
  // 220k 大刀线、32k 一刀上限：中刀线最高 220k−32k=188k（原来是死差 1 万=210k）
  ok(midSlider && Number(midSlider.props.max) === 220000 - 32000, "中刀线最高 = 下一道线 − 一刀上限：188k（" + (midSlider && midSlider.props.max) + "）");
  ok(midSlider && Number(midSlider.props.min) === 100000, "中刀线最低仍 10 万（收尾线 32k + 一刀 32k = 64k 没超过它）");
  const gateSlider = sliderOf(sliders, "bigGate");
  ok(gateSlider && Number(gateSlider.props.min) === 220000, "绝对停切线下限跟着大刀线（22 万）：" + (gateSlider && gateSlider.props.min));
  const spanSlider = sliderOf(sliders, "mergeMaxSpan");
  ok(spanSlider && spanSlider.props.max === "3", "中刀窗口上限 = (大刀线−中刀线)/一刀上限 = 100k/32k = 3（4 被收窄）：" + (spanSlider && spanSlider.props.max));
  ok(texts(tree).includes("spine.lineAutoHint"), "被自动咬合的窗口如实提示（4 → 3）：" + texts(tree).slice(0, 80));
  const stopSlider = sliderOf(sliders, "keepRoundTokens");
  ok(stopSlider && Number(stopSlider.props.min) === 32000, "收尾线下限 = 一刀上限（当前 32k）");
  const chunkMinSlider = sliderOf(sliders, "chunkMin");
  ok(chunkMinSlider && Number(chunkMinSlider.props.max) === 20000, "一刀下限的上限仍是一刀上限（32k 不压它）");
  // 把小刀上限拖到 48k：收尾线会被抬到 48k、中刀线能到 172k、中刀窗口收到 2、窗口提示出现
  const d48 = dragDraft({ chunkMax: "48000" });
  const stop48 = sliderOf(d48.sl, "keepRoundTokens");
  ok(stop48 && stop48.props.value === "48000", "一刀上限调到 48k，收尾线自动从 32k 抬到 48k：预览值 " + (stop48 && stop48.props.value));
  const mid48 = sliderOf(d48.sl, "deepCutAbove");
  ok(mid48 && Number(mid48.props.max) === 220000 - 48000, "中刀线上限跟着收：220k−48k=172k（" + (mid48 && mid48.props.max) + "）");
  const span48 = sliderOf(d48.sl, "mergeMaxSpan");
  ok(span48 && Number(span48.props.max) === 2, "中刀窗口上限变 2（100k/48k）：" + (span48 && span48.props.max));
  ok(texts(d48.tr).includes("spine.lineAutoHint"), "草稿把收尾线 / 窗口挤到让位时，明说自动咬合（" + texts(d48.tr).slice(0, 70) + "）");
  // 把大刀线拖到它的最低 20 万：大刀线−中刀线只有 80k，中刀窗口收到 2，中刀线上限落到 168k
  const d200 = dragDraft({ officialAbove: "200000" });
  const big200 = sliderOf(d200.sl, "officialAbove");
  ok(big200 && big200.props.value === "200000", "大刀线拖到最低 20 万：不再被静默抬高（" + (big200 && big200.props.value) + "）");
  const span200 = sliderOf(d200.sl, "mergeMaxSpan");
  ok(span200 && Number(span200.props.max) === 2, "窗口只剩 2 刀宽（80k/32k）：" + (span200 && span200.props.max));
  const mid200 = sliderOf(d200.sl, "deepCutAbove");
  ok(mid200 && Number(mid200.props.max) === 200000 - 32000, "中刀线上限跟着大刀线落到 168k：" + (mid200 && mid200.props.max));
  // 把中刀线拖到 29 万：大刀线 22 万顶不住 → 自动抬到 322k；窗口只剩 32k → 1
  const d290 = dragDraft({ deepCutAbove: "290000" });
  const big290 = sliderOf(d290.sl, "officialAbove");
  ok(big290 && big290.props.value === "322000", "中刀线 29 万顶过大刀线 → 大刀线自动抬到 322k（中刀+一刀）：" + (big290 && big290.props.value));
  const span290 = sliderOf(d290.sl, "mergeMaxSpan");
  ok(span290 && Number(span290.props.max) === 1, "窗口只剩 1 刀宽：32k（" + (span290 && span290.props.max) + "）");
  ok(texts(d290.tr).includes("spine.lineAutoHint"), "大刀线被顶高时面板提示自动咬合");
  // 大刀没设线：中刀线的顶是绝对停切线 − 一刀上限（65 万−32k=618k），不是 65 万
  const openBigState = { ...fakeState, settings: { ...fakeState.settings, officialAbove: 0 } };
  const treeOpenBig = T.renderPanel({ t: (key) => key, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() }, openBigState, "session", () => {}, () => {});
  const openSliders = [];
  walk(treeOpenBig, (entry) => { const n = entry.node; if (n && n.type === "input" && n.props?.type === "range") openSliders.push(n); });
  const openMid = sliderOf(openSliders, "deepCutAbove");
  ok(openMid && openMid.props.max === "618000", "大刀没设线时中刀的最高 = 停切线 − 一刀上限 = 618k（" + (openMid && openMid.props.max) + "）");
  // 存反了不再只是警告：同一条刀线阶梯当场把它们咬合到不打架的位置
  const clashState = { ...fakeState, settings: { ...fakeState.settings, deepCutAbove: 300000, officialAbove: 220000 } };
  const treeClash = T.renderPanel({ t: (key) => key, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() }, clashState, "session", () => {}, () => {});
  const clash = [];
  walk(treeClash, (entry) => { const n = entry.node; if (n && n.props && n.props["data-knife-clash"] === "1") clash.push(n); });
  ok(clash.length === 0, "存反的刀线被自动咬合后不再冲突（不出旧警告）");
  const clashSliders = [];
  walk(treeClash, (entry) => { const n = entry.node; if (n && n.type === "input" && n.props?.type === "range") clashSliders.push(n); });
  const clashOfficial = sliderOf(clashSliders, "officialAbove");
  ok(clashOfficial && clashOfficial.props.value === "332000", "中刀 30 万压过大刀 22 万 → 大刀线自动抬到 332k（中刀+一刀）：" + (clashOfficial && clashOfficial.props.value));
  const clashSpan = sliderOf(clashSliders, "mergeMaxSpan");
  ok(clashSpan && clashSpan.props.max === "1", "中刀窗口自动收到 1 刀宽（32k）：" + (clashSpan && clashSpan.props.max));
  ok(texts(treeClash).includes("spine.lineAutoHint"), "存反时面板提示已自动咬合");
  ok(sliders.filter((n) => n.props.max === "1000000").length === 1, "只有绝对停切线还允许到 100 万");
  const cool = sliders.filter((n) => n.props.min === "60000");
  ok(cool.length === 2, "两处冷却时间最低 1 分钟，拖不到 0（" + cool.length + "）");
}

console.log("9g. 滑块跟手、开关看草稿");
{
  const slidersOf = (tree) => {
    const out = [];
    walk(tree, (entry) => { const n = entry.node; if (n && n.type === "input" && n.props?.type === "range") out.push(n); });
    return out;
  };
  const model = new SettingsFormModel({}, []);
  const tree2 = T.renderPanel({ t: (key) => key, model, actions: model.actions() }, fakeState, "session", () => {}, () => {});
  const maxSlider = slidersOf(tree2).find((n) => n.props.max === "128000");
  ok(Boolean(maxSlider), "一刀上限是滑块");
  maxSlider.props.onChange({ target: { value: "48000" } });
  ok(model.edits.some(([name, text]) => name === "chunkMax" && text === "48000"), "拖动滑块把值写进草稿（48000）");
  maxSlider.props.onChange({ target: { value: "not-a-number" } });
  ok(model.edits.filter(([name]) => name === "chunkMax").length === 1, "非数字的拖动值不写进配置");

  // 开着中刀、但草稿里已经改成 0：普通启用勾必须显示为关（否则永远关不掉）
  const draftOff = new SettingsFormModel({}, []);
  draftOff.overrides = { deepCutAbove: "0" };
  const onState = { ...fakeState, settings: { ...fakeState.settings, deepCutAbove: 120000 } };
  const treeOff = T.renderPanel({ t: (key) => key, model: draftOff, actions: draftOff.actions() }, onState, "session", () => {}, () => {});
  const switches = [];
  walk(treeOff, (entry) => { const n = entry.node; if (n && n.type === "input" && n.props?.type === "checkbox" && n.props?.["data-knob"] === "deepCutAbove") switches.push(n); });
  ok(switches[0] && switches[0].props.checked === false, "草稿关掉中刀后，普通启用勾立刻显示为关");
  switches[0].props.onChange({ target: { checked: true } });
  ok(draftOff.edits.some(([name, text]) => name === "deepCutAbove" && text === "120000"), "从关到开直接写入草稿，不再弹确认");

  // shell() 还没服务（返回 {}）时，控件不能整片变灰
  const blind = { bind: () => {}, shell: () => ({}), field: () => ({ value: "", overridden: false }), actions: () => ({ edit() {}, resetField() {}, save() {}, discard() {} }), dispose() {} };
  const treeBlind = T.renderPanel({ t: (key) => key, model: blind, actions: blind.actions() }, fakeState, "session", () => {}, () => {});
  const blindSliders = slidersOf(treeBlind);
  ok(blindSliders.length === 15 && blindSliders.every((n) => n.props.disabled !== true), "配置模型还没服务时滑块也能拖");
  const blindBoxes = [];
  walk(treeBlind, (entry) => { const n = entry.node; if (n && n.type === "input" && n.props?.type === "checkbox" && n.props?.["data-knob"] === "deepCutAbove") blindBoxes.push(n); });
  ok(blindBoxes[0] && blindBoxes[0].props.disabled !== true, "中刀启用勾也不变灰");
}

console.log("9g. 调试信息不再糊原始 JSON");
{
  let dbgCard = null;
  walk(tree, (entry) => {
    const n = entry.node;
    if (!isSecondaryCard(n)) return;
    const head = (n.children || [])[0];
    const label = [];
    if (head) walk(head, (x) => { if (x.kind === "text") label.push(x.value); });
    if (label[0] === "spine.debug") dbgCard = n;
  });
  ok(Boolean(dbgCard), "找得到调试信息卡");
  const dbgText = texts(dbgCard);
  ok(!dbgText.includes('"kinds"') && !dbgText.includes('"savedBy"') && !dbgText.includes('"chunkMax"'), "不再把原始 JSON 糊在面板上");
  const collect = (node, pred, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (Array.isArray(node)) { for (const item of node) collect(item, pred, out); return out; }
    if (pred(node)) out.push(node);
    for (const child of node.children || []) collect(child, pred, out);
    return out;
  };
  const dbgRows = collect(dbgCard, (n) => n.props?.className === "sp-dbg-row");
  ok(dbgRows.length === Object.keys(fakeState.settings).length, "生效设置按旋钮逐行列出（" + dbgRows.length + "）");
  ok(dbgText.includes("一刀上限") && dbgText.includes("32.0k"), "旋钮名用中文标签、值带单位");
  ok(dbgText.includes("6.0%"), "比例按百分比显示");
  ok(!dbgText.includes("Users" + String.fromCharCode(92) + "HP"), "调试信息不把本机用户名摊出来（路径只露尾巴）：" + dbgText.slice(0, 60));
  ok(dbgText.includes("spine.knifeSmall 2") && dbgText.includes("spine.knifePlugin 1"), "计数按刀法摊开：" + dbgText.slice(0, 80));
  const copies = collect(dbgCard, (n) => n.type === "button").filter((n) => {
    const label = [];
    walk(n, (x) => { if (x.kind === "text") label.push(x.value); });
    const text = label.join("");
    return text === "spine.copyCounts" || text === "spine.copySettings";
  });
  ok(copies.length === 2 && copies[0] !== copies[1], "计数与设置各给一个（名字分得清）复制按钮（" + copies.length + "）");
  const copied = [];
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { clipboard: { writeText: (text) => { copied.push(text); } } },
  });
  copies[1]?.props?.onClick?.();
  ok(copied.length === 1 && copied[0].includes('"chunkMax":32000'), "复制出来的是完整 JSON：" + String(copied[0]).slice(0, 40));
}

console.log("9g. 时间线只铺最近 10 刀，其余展开看");
{
  const many = Array.from({ length: 30 }, (_, i) => ({ ...cuts[0], id: "m" + i, kind: "small", tokens: 1000 + i, time: 1000 + i }));
  const stateMany = { ...fakeState, cuts: many, kinds: { small: 30, merge: 0, plugin: 0, big: 0, official: 0 } };
  const rowCount = (tree) => {
    let n = 0;
    walk(tree, (entry) => { if (entry.node && entry.node.props && entry.node.props.className === "sp-row") n += 1; });
    return n;
  };
  const labelOf = (node) => { const out = []; walk(node, (x) => { if (x.kind === "text") out.push(x.value); }); return out.join(""); };
  const buttonByText = (tree, prefix) => {
    let hit = null;
    walk(tree, (entry) => {
      const n = entry.node;
      if (!n || n.type !== "button") return;
      if (labelOf(n).startsWith(prefix)) hit = n;
    });
    return hit;
  };
  const treeMany = T.renderPanel({ t: (key) => key, model, actions }, stateMany, "session", () => {}, () => {});
  ok(rowCount(treeMany) === 10, "默认只画最近 10 刀（" + rowCount(treeMany) + "）");
  ok(texts(treeMany).includes("spine.expandRest") && texts(treeMany).includes("20"), "还有 20 刀时给展开入口：" + texts(treeMany).slice(0, 0));
  ok(String(T.SPINE_CSS).includes(".sp-row") && String(T.SPINE_CSS).includes("padding:1px 6px"), "时间线行排得更紧（padding 1px）");
  let toggled = 0;
  const treeAll = T.renderPanel({ t: (key) => key, model, actions }, stateMany, "session", () => {}, () => {}, undefined, { timelineAll: true, toggleTimeline: () => { toggled += 1; } });
  ok(rowCount(treeAll) === 30, "展开后画满 30 刀（" + rowCount(treeAll) + "）");
  ok(texts(treeAll).includes("spine.onlyRecent"), "展开后能收回最近 10 刀");
  buttonByText(treeAll, "spine.onlyRecent")?.props?.onClick?.();
  ok(toggled === 1, "收回按钮真的切回去了");
  ok(String(T.SPINE_CSS).includes(".sp-scroll-tall{max-height:420px"), "展开的列表限高可滚，不把面板撑长");
  const treeFew = T.renderPanel({ t: (key) => key, model, actions }, fakeState, "session", () => {}, () => {}, undefined, {});
  ok(!texts(treeFew).includes("spine.expandRest"), "不足 10 刀时不显示展开按钮");
}

console.log("9g1. 顶栏直接显示版本号（不用展开文档卡）");
{
  const versionNode = (tree) => {
    let hit = null;
    walk(tree, ({ kind, node }) => { if (kind === "node" && node.props?.className === "sp-version") hit = node; });
    return hit;
  };
  const labelOf = (node) => { const out = []; walk(node, (x) => { if (x.kind === "text") out.push(x.value); }); return out.join(""); };

  // 顶栏是面板最外层那行；版本必须挂在它里面，而不是藏进文档卡。
  const topbarOf = (tree) => {
    let hit = null;
    walk(tree, ({ kind, node }) => { if (kind === "node" && node.props?.className === "sp-topbar") hit = node; });
    return hit;
  };
  const badge = versionNode(tree);
  ok(Boolean(badge), "顶栏上有版本徽标");
  ok(labelOf(badge) === "v1.3.14-x.0", "显示成 v+版本号：" + labelOf(badge));
  ok(badge.props["data-version"] === "1.3.14-x.0", "data-version 带原始版本号");
  ok(String(badge.props.title).includes("spine.version") && String(badge.props.title).includes("1.3.14-x.0"), "悬停给「版本 + 号」");
  // 它确实在顶栏里：顶栏节点里能 walk 到它
  const inTopbar = (() => {
    let found = false;
    walk(topbarOf(tree), ({ kind, node }) => { if (kind === "node" && node.props?.className === "sp-version") found = true; });
    return found;
  })();
  ok(inTopbar, "版本徽标在顶栏内部");
  // 顶栏是一行普通 div，不是 details：不需要点开就能看见版本号。
  ok(topbarOf(tree)?.type === "div", "顶栏是常驻的一行，不是可收起的 details");
  // 文档卡默认收起：版本号不能只躺在里面（那正是这次要修的体验）。
  let docsCard = null;
  walk(tree, ({ kind, node }) => {
    if (kind !== "node" || node.type !== "details") return;
    const label = [];
    walk(node, (x) => { if (x.kind === "text") label.push(x.value); });
    if (label[0] === "spine.docs") docsCard = node;
  });
  ok(Boolean(docsCard) && docsCard.props.open === false, "文档卡仍默认收起，版本号不靠它");

  // 全部会话视图同样有
  const allBadge = versionNode(allTree);
  ok(Boolean(allBadge) && labelOf(allBadge) === "v1.3.14-x.0", "全部会话视图也显示版本");

  // 版本串自带 v 时不重复写
  const vTree = T.renderPanel({ t: (k) => k, model, actions }, { ...fakeState, docs: { ...fakeState.docs, version: "v2.0.1" } }, "session", () => {}, () => {});
  ok(labelOf(versionNode(vTree)) === "v2.0.1", "版本串本身带 v 时不叠成 vv：" + labelOf(versionNode(vTree)));

  // 没有版本时优雅降级：不画空徽标，也不留一个孤零零的 v
  for (const [label, docs] of [
    ["docs 为空对象", {}],
    ["version 是空串", { ...fakeState.docs, version: "" }],
    ["version 只有空白", { ...fakeState.docs, version: "   " }],
    ["version 是 undefined", { ...fakeState.docs, version: undefined }],
    ["整个 docs 缺失", undefined],
  ]) {
    const t2 = T.renderPanel({ t: (k) => k, model, actions }, { ...fakeState, docs }, "session", () => {}, () => {});
    ok(versionNode(t2) === null, label + "：不渲染版本徽标（" + label + "）");
    ok(!texts(t2).includes("顶栏 v"), label + "：没有空的 v 文案");
  }
  // state 完全没有（渲染兜底）时也不能因为版本崩掉
  const bare = T.SpinePanel({ t: (k) => k, useProjection: () => undefined });
  ok(versionNode(bare) === null, "没有投影时不画版本徽标，也不因为版本崩掉");
  ok(texts(bare).includes("spine.unavailable"), "没有投影时仍是原来的提示（版本不影响兜底）");

  // 样式：和顶栏其它小控件同一套边框/底色
  ok(T.SPINE_CSS.includes(".sp-version{"), "版本徽标有样式");
  ok(String(T.SPINE_CSS).includes(".sp-version{flex:none;font-size:11px"), "版本徽标字号与顶栏一致（11px）");
  ok(String(T.SPINE_CSS).includes("border-radius:999px"), "版本徽标是胶囊形，与 scope 按钮区分开");
}

console.log("9g2. 大刀归纳器：官方模型 / 本地脚本两选一");
{
  const choiceButtons = (tree) => {
    const out = [];
    walk(tree, ({ kind, node }) => {
      if (kind !== "node" || !node.props) return;
      if (node.props["data-choice"] === "officialScript") out.push(node);
    });
    return out;
  };
  const labelOf = (node) => { const out = []; walk(node, (x) => { if (x.kind === "text") out.push(x.value); }); return out.join(""); };

  const modelS = new SettingsFormModel({}, []);
  const treeS = T.renderPanel({ t: (k) => k, model: modelS, actions: modelS.actions() }, fakeState, "session", () => {}, () => {});
  const btns = choiceButtons(treeS);
  ok(btns.length === 2, "大刀组给两个按钮（官方模型 / 本地脚本）：" + btns.length);
  ok(labelOf(btns[0]) === "spine.scriptModel" && labelOf(btns[1]) === "spine.scriptLocal", "按钮文案是官方模型 / 本地脚本");
  ok(btns.every((b) => b.type === "button"), "是按钮，不是滑块");
  ok(!btns.some((b) => b.props.type === "range"), "不是滑块：官方模型/脚本不是连续量");

  // 默认（officialScript 缺省 / 0）高亮官方模型
  ok(String(btns[0].props.className).includes("sp-choice-on"), "默认高亮官方模型：" + btns[0].props.className);
  ok(!String(btns[1].props.className).includes("sp-choice-on"), "默认不把本地脚本点亮");
  ok(String(btns[0].props.title).includes("LLM 成本") || btns[0].props.title.includes("spine.scriptModelHint"), "官方模型按钮带 LLM 成本说明");
  ok(String(btns[1].props.title).includes("spine.scriptLocalHint"), "本地脚本按钮带零模型调用说明");
  ok(texts(treeS).includes("spine.scriptModelHint"), "选中项下面铺开说明");
  ok(texts(treeS).includes("spine.scriptActive"), "写明当前生效的是哪个");

  // 点「本地脚本」：只写草稿（不是立刻保存），并且高亮跟着走
  btns[1].props.onClick();
  ok(modelS.edits.some(([name, text]) => name === "officialScript" && text === "1"), "点本地脚本写 officialScript=1 进草稿");
  ok(modelS.saved === 0, "点按钮不自动保存（仍要按保存）");
  const afterEdit = choiceButtons(T.renderPanel({ t: (k) => k, model: modelS, actions: modelS.actions() }, fakeState, "session", () => {}, () => {}));
  const draftModel = new SettingsFormModel({}, []);
  draftModel.overrides = { officialScript: "1" };
  const treeDraft = T.renderPanel({ t: (k) => k, model: draftModel, actions: draftModel.actions() }, fakeState, "session", () => {}, () => {});
  const draftBtns = choiceButtons(treeDraft);
  ok(String(draftBtns[1].props.className).includes("sp-choice-on"), "草稿里选了脚本就高亮脚本");
  ok(!String(draftBtns[0].props.className).includes("sp-choice-on"), "草稿里官方模型不再高亮");
  ok(texts(treeDraft).includes("spine.scriptDraft"), "草稿态明确写「改了要保存才生效」");
  ok(afterEdit.length === 2, "重画后按钮还在两个");

  // settings 里已经是 1：高亮脚本
  const scriptState = { ...fakeState, settings: { ...fakeState.settings, officialScript: 1 } };
  const treeScript = T.renderPanel({ t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() }, scriptState, "session", () => {}, () => {});
  const scriptBtns = choiceButtons(treeScript);
  ok(String(scriptBtns[1].props.className).includes("sp-choice-on"), "officialScript=1 时高亮本地脚本");
  ok(texts(treeScript).includes("spine.scriptLocalHint"), "脚本态下的说明是零模型调用");

  // 两行提示要真能读：原来都用 sp-field-hint（10.5px + dimmed），深色底上几乎融进背景。
  {
    const nodesOfClass = (root, cls) => {
      const out = [];
      walk(root, ({ kind, node }) => {
        if (kind !== "node" || !node.props) return;
        const list = String(node.props.className || "").split(/\s+/).filter(Boolean);
        if (list.includes(cls)) out.push(node);
      });
      return out;
    };
    const hints = nodesOfClass(treeScript, "sp-choice-hint");
    const nows = nodesOfClass(treeScript, "sp-choice-now");
    // 现在有两组两选一：大刀归纳器 + 本地脚本版本，各有一行说明和一行「当前」。
    ok(hints.length === 2, "每组两选一都有一行 sp-choice-hint（" + hints.length + "）");
    ok(nows.length === 2, "每组两选一都有一行 sp-choice-now（" + nows.length + "）");
    // 只看这颗「大刀归纳器」的容器：面板别处（旋钮说明、组提示）仍该用 sp-field-hint。
    const choiceBox = nodesOfClass(treeScript, "sp-choice")[0];
    ok(Boolean(choiceBox), "找得到大刀归纳器容器");
    ok(!nodesOfClass(choiceBox, "sp-field-hint").length, "容器内不再用 10.5px 的 sp-field-hint（" + nodesOfClass(choiceBox, "sp-field-hint").length + "）");
    ok(!nodesOfClass(choiceBox, "sp-dim").length, "容器内不再用 sp-dim（" + nodesOfClass(choiceBox, "sp-dim").length + "）");
    for (const node of [...hints, ...nows]) {
      const cls = String(node.props.className || "").split(/\s+/);
      ok(!cls.includes("sp-field-hint") && !cls.includes("sp-dim"), "提示节点不带 sp-field-hint / sp-dim：" + node.props.className);
    }
    ok(hints[0].type === "div" || typeof hints[0].type === "function", "说明是块级节点（自带背景）");
    // 「当前」行把选中的选项名包进 b：强调靠元素，不靠整行变色。
    const bolds = [];
    walk(nows[0], (entry) => { if (entry.kind === "node" && entry.node.type === "b") bolds.push(entry.node); });
    ok(bolds.length === 1, "「当前」行有一个 b 包住选中项（" + bolds.length + "）");
    ok(bolds[0] && labelOf(bolds[0]) === "spine.scriptLocal", "b 里是当前选中的选项名：" + labelOf(bolds[0]));
    ok(texts(nows[0]).includes("spine.scriptActive"), "「当前」行仍然带前缀文案");

    // 默认档（officialScript=0）也要走同一套样式
    const defaultHints = nodesOfClass(treeS, "sp-choice-hint");
    const defaultNow = nodesOfClass(treeS, "sp-choice-now");
    ok(defaultHints.length === 2 && defaultNow.length === 2, "默认档下两组都是 choice 专用的两行");
    const defaultBold = [];
    walk(defaultNow[0], (entry) => { if (entry.kind === "node" && entry.node.type === "b") defaultBold.push(entry.node); });
    ok(defaultBold.length === 1 && labelOf(defaultBold[0]) === "spine.scriptModel", "默认档的 b 是官方模型：" + labelOf(defaultBold[0]));

    // CSS 侧：字号必须抬到 11.5px，颜色不能是 dimmed
    const css = String(T.SPINE_CSS);
    const rule = (selector) => {
      const at = css.indexOf(selector + "{");
      return at < 0 ? "" : css.slice(at, css.indexOf("}", at) + 1);
    };
    const hintRule = rule(".sp-choice-hint");
    const nowRule = rule(".sp-choice-now");
    const boldRule = rule(".sp-choice-now b");
    ok(hintRule.includes("font-size:11.5px"), "sp-choice-hint 字号 11.5px：" + hintRule.slice(0, 60));
    ok(hintRule.includes("line-height:1.6"), "sp-choice-hint 行高 1.6");
    ok(hintRule.includes("var(--dsw-alias-label-secondary)") && !hintRule.includes("dimmed"), "sp-choice-hint 用 secondary，不是 dimmed");
    ok(hintRule.includes("padding:6px 8px") && hintRule.includes("background:var(--dsw-alias-bg-layer-2)"), "sp-choice-hint 有自己的底色块");
    ok(hintRule.includes("border-radius:6px") && hintRule.includes("margin-top:4px"), "sp-choice-hint 圆角与上间距");
    ok(nowRule.includes("font-size:11.5px") && nowRule.includes("margin-top:4px"), "sp-choice-now 字号与上间距");
    ok(nowRule.includes("var(--dsw-alias-label-secondary)") && !nowRule.includes("dimmed"), "sp-choice-now 用 secondary，不是 dimmed");
    ok(boldRule.includes("var(--dsw-alias-label-primary)") && boldRule.includes("font-weight:600"), "当前值用 label-primary + 600 强调：" + boldRule.slice(0, 60));

    // 本地脚本版本：默认高亮「新版（探索）」，切到稳定版时高亮换边
    const engineBtns = nodesOfClass(treeScript, "sp-choice-btn").filter((node) => node.props["data-choice"] === "scriptEngine");
    ok(engineBtns.length === 2, "本地脚本版本是两选一（" + engineBtns.length + "）");
    ok(engineBtns[1].props["data-value"] === "1" && String(engineBtns[1].props.className).includes("sp-choice-on"), "默认选中的是新版（value=1）");
    ok(engineBtns[0].props["data-value"] === "0" && !String(engineBtns[0].props.className).includes("sp-choice-on"), "稳定版没被选中");
    const stableState = { ...fakeState, settings: { ...fakeState.settings, scriptEngine: 0 } };
    const treeStable = T.renderPanel({ t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() }, stableState, "session", () => {}, () => {});
    const stableBtns = nodesOfClass(treeStable, "sp-choice-btn").filter((node) => node.props["data-choice"] === "scriptEngine");
    ok(String(stableBtns[0].props.className).includes("sp-choice-on"), "scriptEngine=0 时高亮稳定版");
    ok(texts(treeStable).includes("spine.engineStableHint"), "稳定版有自己的说明");
  }

  // 不进 11 项预设：点推荐档不能改到 officialScript
  const modelP = new SettingsFormModel({}, []);
  hooks.length = 0;
  const treeP = T.renderPanel({ t: (k) => k, model: modelP, actions: modelP.actions() }, fakeState, "session", () => {}, () => {});
  const presetBtn = (() => { let hit = null; walk(treeP, ({ kind, node }) => { if (kind === "node" && node.type === "button" && labelOf(node) === "spine.presetRecommended") hit = node; }); return hit; })();
  presetBtn?.props?.onClick?.();
  ok(modelP.edits.length === 16, "推荐档 16 项（" + modelP.edits.length + "）");
  ok(!modelP.edits.some(([name]) => name === "officialScript"), "预设不碰大刀归纳器（花钱的事让人自己选）");
  ok(!T.PRESETS.some((preset) => Object.prototype.hasOwnProperty.call(preset.values || {}, "officialScript")), "四个预设的 values 里都没有 officialScript");
}

console.log("9h. 滑块上下限：不许从 0 开始，关掉用勾");
{
  const meta = T.KNOB_META;
  ok(meta.officialAbove.min === 200000 && meta.deepCutAbove.min === 100000, "大刀/中刀启用线从 20 万 / 10 万起");
  ok(meta.paybackSteps.min === 1 && meta.spanBandRatio.min === 0.01 && meta.minNetGain.min === 500, "小刀的回本/比例/门槛各有下限");
  ok(meta.chunkMax.min === 8000 && meta.chunkMin.min === 8000, "一刀下限抬到 8000，别让人切出太小的刀");
  ok(meta.officialCooldownMs.min === 60000 && meta.mergeCooldownMs.min === 60000, "冷却最低 1 分钟");
  const rangeMins = [];
  walk(tree, (entry) => {
    const n = entry.node;
    if (n && n.type === "input" && n.props && n.props.type === "range") rangeMins.push(String(n.props.min));
  });
  ok(rangeMins.length === 15 && rangeMins.every((value) => value !== "0"), "15 个滑块没有一个是 0 起（" + rangeMins.join(",") + "）");
  let minis = 0;
  walk(tree, (entry) => {
    const n = entry.node;
    if (n && n.props && String(n.props.className || "").startsWith("sp-mini")) minis += 1;
  });
  ok(minis === 5, "回本/比例/净收益/中刀/大刀各配一个启用勾（" + minis + "）");
  const findKnob = (node, name, type) => {
    let hit = null;
    walk(node, (entry) => {
      const n = entry.node;
      if (n && n.type === "input" && n.props && n.props["data-knob"] === name && n.props.type === type) hit = n;
    });
    return hit;
  };
  const model5 = new SettingsFormModel({}, []);
  const treeH = T.renderPanel({ t: (key) => key, model: model5, actions: model5.actions() }, fakeState, "session", () => {}, () => {});
  const officialBox = findKnob(treeH, "officialAbove", "checkbox");
  ok(Boolean(officialBox), "大刀启用线有启用勾");
  officialBox.props.onChange({ target: { checked: false } });
  ok(model5.edits.some(([name, value]) => name === "officialAbove" && value === "0"), "取消勾选写 0 = 关");
  officialBox.props.onChange({ target: { checked: true } });
  ok(model5.edits.some(([name, value]) => name === "officialAbove" && value === "270000"), "勾上回到推荐值 27 万，不是 0");
  const midBox = findKnob(treeH, "deepCutAbove", "checkbox");
  ok(Boolean(midBox) && midBox.props.checked === true, "中刀启用线有普通启用勾，开着时是勾上的");
  midBox.props.onChange({ target: { checked: false } });
  ok(model5.edits.some(([name, value]) => name === "deepCutAbove" && value === "0"), "中刀取消勾选写 0 = 关");
  midBox.props.onChange({ target: { checked: true } });
  ok(model5.edits.some(([name, value]) => name === "deepCutAbove" && value === "120000"), "中刀勾上回到 12 万");
  const offState = { ...fakeState, settings: { ...fakeState.settings, paybackSteps: 0 } };
  const treeOff = T.renderPanel({ t: (key) => key, model, actions }, offState, "session", () => {}, () => {});
  ok(texts(treeOff).includes("spine.offState"), "关着的旋钮显示「关」而不是 0");
  const pbRange = findKnob(treeOff, "paybackSteps", "range");
  ok(pbRange && pbRange.props.disabled === true, "关着的旋钮滑块置灰");
  const pbBox = findKnob(treeOff, "paybackSteps", "checkbox");
  ok(pbBox && pbBox.props.checked === false, "关着的旋钮勾是空的");
}

console.log("9i. 时间线时间列：表格用短格式，完整时间进 title");
{
  // fmtRowTime：表格专用 MM-DD HH:mm:ss（14 字符），0 仍然是破折号
  ok(T.fmtRowTime(0) === "—" && T.fmtRowTime(undefined) === "—", "表格时间没有值时也是破折号");
  const sample = new Date(2026, 10, 25, 0, 15, 33).getTime();
  ok(T.fmtRowTime(sample) === "11-25 00:15:33", "表格时间格式 MM-DD HH:mm:ss：" + T.fmtRowTime(sample));
  ok(T.fmtRowTime(sample).length === 14, "表格时间 14 字符，装得进时间列（" + T.fmtRowTime(sample).length + "）");
  ok(!T.fmtRowTime(sample).includes("2026"), "表格里不再带年份（放不下）");
  ok(T.fmtClock(sample) === "2026-11-25 00:15:33", "fmtClock 仍然是完整日期：" + T.fmtClock(sample));
  ok(T.fmtClock(sample).length === 19, "完整日期仍为 19 字符");
// KPI 那一格只有 ~100px：完整的 19 字符会被省略号吃掉，所以给短格式，完整时间进 title。
ok(T.fmtStamp(0) === "—" && T.fmtStamp(undefined) === "—", "KPI 时间没有值也是破折号");
ok(T.fmtStamp(sample) === "11-25 00:15", "KPI 时间格式 MM-DD HH:mm：" + T.fmtStamp(sample));
ok(T.fmtStamp(sample).length === 11, "KPI 时间 11 字符，装得进 KPI 格子（" + T.fmtStamp(sample).length + "）");
{
  const shortState = { ...fakeState, cuts: [{ id: "s1", kind: "manual", tokens: 5000, start: 1, end: 9, time: sample, rawNames: [], model: "m" }] };
  const shortTree = T.renderPanel({ t: (k) => k, model, actions }, shortState, "session", () => {}, () => {});
  let lastKpi = null;
  walk(shortTree, ({ kind, node }) => {
    if (kind !== "node" || !node.props) return;
    const cls = String(node.props.className || "").split(/\s+/);
    if (cls.includes("sp-kpi-value") && (node.children || []).join("") === T.fmtStamp(sample)) lastKpi = node;
  });
  ok(Boolean(lastKpi), "「最近一刀」KPI 显示短时间而不是被截断");
  ok(lastKpi && lastKpi.props.title === T.fmtClock(sample), "短时间上挂了完整时间的 title：" + (lastKpi && lastKpi.props.title));
}

  // 时间线单元格：文本是短格式，title 是完整日期
  const timedCuts = [
    { id: "t1", kind: "small", tokens: 4000, start: 10, end: 20, time: sample, rawNames: [], model: "m" },
    { id: "t2", kind: "big", tokens: 60000, start: 100, end: 900, time: sample + 3600000, rawNames: [], model: "m" },
  ];
  const timeState = { ...fakeState, cuts: timedCuts };
  const timeTree = T.renderPanel({ t: (k) => k, model, actions }, timeState, "session", () => {}, () => {});
  const timeCells = [];
  walk(timeTree, ({ kind, node }) => {
    if (kind !== "node" || !node.props) return;
    const cls = String(node.props.className || "").split(" ");
    if (cls.includes("sp-cell-time") && node.type === "span") timeCells.push(node);
  });
  // 表头 + 两行
  const rowCells = timeCells.filter((node) => node.props.title);
  ok(rowCells.length === 2, "每一刀的时间单元格都挂了 title（" + rowCells.length + "）");
  ok(rowCells.every((node) => /^\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(node.children.join(""))),
    "单元格文本是 MM-DD HH:mm:ss：" + rowCells.map((n) => n.children.join("")).join(" | "));
  ok(rowCells.every((node) => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(node.props.title)),
    "title 是完整 YYYY-MM-DD HH:mm:ss：" + rowCells.map((n) => n.props.title).join(" | "));
  // 时间线是「新的在前」，所以行序与 cuts 相反；两边的时间集合必须一致。
  const titles = rowCells.map((node) => node.props.title).sort();
  const wanted = timedCuts.map((cut) => T.fmtClock(cut.time)).sort();
  ok(titles.join("|") === wanted.join("|"), "title 与每一刀的真实时间一一对得上：" + titles.join(" | "));
  ok(rowCells.every((node) => String(node.props.className).includes("sp-cell-time")), "单元格都带 sp-cell-time");
  ok(timeCells.some((node) => !node.props.title && node.children.join("") === "spine.colTime"), "表头时间列用同一个类（宽度对齐）");

  // 面板别处仍然是完整日期，不许被这次改动带跑：全部会话的副标题与 KPI 提示都用 fmtClock。
  const allScopeTree = T.renderPanel({ t: (k) => k, model, actions }, fakeState, "all", () => {}, () => {});
  const allScopeText = texts(allScopeTree);
  ok(allScopeText.includes(T.fmtClock(fakeState.global.generatedAt)), "副标题/生成时间仍是完整日期：" + T.fmtClock(fakeState.global.generatedAt));
  ok(allScopeText.includes("spine.generated"), "KPI 的时间提示还在");
  // 副标题那一格逐字校验：短格式「11-25 …」恰好是完整串的子串，不能用 includes 反查，
  // 所以直接看 sp-topbar-sub 的节点文本，确认它挂的是 fmtClock 而不是 fmtRowTime。
  let subText = "";
  walk(allScopeTree, ({ kind, node }) => {
    if (kind !== "node" || !node.props) return;
    if (String(node.props.className || "").includes("sp-topbar-sub")) subText = (node.children || []).join("");
  });
  ok(subText.endsWith(T.fmtClock(fakeState.global.generatedAt)), "副标题挂的是完整 fmtClock：" + subText);
  // 短格式是完整串的后缀，不能用 endsWith 反查；直接看有没有 4 位年份。
  ok(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(subText), "副标题带完整年份，不是表格短格式：" + subText);
  ok(T.fmtRowTime(fakeState.global.generatedAt) === subText.slice(-14), "短格式确实只是完整串的后缀（14 字符）");

  // CSS：时间列 92px + nowrap
  const css = String(T.SPINE_CSS);
  const rowRule = (css.match(/\.sp-row\{[^}]*\}/) || [""])[0];
  const headRule = (css.match(/\.sp-head\{[^}]*\}/) || [""])[0];
  ok(rowRule.includes("92px"), "行的时间列 92px：" + (rowRule.match(/grid-template-columns:[^;]*/) || [""])[0]);
  ok(headRule.includes("92px"), "表头的时间列也是 92px（两行对齐）");
  ok(!rowRule.includes("54px"), "时间列不再是 54px");
  ok(headRule.includes("1fr") && rowRule.includes("1fr"), "1fr 仍留着吸收多余宽度");
  ok(css.includes(".sp-cell-time{white-space:nowrap"), "时间单元格 nowrap：" + ((css.match(/\.sp-cell-time\{[^}]*\}/) || [""])[0]));
  ok(css.includes("font-variant-numeric:tabular-nums"), "等宽数字，秒位不跳");
  ok(rowRule.includes("padding:1px 6px") && rowRule.includes("font-size:11.5px"), "行样式其它部分没被改动");
}

console.log("10. 计数不受时间线长度影响");
{
  // 时间线只留最近几刀，但累计计数是投影给的：视图要按计数算，不能拿时间线长度充数。
  const capped = { ...fakeState, cuts: cuts.slice(0, 2), kinds: { small: 40, merge: 9, plugin: 3, big: 5, official: 7 }, savedBy: { small: 100000, merge: 200000, plugin: 30000, big: 500000, official: 400000 } };
  const cappedTree = T.renderPanel({ t: (key) => key, model, actions }, capped, "session", () => {}, setScope);
  const cappedText = texts(cappedTree);
  ok(cappedText.includes("1.23M"), "累计切掉用投影计数（1.23M）：" + cappedText.slice(0, 40));
  ok(cappedText.includes("57"), "我方刀数 = 40+9+3+5");
}

console.log("11. 设置值缺失时的兜底");
{
  const noSettings = { ...fakeState, settings: undefined };
  const t2 = T.renderPanel({ t: (key) => key, model, actions }, noSettings, "session", () => {}, setScope);
  ok(texts(t2).includes("spine.cutPoint"), "没有设置值也给旋钮区");
  let inputs = 0;
  walk(t2, (entry) => { const n = entry.node; if (n && n.type === "input" && n.props?.type === "range") inputs += 1; });
  ok(inputs === 15, "15 个滑块仍然渲染（" + inputs + "）");
}

console.log("12. apply()：样式注入与页签注册");
const registrations = [];
const effects = [];
const ctx = {
  slots: {
    inject: (name, factory) => { effects.push(name); return factory(); },
    register: (options, component) => { registrations.push({ options, component }); return () => {}; },
  },
  locale: { bind: () => (key) => key, register: () => () => {} },
  configForms: { get: () => ({}), whileServed: (names, fn) => fn(new Set(names)) },
  effect: (fn) => { const dispose = fn(); effects.push("effect"); return dispose; },
};
plugin.apply(ctx);
ok(inserted.length === 1 && inserted[0].includes(".sp-root"), "样式注入一次");
ok(inserted[0].includes("--dsw-alias-bg-layer-1"), "用的是宿主主题变量，不是写死的颜色");
ok(inserted[0].includes(".sp-scope-btn") && inserted[0].includes(".sp-trow"), "新面板的样式也在里面");
const view = registrations.find((r) => r.options.name === "conversation.view");
ok(Boolean(view), "注册了 conversation.view");
ok(view.options.id === "dsh-live-compact-x#cuts" && view.options.order === 25, "id 与位置 " + view.options.id + " / " + view.options.order);
ok(typeof view.options.label === "function" && view.options.label() === "压缩", "标签是本地化函数：默认中文显示「压缩」");
{ const prevLabelLang = T.langStore.override; T.langStore.setOverride("en"); ok(view.options.label() === "Compaction", "切到英文时页签显示 Compaction"); T.langStore.setOverride("zh"); ok(view.options.label() === "压缩", "切回中文时页签仍显示「压缩」"); T.langStore.setOverride(prevLabelLang); }
const rendered = view.component({ useProjection: () => fakeState });
ok(texts(rendered).includes("549k"), "通过注册入口也能渲染出统计");
let rootEl = null;
walk(rendered, ({ kind, node }) => { if (kind === "node" && node.props && node.props.className === "sp-root") rootEl = node; });
ok(Boolean(rootEl) && rootEl.props["data-spine-cover"] === "" && rootEl.props["data-conversation-composer-overlay"] === "", "压缩页整页铺开：根上挂了整页标记");
ok(inserted[0].includes("[data-conversation-scroll]:has([data-spine-cover])>[data-composer-seat]"), "只在这个页签藏输入条，轨迹页共用同一属性不误伤");
ok(inserted[0].includes("padding:12px 14px 24px") && !inserted[0].includes("padding:12px 14px 104px"), "整页之后不再给输入条留 104px");
let reloadButton = null;
walk(rendered, ({ kind, node }) => {
  if (kind === "node" && node.type === "button" && String(node.props?.className || "").includes("sp-topbar-reload")) reloadButton = node;
});
let reloads = 0;
const realLocation = globalThis.location;
globalThis.location = { reload: () => { reloads += 1; } };
if (reloadButton) reloadButton.props.onClick();
globalThis.location = realLocation;
ok(Boolean(reloadButton) && reloads === 1, "顶栏有刷新按钮：桌面端没绑 Ctrl+R，点了真的 reload");
const settingsRow = registrations.find((r) => r.options.name === "plugins.row.config");
ok(Boolean(settingsRow), "设置页那条还在，没被面板挤掉");

console.log("13. 配置桥：面板直写 spine-settings.json");
{
  const realFetch = globalThis.fetch;
  const realDocument = globalThis.document;
  globalThis.document = { baseURI: "http://127.0.0.1:7124/" };
  const calls = [];
  let failNext = false;
  const switches = { file: "C:/u/.dsh/spine-switch.json", global: true, session: true, sessionDisabled: false, disabledCount: 0 };
  const value = (body) => ({
    file: "C:/u/.dsh/spine-settings.json",
    effective: { minNetGain: 3000, deepCutAbove: 0 },
    defaults: { minNetGain: 3000, deepCutAbove: 0 },
    overrides: {},
    fixed: {},
    switch: { ...switches },
    presets: {
      file: "C:/u/.dsh/spine-presets.json",
      workspaceKey: "--D-ws--",
      workspaceKnown: true,
      scopes: {
        session: body.op === "preset-save"
          ? { active: "p-1", items: [{ id: "p-1", name: body.name || "夜间省流", values: body.values || {}, createdAt: 1, updatedAt: 2 }] }
          : { active: "", items: [] },
        workspace: { active: "", items: [] },
        all: { active: "", items: [] },
      },
      layer: body.op === "preset-save" ? { scope: "session", id: "p-1", name: body.name || "夜间省流" } : null,
    },
    ...(body.op === "save" ? { overrides: body.patch, savedAt: 1234567 } : {}),
    ...(body.op === "switch" ? { switch: { ...switches, global: body.enabled, session: body.enabled }, savedAt: 7654321 } : {}),
  });
  globalThis.fetch = async (url, init) => {
    const body = init && init.body ? JSON.parse(init.body) : {};
    calls.push({ url: String(url), body, method: init && init.method });
    if (failNext) return { status: 500, json: async () => ({ ok: false, code: "internal", message: "写不进去" }) };
    if (body.op === "doc") return { status: 200, json: async () => ({ ok: true, value: { available: true, path: "C:/u/README.md", text: "# Spine", truncated: false } }) };
    return { status: 200, json: async () => ({ ok: true, value: value(body) }) };
  };

  const store = T.createSettingsStore();
  ok(store.getSnapshot().status === "idle", "还没连的时候是 idle");
  await store.load();
  const ready = store.getSnapshot();
  ok(ready.status === "ready" && ready.effective.minNetGain === 3000, "describe 拿到生效值");
  ok(calls[0].url.endsWith("/api/dsh-live-compact-x-settings") && calls[0].method === "POST", "走面板自己的桥，POST 到前缀本身：" + calls[0].url);
ok(calls[0].body.op === "describe", "op 放在 body 里，不靠 URL 分段");
  store.edit("minNetGain", "5000");
  ok(store.getSnapshot().draft.minNetGain === "5000", "改一格立刻进草稿");
  ok(store.dirty("minNetGain") && !store.dirty("bigGate"), "只标改过的那一格");
  await store.save();
  const saveCall = calls.find((c) => c.body.op === "save");
  ok(Boolean(saveCall) && saveCall.body.patch.minNetGain === "5000", "保存把草稿整批交给桥");
  const savedSnap = store.getSnapshot();
  ok(Object.keys(savedSnap.draft).length === 0 && savedSnap.savedAt > 0, "保存成功后草稿清空、留时间戳");

  failNext = true;
  store.edit("bigGate", "400000");
  const failed = await store.save();
  ok(failed === false && store.getSnapshot().saveError.includes("写不进去"), "保存失败把原因留下来：" + store.getSnapshot().saveError);
  ok(store.dirty("bigGate"), "失败时草稿不清空，还能重试");

  failNext = false;
  await store.saveNow({ deepCutAbove: 120000 });
  const midCall = calls.filter((c) => c.body.op === "save").pop();
  ok(Boolean(midCall) && midCall.body.patch.deepCutAbove === 120000, "中刀开关走单键直写");

  await store.openDoc("readme");
  ok(store.getSnapshot().doc && store.getSnapshot().doc.text === "# Spine", "预览把正文读回来");

  const docsBefore = calls.filter((c) => c.body.op === "doc").length;
  await store.openDoc("readme", "en");
  const docEnCall = calls.filter((c) => c.body.op === "doc").pop();
  ok(calls.filter((c) => c.body.op === "doc").length === docsBefore + 1 && docEnCall.body.lang === "en" && store.getSnapshot().docLang === "en", "openDoc 请求带上语言并记住 docLang");
  await store.refreshDocLang("en");
  ok(calls.filter((c) => c.body.op === "doc").length === docsBefore + 1, "同语言 refresh 不重复请求");
  await store.refreshDocLang("zh");
  const refreshCall = calls.filter((c) => c.body.op === "doc").pop();
  ok(calls.filter((c) => c.body.op === "doc").length === docsBefore + 2 && refreshCall.body.lang === "zh" && store.getSnapshot().docLang === "zh" && store.getSnapshot().doc && store.getSnapshot().doc.which === "readme", "切换语言时已打开的文档按新语言重新取");
  await store.openDoc("readme", "zh");
  ok(store.getSnapshot().doc === null && store.getSnapshot().docLang === "", "同语言再点同一文档收起");
  await store.refreshDocLang("en");
  ok(store.getSnapshot().doc === null, "没有预览打开时切语言不请求");

  await store.loadNews("zh");
  const newsZhCall = calls.filter((c) => c.body.op === "whatsnew").pop();
  ok(Boolean(newsZhCall) && newsZhCall.body.lang === "zh" && store.getSnapshot().newsLang === "zh", "loadNews 请求带上语言");
  await store.loadNews("en");
  const newsEnCall = calls.filter((c) => c.body.op === "whatsnew").pop();
  ok(Boolean(newsEnCall) && newsEnCall.body.lang === "en" && store.getSnapshot().newsLang === "en", "换语言重新取更新日志");
  const newsCount = calls.filter((c) => c.body.op === "whatsnew").length;
  await store.loadNews("en");
  ok(calls.filter((c) => c.body.op === "whatsnew").length === newsCount, "同语言已有内容就不再请求");

  // 总开关：describe 带 sid，切换只发一条 op=switch
  ok(calls[0].body.sid === "", "第一次 describe 也带 sid（空串）");
  await store.load("sess-a");
  const sidCall = calls.filter((c) => c.body.op === "describe").pop();
  ok(sidCall.body.sid === "sess-a" && store.getSnapshot().sid === "sess-a", "换会话时重新 describe，带上 sid");
  ok(store.getSnapshot().sw && store.getSnapshot().sw.global === true, "describe 带回开关状态");
  const switched = await store.setSwitch("all", false, "sess-a");
  const switchCall = calls.filter((c) => c.body.op === "switch").pop();
  ok(switched === true && switchCall.body.scope === "all" && switchCall.body.enabled === false && switchCall.body.sid === "sess-a", "全部会话关闭走 op=switch");
  ok(store.getSnapshot().sw.global === false && store.getSnapshot().swSavedAt > 0, "切完状态与时间戳都更新");

  // 顶栏开关按当前范围显示：本会话读 session，全部会话读 global
  const ui = {
    cfg: { status: "ready", saving: false, swSaving: false, draft: {}, effective: fakeState.settings, defaults: {}, fixed: {}, sw: { global: true, session: false } },
    store,
  };
  const scopeBtn = () => {};
  const treeSw = T.renderPanel({ t: (k) => k, model, actions }, { ...fakeState, sid: "sess-a" }, "session", () => {}, scopeBtn, {}, ui);
  let master = null;
  walk(treeSw, ({ kind, node }) => { if (kind === "node" && node.type === "input" && node.props && node.props["data-master"]) master = node; });
  ok(Boolean(master) && master.props["data-master"] === "session" && master.props.checked === false, "本会话范围显示会话开关（关）");
  const treeAll = T.renderPanel({ t: (k) => k, model, actions }, { ...fakeState, sid: "sess-a" }, "all", () => {}, scopeBtn, {}, ui);
  let masterAll = null;
  walk(treeAll, ({ kind, node }) => { if (kind === "node" && node.type === "input" && node.props && node.props["data-master"]) masterAll = node; });
  ok(Boolean(masterAll) && masterAll.props["data-master"] === "all" && masterAll.props.checked === true, "全部会话范围显示全局开关（开）");
  const before = calls.filter((c) => c.body.op === "switch").length;
  masterAll.props.onChange({ target: { checked: false } });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const flipped = calls.filter((c) => c.body.op === "switch").pop();
  ok(calls.filter((c) => c.body.op === "switch").length === before + 1 && flipped.body.scope === "all" && flipped.body.enabled === false, "点开关真的发出去");

  failNext = true;
  const failedSwitch = await store.setSwitch("session", false, "sess-a");
  ok(failedSwitch === false && store.getSnapshot().swError.includes("写不进去"), "切换失败把原因留下来");
  failNext = false;

  // 自定义档：一个 + 号、三种范围，存/套用/删都走同一条桥
  store.edit("minTokens", "12345");
  const savedPreset = await store.savePreset("session", "夜间省流");
  const presetCall = calls.filter((c) => c.body.op === "preset-save").pop();
  ok(savedPreset === true && presetCall.body.scope === "session" && presetCall.body.name === "夜间省流", "存自定义档走 op=preset-save", JSON.stringify({ savedPreset, call: presetCall && presetCall.body, snap: store.getSnapshot().presets, status: store.getSnapshot().status, err: store.getSnapshot().presetError }));
  ok(presetCall.body.values.minTokens === "12345", "存的是当前草稿");
  ok(presetCall.body.values.minNetGain === 3000, "草稿只改了一格时，生效值里别的旋钮也一起带上（不再只存那一格）");
  ok(store.getSnapshot().presets && store.getSnapshot().presets.scopes.session.items.length === 1, "存完带回最新档位列表");
  ok(store.getSnapshot().presets.layer && store.getSnapshot().presets.layer.id === "p-1", "存完这个档就在生效");
  await store.applyPreset("session", "p-1");
  const applyCall = calls.filter((c) => c.body.op === "preset-apply").pop();
  ok(applyCall.body.id === "p-1" && applyCall.body.sid === "sess-a", "套用档带 sid");
  await store.applyPreset("session", "");
  ok(calls.filter((c) => c.body.op === "preset-apply").pop().body.id === "", "空 id 等于取消套用");
  failNext = true;
  const failedPreset = await store.savePreset("all", "坏档");
  ok(failedPreset === false && store.getSnapshot().presetError.includes("写不进去"), "存档失败把原因留下来");
  failNext = false;
  await store.deletePreset("session", "p-1");
  ok(calls.filter((c) => c.body.op === "preset-delete").pop().body.id === "p-1", "删档走 op=preset-delete");

  const presetCfg = {
    status: "ready", saving: false, draft: {}, effective: fakeState.settings, defaults: {}, fixed: {},
    presetSaving: false, presetError: "", sw: { global: true, session: true },
    presets: {
      workspaceKey: "--D-ws--", workspaceKnown: true,
      scopes: {
        session: { active: "p-1", items: [{ id: "p-1", name: "夜间省流", values: { minTokens: 12345 }, createdAt: 1, updatedAt: 2 }] },
        workspace: { active: "", items: [] },
        all: { active: "", items: [] },
      },
      layer: { scope: "session", id: "p-1", name: "夜间省流" },
    },
  };
  let opened = 0, applied = [], deleted = [], confirmed = "";
  const stubStore = {
    ...store,
    applyPreset: (scope, id) => { applied.push([scope, id]); return Promise.resolve(true); },
    deletePreset: (scope, id) => { deleted.push([scope, id]); return Promise.resolve(true); },
  };
  const presetUi = {
    form: false, name: "", scope: "session", confirm: "",
    open: () => { opened += 1; }, close: () => {},
    setName: () => {}, setScope: () => {}, setConfirm: (value) => { confirmed = value; presetUi.confirm = value; },
  };
  const presetTree = T.renderPanel({ t: (k) => k, model, actions }, { ...fakeState, sid: "sess-a" }, "session", () => {}, () => {}, {}, { cfg: presetCfg, store: stubStore, preset: presetUi });
  let addBtn = null, chip = null, banner = null;
  walk(presetTree, ({ kind, node }) => {
    if (kind !== "node" || !node.props) return;
    if (node.props["data-preset-add"]) addBtn = node;
    if (node.props["data-preset-chip"]) chip = node;
    if (String(node.props.className || "").includes("sp-preset-active")) banner = node;
  });
  ok(Boolean(addBtn) && addBtn.type === "button", "自定义档右边有加号");
  addBtn.props.onClick();
  ok(opened === 1, "点加号打开新建表单");
  ok(Boolean(chip) && String(chip.props.className).includes("sp-chip-on"), "生效中的会话档 chip 高亮");
  chip.children[0].props.onClick();
  ok(applied.length === 1 && applied[0][0] === "session" && applied[0][1] === "", "点生效中的档 = 取消套用");
  chip.children[1].props.onClick();
  ok(confirmed === "p-1" && deleted.length === 0, "第一次点 × 只是要确认");
  chip.children[1].props.onClick();
  ok(deleted.length === 1 && confirmed === "", "第二次点 × 真删");
  ok(Boolean(banner) && texts(banner).includes("spine.presetLayer"), "生效中有一条明示");
  const formTree = T.renderPanel({ t: (k) => k, model, actions }, { ...fakeState, sid: "sess-a" }, "session", () => {}, () => {}, {}, { cfg: presetCfg, store: stubStore, preset: { ...presetUi, form: true, name: "新档" } });
  let nameInput = null, scopeBtns = [];
  walk(formTree, ({ kind, node }) => {
    if (kind !== "node" || !node.props) return;
    if (node.props["data-preset-name"]) nameInput = node;
    if (node.props["data-preset-scope"]) scopeBtns.push(node);
  });
  ok(Boolean(nameInput) && nameInput.props.value === "新档", "表单带名字输入框");
  ok(scopeBtns.length === 3 && scopeBtns.every((btn) => !btn.props.disabled), "三种范围都能选（工作区已识别）");
  const blindForm = T.renderPanel({ t: (k) => k, model, actions }, { ...fakeState, sid: "sess-a" }, "session", () => {}, () => {}, {}, { cfg: { ...presetCfg, presets: { ...presetCfg.presets, workspaceKnown: false } }, store: stubStore, preset: { ...presetUi, form: true, name: "" } });
  let wsBtn = null;
  walk(blindForm, ({ kind, node }) => { if (kind === "node" && node.props && node.props["data-preset-scope"] === "workspace") wsBtn = node; });
  ok(Boolean(wsBtn) && wsBtn.props.disabled === true, "工作区认不出来时那一档是灰的");

  const offline = T.createSettingsStore();
  globalThis.fetch = async () => { throw new Error("fetch failed"); };
  await offline.load();
  ok(offline.getSnapshot().status === "unavailable" && offline.getSnapshot().error.includes("fetch failed"), "连不上时状态是 unavailable 并带原因");
  globalThis.fetch = realFetch;
  globalThis.document = realDocument;
}

console.log("N. 自定义档保留手工调过的那套值");
{
  const store = T.createSettingsStore();
  ok(store.applyCustom() === false, "没手工改过时，自定义档退回生效值");
  store.edit("minTokens", "30000");
  ok(store.getSnapshot().draft.minTokens === "30000", "改一格进草稿");
  store.reset("chunkMax");
  ok(store.getSnapshot().custom && store.getSnapshot().custom.minTokens === "30000", "手工值被记住");
  ok(store.applyCustom() === true && store.getSnapshot().draft.minTokens === "30000", "点自定义档恢复手工值");
  store.setMany({ minTokens: "20000", chunkMax: "32000" });
  ok(store.getSnapshot().draft.minTokens === "20000", "点推荐档会覆盖草稿");
  store.applyCustom();
  ok(store.getSnapshot().draft.minTokens === "30000", "再点自定义档，回到手工那套而不是清空");
  store.discard();
  ok(store.applyCustom() === true && store.getSnapshot().draft.minTokens === "30000", "清空草稿后仍能恢复");
  const fresh = T.createSettingsStore();
  fresh.edit("minTokens", "21000");
  ok(fresh.getSnapshot().custom.minTokens === "21000", "新 store 各自记各自的");
  // 恢复默认 = 回到推荐档，不是回到出厂值里的 0（大刀线 / 回本 / 刀长会全被关掉）。
  const recStore = T.createSettingsStore();
  recStore.edit("officialAbove", "0");
  recStore.edit("paybackSteps", "0");
  recStore.edit("spanBandRatio", "0");
  recStore.edit("minNetGain", "0");
  recStore.reset("officialAbove");
  recStore.reset("paybackSteps");
  recStore.reset("spanBandRatio");
  recStore.reset("minNetGain");
  const recDraft = recStore.getSnapshot().draft;
  ok(recDraft.officialAbove === "270000" && recDraft.paybackSteps === "8" && recDraft.spanBandRatio === "0.06" && recDraft.minNetGain === "8000", "恢复默认回到推荐值：大刀 27 万 / 回本 8 步 / 刀长 6% / 净收益 8000：" + JSON.stringify({ officialAbove: recDraft.officialAbove, paybackSteps: recDraft.paybackSteps, spanBandRatio: recDraft.spanBandRatio, minNetGain: recDraft.minNetGain }));
  ok(recDraft.officialAbove !== "0" && recDraft.paybackSteps !== "0", "恢复默认不会把能开的旋钮写成 0=关");
  const covStore = T.createSettingsStore();
  covStore.edit("scriptEngine", "0");
  covStore.edit("officialScript", "1");
  covStore.reset("scriptEngine");
  covStore.reset("officialScript");
  ok(!Object.prototype.hasOwnProperty.call(covStore.getSnapshot().draft, "scriptEngine") && !Object.prototype.hasOwnProperty.call(covStore.getSnapshot().draft, "officialScript"), "推荐档没写到的旋钮恢复默认是撤掉草稿，不写 0（脚本版本 / 大刀归纳器回到生效值）");
}

console.log("9j. 调试卡可以提交脱敏问题日志");
{
  const diagNodes = (tree) => {
    const out = [];
    walk(tree, ({ kind, node }) => { if (kind === "node" && node.props?.["data-diag"]) out.push(node); });
    return out;
  };
  const tree = T.renderPanel({ t: (k) => k, model, actions }, fakeState, "session", () => {}, () => {}, null, { cfg: { status: "ready", draft: {}, effective: fakeState.settings, defaults: {}, diagUrl: "https://github.com/x/issues/new" } });
  const nodes = diagNodes(tree);
  ok(nodes.length === 2, "两个按钮：复制 / 去 issue（" + nodes.length + "）");
  ok(nodes.some((n) => n.props["data-diag"] === "copy" && n.props.onClick), "复制按钮可点");
  const issue = nodes.find((n) => n.props["data-diag"] === "issue");
  ok(Boolean(issue) && issue.props.disabled === false, "有诊断链接时 issue 按钮可用");
  const noUrl = T.renderPanel({ t: (k) => k, model, actions }, fakeState, "session", () => {}, () => {}, null, { cfg: { status: "ready", draft: {}, effective: fakeState.settings, defaults: {}, diagUrl: "" } });
  const blocked = diagNodes(noUrl).find((n) => n.props["data-diag"] === "issue");
  ok(Boolean(blocked) && blocked.props.disabled === true, "还没有诊断链接时置灰");
  const css = T.SPINE_CSS;
  ok(typeof css === "string" && css.length > 0, "样式存在");
}

console.log("9i. 本版更新卡 + 收尾停止线下限");
{
  const meta = T.KNOB_META.keepRoundTokens;
  ok(meta.min === 32000, "收尾停止线下限抬到 32k（不再和小刀撞在 8k）");
  ok(meta.usual[0] >= 48000, "常用区间从 48k 起：" + meta.usual.join("–"));
  ok(T.PRESETS.length === 4 && T.PRESETS.every((p) => Number(p.values.keepRoundTokens) > Number(p.values.chunkMax)), "四个预设的停止线都大于小刀一刀上限");
ok(T.PRESETS.every((p) => Number(p.values.deepCutAbove) > 0 && Object.prototype.hasOwnProperty.call(p.values, "mergeMaxSpan") && Object.prototype.hasOwnProperty.call(p.values, "mergeBreakEven") && Object.prototype.hasOwnProperty.call(p.values, "mergeCooldownMs")), "四个预设都开放中刀并带齐中刀四旋钮");
  const rangeText = T.knobRange((k) => k, "keepRoundTokens");
  ok(rangeText.includes("32.0k") && rangeText.includes("48.0k"), "面板印出新区间：" + rangeText);

  const store = new Map();
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  const news = { entries: [
    { version: "1.3.24", date: "2026-11-26", title: "本版更新卡", bullets: ["升级后看得到改了什么", "停止线下限抬到 32k"] },
    { version: "1.3.23", date: "2026-11-25", title: "脱敏诊断", bullets: ["一键复制诊断"] },
  ] };
  const textsOf = (node) => {
    const out = [];
    const visit = (n) => {
      if (n === null || n === undefined || n === false) return;
      if (typeof n === "string") { out.push(n); return; }
      if (Array.isArray(n)) { n.forEach(visit); return; }
      (n.children || []).forEach(visit);
    };
    visit(node);
    return out;
  };
  const buttonOf = (node, flag) => {
    let hit = null;
    const visit = (n) => {
      if (!n || typeof n !== "object") return;
      if (Array.isArray(n)) { n.forEach(visit); return; }
      if (n.type === "button" && n.props && n.props[flag] !== undefined) hit = n;
      (n.children || []).forEach(visit);
    };
    visit(node);
    return hit;
  };

  hooks.length = 0;
  let closedWith = "";
  const card = T.NewsCard({ t: (k) => k, news, version: "1.3.24", open: true, onClose: (v) => { closedWith = v; } });
  ok(card && card.props && card.props["data-news"] === "1.3.24", "展开时画出本版更新卡");
  const texts = textsOf(card);
  ok(texts.includes("v1.3.24") && texts.includes("升级后看得到改了什么"), "卡里有版本号与要点");
  ok(texts.includes("spine.newsDismiss"), "有「知道了」按钮");
  // 新排版：标题行 / 版本号 / 日期 / 标题 / 要点分层，第一版没有分隔线
  const cls = (node, name) => {
    const out = [];
    const visit = (n) => {
      if (n === null || n === undefined || n === false) return;
      if (Array.isArray(n)) { n.forEach(visit); return; }
      if (typeof n !== "object") return;
      if (String(n.props?.className || "").split(" ").includes(name)) out.push(n);
      (n.children || []).forEach(visit);
    };
    visit(node);
    return out;
  };
  ok(cls(card, "sp-news-top").length === 1, "卡片顶部有独立标题行");
  ok(cls(card, "sp-news-title-main").length === 1, "标题只有一处");
  ok(cls(card, "sp-news-hint").length === 0, "不再有那句写给开发者的说明（用户不需要看）");
  ok(cls(card, "sp-news-body").length === 1, "正文区单独一层（限高滚动）");
  ok(cls(card, "sp-news-first").length === 1, "第一版标记 sp-news-first（无分隔线）");
  ok(cls(card, "sp-news-list")[0].children.length === 2, "要点按列表渲染（2 条）");
  ok(cls(card, "sp-news-ver")[0].children[0] === "v1.3.24", "版本号单独一层");
  const manyCard = T.NewsCard({ t: (k) => k, news: { entries: [
    { version: "1.7.0", date: "2026-12-22", title: "本版亮点", bullets: ["一", "二", "三", "四", "五", "六", "七"] },
  ] }, version: "1.7.0", open: true, onClose: () => {} });
  ok(cls(manyCard, "sp-news-list")[0].children.length === 7, "本版更新卡最多展示 8 条要点，7 条全显示不截到 5 条");

  // 右上角：文字入口在左、版本胶囊在右
  const topbar2 = T.renderPanel({ t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() },
    fakeState, "session", () => {}, () => {}, { newsOpen: false });
  const entryBtn = buttonOf(topbar2, "data-news-open");
  const pill = cls(topbar2, "sp-version")[0];
  ok(Boolean(entryBtn) && textsOf(entryBtn).join("") === "spine.newsEntry", "顶栏有显式的「更新日志」按钮");
  ok(entryBtn.props["aria-expanded"] === "false" && entryBtn.props.type === "button", "收起状态 aria-expanded=false");
  ok(Boolean(pill), "版本胶囊仍在");
  const order = [];
  const walkOrder = (n) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { n.forEach(walkOrder); return; }
    if (n.props && (n.props["data-news-open"] || n.props["data-news-toggle"])) order.push(n.props["data-news-open"] ? "entry" : "pill");
    (n.children || []).forEach(walkOrder);
  };
  walkOrder(topbar2);
  ok(order.join(",") === "entry,pill", "入口在版本号左边（" + order.join(",") + "）");
  const okBtn = buttonOf(card, "data-news-ok");
  ok(Boolean(okBtn) && typeof okBtn.props.onClick === "function", "按钮挂得上事件");
  okBtn.props.onClick();
  ok(closedWith === "1.3.24", "点「知道了」交给面板收卡（并记版本）");

  ok(T.NewsCard({ t: (k) => k, news, version: "1.3.24", open: false, onClose: () => {} }) === null, "收起后不占地方");

  // 手动打开时不过滤：即使本机记过「已看过」，点开也要能看到内容（否则按钮看起来没反应）
  store.set(T.NEWS_SEEN_KEY, "1.3.24");
  hooks.length = 0;
  const reopened = T.NewsCard({ t: (k) => k, news, version: "1.3.24", open: true, onClose: () => {} });
  ok(Boolean(reopened), "看过之后手动再点开仍有内容（不再被 seen 过滤成空）");
  const reopenedTexts = textsOf(reopened);
  ok(reopenedTexts.includes("v1.3.24"), "手动重开能看到当前版要点");
  // 但「是否自动展开」仍然尊重已看过：同一版本不自动弹
  ok(T.newsShouldAuto("1.3.24") === false, "看过之后同一版本不再自动展开");
  store.delete(T.NEWS_SEEN_KEY);
  ok(T.newsShouldAuto("1.3.24") === true, "没看过就自动展开");

  ok(T.NewsCard({ t: (k) => k, news: { entries: [] }, version: "1.3.24", open: true, onClose: () => {} }) === null, "没有更新记录就不占地方");

  // 入口只给最新版（用户 2026-11-26 明确要求）：默认只画最新一条，其余藏在「历史版本」里
  hooks.length = 0;
  const latestOnly = T.NewsCard({ t: (k) => k, news, version: "1.3.24", open: true, onClose: () => {} });
  const latestTexts = textsOf(latestOnly);
  ok(latestTexts.includes("v1.3.24"), "默认展示最新版");
  ok(!latestTexts.includes("v1.3.23"), "默认不展示旧版（1.3.23 藏在历史里）");
  const historyBtn = buttonOf(latestOnly, "data-news-history");
  ok(Boolean(historyBtn), "有「历史版本」按钮");
  ok(String(textsOf(historyBtn).join("")).includes("2"), "按钮上标着总版本数");
  let toggled = 0;
  hooks.length = 0;
  const expanded = T.NewsCard({
    t: (k) => k, news, version: "1.3.24", open: true, historyOpen: true,
    onToggleHistory: () => { toggled += 1; }, onClose: () => {},
  });
  const expandedTexts = textsOf(expanded);
  ok(expandedTexts.includes("v1.3.24") && expandedTexts.includes("v1.3.23"), "展开后旧版本都在");
  const hideBtn = buttonOf(expanded, "data-news-history");
  ok(hideBtn && hideBtn.props["data-news-history"] === "hide", "展开后按钮变成「收起」");
  hideBtn.props.onClick();
  ok(toggled === 1, "点历史版本按钮会回调面板切换");

  // 宿主读不到时用内嵌要点兜底：卡片照画，并标明来源
  ok(Array.isArray(T.CLIENT_NEWS) && T.CLIENT_NEWS.length >= 2, "包内自带最近几版要点（" + T.CLIENT_NEWS.length + " 条）");
  hooks.length = 0;
  const newest = T.CLIENT_NEWS[0].version;
  const embedded = T.NewsCard({ t: (k) => k, news: { entries: T.CLIENT_NEWS }, version: newest, open: true, source: "embedded", onClose() {} });
  ok(Boolean(embedded) && embedded.props["data-news-source"] === "embedded", "内嵌要点也能画出来，且标明来源");
  const embeddedTexts = textsOf(embedded);
  ok(embeddedTexts.includes("v" + newest), "内嵌要点带着当前版本号（v" + newest + "）");
ok(T.CLIENT_NEWS.length >= 8, "内嵌要点覆盖今天的重要版本（" + T.CLIENT_NEWS.length + " 条）");
  // 发布过的版本必须都在：1.3.25 / 1.3.26 / 1.3.27 都上过 npm，不能因合并未发布版本被删掉
  for (const must of ["1.6.6", "1.6.3", "1.6.0", "1.5.1", "1.5.0", "1.4.8", "1.4.7", "1.4.6", "1.4.0", "1.3.32", "1.3.27", "1.3.26", "1.3.25", "1.3.24", "1.3.23", "1.3.22", "1.3.20", "1.3.19"]) {
    ok(T.CLIENT_NEWS.some((e) => e.version === must), "已发布版本 " + must + " 仍在面板要点里");
  }
ok(T.CLIENT_NEWS.every((e) => Array.isArray(e.bullets) && e.bullets.length > 0), "每条都有要点");
ok(!T.CLIENT_NEWS.some((e) => /renderPanel|slice\(|参数位|scope, bump/.test(e.title + " " + e.bullets.join(" "))), "要点里不出现函数名或参数名");
ok(T.CLIENT_NEWS.every((e) => !e.bullets.some((b) => b.length > 90)), "每条要点一句话说得完（不超 90 字）");
  // 用户要求：参考文献全部删掉，以后也不再写。
  {
    const latest = T.CLIENT_NEWS[0];
    ok(latest.version === "1.6.7", "面板最新一条是 1.6.7：" + latest.version);
    ok(T.CLIENT_NEWS.every((e) => !("refs" in e)), "内嵌要点里不再有参考文献字段");
    const withRefs = T.NewsCard({ t: (k) => k, news: { entries: T.CLIENT_NEWS }, version: latest.version, open: true, source: "embedded", onClose() {} });
    const refsTexts = [];
    walk(withRefs, ({ kind, node }) => {
      if (kind === "node" && node.props && String(node.props.className || "").includes("sp-news-refs")) refsTexts.push(node);
    });
    ok(refsTexts.length === 0, "更新卡里不再画参考文献块");
    ok(!String(T.SPINE_CSS).includes("sp-news-refs"), "参考文献的样式也删了");
    ok(!JSON.stringify(withRefs).includes("spine.newsRefs"), "没有参考文献标题");
  }
  hooks.length = 0;
  ok(T.NewsCard({ t: (k) => k, news: { entries: T.CLIENT_NEWS }, version: "1.3.26", open: false, source: "embedded" }) === null, "收起后不画（胶囊仍可点开）");
  ok(typeof T.newsShouldAuto("1.3.26") === "boolean", "自动展开判定是纯函数");

  // 顺序：宿主读回的条目掺在一起也必须按版本号降序，不能出现 1.3.28 排在 1.3.31 上面
  const merged = T.mergeNews([
    { version: "1.3.28", date: "2026-11-26", title: "宿主里的 28", bullets: ["x"] },
    { version: "1.3.31", date: "2026-11-26", title: "宿主里的 31", bullets: ["x"] },
    { version: "1.3.9", date: "2026-11-26", title: "老版本", bullets: ["x"] },
  ], T.CLIENT_NEWS);
  const mergedOrder = merged.map((e) => e.version);
  // 不写死版本号：每次发版 CLIENT_NEWS 的第一条就是最新，断言跟着它走。
  ok(mergedOrder[0] === T.CLIENT_NEWS[0].version, "合并不看拼接顺序，最高版本排第一：" + mergedOrder.slice(0, 3).join(" > "));
  ok(mergedOrder.indexOf("1.3.31") < mergedOrder.indexOf("1.3.28"), "1.3.31 在 1.3.28 之前");
  ok(mergedOrder.indexOf("1.3.9") > mergedOrder.indexOf("1.3.24"), "1.3.9 按数字比较排在 1.3.24 之后（不是按字符串）");
  ok(new Set(mergedOrder).size === mergedOrder.length, "没有重复版本");

  // 浮层：卡片必须包在 .sp-news-layer 里，且点开时有一层透明遮罩负责「点外面收」
  hooks.length = 0;
  const overlayTree = T.renderPanel(
    { t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() },
    fakeState, "session", () => {}, () => {},
    { ask: false, ack: false },
    { cfg: { news: { entries: T.CLIENT_NEWS }, status: "ready", effective: fakeState.settings, draft: {} }, store: null, newsOpen: true, toggleNews() {}, closeNews() {} },
  );
  let layer = null, scrim = null;
  walk(overlayTree, (entry) => {
    const n = entry.node;
    if (entry.kind !== "node" || !n || !n.props) return;
    if (String(n.props.className || "").includes("sp-news-layer")) layer = n;
    if (String(n.props.className || "").includes("sp-news-scrim")) scrim = n;
  });
  ok(Boolean(layer), "更新日志包在浮层容器里（不占文档流）");
  ok(Boolean(scrim) && typeof scrim.props.onClick === "function", "点浮层外面能收起");
  hooks.length = 0;
  const panelClosed2 = T.renderPanel(
    { t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() },
    fakeState, "session", () => {}, () => {},
    { ask: false, ack: false },
    { cfg: { news: { entries: T.CLIENT_NEWS }, status: "ready", effective: fakeState.settings, draft: {} }, store: null, newsOpen: false, toggleNews() {}, closeNews() {} },
  );
  let closedScrim = null;
  walk(panelClosed2, (entry) => {
    const n = entry.node;
    if (entry.kind === "node" && n && String(n.props?.className || "").includes("sp-news-scrim")) closedScrim = n;
  });
  ok(closedScrim === null, "收起时不铺遮罩（不挡下面的点击）");

  // 回归：newsOpen 必须经由 ui 传进 renderPanel，否则 open 恒为 false、按钮点了没反应。
  // 用一个「永远要求展开」的状态调用真实面板，卡片必须真的出现。
  store.set(T.NEWS_SEEN_KEY, "");
  hooks.length = 0;
  const panelOpen = T.renderPanel(
    { t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() },
    fakeState, "session", () => {}, () => {},
    { ask: false, ack: false },
    { cfg: { news: { entries: news.entries }, status: "ready", effective: fakeState.settings, draft: {} }, store: null, newsOpen: true, toggleNews() {}, closeNews() {} },
  );
  let newsCard = null;
  walk(panelOpen, (entry) => {
    const n = entry.node;
    if (entry.kind === "node" && n && n.type === T.NewsCard) newsCard = n;
  });
  ok(Boolean(newsCard) && newsCard.props.open === true, "ui.newsOpen=true 时卡片真的展开（参数位没串）");
  ok(Boolean(newsCard) && typeof newsCard.props.onClose === "function", "关闭回调也接到了卡片上");

  hooks.length = 0;
  const panelClosed = T.renderPanel(
    { t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() },
    fakeState, "session", () => {}, () => {},
    { ask: false, ack: false },
    { cfg: { news: { entries: news.entries }, status: "ready", effective: fakeState.settings, draft: {} }, store: null, newsOpen: false, toggleNews() {}, closeNews() {} },
  );
  let closedCard = null;
  walk(panelClosed, (entry) => {
    const n = entry.node;
    if (entry.kind === "node" && n && n.type === T.NewsCard) closedCard = n;
  });
  ok(Boolean(closedCard) && closedCard.props.open === false, "ui.newsOpen=false 时卡片收起");

  // 自动展开规则：没见过这个版本才弹；看过后只留顶栏那个入口
  store.delete(T.NEWS_SEEN_KEY);
  ok(T.newsShouldAuto("1.3.24") === true, "新版本第一次打开自动展开");
  store.set(T.NEWS_SEEN_KEY, "1.3.24");
  ok(T.newsShouldAuto("1.3.24") === false, "同一版本看过后不再自动展开");
  store.set(T.NEWS_SEEN_KEY, "1.3.23");
  ok(T.newsShouldAuto("1.3.24") === true, "跨版本升级仍会自动展开");
  ok(T.newsShouldAuto("") === false, "没有版本号就不展开");

  // 顶栏版本号本身就是入口：点它随时展开/收起
  const finder = (node, pred) => {
    let hit = null;
    walk(node, (entry) => { if (entry.kind === "node" && entry.node && pred(entry.node)) hit = entry.node; });
    return hit;
  };
  const badgeOf = (node) => finder(node, (n) => n.props && n.props["data-news-toggle"] !== undefined);
  let toggles = 0;
  const closedTree = T.renderPanel({ t: (k) => k, model, actions }, fakeState, "session", () => {}, () => {}, null,
    { cfg: { draft: {}, effective: {}, news }, newsOpen: false, toggleNews: () => { toggles += 1; }, closeNews: () => {} });
  const badgeBtn = badgeOf(closedTree);
  ok(Boolean(badgeBtn) && badgeBtn.type === "button", "顶栏版本号是可点的按钮");
  ok(badgeBtn.props["aria-expanded"] === "false", "收起时 aria-expanded=false");
  ok(newsElement(closedTree).props.open === false, "收起时卡片的 open 是 false");
  badgeBtn.props.onClick();
  ok(toggles === 1, "点版本号发一次切换");

  const openTree = T.renderPanel({ t: (k) => k, model, actions }, fakeState, "session", () => {}, () => {}, null,
    { cfg: { draft: {}, effective: {}, news }, newsOpen: true, toggleNews: () => {}, closeNews: () => {} });
  const openBadge = badgeOf(openTree);
  ok(openBadge && openBadge.props["aria-expanded"] === "true", "展开时 aria-expanded=true");
  ok(newsElement(openTree).props.open === true, "展开时卡片的 open 是 true");
  ok(String(openBadge.props.title).includes("spine.newsOpen"), "展开时悬停提示是「收起」");

  function newsElement(node) { return finder(node, (n) => n.type === T.NewsCard); }

}

console.log("11. 压缩构成：按类型 / 按时间");
{
  const props = { t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() };
  const cuts = [
    { id: "c1", kind: "small", tokens: 4000, start: 1, end: 9, time: 3000, rawNames: [], model: "m" },
    { id: "c2", kind: "official", tokens: 9000, start: 10, end: 40, time: 1000, rawNames: [], model: "m" },
    { id: "c3", kind: "big", tokens: 7000, start: 41, end: 90, time: 2000, rawNames: [], model: "m" },
  ];
  const st = { ...fakeState, cuts, kinds: { ...EMPTY_KINDS_FAKE, small: 1, official: 1, big: 1 } };

  const byKind = T.cutBars(cuts);
  ok(byKind.map((s) => s.kind).join(",") === "small,big,official", "按类型：同类归在一起（" + byKind.map((s) => s.kind).join(",") + "）");

  const byTime = T.cutBarsByTime(cuts);
  ok(byTime.map((s) => s.kind).join(",") === "official,big,small", "按时间：早的在左（" + byTime.map((s) => s.kind).join(",") + "）");
  ok(byTime.length === 3, "每一刀都还在（" + byTime.length + "）");
  ok(byTime.every((s) => s.grow > 0 && s.color), "段有宽度和颜色");
  const mixed = T.cutBarsByTime([
    { id: "x", kind: "small", tokens: 100, time: 0 },
    { id: "y", kind: "big", tokens: 200, time: 5000 },
  ]);
  ok(mixed[0].cut.id === "y", "有时间的按时间排，没时间的排后面");

  const collect = (tree) => {
    const out = [];
    walk(tree, ({ kind, node }) => {
      if (kind === "node" && node.props && String(node.props.className || "").includes("sp-seg-btn")) out.push(node);
    });
    return out;
  };
  const uiBase = { subView: null, openSub() {}, closeSub() {} };
  const kindBtns = collect(T.renderPanel(props, st, "session", () => {}, () => {}, null, { ...uiBase, compMode: "kind", setCompMode() {} }));
  ok(kindBtns.length === 2, "构成卡有两个切换按钮（" + kindBtns.length + "）");
  ok(String(kindBtns[0].props.className).includes("sp-seg-btn-on"), "默认「按类型」高亮");
  ok(kindBtns[0].props["aria-pressed"] === "true" && kindBtns[1].props["aria-pressed"] === "false", "aria-pressed 跟着模式走");

  let switched = "";
  const timeBtns = collect(T.renderPanel(props, st, "session", () => {}, () => {}, null, { ...uiBase, compMode: "time", setCompMode: (m) => { switched = m; } }));
  ok(String(timeBtns[1].props.className).includes("sp-seg-btn-on"), "切到按时间后第二个高亮");
  timeBtns[0].props.onClick();
  ok(switched === "kind", "点「按类型」回切：" + switched);

  const oneBtns = collect(T.renderPanel(props, { ...fakeState, cuts: [cuts[0]] }, "session", () => {}, () => {}, null, { ...uiBase, compMode: "kind", setCompMode() {} }));
  ok(oneBtns.length === 0, "只有一刀时不给切换按钮（" + oneBtns.length + "）");

  ok(String(T.SPINE_CSS).includes(".sp-seg-btn-on{"), "切换按钮有选中态样式");
}

console.log("12. 新增 KPI：只放能精确算的");
{
  const props = { t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() };
  const now = 1_700_000_000_000;
  const M = 60 * 1000;
  // 一个 10 分钟窗口里塞 3 刀，另外两刀分散
  const cuts = [
    { id: "a", kind: "small", tokens: 1000, start: 1, end: 5, time: now, rawNames: [], model: "m" },
    { id: "b", kind: "small", tokens: 2000, start: 6, end: 9, time: now + 2 * M, rawNames: [], model: "m" },
    { id: "c", kind: "big", tokens: 3000, start: 10, end: 40, time: now + 5 * M, rawNames: [], model: "m" },
    { id: "d", kind: "official", tokens: 4000, start: 41, end: 90, time: now + 3 * 3600 * 1000, rawNames: [], model: "m" },
  ];
  const st = { ...fakeState, cuts };


  const kpiTexts = (tree) => {
    const out = [];
    walk(tree, ({ kind, node }) => {
      if (kind !== "node" || !node.props) return;
      if (String(node.props.className || "").includes("sp-kpi-label")) out.push((node.children || []).join(""));
    });
    return out;
  };
  const labels = kpiTexts(T.renderPanel(props, st, "session", () => {}, () => {}, null, { subView: null, openSub() {}, closeSub() {}, compMode: "kind", setCompMode() {} }));
  ok(labels.includes("spine.avgPerCut"), "有「平均每刀」KPI");
  // 「我方占比」删掉了：我方卡片已经给了绝对数，占比是冗余，窄屏还容易被截断。
  ok(!labels.includes("spine.mineShare"), "不再有「我方占比」KPI（与「我方卡片」冗余）");


  // 没读到宿主用量时上下文卡只给一句说明，不编数字；净收益率仍然不做（缺分母）。
  const plainText = JSON.stringify(T.renderPanel(props, st, "session", () => {}, () => {}, null, { subView: null, openSub() {}, closeSub() {}, compMode: "kind", setCompMode() {} }));
  ok(plainText.includes("spine.contextNoData"), "没读到宿主用量时，上下文卡给一句说明，不编数字");
  ok(!/净收益率/.test(plainText), "面板不显示净收益率（缺分母，不估）");
}

console.log("13. 我方卡片的刀法分解：单字 + 跳过 0");
{
  const tt = (k) => k;
  ok(T.knifeBreakdown({ small: 3, merge: 0, big: 2 }, tt) === "小 3 · 大 2", "单字格式，0 的中刀不出现：" + T.knifeBreakdown({ small: 3, merge: 0, big: 2 }, tt));
  ok(T.knifeBreakdown({ small: 0, merge: 0, big: 0 }, tt) === "spine.none", "全是 0 给破折号，不留空白");
  ok(T.knifeBreakdown({ small: 5 }, null) === "小 5", "没有 t 也能跑");
  ok(T.knifeBreakdown({ small: 1, big: 9 }, tt) === "小 1 · 大 9", "只列真正切过的刀");
  ok(T.knifeBreakdownLong({ small: 3, merge: 0, big: 2 }, tt) === "spine.knifeSmall 3 / spine.knifeBig 2", "悬停用完整刀法名，也跳过 0：" + T.knifeBreakdownLong({ small: 3, merge: 0, big: 2 }, tt));
  ok(T.knifeBreakdownLong({ small: 0, merge: 2 }, tt) === "spine.knifeMerge 2", "只有中刀时只显示中刀");

  const props = { t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() };
  const st = { ...fakeState, kinds: { ...EMPTY_KINDS_FAKE, small: 28, big: 11, official: 8 } };
  const tree = T.renderPanel(props, st, "session", () => {}, () => {}, null, { subView: null, openSub() {}, closeSub() {}, compMode: "kind", setCompMode() {} });
  const hints = [];
  walk(tree, ({ kind, node }) => {
    if (kind === "node" && node.props && String(node.props.className || "").includes("sp-kpi-hint")) hints.push((node.children || []).join(""));
  });
  ok(hints.includes("小 28 · 大 11"), "面板上「我方卡片」显示单字且不写中刀 0：" + JSON.stringify(hints));
  ok(!hints.some((x) => /中 0/.test(x)), "任何提示里都不出现「中 0」");
}

console.log("14. 预设接管浮层：类名不能再和旋钮面板撞车（UI 实测踩过）");
{
  const css = String(T.SPINE_CSS);
  // 只看「从行首开始就是这条类」的规则定义；带父选择器的 `.a .b{}` 不算重复定义。
  const heads = [...css.matchAll(/^\.([a-z][a-z0-9-]*)\{/gm)].map((m) => m[1]);
  const counts = new Map();
  for (const h of heads) counts.set(h, (counts.get(h) || 0) + 1);
  // .sp-kpi 的第二次声明是容器查询，故意重复；别的类名一旦出现两次，后一条就会悄悄盖掉前一条。
  const dup = [...counts].filter(([h, n]) => n > 1 && h !== "sp-kpi").map(([h]) => h);
  ok(dup.length === 0, "每条类规则只定义一次（.sp-kpi 除外）：" + dup.join(","));
  ok(css.includes(".sp-switch{display:flex;align-items:center;gap:7px"), "旋钮面板的勾选标签样式 .sp-switch 原样保留");
  ok(!/\.sp-switch\{[^}]*width:44px/.test(css), "44×26 的滑块样式没有盖到 .sp-switch 上");
  ok(/\.sp-tgl\{[^}]*width:44px;height:26px/.test(css), "预设开关用独立类 .sp-tgl（44×26）");
  ok(css.includes(".sp-tk-row{display:flex;align-items:center;gap:10px"), "预设行用独立的 sp-tk- 类名，不复用自定义档的 sp-preset-row");
  ok(css.includes(".sp-preset-row{gap:5px}"), "自定义档那行的样式还在（没被覆盖掉）");

  // 面板渲染：浮层里的卡片骨架与「重新检测」按钮
  const props = { t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() };
  const tree = T.renderPanel(props, fakeState, "session", () => {}, () => {}, null, { subView: "presets", openSub() {}, closeSub() {}, compMode: "kind", setCompMode() {} });
  let card = null, runs = 0;
  walk(tree, ({ kind, node }) => {
    if (kind !== "node" || !node.props) return;
    if (node.props["data-preset-check"] !== undefined) card = node;
    if (node.props["data-preset-run"]) runs += 1;
  });
  ok(Boolean(card) && runs === 1, "「预设接管」浮层能画出来，带一个重新检测按钮");
}

console.log("15. 三档范围：本会话 / 当前工作区 / 全部会话");
{
  const props = { t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() };
  const swStore = T.createSettingsStore();
  const ui = { subView: null, openSub() {}, closeSub() {}, compMode: "kind", setCompMode() {},
    cfg: { status: "ready", saving: false, swSaving: false, draft: {}, effective: fakeState.settings, defaults: {}, fixed: {}, sw: { global: true, session: false } },
    store: swStore };
  const calls = [];
  const tree = T.renderPanel(props, fakeState, "session", () => {}, (v) => calls.push(v), null, ui);
  const buttons = [];
  walk(tree, ({ kind, node }) => { if (kind === "node" && node.type === "button" && node.props && node.props["data-scope"]) buttons.push(node); });
  ok(buttons.length === 3 && buttons.map((b) => b.props["data-scope"]).join(",") === "session,workspace,all",
    "顶栏三个范围按钮：" + buttons.map((b) => b.props["data-scope"]).join(","));
  ok(buttons.find((b) => b.props["data-scope"] === "session").props["data-on"] === "1", "默认停在本会话");
  buttons.find((b) => b.props["data-scope"] === "workspace").props.onClick();
  buttons.find((b) => b.props["data-scope"] === "all").props.onClick();
  ok(calls.join(",") === "workspace,all", "点按钮分别切到当前工作区 / 全部会话：" + calls.join(","));
  const scopeText = texts(tree);
  ok(scopeText.includes("spine.scopeSession") && scopeText.includes("spine.scopeWorkspace") && scopeText.includes("spine.scopeAll"), "三个范围的名字都在");
  let master = null;
  walk(tree, ({ kind, node }) => { if (kind === "node" && node.type === "input" && node.props && node.props["data-master"]) master = node; });
  ok(Boolean(master) && master.props["data-master"] === "session", "本会话有本会话的总开关");
  ok(!texts(T.renderPanel(props, fakeState, "workspace", () => {}, () => {}, null, ui)).includes("sp-master"), "当前工作区没有总开关（它只按会话 / 全部两级切）");
  ok(texts(T.renderPanel(props, fakeState, "workspace", () => {}, () => {}, null, ui)).includes("spine.loadingInsights"), "工作区还没拿到汇总时给「正在汇总」而不是空白");
  // 全部会话没等到汇总时先用旧的 global 兜底（不白屏）
  ok(texts(T.renderPanel(props, fakeState, "all", () => {}, () => {}, null, ui)).includes("spine.sessions"), "全部会话未加载完也能用旧汇总顶上");
}

console.log("16. 上下文与缓存卡（本会话读宿主投影）");
{
  const props = { t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() };
  const host = {
    usage: { uncachedInputTokens: 149172992, outputTokens: 3811809, cacheReadTokens: 970879153, cacheWriteTokens: 0 },
    pressure: { projectedTokens: 335043, pressureTokens: 350361, contextWindow: 1048000 },
    breakdown: { systemTokens: 27487, toolsTokens: 1184, messageTokens: 311918 },
    stats: { turns: 204, steps: 4620 },
  };
  const ui = { subView: null, openSub() {}, closeSub() {}, compMode: "kind", setCompMode() {}, host };
  const tree = T.renderPanel(props, fakeState, "session", () => {}, () => {}, null, ui);
  const text = texts(tree);
  ok(text.includes("spine.contextTitle"), "有「上下文与缓存」卡");
  ok(text.includes("32%"), "上下文环显示 32%：" + text.slice(0, 120));
  ok(text.includes("86.7%"), "缓存命中 86.7%");
  ok(text.includes("spine.contextSystem") && text.includes("spine.contextTools") && text.includes("spine.contextMessages"), "上下文构成三类都在");
  ok(text.includes("spine.cacheRead") && text.includes("spine.cacheUncached") && text.includes("spine.cacheWrite") && text.includes("spine.cacheOutput"), "缓存明细四项都在");
  ok(text.includes("spine.contextSub"), "卡头写整段会话的轮数步数");
  let ring = null, ctxBar = null, cacheBar = null, cacheNum = null;
  walk(tree, ({ kind, node }) => {
    if (kind !== "node") return;
    if (node.type === "circle" && node.props && node.props.className === "sp-ring-fill") ring = node;
    if (node.props && node.props.className === "sp-bar sp-ctx-bar") ctxBar = node;
    if (node.props && node.props.className === "sp-bar sp-cache-bar") cacheBar = node;
    if (node.props && String(node.props.className || "").includes("sp-cache-num")) cacheNum = node;
  });
  ok(Boolean(ring) && String(ring.props.strokeDasharray).split(" ").length === 2, "上下文环画出了描边进度");
  ok(Boolean(ctxBar) && ctxBar.children.length === 3, "上下文构成条 3 段：" + (ctxBar && ctxBar.children.length));
  ok(Boolean(cacheBar) && cacheBar.children.length === 3, "缓存条 3 段（读 / 未命中 / 写）：" + (cacheBar && cacheBar.children.length));
  ok(Boolean(cacheNum) && cacheNum.children.join("") === "86.7%", "缓存命中大字在卡里");
  ok(text.includes("335k") && text.includes("1.05M"), "上下文读数显示 ~335k / 1.05M：" + text.slice(0, 160));
  // 缓存条宽度：缓存读占 86.69%，未命中占 13.31%
  const widths = cacheBar.children.map((c) => parseFloat(c.props.style.width));
  ok(Math.abs(widths[0] - 86.69) < 0.5 && Math.abs(widths[1] - 13.31) < 0.5 && widths[2] === 0, "缓存条按用量分宽：" + widths.join(","));
  // 宿主投影没有数据（测试替身返回 fakeState）时不编数字
  const noHost = T.SpinePanel({ t: (k) => k, useProjection: () => fakeState, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() });
  ok(texts(noHost).includes("spine.contextNoData"), "宿主投影形状不对时上下文卡显示「还没有用量」");
  ok(T.pctText(0.8669) === "86.7%" && T.pctText(1) === "100%" && T.pctText(null) === "—", "百分比格式化");
  const hostMap = { "spine.cuts": fakeState, tokenUsage: host.usage, contextPressure: host.pressure, contextBreakdown: host.breakdown, sessionStats: host.stats };
  const viaHook = T.SpinePanel({ t: (k) => k, useProjection: (key) => hostMap[key], model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() });
  ok(texts(viaHook).includes("86.7%"), "SpinePanel 按 key 从宿主投影钩子读到 tokenUsage / contextPressure / contextBreakdown");
  const viaHookEmpty = T.SpinePanel({ t: (k) => k, useProjection: (key) => (key === "spine.cuts" ? fakeState : undefined), model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() });
  ok(texts(viaHookEmpty).includes("spine.contextNoData"), "宿主投影全缺时面板不崩、显示空态");
  // 本会话视图不显示汇总的额外板块
  ok(!text.includes("sp-heat"), "本会话不画工作区的热力图");
}

console.log("17. 当前工作区 / 全部会话：热力图、缓存、会话排行、工作区分布");
{
  const props = { t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() };
  const now = new Date(2026, 11, 16, 12, 0, 0).getTime();
  const mk = (scope) => ({
    generatedAt: now, scope,
    workspace: { cwd: "D:\\deepseek-workspaces\\work", name: "work" },
    totals: { sessions: 40, cutSessions: 8, cuts: 77, saved: 7441694, tokens: 31786923,
      prompt: 5052142516, cacheRead: 3726459286, cacheWrite: 0, uncachedInput: 1325683230, output: 13497190,
      cacheHit: 0.7376, turns: 834, steps: 16828, since: 1791087718122 },
    knives: { small: { cuts: 55, saved: 559408, tokens: 23496396 }, merge: { cuts: 1, saved: 42731, tokens: 48116 }, big: { cuts: 21, saved: 6839555, tokens: 8290527 } },
    attempts: { cut: 56, cutSkip: 143, mergeSkip: 17, official: 21, failed: 9 },
    heatmap: [
      { day: "2026-12-18", tokens: 129174418, requests: 365, cuts: 2, saved: 483471 },
      { day: "2026-12-16", tokens: 44749806, requests: 140, cuts: 0, saved: 0 },
      { day: "2026-11-20", tokens: 1000, requests: 1, cuts: 1, saved: 100 },
    ],
    sessions: [
      { sid: "session-a", title: "压缩插件", workspace: "work", cwd: "D:\\work", saved: 4273389, cuts: 58, prompt: 1138164647, cacheHit: 0.8689, turns: 204, steps: 4667, updatedAt: now },
      { sid: "session-b", title: "更新插件", workspace: "work", cwd: "D:\\work", saved: 1739759, cuts: 9, prompt: 313754646, cacheHit: 0.5023, turns: 27, steps: 1604, updatedAt: now - 1000 },
    ],
    workspaces: [
      { cwd: "D:\\deepseek-workspaces\\work", name: "work", sessions: 40, cutSessions: 8, cuts: 77, saved: 7441694, prompt: 5052142516, cacheHit: 0.7376 },
      { cwd: "D:\\Deepsk", name: "Deepsk", sessions: 6, cutSessions: 2, cuts: 3, saved: 35350, prompt: 599464436, cacheHit: 0.8987 },
    ],
  });
  const swStore2 = T.createSettingsStore();
  const uiFor = (scope) => ({ subView: null, openSub() {}, closeSub() {}, compMode: "kind", setCompMode() {}, now,
    cfg: { status: "ready", saving: false, swSaving: false, draft: {}, effective: fakeState.settings, defaults: {}, fixed: {}, sw: { global: true, session: false } },
    store: swStore2,
    insights: { status: "ready", data: mk(scope), error: "" } });
  const treeW = T.renderPanel(props, fakeState, "workspace", () => {}, () => {}, null, uiFor("workspace"));
  const textW = texts(treeW);
  ok(textW.includes("spine.scopeHintWorkspace"), "工作区视图的统计小标题是本工作区累计");
  ok(textW.includes("7.44M"), "工作区累计切掉 7.44M");
  ok(textW.includes("73.8%"), "工作区缓存命中 73.8%");
  let heatCells = 0, heatTips = 0, rankRows = 0, wsRows = 0, dupCacheText = 0;
  walk(treeW, ({ kind, node }) => {
    if (kind !== "node" || !node.props) return;
    const cls = String(node.props.className || "");
    if (cls.includes("sp-cache-label") || cls.includes("sp-cache-sub")) dupCacheText += 1;
    if (cls.includes("sp-heat-cell")) { heatCells += 1; if (String(node.props.title || "").startsWith("spine.heatTip")) heatTips += 1; }
    if (cls.includes("sp-rank-row")) rankRows += 1;
    if (cls.includes("sp-ws-row")) wsRows += 1;
  });
  ok(dupCacheText === 0, "汇总缓存卡顶部已有标题与说明，数值行不再重复（" + dupCacheText + "）");
  ok(heatCells >= 84, "热力图 12 周 × 7 天：" + heatCells);
  ok(heatTips > 0, "有数据的格子带 tooltip");
  ok(rankRows === 2, "会话排行列出 2 个会话：" + rankRows);
  ok(textW.includes("压缩插件") && textW.includes("spine.sessionsTitle"), "会话排行带标题");
  ok(wsRows === 0, "工作区视图不画工作区分布");
  ok(!textW.includes("spine.timeline"), "汇总视图不画本会话的时间线");
  ok(textW.includes("spine.heatTitle") && textW.includes("spine.cacheHit"), "热力图与缓存卡都在");
  // 全部会话：多出工作区分布 + 总开关切回「全部会话」
  const treeA = T.renderPanel(props, fakeState, "all", () => {}, () => {}, null, uiFor("all"));
  const textA = texts(treeA);
  let wsA = 0, masterA = null;
  walk(treeA, ({ kind, node }) => {
    if (kind !== "node" || !node.props) return;
    if (String(node.props.className || "").includes("sp-ws-row")) wsA += 1;
    if (node.type === "input" && node.props["data-master"]) masterA = node;
  });
  ok(wsA === 2, "全部会话多一张工作区分布（2 行）：" + wsA);
  ok(textA.includes("spine.workspacesTitle") && textA.includes("Deepsk"), "工作区分布显示工作区名");
  ok(Boolean(masterA) && masterA.props["data-master"] === "all", "全部会话的总开关是全局那个");
  ok(textA.includes("spine.scopeAllHint"), "全部会话给汇总时间提示");
  // 旧数据只有 global、没有 insights 时：全部会话仍能显示（老测试已覆盖），新板块为空态
  const legacyTree = T.renderPanel(props, fakeState, "all", () => {}, () => {}, null, { subView: null, openSub() {}, closeSub() {}, compMode: "kind", setCompMode() {} });
  ok(texts(legacyTree).includes("spine.heatEmpty"), "没有热力图数据时给空态说明");
  // 热力图布局：12 列 × 7 行，最后一列是本周（含今天）
  const cols = T.heatWeeks(mk("workspace").heatmap, now, 12);
  ok(cols.length === 12 && cols.every((c) => c.length === 7), "heatWeeks 给出 12 列 × 7 行");
  const flat = cols.flat();
  ok(flat.some((d) => d.key === "2026-12-16" && d.entry && d.entry.tokens === 44749806), "今天的用量落到今天的格子里");
  ok(flat.some((d) => d.key === "2026-12-18" && d.entry && d.entry.cuts === 2), "切刀数也跟着日期走");
  ok(flat.some((d) => d.future), "今天之后的格子标成 future");
  ok(flat.filter((d) => d.key === "2026-12-16").length === 1, "同一天只出现一次");
}

console.log("17b. 工作区 / 全部会话：六类刀法都算进统计与合计");
{
  const p6 = { t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() };
  const now6 = new Date(2026, 11, 16, 12, 0, 0).getTime();
  const mk6 = (scope) => ({
    generatedAt: now6, scope,
    workspace: { cwd: "D:\\work", name: "work" },
    totals: { sessions: 10, cutSessions: 4, cuts: 70, saved: 4009408, tokens: 0, prompt: 1000, cacheRead: 700, cacheWrite: 0, uncachedInput: 300, output: 10, cacheHit: 0.7, turns: 10, steps: 20, since: now6 - 1000 },
    knives: {
      small: { cuts: 40, saved: 559408, tokens: 0 }, merge: { cuts: 0, saved: 0, tokens: 0 }, big: { cuts: 10, saved: 1000000, tokens: 0 },
      manual: { cuts: 3, saved: 400000, tokens: 0 }, official: { cuts: 15, saved: 2000000, tokens: 0 }, plugin: { cuts: 2, saved: 50000, tokens: 0 },
    },
    attempts: { cut: 70, cutSkip: 0, mergeSkip: 0, official: 15, failed: 0 },
    heatmap: [], sessions: [], workspaces: [],
  });
  const ui6 = (scope) => ({ subView: null, openSub() {}, closeSub() {}, compMode: "kind", setCompMode() {}, now: now6, insights: { status: "ready", data: mk6(scope), error: "" } });
  const countRows6 = (tree) => { let n = 0; walk(tree, ({ kind, node }) => { if (kind === "node" && node && typeof node.props?.className === "string" && node.props.className.startsWith("sp-trow")) n += 1; }); return n; };
  const wTree6 = T.renderPanel(p6, fakeState, "workspace", () => {}, () => {}, null, ui6("workspace"));
  const wText6 = texts(wTree6);
  ok(countRows6(wTree6) === 6, "工作区刀法统计六行（" + countRows6(wTree6) + "）");
  ok(wText6.includes("spine.knifeManual") && wText6.includes("spine.knifeOfficial") && wText6.includes("spine.knifePlugin"), "工作区列出小刀 / 中刀 / 大刀 / 手动 / 官方 / 旧卡片六类");
  ok(wText6.includes("4.01M") && wText6.includes("2.00M") && wText6.includes("400k") && wText6.includes("50k"), "合计与官方 / 手动 / 旧卡片的金额都算进去");
  const aTree6 = T.renderPanel(p6, fakeState, "all", () => {}, () => {}, null, ui6("all"));
  const aText6 = texts(aTree6);
  ok(countRows6(aTree6) === 6, "全部会话也六行（" + countRows6(aTree6) + "）");
  ok(aText6.includes("spine.knifeManual") && aText6.includes("spine.knifeOfficial") && aText6.includes("4.01M"), "全部会话的统计与合计同样含手动 / 官方");
}

console.log("17c. 右上角语言图标按钮：地球 SVG、纯图标、点击切换中英文");
{
  const p = { t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() };
  let calls = 0;
  const tree = T.renderPanel(p, fakeState, "session", () => {}, () => {}, null, { openSub() {}, closeSub() {}, toggleLanguage() { calls += 1; } });
  let btn = null;
  walk(tree, ({ kind, node }) => { if (kind === "node" && node?.type === "button" && node.props?.["data-lang-switch"] === "1") btn = node; });
  ok(Boolean(btn), "面板顶栏渲染语言切换按钮");
  ok(btn && btn.props.className.includes("sp-lang-btn") && btn.props["aria-label"] === "spine.languageSwitch" && btn.props.title === "spine.languageSwitch", "图标按钮带可访问名称/提示（本地化键）");
  let svg = false, textNodes = 0;
  walk(btn, ({ kind, node }) => { if (kind === "node" && node?.type === "svg") svg = true; if (kind === "text") textNodes += 1; });
  ok(svg && textNodes === 0, "用地球 SVG 图标，按钮没有文字");
  btn.props.onClick(); ok(calls === 1, "点击调用中英文切换");
  let hidden = null;
  walk(T.renderPanel(p, fakeState, "session", () => {}, () => {}, null, { openSub() {}, closeSub() {} }), ({ kind, node }) => { if (kind === "node" && node?.type === "button" && node.props?.["data-lang-switch"] === "1") hidden = node; });
  ok(!hidden, "没有切换回调时（旧宿主/旧测试）不渲染按钮，不影响现有面板");
  ok(String(T.SPINE_CSS).includes(".sp-lang-btn") && String(T.SPINE_CSS).includes("width:24px") && String(T.SPINE_CSS).includes("height:24px") && String(T.SPINE_CSS).includes("border:0;") && String(T.SPINE_CSS).includes("background:transparent"), "样式：24px 无边框无底色图标按钮（不再把刷新挤到第二行）");
  ok(String(T.SPINE_CSS).includes(".sp-topbar-sub{") && String(T.SPINE_CSS).includes("text-overflow:ellipsis") && String(T.SPINE_CSS).includes("white-space:nowrap"), "顶栏副标题可收缩省略，刷新留在同一行");
  ok(String(T.SPINE_CSS).includes(".sp-topbar{display:flex;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:nowrap}") && String(T.SPINE_CSS).includes(".sp-topbar-sub{margin-left:auto;min-width:0;flex:1 1 0;text-align:right"), "全部会话：顶栏不换行，副标题占剩余宽度并省略，刷新不会被挤到第二行");
  {
    const prev = T.langStore.override;
    T.writeSeenVersion("1.3.14-x.0");
    T.langStore.setOverride("zh");
    try {
      const hostT = (k) => "HOST:" + k;
      const model = new SettingsFormModel({}, []);
      let toggles = 0;
      const makeProps = () => ({
        t: hostT, useProjection: () => fakeState, model, actions: model.actions(),
        toggleLanguage: () => { toggles += 1; T.langStore.setOverride(T.langStore.effective() === "zh" ? "en" : "zh"); },
      });
      hooks.length = 0;
      let zhTree = T.SpinePanel(makeProps());
      ok(texts(zhTree).includes("刷新"), "真实 SpinePanel：中文模式顶栏显示中文「刷新」");
      let langBtn = null;
      walk(zhTree, ({ kind, node }) => { if (kind === "node" && node?.type === "button" && node.props?.["data-lang-switch"] === "1") langBtn = node; });
      ok(Boolean(langBtn), "真实 SpinePanel 渲染语言按钮");
      langBtn.props.onClick();
      ok(toggles === 1 && T.langStore.effective() === "en", "点击后语言状态切到英文");
      hooks.length = 0;
      let enTree = T.SpinePanel(makeProps());
      const enText = texts(enTree);
      ok(enText.includes("Reload") && !enText.includes("刷新"), "点击后整个面板文案真的切成英文（不是没反应）");
      ok(!enText.includes("HOST:spine.reloadPage"), "renderPanel 用的是插件本地 t，而不是宿主 t");
    } finally {
      T.langStore.setOverride(prev);
    }
  }
  const enT = (k) => (k === "spine.isEnglish" ? "1" : k);
  ok(T.labelOf("officialAbove", enT)[0] === "Big-knife line" && T.labelOf("officialAbove", enT)[1].includes("60%"), "英文模式：旋钮标题/说明走英文（big-knife line / 60%）");
  ok(T.labelOf("officialAbove", (k) => k)[0] === "大刀启用线", "中文模式：仍走中文旋钮标签");
  ok(Object.keys(T.LABELS_EN).length >= 24 && Object.values(T.LABELS_EN).every((v) => Array.isArray(v) && v[0] && v[1]), "24 个旋钮都有英文标题与说明");
  ok(T.textFor("en", "spine.reloadPage", null, (k) => k) === "Reload" && T.textFor("zh", "spine.reloadPage", null, (k) => k) === "刷新", "插件本地语言选择 zh/en 文本表");
  const prevOverride = T.langStore.override;
  T.langStore.setOverride("en");
  ok(T.langStore.effective() === "en" && T.textFor(T.langStore.effective(), "tab.spine") === "Compaction", "本地切到英文只影响本插件（不改宿主 locale）");
  T.langStore.setOverride("zh");
  ok(T.langStore.effective() === "zh", "本地切回中文");
  T.langStore.override = prevOverride;
}

console.log("17d. 汇总口径：最早记录、累计切掉、累计少带（估）单排布局");
{
  const p = { t: (k) => k, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() };
  const now = new Date(2026, 11, 21, 21, 30, 16).getTime();
  const since = new Date(2026, 9, 4, 12, 0, 0).getTime();
  const agg = {
    generatedAt: now, scope: "all", workspace: { cwd: "D:\\work", name: "work" },
    // 真数据形状：since 只在 totals 里，没有顶层 since。
    totals: { sessions: 40, cutSessions: 8, cuts: 77, saved: 7441694, cumulativeSaved: 12300000, tokens: 0, prompt: 1000, cacheRead: 700, cacheWrite: 0, uncachedInput: 300, output: 10, cacheHit: 0.7, turns: 10, steps: 20, since },
    knives: { small: { cuts: 55, saved: 559408 }, merge: { cuts: 1, saved: 42731 }, big: { cuts: 21, saved: 6839555 } },
    attempts: { cut: 56, cutSkip: 143, mergeSkip: 17, official: 21, failed: 9 },
    heatmap: [], sessions: [], workspaces: [],
  };
  const uiFor = (scope) => ({ subView: null, openSub() {}, closeSub() {}, compMode: "kind", setCompMode() {}, now,
    insights: { status: "ready", data: { ...agg, scope }, error: "" } });
  const treeA = T.renderPanel(p, fakeState, "all", () => {}, () => {}, null, uiFor("all"));
  const textA = texts(treeA);
  let sinceKpi = null, cumKpi = null, savedKpiA = null, gridCount = 0, formulaNode = null;
  walk(treeA, ({ kind, node }) => {
    if (kind !== "node" || !node || !node.props) return;
    const cls = String(node.props.className || "");
    if (node.props["data-kpi"] === "since") sinceKpi = node;
    if (node.props["data-kpi"] === "cumSaved") cumKpi = node;
    if (node.props["data-kpi"] === "saved") savedKpiA = node;
    if (cls.split(/\s+/).includes("sp-grid")) gridCount += 1;
    if (cls.split(/\s+/).includes("sp-formula")) formulaNode = node;
  });
  const sinceText = sinceKpi ? texts(sinceKpi) : "";
  ok(Boolean(sinceKpi) && !sinceText.includes("—") && sinceText.includes("2026-10-04"), "最早记录从 totals.since 取到日期，不再显示 —：" + sinceText);
  const savedTextA = savedKpiA ? texts(savedKpiA) : "";
  const cumTextA = cumKpi ? texts(cumKpi) : "";
  ok(savedTextA.includes("spine.saved") && savedTextA.includes("spine.savedHint"), "累计切掉恢复原指标：" + savedTextA);
  ok(cumTextA.includes("spine.cumSaved") && cumTextA.includes("12.30M"), "累计净省（估）是独立新指标：" + cumTextA);
  ok(formulaNode === null && gridCount === 1, "只有一排 KPI，不再有口径长句：" + gridCount);
  const treeS = T.renderPanel(p, fakeState, "session", () => {}, () => {}, null, uiFor("session"));
  const textS = texts(treeS);
  let sessionCum = null, sessionSaved = null;
  walk(treeS, ({ kind, node }) => {
    if (kind === "node" && node?.props?.["data-kpi"] === "cumSaved") sessionCum = node;
    if (kind === "node" && node?.props?.["data-kpi"] === "saved") sessionSaved = node;
  });
  ok(Boolean(sessionCum) && JSON.stringify(sessionCum).includes("spine.cumSavedFormula"), "累计净省悬停给出新公式");
  ok(Boolean(sessionSaved) && texts(sessionSaved).includes("spine.savedHint") && !JSON.stringify(sessionSaved).includes("savedFormula"), "累计切掉保持旧口径");
  const css = String(T.SPINE_CSS);
  ok(css.includes(".sp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(106px,1fr));gap:6px;margin-bottom:8px}"), "恢复原来单排紧凑网格");
  ok(!css.includes(".sp-grid-hero") && !css.includes(".sp-grid-detail") && !css.includes(".sp-formula{"), "两排大卡和口径长句样式已移除");
  const fs = await import("node:fs");
  const clientSrc = fs.readFileSync(new URL("../../client.js", import.meta.url), "utf8");
  ok(clientSrc.includes('"spine.cumSaved": "累计净省"') && clientSrc.includes('"spine.cumSaved": "Net saved (est.)"') && !clientSrc.includes('"spine.cumSaved": "累计少带"') && !clientSrc.includes('"spine.cumSaved": "累计节约"'), "指标改名为「累计净省」/ Net saved (est.)");
  ok(clientSrc.includes("已扣摘要与重算") && clientSrc.includes("切后额外未命中") && clientSrc.includes("不是账单金额") && clientSrc.includes("not a bill"), "中英文都写明已扣摘要与重算、非账单金额");
}

console.log("17e. 按模型价目的动态悬停：实际倍数、来源、真实/估算 usage、混合与未知回退");
{
  const now = new Date(2026, 11, 21, 23, 30, 0).getTime();
  const zt = (key, params) => T.textFor("zh", key, params, (k) => k);
  const p2 = { t: zt, model: new SettingsFormModel({}, []), actions: new SettingsFormModel({}, []).actions() };
  const ui = { subView: null, openSub() {}, closeSub() {}, compMode: "kind", setCompMode() {}, now, insights: { status: "idle" } };
  const cumNode = (state) => {
    const tree = T.renderPanel(p2, state, "session", () => {}, () => {}, null, ui);
    let hit = null;
    walk(tree, ({ kind, node }) => { if (kind === "node" && node?.props?.["data-kpi"] === "cumSaved") hit = node; });
    return hit;
  };
  const glm = { provider: "siliconflow", model: "zai-org/GLM-5.3-Flash", cacheRead: 0.2875, cacheWrite: 1, output: 3.5, sourceKey: "priceList", sourceDetail: "model_config.toml" };
  const glmNode = cumNode({ ...fakeState, cumulativeSaved: 233448016, pricing: { models: [glm], usageSummaryCuts: 1, estimatedSummaryCuts: 2 } });
  const glmText = JSON.stringify(glmNode);
  ok(Boolean(glmNode) && glmText.includes("0.2875") && glmText.includes("3.5") && glmText.includes("GLM-5.3-Flash"), "悬停显示当前模型实际缓存读/输出倍数与模型名");
  ok(glmText.includes("模型价目") && glmText.includes("真实用量 1 刀") && glmText.includes("估算 2 刀"), "悬停标明价目来源与真实/估算 usage 刀数");
  ok(texts(glmNode).includes("233.45M"), "KPI 数值仍按 fmtTokens 显示 233.45M");
  const unk = { provider: "acme", model: "unknown-x", cacheRead: 0.1, cacheWrite: 1, output: 4, sourceKey: "fallback", sourceDetail: "" };
  const unkNode = cumNode({ ...fakeState, cumulativeSaved: 80826691, pricing: { models: [unk], usageSummaryCuts: 0, estimatedSummaryCuts: 3 } });
  const unkText = JSON.stringify(unkNode);
  ok(unkText.includes("未知模型默认回退") && unkText.includes("acme/unknown-x") && unkText.includes("0.1") && unkText.includes("4"), "未知模型悬停显示默认回退 0.1× 缓存读 / 4× 输出");
  const other = { provider: "allgpt", model: "deepseek-v3.2", cacheRead: 0, cacheWrite: 1, output: 1.5, sourceKey: "priceList", sourceDetail: "" };
  const mixNode = cumNode({ ...fakeState, cumulativeSaved: 0, pricing: { models: [glm, other], usageSummaryCuts: 0, estimatedSummaryCuts: 3 } });
  const mixText = JSON.stringify(mixNode);
  ok(mixText.includes("本会话用到多个模型") && mixText.includes("GLM-5.3-Flash") && mixText.includes("deepseek-v3.2") && mixText.includes("0.2875") && mixText.includes("1.5"), "多模型会话悬停逐个列出各模型倍数");
  ok(Boolean(mixNode) && !JSON.stringify(mixNode).includes("spine.cumSavedFormula\"") && texts(mixNode).includes("—"), "多模型且净省无正值时数值显示 —（不显示旧通用 key）");
  const enT2 = (key, params) => T.textFor("en", key, params, (k) => k);
  const enPanel = T.renderPanel({ ...p2, t: enT2 }, { ...fakeState, cumulativeSaved: 233448016, pricing: { models: [glm], usageSummaryCuts: 1, estimatedSummaryCuts: 2 } }, "session", () => {}, () => {}, null, ui);
  let enNode = null; walk(enPanel, ({ kind, node }) => { if (kind === "node" && node?.props?.["data-kpi"] === "cumSaved") enNode = node; });
  ok(JSON.stringify(enNode).includes("cache read 0.2875") && JSON.stringify(enNode).includes("not a bill"), "英文悬停同样用当前模型倍数并声明非账单");
}

console.log("18. 赞助卡：展开/折叠、版本记忆、更新图标与双卡阴影");
{
  const mkStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
  const st = mkStore();
  T.writeSponsorFolded(true, "1.7.1", st);
  ok(T.readSponsorFolded("1.7.1", st) === true, "折叠后同版本记住折叠");
  ok(T.readSponsorFolded("1.7.2", st) === false, "插件更新到新版本后自动展开");
  T.writeSponsorFolded(false, "1.7.1", st);
  ok(T.readSponsorFolded("1.7.1", st) === false, "手动展开后不再折叠");
  ok(T.SPONSOR_URL === "https://curl.qcloud.com/komZsJZZ", "赞助链接为指定推广链接");

  let foldedCalls = 0;
  const openCard = T.SponsorCard({ t: (k, p) => T.textFor("zh", k, p), folded: false, onToggleFold: () => { foldedCalls += 1; } });
  let link = null, foldBtn = null;
  walk(openCard, ({ node }) => {
    if (!node || typeof node !== "object") return;
    if (node.type === "a") link = node;
    if (node.type === "button" && node.props?.["data-sponsor-fold"] === "1") foldBtn = node;
  });
  ok(link && link.props.href === "https://curl.qcloud.com/komZsJZZ" && link.props.target === "_blank" && String(link.props.rel).includes("sponsored"), "展开态赞助链接新窗口打开且带 sponsored");
  ok(Boolean(foldBtn) && !JSON.stringify(openCard).includes("×"), "展开态右上角是「折叠」按钮，没有 × 关闭");
  foldBtn.props.onClick();
  ok(foldedCalls === 1, "点击折叠按钮触发折叠回调");

  const foldCard = T.SponsorCard({ t: (k, p) => T.textFor("zh", k, p), folded: true, onToggleFold: () => { foldedCalls += 1; } });
  ok(foldCard.type === "button" && foldCard.props["data-sponsor"] === "folded", "折叠态本身是可点击展开的按钮");
  ok(foldCard.children.length === 1 && foldCard.children[0].props.className === "sp-sponsor-vmark" && foldCard.children[0].children[0].type === "svg" && texts(foldCard.children[0]).replace(/\s/g, "") === "腾讯云" && !texts(foldCard).includes("68") && !T.SPINE_CSS.split("\n").some((l) => l.includes("sp-sponsor") && l.includes("rotate(")), "折叠竖条为正向云朵图标+逐字正立「腾讯云」，无旋转无价格文字");
  foldCard.props.onClick();
  ok(foldedCalls === 2, "点击折叠小条可重新展开");

  const uiNoUpd = { subView: null, sponsorFolded: false, updateInfo: { hasUpdate: false } };
  const sessPanel = T.renderPanel({ t: (k) => k, model, actions }, fakeState, "session", () => {}, setScope, null, uiNoUpd);
  let ctxGrid = null, ctxCard = null, spCard = null;
  walk(sessPanel, ({ node }) => {
    if (!node || typeof node !== "object") return;
    if (node.props?.className === "sp-ctx-sponsor") ctxGrid = node;
    if (node.props?.["data-ctx"] === "1") ctxCard = node;
    if (node.props?.["data-sponsor"] === "open") spCard = node;
  });
  ok(Boolean(ctxGrid) && Boolean(ctxCard) && Boolean(spCard), "本会话视图「上下文与缓存」旁并排显示赞助小卡");
  const foldedPanel = T.renderPanel({ t: (k) => k, model, actions }, fakeState, "session", () => {}, setScope, null, { subView: null, sponsorFolded: true });
  let foldWrap = null, foldStrip = null;
  walk(foldedPanel, ({ node }) => { if (!node || typeof node !== "object") return; if (node.props?.className === "sp-ctx-sponsor sp-ctx-sponsor-folded") foldWrap = node; if (node.props?.["data-sponsor"] === "folded") foldStrip = node; });
  ok(Boolean(foldWrap) && Boolean(foldStrip) && String(T.SPINE_CSS).includes(".sp-ctx-sponsor-folded{grid-template-columns:minmax(0,1fr) 36px;align-items:stretch}"), "折叠后外网格右列缩窄为 36px 竖条，上下文卡片横向拉长");
  ok(String(T.SPINE_CSS).includes(".sp-ctx{box-shadow:") && String(T.SPINE_CSS).includes(".sp-sponsor{") , "上下文与缓存卡和赞助卡都有阴影样式");
  const allPanel = T.renderPanel({ t: (k) => k, model, actions }, fakeState, "all", () => {}, setScope, null, uiNoUpd);
  ok(!JSON.stringify(allPanel).includes("data-sponsor"), "非本会话页签不显示赞助卡");

  const updOn = T.renderPanel({ t: (k) => k, model, actions }, { ...fakeState, docs: { ...fakeState.docs, version: "1.7.1" } }, "session", () => {}, setScope, null, { ...uiNoUpd, updateInfo: { hasUpdate: true, latest: "1.7.9", current: "1.7.1", url: "https://example.test/rel" } });
  const updOff = T.renderPanel({ t: (k) => k, model, actions }, { ...fakeState, docs: { ...fakeState.docs, version: "1.7.1" } }, "session", () => {}, setScope, null, { ...uiNoUpd, updateInfo: { hasUpdate: false, latest: "1.7.1" } });
  let badge = null;
  walk(updOn, ({ node }) => { if (node && node.props?.["data-update-badge"] === "1") badge = node; });
  ok(Boolean(badge) && badge.type === "a" && badge.props.href === "https://example.test/rel" && JSON.stringify(badge).includes("v1.7.9"), "有更新时版本号旁出现更新图标与目标版本");
  ok(!JSON.stringify(updOff).includes("data-update-badge"), "无更新时不显示更新图标");

  for (const key of ["spine.sponsorTag", "spine.sponsorFold", "spine.sponsorFoldHint", "spine.sponsorExpandHint", "spine.sponsorOpenHint", "spine.sponsorPre", "spine.sponsorUnit", "spine.sponsorChip1", "spine.sponsorChip2", "spine.sponsorCta", "spine.updateAvailableHint"]) {
    ok(T.textFor("zh", key, { v: "2" }) !== key && T.textFor("en", key, { v: "2" }) !== key, "中英文案齐全：" + key);
  }
}

console.log("19. 文档与更新日志随语言按钮切换");
{
  ok(T.CLIENT_NEWS.every((e) => typeof e.titleEn === "string" && e.titleEn.length > 0), "每条内嵌要点都有英文标题");
  ok(T.CLIENT_NEWS.every((e) => Array.isArray(e.bulletsEn) && e.bulletsEn.length === e.bullets.length && e.bulletsEn.every((b) => typeof b === "string" && b.length > 0)), "每条内嵌要点都有等量英文要点");

  const news = { entries: [
    { version: "1.3.24", date: "2026-11-26", title: "中文标题", titleEn: "English title", bullets: ["中文一"], bulletsEn: ["English one", "English two"] },
    { version: "1.3.23", date: "2026-11-25", title: "中文二", titleEn: "English second", bullets: ["中文二"], bulletsEn: ["English two"] },
  ] };
  const enCard = T.NewsCard({ t: (k) => k, lang: "en", news, version: "1.3.24", open: true, onClose() {} });
  const enCardTexts = texts(enCard);
  ok(enCardTexts.includes("English title") && enCardTexts.includes("English one") && !enCardTexts.includes("中文标题"), "lang=en 更新卡显示英文标题与要点");
  const zhCard = T.NewsCard({ t: (k) => k, lang: "zh", news, version: "1.3.24", open: true, onClose() {} });
  const zhCardTexts = texts(zhCard);
  ok(zhCardTexts.includes("中文标题") && zhCardTexts.includes("中文一") && !zhCardTexts.includes("English title"), "lang=zh 更新卡仍显示中文");
  const fallbackCard = T.NewsCard({ t: (k) => k, lang: "en", news: { entries: [{ version: "1.3.22", date: "2026-11-25", title: "仅中文", bullets: ["仅中文要点"] }] }, version: "1.3.22", open: true, onClose() {} });
  ok(texts(fallbackCard).includes("仅中文") && texts(fallbackCard).includes("仅中文要点"), "没有英文条目时该条回退中文");

  const openedDocs = [];
  const enDocs = { ...fakeState.docs, readmeEn: "C:/p/README.en.md", readmeEnExists: true, changelogEn: "C:/p/CHANGELOG.en.md", changelogEnExists: true };
  const uiStore = { dirty: () => false, openDoc: (which, lang) => { openedDocs.push([which, lang]); return Promise.resolve(); } };
  const enBaseUi = { cfg: { status: "ready", draft: {}, effective: fakeState.settings, defaults: {}, fixed: {} }, store: uiStore, lang: "en" };
  const enTree = T.renderPanel({ t: (k) => k, model, actions }, { ...fakeState, docs: enDocs }, "session", () => {}, () => {}, null, enBaseUi);
  const enJson = JSON.stringify(enTree);
  ok(enJson.includes("C:/p/README.en.md") && enJson.includes("C:/p/CHANGELOG.en.md"), "英文界面文档卡显示英文路径");
  const previewButtons = [];
  walk(enTree, ({ kind, node }) => {
    if (kind === "node" && node.type === "button" && Array.isArray(node.children) && node.children.length === 1 && node.children[0] === "spine.preview") previewButtons.push(node);
  });
  ok(previewButtons.length === 2, "文档卡两行都有预览按钮（" + previewButtons.length + "）");
  previewButtons[0].props.onClick();
  previewButtons[1].props.onClick();
  ok(openedDocs.length === 2 && openedDocs[0][0] === "readme" && openedDocs[0][1] === "en" && openedDocs[1][0] === "changelog" && openedDocs[1][1] === "en", "英文界面预览请求英文文档");

  const missingEnTree = T.renderPanel({ t: (k) => k, model, actions }, { ...fakeState, docs: { ...fakeState.docs, readmeEn: "C:/p/README.en.md", readmeEnExists: false } }, "session", () => {}, () => {}, null, enBaseUi);
  let missingBtn = null;
  walk(missingEnTree, ({ kind, node }) => { if (kind === "node" && node.type === "button" && Array.isArray(node.children) && node.children[0] === "spine.preview" && missingBtn === null) missingBtn = node; });
  ok(Boolean(missingBtn) && missingBtn.props.disabled === true, "英文文件缺失时预览按钮禁用");

  const fallbackUi = { cfg: { status: "ready", draft: {}, effective: fakeState.settings, defaults: {}, fixed: {} }, store: uiStore, lang: "en" };
  const fallbackTree = T.renderPanel({ t: (k) => k, model, actions }, fakeState, "session", () => {}, () => {}, null, fallbackUi);
  ok(JSON.stringify(fallbackTree).includes("C:/p/README.md") && !JSON.stringify(fallbackTree).includes("README.en.md"), "没有英文文档时英文界面退回中文路径");

  const enNewsTree = T.renderPanel({ t: (k) => k, model, actions }, fakeState, "session", () => {}, () => {}, null, {
    cfg: { news: { entries: [{ version: "1.9.9", date: "2026-12-25", title: "中文标题", titleEn: "English title", bullets: ["中文一"], bulletsEn: ["English one"] }] }, status: "ready", effective: fakeState.settings, draft: {} },
    store: null, lang: "en", newsOpen: true, toggleNews() {}, closeNews() {},
  });
  const panelEnTexts = texts(enNewsTree);
  ok(panelEnTexts.includes("English title") && panelEnTexts.includes("English one") && !panelEnTexts.includes("中文标题"), "renderPanel 英文界面把 lang=en 传给更新卡");
}

console.log("\n通过 " + pass + " / 失败 " + fail);
process.exit(fail ? 1 : 0);
