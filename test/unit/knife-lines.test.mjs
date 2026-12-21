import { normalizeKnifeLines } from "../../src/config/knife-lines.js";
import { readSettings } from "../../src/config/settings.js";
import { mergeEligible } from "../../src/engine/policy.js";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };
process.env.SPINE_SETTINGS_FILE = "D:\\deepseek-workspaces\\work\\tmp\\nonexistent-knife-lines-settings.json";

// 推荐档的 16 项：一刀 32k、收尾 48k、中刀关着（0）、大刀 270k、停切 650k、窗口 4×32k=128k。
const recommended = {
  minTokens: 48000, keepRounds: 3, keepRoundTokens: 48000,
  chunkMin: 8000, chunkMax: 32000, burstCuts: 2, minNetGain: 8000, paybackSteps: 8, spanBandRatio: 0.06,
  officialAbove: 270000, officialCooldownMs: 1200000, bigGate: 650000,
  deepCutAbove: 0, mergeMaxSpan: 4, mergeBreakEven: 2, mergeCooldownMs: 300000,
};
const norm = (extra = {}) => normalizeKnifeLines({ ...recommended, ...extra });

console.log("1. 刀线阶梯本身");
{
  const input = { ...recommended };
  const once = normalizeKnifeLines(input);
  ok(JSON.stringify(once.values) === JSON.stringify(recommended), "推荐档 16 项原样通过刀线阶梯（不改任何值）");
  ok(once.fixes.length === 0, "推荐档没有自动咬合项");
  ok(JSON.stringify(input) === JSON.stringify(recommended), "normalizeKnifeLines 不改入参");
  ok(JSON.stringify(normalizeKnifeLines(once.values).values) === JSON.stringify(once.values), "咬合一次之后再算一次结果稳定");
  ok(JSON.stringify(normalizeKnifeLines({}).values) === "{}", "空对象不抛错、不塞键");
}
{
  const r = norm({ chunkMin: 40000 });
  ok(r.values.chunkMin === 32000 && r.fixes.some((f) => f.name === "chunkMin" && f.from === 40000 && f.to === 32000),
    "一刀下限超过一刀上限 → 压回上限（40000 → 32000）");
  const s = norm({ keepRoundTokens: 20000 });
  ok(s.values.keepRoundTokens === 32000, "收尾线低于一刀上限 → 抬到一刀上限（20k → 32k）");
}
{
  const low = norm({ deepCutAbove: 60000 });
  ok(low.values.deepCutAbove === 80000, "中刀线低于 收尾线+一刀（48k+32k=80k）→ 抬到 80k：" + low.values.deepCutAbove);
  ok(low.values.officialAbove === 270000 && low.values.mergeMaxSpan === 4, "抬高只动中刀线，后面两道线还放得下就不动");
  const mt = norm({ deepCutAbove: 10000, minTokens: 90000 });
  ok(mt.values.deepCutAbove === 90000, "中刀线也不能落在小刀起切线下面 → 抬到 90k：" + mt.values.deepCutAbove);
  const eff = normalizeKnifeLines(low.values);
  ok(eff.fixes.length === 0, "抬完再归一化一次不再有变化（幂等）");
}
{
  const big = norm({ deepCutAbove: 155000, officialAbove: 170000 });
  ok(big.values.officialAbove === 187000, "大刀线比中刀线+一刀还低 → 抬到 187k（155k+32k）：" + big.values.officialAbove);
  ok(big.values.mergeMaxSpan === 1, "中刀窗口只剩刀与刀之间那 32k → 收窄到 1：" + big.values.mergeMaxSpan);
  const gateR = norm({ officialAbove: 280000, bigGate: 250000 });
  ok(gateR.values.bigGate === 280000, "绝对停切线低于大刀线 → 抬到齐平（250k → 280k）");
  ok(gateR.values.mergeMaxSpan === 4, "窗口没被收窄（160k 放得下 4×32k）");
  const gateMid = norm({ deepCutAbove: 120000, officialAbove: 0, bigGate: 50000 });
  ok(gateMid.values.bigGate === 152000, "大刀没开时，停切线要给中刀线留一整刀（50k → 152k）");
  ok(gateMid.values.mergeMaxSpan === 1, "没有大刀线时窗口的上限也按停切线收：32k 放 1 个");
  const bigOnly = norm({ deepCutAbove: 0, officialAbove: 30000 });
  ok(bigOnly.values.officialAbove === 80000, "没开中刀时大刀线也要在收尾线+一刀之上（30k → 80k）");
  ok(bigOnly.values.mergeMaxSpan === 4, "中刀关着时不动中刀窗口");
}
{
  const t = norm({ deepCutAbove: 120000, officialAbove: 200000 });
  ok(t.values.officialAbove === 200000 && t.values.deepCutAbove === 120000, "大刀线 20 万放得下 12 万中刀线 + 一刀 → 原地不动");
  ok(t.values.mergeMaxSpan === 2, "但窗口只能要 80k（20 万−12 万）→ 4 收窄到 2：" + t.values.mergeMaxSpan);
  const none = norm({ deepCutAbove: 0, officialAbove: 0 });
  ok(none.fixes.length === 0 && none.values.mergeMaxSpan === 4, "中刀大刀都没开：刀线阶梯什么都不改");
  ok(JSON.stringify(normalizeKnifeLines(t.values).values) === JSON.stringify(t.values), "各条阶梯修正后的结果也是稳定的");
}

