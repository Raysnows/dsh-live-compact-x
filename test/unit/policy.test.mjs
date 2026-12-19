import { BIG_MIN_GROWTH_TOKENS, BIG_TAIL_KEEP_TOKENS, bigGrowthReady, spanCapFor, cutPolicy, lastPolicyVerdict, resetPolicyVerdict } from "../../src/engine/policy.js";
import { readSettings } from "../../src/config/settings.js";

let pass = 0, fail = 0;
const ok = (c, n, extra = "") => {
  if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL " + n + " " + extra); }
};

console.log("1. 动态刀长：默认关闭时等于常量 chunkMax");
{
  const base = { chunkMin: 1000, chunkMax: 32000, spanBandRatio: 0 };
  ok(spanCapFor({ totalTokens: 900000, settings: base }) === 32000, "ratio=0 -> 32000");
  ok(spanCapFor({ totalTokens: 900000, settings: {} }) === 32000, "空设置 -> 32000");
}
console.log("2. 动态刀长：按上下文比例收放");
{
  const settings = { chunkMin: 1000, chunkMax: 32000, spanBandRatio: 0.06 };
  ok(spanCapFor({ totalTokens: 500000, settings }) === 30000, "500k * 0.06 = 30000");
  ok(spanCapFor({ totalTokens: 60000, settings }) === 3600, "60k * 0.06 = 3600");
  ok(spanCapFor({ totalTokens: 10000, settings }) === 1000, "太小 -> 夹到 chunkMin");
  ok(spanCapFor({ totalTokens: 2000000, settings }) === 32000, "太大 -> 夹到 chunkMax");
  ok(spanCapFor({ totalTokens: 500000, settings: { ...settings, chunkMax: 8000 } }) === 8000, "chunkMax 更小时以它为上限");
}
console.log("3. 回本门槛关闭时，缓存前缀保护与重写预算仍然在");
{
  const settings = { paybackSteps: 0 };
  const v = cutPolicy({ totalTokens: 500000, spanTokens: 30000, cardTokens: 2500, prefixTokens: 200000, settings });
  ok(v.allow === false && v.reason === "rewrite-budget", "一笔重写 272.5k 超过 96k 预算：" + v.reason);
  ok(v.netGain === 27500, "netGain = span - card = " + v.netGain);
  ok(v.rewriteTokens === 272500, "rewrite = 尾巴 + 新卡片（被切掉的段不算重算）= " + v.rewriteTokens);
  const near = cutPolicy({ totalTokens: 500000, spanTokens: 30000, cardTokens: 2500, prefixTokens: 470000, settings });
  ok(near.allow === true, "重写只 2.5k 时放行");
  ok(near.rewriteTokens === 2500, "rewrite 只算尾巴 + 卡片 = " + near.rewriteTokens);
}
console.log("3b. 缓存前缀保护（借上游 1.1.22 的阈值）");
{
  // 上下文 50k（<64k），切点前只有 10k 前缀（<16k）→ 不许动
  const lowPrefix = cutPolicy({ totalTokens: 50000, spanTokens: 20000, cardTokens: 1000, prefixTokens: 10000, settings: { paybackSteps: 0 } });
  ok(lowPrefix.allow === false && lowPrefix.reason === "cache-prefix", "前缀不足 16k → cache-prefix：" + lowPrefix.reason);
  // 前缀 20k 够 16k，但 20k*2 < 21k*3 → 还是不许
  const shortPrefix = cutPolicy({ totalTokens: 50000, spanTokens: 15000, cardTokens: 1000, prefixTokens: 20000, settings: { paybackSteps: 0 } });
  ok(shortPrefix.allow === false && shortPrefix.reason === "cache-prefix", "前缀不够重写的 1.5 倍 → cache-prefix：" + shortPrefix.reason);
  // 上下文 70k（>64k），保护放开
  const warm = cutPolicy({ totalTokens: 70000, spanTokens: 20000, cardTokens: 1000, prefixTokens: 10000, settings: { paybackSteps: 0 } });
  ok(warm.allow === true, "上下文 70k 时前缀保护不启用：" + warm.reason);
  // 刚切过（recent>0）且上下文 70k（<80k）：净省 15k < 20k → repeat-gain
  const repeat = cutPolicy({ totalTokens: 70000, spanTokens: 16000, cardTokens: 1000, prefixTokens: 10000, settings: { paybackSteps: 0 }, recentRewriteTokens: 5000 });
  ok(repeat.allow === false && repeat.reason === "repeat-gain", "刚切过且净省不足 20k → repeat-gain：" + repeat.reason);
  // 上限 96k
  const budget = cutPolicy({ totalTokens: 500000, spanTokens: 20000, cardTokens: 1000, prefixTokens: 470000, settings: { paybackSteps: 0 }, recentRewriteTokens: 93000 });
  ok(budget.allow === false && budget.reason === "rewrite-budget", "93000 + 19000 > 96000 → rewrite-budget：" + budget.reason);
}
console.log("4. 回本门槛：赔本的刀要挡住");
{
  const settings = { paybackSteps: 3 };
  const blocked = cutPolicy({ totalTokens: 500000, spanTokens: 30000, cardTokens: 2500, prefixTokens: 200000, settings });
  ok(blocked.allow === false, "重算 300k / 净赚 27.5k，3 步赚不回 -> 不切");
  ok(Math.abs(blocked.payback - 99.09) < 0.01, "按缓存价折算的回本步数 " + blocked.payback);
  const cheap = cutPolicy({ totalTokens: 500000, spanTokens: 30000, cardTokens: 2500, prefixTokens: 470000, settings });
  ok(cheap.allow === true, "切点已在尾巴上，只剩卡片 2.5k 要重算 -> 0.91 步，允许：" + cheap.payback);
}
console.log("5. 回本门槛：边界与异常输入");
{
  const settings = { paybackSteps: 2 };
  const exact = cutPolicy({ totalTokens: 120000, spanTokens: 20000, cardTokens: 0, prefixTokens: 96000, settings });
  ok(exact.allow === true, "重算 = 净收益×0.1×2（成本口径 2 步）时放行（大于才挡）：" + exact.payback);
  const zero = cutPolicy({ totalTokens: 100000, spanTokens: 1000, cardTokens: 1000, prefixTokens: 0, settings });
  ok(zero.allow === true, "净收益为 0 不触发门槛（交给 minNetGain 管）");
  const empty = cutPolicy({});
  ok(empty.allow === true && empty.rewriteTokens === 0, "空入参不抛错");
}
console.log("6. 判定结果可供日志读取");
{
  resetPolicyVerdict();
  ok(lastPolicyVerdict() === null, "reset 之后为空");
  cutPolicy({ totalTokens: 100000, spanTokens: 5000, cardTokens: 500, prefixTokens: 0, settings: { paybackSteps: 1 } });
  ok(lastPolicyVerdict()?.allow === false, "最近一次判定 = 挡住");
  resetPolicyVerdict();
}
console.log("7. 设置里两个新旋钮默认值 = 关闭（与上游一致）");
{
  process.env.SPINE_SETTINGS_FILE = "D:\\deepseek-workspaces\\work\\tmp\\no-such-spine.json";
  const s = readSettings({});
  ok(s.paybackSteps === 0, "paybackSteps 默认 0");
  ok(s.spanBandRatio === 0, "spanBandRatio 默认 0");
  const on = readSettings({ paybackSteps: "4", spanBandRatio: "0.05" });
  ok(on.paybackSteps === 4 && on.spanBandRatio === 0.05, "字符串也能解析");

  // 1.6.0：键名从 paybackTurns 改成 paybackSteps（单位本来就是步），旧配置照读。
  const legacyConfig = readSettings({ paybackTurns: "5" });
  ok(legacyConfig.paybackSteps === 5, "旧键 paybackTurns 照读：" + legacyConfig.paybackSteps);
  const legacyEnv = readSettings({}, { SPINE_PAYBACK_TURNS: "6" });
  ok(legacyEnv.paybackSteps === 6, "旧环境变量 SPINE_PAYBACK_TURNS 照读：" + legacyEnv.paybackSteps);
  const both = readSettings({ paybackSteps: "2", paybackTurns: "9" });
  ok(both.paybackSteps === 2, "新旧键都在时听新键：" + both.paybackSteps);
  {
    const { makeTemp } = await import("../fixtures/temp.mjs");
    const { writeFileSync, rmSync } = await import("node:fs");
    const { join } = await import("node:path");
    const dir = makeTemp("spine-legacy-");
    const legacyFile = join(dir, "spine-settings.json");
    writeFileSync(legacyFile, JSON.stringify({ paybackTurns: 7 }), "utf8");
    const prior = process.env.SPINE_SETTINGS_FILE;
    process.env.SPINE_SETTINGS_FILE = legacyFile;
    const read = readSettings({});
    process.env.SPINE_SETTINGS_FILE = prior;
    rmSync(dir, { recursive: true, force: true });
    ok(read.paybackSteps === 7, "旧 spine-settings.json 里的 paybackTurns 照读：" + read.paybackSteps);
  }
}

console.log("9. 大刀尾巴预算与增长门槛");
{
  ok(BIG_TAIL_KEEP_TOKENS === 12000 && BIG_MIN_GROWTH_TOKENS === 30000, "默认值：尾巴 12k、增长门槛 30k");
  ok(bigGrowthReady({ conversationTokens: 270000 }) === true, "首次（无上次记录）直接放行");
  ok(bigGrowthReady({ conversationTokens: 270000, lastBigConversationTokens: 250000 }) === false, "增长 20k 不满足 30k → 等等…");
  ok(bigGrowthReady({ conversationTokens: 270000, lastBigConversationTokens: 240000 }) === true, "增长正好 30k 放行");
  ok(bigGrowthReady({ conversationTokens: 270000, lastBigConversationTokens: 270000 }) === false, "零增长拦住");
  ok(bigGrowthReady({ conversationTokens: 100000, lastBigConversationTokens: 90000, minGrowth: 0 }) === true, "minGrowth=0 可关闭门槛");
}

console.log("\n通过 " + pass + " / 失败 " + fail);
process.exit(fail ? 1 : 0);
