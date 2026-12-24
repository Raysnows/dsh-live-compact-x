import { readSettings, stopLineFor, engineConfig } from "../../src/config/settings.js";
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL " + n + " " + x); } };
process.env.SPINE_SETTINGS_FILE = "D:\\deepseek-workspaces\\work\\tmp\\nonexistent-spine-settings.json";
const d = readSettings({}, {});
ok(d.deepCutAbove === 0, "中刀默认关闭", String(d.deepCutAbove));
ok(d.bigGate === 650000, "bigGate 默认 650k", String(d.bigGate));
ok(d.minNetGain === 3000, "净收益门槛默认 3k", String(d.minNetGain));
ok(d.burstCuts === 3, "连切默认 3", String(d.burstCuts));
ok(d.officialAbove === 0, "大刀主动交接默认关", String(d.officialAbove));
// 本地脚本版本：默认新（1），旧行为靠 0 切回；环境变量能覆盖。
ok(d.scriptEngine === 1, "本地脚本默认用新版", String(d.scriptEngine));
const stable = readSettings({}, { SPINE_SCRIPT_ENGINE: "0" });
ok(stable.scriptEngine === 0, "环境变量可切回稳定版", String(stable.scriptEngine));
const e = readSettings({}, { SPINE_BIG_GATE: "500000", SPINE_DEEP_CUT_ABOVE: "200000" });
ok(e.bigGate === 500000 && e.deepCutAbove === 200000, "环境变量可覆盖");
ok(d.mergeMaxSpan === 4 && d.mergeBreakEven === 2, "中刀窗口默认 4 × chunkMax、盈亏上限 2", String(d.mergeMaxSpan));
const f = readSettings({}, { SPINE_MERGE_MAX_SPAN: "6" });
ok(f.mergeMaxSpan === 6, "中刀窗口可用环境变量调", String(f.mergeMaxSpan));
// 收尾停止线不得低于小刀一刀上限：比一刀还低，等于把同一刀拆成两刀。
ok(stopLineFor({ keepRoundTokens: 48000, chunkMax: 32000 }) === 48000, "停止线高于一刀上限时用它自己");
ok(stopLineFor({ keepRoundTokens: 8000, chunkMax: 32000 }) === 32000, "停止线低于一刀上限时抬到一刀上限");
ok(stopLineFor({ keepRoundTokens: 96000, chunkMax: 128000 }) === 128000, "一刀上限比它大时按一刀上限兜底");
ok(stopLineFor({}) === 0 && stopLineFor(null) === 0, "空设置不抛错");
console.log("engineConfig 不把旧版 compactionRetries 传给 DSH 0.4");
{
  const cfg = engineConfig({ thresholdRatio: 0.7, auto: true, compactionRetries: 3 }, {});
  ok(!("compactionRetries" in cfg), "DSH 0.4 白名单不收 compactionRetries（已删）");
  ok(cfg.thresholdRatio === 0.7 && cfg.auto === true, "其它设置原样保留");
}

console.log("\n通过 " + pass + " / 失败 " + fail);
if (fail) process.exitCode = 1;