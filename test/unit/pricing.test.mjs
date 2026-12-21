import { resolvePriceProfile, usageCostTokens, FALLBACK_PRICE } from "../../src/engine/pricing.js";
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };
console.log("1. 按模型取价：账单回归、模型价目、未知回退")
{
  const ds = resolvePriceProfile({ provider: "opendesign", model: "deepseek-v4.1-flash-eco-1214" });
  ok(ds.known && ds.sourceKey === "billing" && ds.cacheRead === 0.02 && ds.cacheWrite === 1 && ds.output === 4, "deepseek/opendesign 来自本机账单回归：" + JSON.stringify(ds));
  const glm = resolvePriceProfile({ provider: "SiliconFlow", model: "zai-org/GLM-5.3-Flash" });
  ok(glm.known && glm.sourceKey === "priceList" && glm.cacheRead === 0.2875 && glm.cacheWrite === 1 && glm.output === 3.5, "GLM-5.3-Flash/SiliconFlow 来自模型价目：" + JSON.stringify(glm));
  const dsv4 = resolvePriceProfile({ provider: "SiliconFlow", model: "deepseek-ai/DeepSeek-V4-Flash" });
  ok(dsv4.known && dsv4.cacheRead === 0.1 && dsv4.cacheWrite === 1 && dsv4.output === 3, "DeepSeek-V4-Flash/SiliconFlow 0.1×/1×/3×：" + JSON.stringify(dsv4));
  const v32 = resolvePriceProfile({ provider: "allgpt", model: "deepseek-v3.2" });
  ok(v32.known && v32.cacheRead === 0 && v32.cacheWrite === 1 && v32.output === 1.5, "deepseek-v3.2/allgpt 缓存读 0×/输出 1.5×：" + JSON.stringify(v32));
  const loomyGlm = resolvePriceProfile({ provider: "loomy", model: "GLM-5.3-Flash" });
  ok(loomyGlm.known && loomyGlm.sourceKey === "billing" && loomyGlm.cacheRead === 0.02, "同模型不同渠道不误套价目：loomy GLM 用账单回归 0.02×");
  const unknown = resolvePriceProfile({ provider: "acme", model: "unknown-x" });
  ok(!unknown.known && unknown.sourceKey === "fallback" && unknown.cacheRead === FALLBACK_PRICE.cacheRead && unknown.cacheWrite === 1 && unknown.output === 4, "未知模型回退 0.1×/1×/4×：" + JSON.stringify(unknown));
}
console.log("2. usage 四项分别计价")
{
  const glm = resolvePriceProfile({ provider: "SiliconFlow", model: "zai-org/GLM-5.3-Flash" });
  const cost = usageCostTokens({ inputTokens: 1000, cacheReadTokens: 5000, cacheWriteTokens: 200, outputTokens: 100 }, glm);
  ok(Math.abs(cost - 2987.5) < 1e-6, "GLM：输入 1000×1 + 缓存读 5000×0.2875 + 缓存写 200×1 + 输出 100×3.5 = 2987.5，实得 " + cost);
  const unknown = resolvePriceProfile({});
  const cost2 = usageCostTokens({ inputTokens: 1000, cacheReadTokens: 5000, cacheWriteTokens: 200, outputTokens: 100 }, unknown);
  ok(Math.abs(cost2 - 2100) < 1e-6, "未知回退：1000 + 500 + 200 + 400 = 2100，实得 " + cost2);
}
console.log("\n通过 " + pass + " / 失败 " + fail);
process.exit(fail ? 1 : 0);