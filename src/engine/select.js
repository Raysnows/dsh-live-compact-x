const BONUS = [
  { re: /失败|错误|报错|异常|超时|中止|traceback|exception|failed|error|abort/i, w: 3 },
  { re: /必须|不要|不能|只能|永远|一律|记得|要求|约束|must|never|always|should not/i, w: 4 },
  { re: /[A-Za-z]:\\|\/(?:usr|home|tmp|etc)\/|\.(?:js|mjs|ts|tsx|json|yml|yaml|md|ps1|py)\b/i, w: 2.5 },
  { re: /\b(?:npm|npx|pnpm|git|node|curl|pwsh|powershell|dsh|python|pytest)\b/i, w: 2 },
  { re: /\b\d+(?:\.\d+)?\s*(?:k|m|ms|s|%|token|tokens|字符|字节|次|刀|行|个)\b/i, w: 1.5 },
  { re: /待办|未完成|下一步|TODO|FIXME|next step|remaining/i, w: 1.5 },
  { re: /10\.\d{4,9}\/|arXiv|\bPMID\b|显著(?:性|差异)|置信区间|效应量|样本量|\bp\s*[<=>]\s*0?\.\d+|Table\s*\d|表\s*\d|图\s*\d/i, w: 2.5 },
  { re: /exit code|退出码|status\s*[:=]\s*\d{3}|\b40[0-9]\b|\b50[0-9]\b/i, w: 2 },
];

const NUMBER_FACT = /\b\d{3,}\b/;
const CJK = /[\u4e00-\u9fff]/g;

export function lineValue(text) {
  const line = String(text || "");
  if (!line.trim()) return 0;
  let value = 1;
  for (const rule of BONUS) if (rule.re.test(line)) value += rule.w;
  if (NUMBER_FACT.test(line)) value += 0.5;
  const lengthPenalty = line.length > 240 ? 1 + (line.length - 240) / 600 : 1;
  return value / lengthPenalty;
}

export function tokensOf(text) {
  const line = String(text || "").toLowerCase();
  const out = new Set();
  for (const word of line.match(/[a-z0-9_\-]{3,}/g) || []) out.add(word);
  const cjk = line.match(CJK) || [];
  if (cjk.length >= 2) for (let i = 0; i + 1 < cjk.length; i++) out.add(cjk[i] + cjk[i + 1]);
  return out;
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const token of small) if (big.has(token)) shared += 1;
  return shared / (a.size + b.size - shared);
}

export function selectLines(items, options = {}) {
  const budget = Math.max(0, Number(options.budget) || 0);
  const alpha = Number.isFinite(options.alpha) ? options.alpha : 0.6;
  const lambda = Number.isFinite(options.lambda) ? options.lambda : 0.5;
  const list = (items || []).filter((item) => item && String(item.text || "").trim());
  const picked = new Set();
  const tokens = new Map();
  const tokenOf = (index) => {
    if (!tokens.has(index)) tokens.set(index, tokensOf(list[index].text));
    return tokens.get(index);
  };
  let used = 0;

  let requiredDropped = 0;
  const requiredOrder = list
    .map((item, index) => ({ index, cost: item.text.length, density: lineValue(item.text) / Math.pow(Math.max(1, item.text.length), alpha) }))
    .filter((item) => list[item.index].required)
    .sort((a, b) => b.density - a.density);
  for (const item of requiredOrder) {
    if (used + item.cost > budget) { requiredDropped += 1; continue; }
    picked.add(item.index); used += item.cost;
  }

  const candid = [];
  for (let i = 0; i < list.length; i++) {
    if (picked.has(i)) continue;
    const cost = list[i].text.length;
    if (cost === 0) continue;
    candid.push({ index: i, cost, density: lineValue(list[i].text) / Math.pow(cost, alpha) });
  }
  candid.sort((a, b) => b.density - a.density);

  for (const item of candid) {
    if (used + item.cost > budget) continue;
    let similarity = 0;
    const mine = tokenOf(item.index);
    for (const chosen of picked) {
      const sim = jaccard(mine, tokenOf(chosen));
      if (sim > similarity) similarity = sim;
    }
    if (similarity >= 0.6) continue;
    if (similarity > 0 && 1 - lambda * similarity < 0.35) continue;
    picked.add(item.index);
    used += item.cost;
  }

  return {
    kept: [...picked].sort((a, b) => a - b),
    used,
    dropped: list.length - picked.size,
    requiredDropped,
  };
}
