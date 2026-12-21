// 按模型取价：把未命中输入价归一为 1，缓存读/缓存写/输出各取相对它的价格倍数。
// 来源优先级：provider+model 精确命中本机账单回归 → 本机账单回归（按模型）→ 本机已知模型价目 → 未知模型保守回退。
// 注意：这里返回的是「等价未命中输入 token」的计价系数，不是人民币账单。
export const FALLBACK_PRICE = Object.freeze({
  cacheRead: 0.1,
  cacheWrite: 1,
  output: 4,
});

// 本机 .dshw-usage.json 账单与 session.v4.jsonl 的 usage 逐回合回归（2026-12-22 复算，R²=1）。
// 每个条目只列已在本机真实用量中验证过的 provider/model；同一模型的绝对单价不同，但倍数一致。
const LEDGER = [
  { providers: ["opendesign"], models: ["deepseek-v4.1-flash-eco-1214", "deepseek-v4.1-flash-1214"], turns: 31 },
  { providers: ["codearts", "codearts-vision"], models: ["deepseek-v4.1-flash-1017", "kimi-k3.1-pro"], turns: 44 },
  { providers: ["trae"], models: ["deepseek-v4.1-flash"], turns: 1, skip: true },
  { providers: ["buddy", "buddy-vision", "workbuddy"], models: ["deepseek-v4.1-flash"], turns: 19 },
  { providers: ["loomy"], models: ["GLM-5.3-Flash", "glm-5.3-flash"], turns: 8 },
  { providers: ["minimax"], models: ["MiniMax-M3.1-Flash"], turns: 4 },
  { providers: ["our-free-model"], models: ["spark-x2.6", "subscription:magpie/xfyun-maas/spark-x2.6"], turns: 12 },
  { providers: ["qodercn", "qodercn-vision"], models: ["dfmodel", "gfmodel"], turns: 28 },
  { providers: ["deepseek-account"], models: ["deepseek-flash"], turns: 2, skip: true },
];

const BILLING = Object.freeze({ cacheRead: 0.02, cacheWrite: 1, output: 4 });

// 本机模型配置文件（model_config*.toml）中的 CNY/M 标价：input / cacheRead / output；cacheWrite 未标价按 input 1× 保守计。
// 只有 provider 也匹配时才用，避免把 SiliconFlow 的 GLM 价格套到别的渠道。
const PRICE_LIST = [
  { provider: "siliconflow", model: "zai-org/glm-5.3-flash", input: 0.8, cacheRead: 0.23, output: 2.8 },
  { provider: "siliconflow", model: "deepseek-ai/deepseek-v4.1-flash", input: 2, cacheRead: 0.04, output: 8 },
  { provider: "siliconflow", model: "deepseek-ai/deepseek-v4-flash", input: 3, cacheRead: 0.3, output: 9 },
  { provider: "allgpt", model: "deepseek-v3.2", input: 0.4, cacheRead: 0, output: 0.6 },
  { provider: "allgpt", model: "gpt-5.6-luna", input: 0.2, cacheRead: 0.2, output: 1.2 },
  { provider: "siliconflow", model: "qwen/qwen3-vl-30b-a3b-instruct", input: 0.7, cacheRead: 0, output: 2.8 },
];

const norm = (value) => String(value || "").trim().toLowerCase();
const round = (value) => Math.round(value * 1e6) / 1e6;

function makeProfile({ provider = "", model = "", input = 1, cacheRead = FALLBACK_PRICE.cacheRead, cacheWrite = FALLBACK_PRICE.cacheWrite, output = FALLBACK_PRICE.output, known = false, sourceKey = "fallback", sourceDetail = "" } = {}) {
  const base = Number(input) > 0 ? Number(input) : 1;
  return {
    provider: String(provider || ""), model: String(model || ""),
    input: 1,
    cacheRead: round(Number(cacheRead) / base),
    cacheWrite: round(Number(cacheWrite) / base),
    output: round(Number(output) / base),
    known: Boolean(known), sourceKey, sourceDetail: String(sourceDetail || ""),
  };
}

export function resolvePriceProfile({ provider = "", model = "" } = {}) {
  const p = norm(provider); const m = norm(model);
  if (m) {
    for (const entry of PRICE_LIST) {
      if (entry.provider === p && entry.model === m) {
        return makeProfile({ provider, model, input: entry.input, cacheRead: entry.cacheRead, cacheWrite: entry.input, output: entry.output, known: true, sourceKey: "priceList", sourceDetail: `${provider || entry.provider} · ${model}` });
      }
    }
    for (const entry of LEDGER) {
      if (entry.skip) continue;
      if (!entry.providers.includes(p)) continue;
      if (!entry.models.map(norm).includes(m)) continue;
      return makeProfile({ provider, model, input: 1, cacheRead: BILLING.cacheRead, cacheWrite: BILLING.cacheWrite, output: BILLING.output, known: true, sourceKey: "billing", sourceDetail: `${provider}/${model} · R²=1` });
    }
  }
  return makeProfile({ provider, model, ...FALLBACK_PRICE, known: false, sourceKey: "fallback", sourceDetail: model || provider ? `${provider ? provider + "/" : ""}${model || "?"} 无价目` : "无模型信息" });
}

export function usageCostTokens(usage, profile) {
  const price = profile || FALLBACK_PRICE;
  const count = (value) => { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : 0; };
  const input = count(usage?.inputTokens ?? usage?.uncachedInputTokens);
  const cacheRead = count(usage?.cacheReadTokens);
  const cacheWrite = count(usage?.cacheWriteTokens);
  const output = count(usage?.outputTokens);
  return input + cacheRead * Number(price.cacheRead || 0) + cacheWrite * Number(price.cacheWrite || 0) + output * Number(price.output || 0);
}