console.log("2. readSettings 发出去的是咬合后的生效值");
{
  const e = readSettings({ chunkMax: 32000, keepRoundTokens: 48000, deepCutAbove: 120000, officialAbove: 200000, bigGate: 650000, mergeMaxSpan: 4, minTokens: 48000 }, {});
  ok(e.mergeMaxSpan === 2, "生效的中刀窗口从 4 收到 2：" + e.mergeMaxSpan);
  ok(e.officialAbove === 200000 && e.deepCutAbove === 120000, "放得下的线不动（大刀 20 万 / 中刀 12 万）");
  const d = readSettings({}, {});
  ok(d.deepCutAbove === 0 && d.officialAbove === 0 && d.keepRoundTokens === 32000, "默认档原样（中刀大刀关着，45 项默认值不变）");
  const wide = readSettings({ chunkMax: 48000, keepRoundTokens: 48000, deepCutAbove: 120000, officialAbove: 270000, bigGate: 650000, minTokens: 48000 }, {});
  ok(wide.mergeMaxSpan === 3, "一刀 48k：窗口只能 (270k−120k)/48k = 3 → " + wide.mergeMaxSpan);
  const raised = readSettings({ chunkMax: 128000, keepRoundTokens: 48000 }, {});
  ok(raised.keepRoundTokens === 128000, "一刀 128k 时收尾线自动抬到 128k：" + raised.keepRoundTokens);
  const small = readSettings({ chunkMin: 20000, chunkMax: 8000 }, {});
  ok(small.chunkMin === 8000, "一刀下限 20k 压着一刀上限 8k 时，下限被压回 8k：" + small.chunkMin);
}

console.log("3. 中刀资格按维护开始时的对话量算，不按小刀切完之后重算");
{
  ok(mergeEligible({ startTokens: 120000, deepCutAbove: 120000 }) === true, "刚好 12 万：够格");
  ok(mergeEligible({ startTokens: 119000, deepCutAbove: 120000 }) === false, "差 1k 没过线：不够格");
  ok(mergeEligible({ startTokens: 121000, deepCutAbove: 120000 }) === true, "12.1 万起切 → 第 0 刀小刀切到 9.5 万，这一轮仍给中刀留机会");
  ok(mergeEligible({ startTokens: 95000, deepCutAbove: 120000 }) === false, "维护开始时就只有 9.5 万：不算（判断必须用开始时的值）");
  ok(mergeEligible({ startTokens: 500000, deepCutAbove: 120000, drain: true }) === true, "收尾（drain）也允许中刀：推荐档维护一开跑就是 drain，旧规则等于永久关闭中刀");
  ok(mergeEligible({ startTokens: 500000, deepCutAbove: 0 }) === false, "中刀关着（0）：不够格");
}

console.log("\n通过 " + pass + " / 失败 " + fail);
if (fail) process.exitCode = 1;
