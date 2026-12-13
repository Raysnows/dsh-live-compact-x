/** 自定义预设接管：检测（在不在用本插件）+ 修复（没生效的当场换掉）。 */
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { makeTemp } from "../fixtures/temp.mjs";

const dir = makeTemp("spine-preset-registry-");
process.env.SPINE_SHADOW_DIR = join(dir, "shadow");
// 开关文件单独放，别去碰用户真实的 ~/.dsh。
process.env.SPINE_PRESET_SWITCH_FILE = join(dir, "spine-preset-switch.json");

const mod = await import("../../src/engine/preset-registry.js");
const OURS = "dsh-live-compact-x";
const STOCK = "@deepseek-ai/dsh-compaction-basic";

const compactionGroup = (engineName) => ({
  id: "compaction", name: "cordis:group", group: true,
  isolate: { compaction: true, toolResultPruner: true },
  config: [
    { id: "compaction-basic", name: engineName },
    { id: "tool-result-pruner", name: "@deepseek-ai/dsh-compaction-tool-result-pruner" },
  ],
});

const customPreset = () => ({
  id: "redteam",
  name: "Red team mode",
  plugins: [
    { id: "persona", name: "@deepseek-ai/dsh-persona", config: { prefix: "You are a coding agent." } },
    compactionGroup(STOCK),
  ],
});

console.log("1. 检测：自定义预设现在用的是官方引擎");
{
  const st = mod.inspectDefinition(customPreset());
  ok(st.id === "redteam" && st.name === "Red team mode", "读得出 id 与名字");
  ok(st.effective === false, "未接管");
  ok(st.engines.length === 1 && st.engines[0] === "stock", "只看到官方引擎：" + JSON.stringify(st.engines));
  ok(st.isolated === true, "认出它在隔离组里");
}

console.log("2. 检测：已经换过包的预设算生效");
{
  const st = mod.inspectDefinition({ id: "standard", plugins: [compactionGroup(OURS)] });
  ok(st.effective === true, "有本插件、没有官方引擎 = 生效");
  ok(st.engines[0] === "ours", "引擎记录为本插件");
  const both = mod.inspectDefinition({ id: "x", plugins: [compactionGroup(OURS), compactionGroup(STOCK)] });
  ok(both.effective === false, "两套引擎同时在场仍然算未接管（避免半接管）");
}

console.log("3. 修复：只换引擎那一行，其它插件与隔离标记原样");
{
  const source = customPreset();
  const out = mod.rewriteDefinition(source, {});
  ok(out.changed === true && out.swapped === 1, "换了一处");
  const group = out.definition.plugins.find((p) => p.id === "compaction");
  ok(group.config[0].name === OURS, "组里的官方引擎换成本插件");
  ok(group.config.some((p) => p.id === "tool-result-pruner"), "同组其它插件原样保留");
  ok(group.isolate && group.isolate.compaction === true, "隔离标记原样保留");
  ok(out.definition.plugins[0].name === "@deepseek-ai/dsh-persona", "提示词插件没被动");
  ok(out.definition.plugins[0].config.prefix === "You are a coding agent.", "插件配置没被动");
  ok(JSON.stringify(source.plugins).includes(STOCK), "原对象没被就地改掉（纯函数）");
  const engine = group.config[0];
  ok(engine.config && typeof engine.config === "object" && Number(engine.config.thresholdRatio) > 0, "引擎配置一起带过去：" + JSON.stringify(engine.config).slice(0, 80));
  const again = mod.rewriteDefinition(out.definition, {});
  ok(again.changed === false, "再扫一次不重复换");
}

console.log("4. 选择器：true / false / 只接管列出的 id");
{
  ok(mod.selectorAllows({}, "redteam") === true, "没配置 = 全接管");
  ok(mod.selectorAllows({ takeoverPresets: false }, "redteam") === false, "关掉 = 不接管");
  ok(mod.selectorAllows({ takeoverPresets: ["standard"] }, "redteam") === false, "数组里没有这个 id = 不接管");
  ok(mod.selectorAllows({ takeoverPresets: ["redteam"] }, "redteam") === true, "数组里有这个 id = 接管");
  ok(mod.selectorAllows({ takeoverPresets: { get: () => false } }, "redteam") === false, "设置项是引用时也能取到真值");
}

console.log("5. 包住注册表：新注册的自定义预设进来就换");
{
  const made = [];
  const registry = {
    definitions: new Map(),
    async register(definition) { made.push(definition); this.definitions.set(definition.id, { config: definition, ready: Promise.resolve() }); return async () => {}; },
    async collect() {},
  };
  const ctx = { inject(names, cb) { cb({ agentPresets: registry }); } };
  ok(mod.installPresetTakeover(ctx, {}) === true, "装上接管");
  await new Promise((r) => setTimeout(r, 5));
  await registry.register(customPreset());
  const last = made[made.length - 1];
  ok(last.plugins.find((p) => p.id === "compaction").config[0].name === OURS, "新注册的预设被换包");
  ok(mod.presetTakeoverStatus().wrapped === true, "状态里记着已经挂上钩子");

  console.log("6. 已注册的预设：检测 → 修复 → 再检测");
  const before = mod.presetTakeoverStatus();
  ok(before.available === true && before.presets.length === 1, "能列出已注册的预设：" + JSON.stringify(before.presets));
  ok(before.presets[0].effective === true, "上一步注册的那个已经是本插件");
  // 直接往注册表里塞一个「没生效」的，模拟先于我们启动的插件。
  const raw = customPreset(); raw.id = "legacy-preset";
  registry.definitions.set("legacy-preset", { config: raw, ready: Promise.resolve() });
  const probe = mod.presetTakeoverStatus();
  const legacy = probe.presets.find((p) => p.id === "legacy-preset");
  ok(legacy && legacy.effective === false, "检测出没生效的那一个");
  const report = await mod.repairPresetTakeover();
  ok(report.checked === 2, "检查了两条：" + report.checked);
  ok(report.patched.length === 1 && report.patched[0].id === "legacy-preset", "只修复了没生效的那一个");
  ok(report.failed.length === 0, "没有失败：" + JSON.stringify(report.failed));
  const after = mod.presetTakeoverStatus();
  ok(after.presets.every((p) => p.effective), "修复后全部生效");
  const second = await mod.repairPresetTakeover();
  ok(second.patched.length === 0, "再点一次没有可修的（幂等）");
}

