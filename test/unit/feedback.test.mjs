/** 实测反馈：用下一步真实的 cacheReadTokens 给上一刀算账。 */
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };
import { judgeCutFeedback } from "../../src/engine/feedback.js";

console.log("1. 正常命中：没有额外未命中，不判亏");
{
  const r = judgeCutFeedback({ before: 200000, saved: 10000 }, { cacheReadTokens: 185000, inputTokens: 5000 });
  ok(r.expected === 190000, "理论上还在的 prompt = before - saved：" + r.expected);
  ok(r.extraMiss === 5000, "额外未命中 = prompt - 实际命中：" + r.extraMiss);
  ok(r.bad === false, "只差 5k，不判亏");
}

console.log("2. 整段掉缓存：命中 <5% 且额外未命中够大 → 判亏");
{
  const r = judgeCutFeedback({ before: 200000, saved: 10000 }, { cacheReadTokens: 0, inputTokens: 190000 });
  ok(r.missRatio === 1, "missRatio=1");
  ok(r.bad === true, "整段没命中，判亏");
  const half = judgeCutFeedback({ before: 200000, saved: 10000 }, { cacheReadTokens: 100000, inputTokens: 90000 });
  ok(half.bad === false, "命中一半不判亏（只是正常波动）");
}

console.log("3. 小钱不值得停：低于 30k 的地板不触发");
{
  const r = judgeCutFeedback({ before: 20000, saved: 5000 }, { cacheReadTokens: 0, inputTokens: 15000 });
  ok(r.extraMiss === 15000, "额外未命中 15000");
  ok(r.bad === false, "没到 30k 地板 → 不触发暂停");
  const r2 = judgeCutFeedback({ before: 60000, saved: 30000 }, { cacheReadTokens: 0, inputTokens: 30000 });
  ok(r2.extraMiss === 30000, "额外未命中 30k");
  ok(r2.bad === false, "30k < 2×saved(60k) → 不触发（倍数不够）");
}

console.log("4. 边界与空数据");
{
  const zero = judgeCutFeedback({}, {});
  ok(zero.expected === 0 && zero.extraMiss === 0 && zero.bad === false, "空输入不抛错、不判亏");
  const savedZero = judgeCutFeedback({ before: 100000, saved: 0 }, { cacheReadTokens: 0, inputTokens: 100000 });
  ok(savedZero.bad === true, "没省还会丢缓存也算亏（多重 = 0）");
  const noUsage = judgeCutFeedback({ before: 200000, saved: 10000 }, undefined);
  ok(noUsage.bad === true && noUsage.cacheReadTokens === 0, "没有 usage 时按 0 算（调用方会用 skipped 挡掉）");
}

console.log("");
console.log("通过 " + pass + " / 失败 " + fail);