console.log("7. 接管关掉时只检测不修");
{
  mod.resetPresetTakeover();
  const registry = {
    definitions: new Map(),
    async register(definition) { this.definitions.set(definition.id, { config: definition, ready: Promise.resolve() }); return async () => {}; },
    async collect() {},
  };
  const stale = customPreset(); stale.id = "off-preset";
  registry.definitions.set("off-preset", { config: stale, ready: Promise.resolve() });
  mod.installPresetTakeover({ inject: (n, cb) => cb({ agentPresets: registry }) }, { takeoverPresets: false });
  await new Promise((r) => setTimeout(r, 5));
  const report = await mod.repairPresetTakeover();
  ok(report.patched.length === 0, "关掉接管时不动任何预设");
  ok(report.skipped.includes("off-preset"), "跳过原因记在 skipped 里");
  const st = mod.presetTakeoverStatus();
  ok(st.presets.find((p) => p.id === "off-preset").effective === false, "检测仍然照常报告未接管");
}

console.log("8. 没有注册表的宿主：说清楚，不抛");
{
  mod.resetPresetTakeover();
  const st = mod.presetTakeoverStatus();
  ok(st.available === false && Array.isArray(st.presets), "没有注册表时 available=false");
  const report = await mod.repairPresetTakeover();
  ok(report.unavailable === true, "修复返回 unavailable");
  ok(mod.installPresetTakeover(null, {}) === false, "没有上下文也不抛");
}

console.log("9. 单个开关：关掉换回官方，再开又回来");
{
  mod.resetPresetTakeover();
  const file = process.env.SPINE_PRESET_SWITCH_FILE;
  const registry = {
    definitions: new Map(),
    async register(definition) { this.definitions.set(definition.id, { config: definition, ready: Promise.resolve() }); return async () => {}; },
    async collect() {},
  };
  registry.definitions.set("std", { config: { id: "std", name: "Standard", plugins: [compactionGroup(OURS)] }, ready: Promise.resolve() });
  mod.installPresetTakeover({ inject: (n, cb) => cb({ agentPresets: registry }) }, {});
  await new Promise((r) => setTimeout(r, 5));
  const off = await mod.togglePresetTakeover("std", false);
  ok(off.changed === true, "关掉时改写了定义");
  let st = mod.presetTakeoverStatus().presets.find((p) => p.id === "std");
  ok(st.effective === false && st.off === true, "状态变成未生效 + 已关掉");
  const group = registry.definitions.get("std").config.plugins.find((p) => p.id === "compaction");
  ok(group.config[0].name === STOCK, "组里换回官方压缩");
  ok(group.isolate && group.isolate.compaction === true, "隔离标记没动");
  ok(JSON.parse(readFileSync(file, "utf8")).off.includes("std"), "开关写进了文件：" + readFileSync(file, "utf8").trim());
  const on = await mod.togglePresetTakeover("std", true);
  ok(on.changed === true, "再开又改写一次");
  st = mod.presetTakeoverStatus().presets.find((p) => p.id === "std");
  ok(st.effective === true && st.off === false, "又回到本插件");
  ok(JSON.parse(readFileSync(file, "utf8")).off.length === 0, "文件里的记录清掉了");
}

console.log("10. 重启后开关仍然算数");
{
  await mod.setPresetDisabled("std", true);
  mod.resetPresetTakeover();
  const registry = {
    definitions: new Map(),
    async register(definition) { this.definitions.set(definition.id, { config: definition, ready: Promise.resolve() }); return async () => {}; },
    async collect() {},
  };
  // 模拟重启：磁盘上的定义还是本插件写的（静态覆盖的内置预设就是这种），但用户把它关了。
  registry.definitions.set("std", { config: { id: "std", name: "Standard", plugins: [compactionGroup(OURS)] }, ready: Promise.resolve() });
  mod.installPresetTakeover({ inject: (n, cb) => cb({ agentPresets: registry }) }, {});
  await new Promise((r) => setTimeout(r, 10));
  const group = registry.definitions.get("std").config.plugins.find((p) => p.id === "compaction");
  ok(group.config[0].name === STOCK, "被关掉的预设启动后退回官方");
  const report = await mod.repairPresetTakeover();
  ok(report.patched.length === 0, "点修复也不会把它又换回来");
  ok(mod.presetTakeoverStatus().presets.find((p) => p.id === "std").off === true, "状态里仍然记着是关的");
  await mod.setPresetDisabled("std", false);
}

console.log("11. 换回官方时不带本插件的配置");
{
  const back = mod.restockDefinition({ id: "x", plugins: [compactionGroup(OURS)] }, {});
  const entry = back.definition.plugins[0].config[0];
  ok(back.changed === true && entry.name === STOCK, "引擎行换回官方");
  ok(entry.config === undefined, "不把本插件的旋钮塞给官方引擎");
  ok(back.definition.plugins[0].isolate && back.definition.plugins[0].isolate.compaction === true, "隔离标记原样");
}
console.log("");
console.log("通过 " + pass + " / 失败 " + fail);
if (fail) process.exitCode = 1;