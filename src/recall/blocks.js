import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sessionDir, shadowDirectory } from "../engine/shadow.js";
import { readRawToolResult, verifiedRaw } from "../engine/raw.js";
import { hasPruneMarker } from "./fallback-store.js";
import { eventBody } from "./log-reader.js";

export const BLOCKS_NAME = "spine-blocks.jsonl";
export const RECALL_MAX_CHARS = 24000;
const MAX_RESULTS = 20;
const bodyCaches = new Map();

export function blocksFile(sid) { return join(sessionDir(shadowDirectory(), sid), BLOCKS_NAME); }

export function recordBlock(sid, block) {
  if (!sid || !block || !block.id) return false;
  try {
    const dir = sessionDir(shadowDirectory(), sid);
    mkdirSync(dir, { recursive: true });
    const { sid: _ignored, ...rest } = block;
    appendFileSync(blocksFile(sid), JSON.stringify({ v: 1, sid, ...rest }) + "\n", "utf8");
    return true;
  } catch { return false; }
}

export function loadBlocks(sid) {
  if (!sid) return [];
  const file = blocksFile(sid);
  if (!existsSync(file)) return [];
  let text = "";
  try { text = readFileSync(file, "utf8"); } catch { return []; }
  const byId = new Map();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let block; try { block = JSON.parse(line); } catch { continue; }
    if (!block || typeof block.id !== "string" || !Number.isFinite(Number(block.startSeq))) continue;
    byId.set(block.id, block);
  }
  return [...byId.values()].sort((a, b) => Number(a.startSeq) - Number(b.startSeq));
}

// 合并块（中刀）或界面切分点的 startSeq/endSeq 不一定是实际 seq 包络：以块里列出的 seqs 为准。
export function seqRangeOf(block) {
  const listed = Array.isArray(block?.seqs) ? block.seqs.map(Number).filter(Number.isFinite) : [];
  const sorted = [...new Set(listed)].sort((a, b) => a - b);
  if (!sorted.length) {
    const lo = Number(block?.startSeq) || 0, hi = Number(block?.endSeq) || 0;
    return { min: lo, max: hi, seqs: lo <= hi && (lo || hi) ? [lo] : [] };
  }
  return { min: sorted[0], max: sorted[sorted.length - 1], seqs: sorted };
}

export function bodyReader(sid, backend, readBody) {
  if (typeof readBody === "function") return readBody;
  let log = "";
  let reader = null;
  try { log = backend?.logPath?.(sid) || ""; reader = backend?.reader || null; } catch {}
  const dir = sessionDir(shadowDirectory(), sid);
  const cache = log && reader ? (bodyCaches.get(sid) || (bodyCaches.set(sid, new Map()), bodyCaches.get(sid))) : null;
  return (seq, block) => {
    if (cache && typeof cache.get(seq) === "string") return cache.get(seq);
    let text = null;
    if (log && reader) {
      try { text = typeof reader.readRecallBySeq === "function" ? reader.readRecallBySeq(log, seq) : reader.readBySeq(log, seq); } catch {}
    }
    if (typeof text === "string" && !hasPruneMarker(text)) {
      if (cache && text) { if (cache.size >= 4000) cache.clear(); cache.set(seq, text); }
      return text;
    }
    const id = block?.toolIds?.[seq];
    if (id) {
      try {
        const raw = readRawToolResult({ dir, toolCallId: id, seq });
        const verified = verifiedRaw(raw);
        if (verified?.ok) {
          if (cache) { if (cache.size >= 4000) cache.clear(); cache.set(seq, verified.text); }
          return verified.text;
        }
      } catch {}
    }
    return typeof text === "string" ? text : null;
  };
}

const STOP_BIGRAMS = new Set([
  "的了", "这个", "那个", "什么", "怎么", "哪些", "一下", "我们", "你们", "可以", "没有", "有没有", "是不是", "以及", "或者",
  "关于", "这篇", "需要", "进行", "使用", "通过", "如果", "因为", "所以", "但是", "然后", "已经", "还是", "一个",
  "就是", "不是", "如何", "帮我", "给我", "看看", "知道", "问题",
].map((w) => w.toLowerCase()));
const STOP_CHARS = /[的了了吗呢吧啊嘛呀是在和有和与就都而及很更最又也还其或被把对于以]/;

export function analyzeQuery(query) {
  const raw = String(query || "");
  const byText = new Map();
  const add = (text, weight, strong = true) => {
    const t = String(text || "").toLowerCase().trim();
    if (!t || t.length < 2) return;
    const prev = byText.get(t);
    if (!prev || weight > prev.weight) byText.set(t, { text: t, weight, strong });
  };
  let rest = raw;
  rest = rest.replace(/10\.\d{4,9}\/[A-Za-z0-9._;()/-]+/gi, (m) => {
    const clean = m.replace(/[.,;)\]]+$/, "");
    add(clean, 16, true);
    return " ";
  });
  rest = rest.replace(/\barXiv[:：\s]*(\d{4}\.\d{4,5}(?:v\d+)?)/gi, (_m, id) => {
    add("arxiv:" + id, 14, true);
    add(id, 14, true);
    return " ";
  });
  rest = rest.replace(/["“「『]([^"”」』\n]{2,90})["”」』]/g, (_m, phrase) => {
    add(phrase.trim(), 13, true);
    return " ";
  });
  const tokens = rest.split(/[\s,，。！？!?：:；;、（）()\[\]【】"“”'‘’…—·|<>+=*~]+/u);
  for (const tokRaw of tokens) {
    const tok = tokRaw.trim();
    if (!tok) continue;
    if (/^https?:\/\//i.test(tok)) {
      add(tok.replace(/[.,;)\]]+$/, ""), 12, true);
      continue;
    }
    if (/[a-zA-Z]/.test(tok) && /[/\\._-]/.test(tok) && tok.length >= 4) add(tok, 8, true);
    for (const part of tok.split(/[\/\\]+/)) {
      if (!part) continue;
      if (/^[A-Za-z0-9_]+$/.test(part)) {
        if (part.length >= 2) add(part, part.length >= 4 ? 5 : 3.5, true);
      } else {
        for (const sub of part.match(/[A-Za-z0-9_]+|[\u4e00-\u9fff]+/g) || []) {
          if (/^[A-Za-z0-9_]+$/.test(sub)) { if (sub.length >= 2) add(sub, sub.length >= 4 ? 5 : 3.5, true); continue; }
          pushCjkRun(sub, add);
        }
      }
    }
  }
  const all = [...byText.values()].sort((a, b) => b.weight - a.weight);
  const terms = all.slice(0, 28);
  const strongTerms = terms.filter((t) => t.strong);
  const effective = (strongTerms.length ? strongTerms : terms.slice(0, 10));
  return { terms, effective };
}

function pushCjkRun(run, add) {
  const n = run.length;
  if (n < 2) return;
  if (n <= 5) {
    add(run, n >= 3 ? 6.5 : 6, true);
    if (n >= 4) {
      for (let i = 0; i + 2 <= n; i += 1) {
        const bi = run.slice(i, i + 2);
        if (!STOP_BIGRAMS.has(bi)) add(bi, 1.8, false);
      }
    }
    return;
  }
  let count = 0;
  for (let i = 0; i + 2 <= n && count < 10; i += 1) {
    const bi = run.slice(i, i + 2);
    if (STOP_BIGRAMS.has(bi) || STOP_CHARS.test(bi[0]) || STOP_CHARS.test(bi[1])) continue;
    add(bi, 2.2, false);
    count += 1;
  }
  count = 0;
  for (let i = 0; i + 3 <= n && count < 6; i += 1) {
    const tri = run.slice(i, i + 3);
    if (STOP_CHARS.test(tri[0]) || STOP_CHARS.test(tri[2])) continue;
    add(tri, 3.2, false);
    count += 1;
  }
}

function queryTerms(query) {
  return analyzeQuery(query).terms.map((t) => t.text);
}

function termCount(hayLower, termLower) {
  if (!termLower) return 0;
  let pos = 0, score = 0;
  while ((pos = hayLower.indexOf(termLower, pos)) !== -1) { score += 1; pos += termLower.length; }
  return score;
}

function bestWindow(text, termWeights, width = 200) {
  const lower = text.toLowerCase();
  const matches = [];
  for (const t of termWeights) {
    if (!t.text) continue;
    let pos = 0, c = 0;
    while ((pos = lower.indexOf(t.text, pos)) !== -1 && c < 200) {
      matches.push({ pos, weight: t.weight });
      pos += Math.max(1, t.text.length);
      c += 1;
    }
  }
  if (!matches.length) return text.replace(/\s+/g, " ").trim().slice(0, width);
  matches.sort((a, b) => a.pos - b.pos);
  let bestStart = matches[0].pos, bestSum = -1;
  for (let i = 0; i < matches.length; i += 1) {
    let sum = 0;
    for (let j = i; j < matches.length && matches[j].pos < matches[i].pos + width - 30; j += 1) sum += matches[j].weight;
    if (sum > bestSum) { bestSum = sum; bestStart = matches[i].pos; }
  }
  const start = Math.max(0, bestStart - Math.floor(width / 4));
  const raw = text.slice(start, start + width);
  return (start > 0 ? "…" : "") + raw.replace(/\s+/g, " ").trim() + (start + width < text.length ? "…" : "");
}

function snippetAround(text, terms, width = 180) {
  const tw = (terms || []).map((t) => typeof t === "string" ? { text: t.toLowerCase(), weight: t.length >= 4 ? 5 : 2 } : t);
  return bestWindow(text, tw, width);
}

export function searchBlocks(sid, query, { limit = 5, backend, readBody, startSeq, endSeq } = {}) {
  const { terms, effective } = analyzeQuery(query);
  const allBlocks = loadBlocks(sid);
  const hasLo = startSeq !== undefined && startSeq !== null && Number.isFinite(Number(startSeq));
  const hasHi = endSeq !== undefined && endSeq !== null && Number.isFinite(Number(endSeq));
  const loBound = hasLo ? Number(startSeq) : 0, hiBound = hasHi ? Number(endSeq) : Number.MAX_SAFE_INTEGER;
  const blocks = (hasLo || hasHi) ? allBlocks.filter((b) => { const r = seqRangeOf(b); return r.min <= hiBound && r.max >= loBound; }) : allBlocks;
  const read = bodyReader(sid, backend, readBody);
  const max = Math.min(MAX_RESULTS, Math.max(1, Number(limit) || 5));
  if (!terms.length) {
    return blocks.slice().sort((a, b) => b.startSeq - a.startSeq).slice(0, max).map((block) => ({ block, score: 0, hits: [] }));
  }
  const prepared = [];
  const df = new Map(terms.map((t) => [t.text, 0]));
  for (const block of blocks) {
    const card = String(block.cardText || "");
    const cardLower = card.toLowerCase();
    const cardTermHits = new Map();
    for (const t of terms) {
      const c = termCount(cardLower, t.text);
      if (c) cardTermHits.set(t.text, c);
    }
    const seqStats = [];
    const blockMatched = new Set(cardTermHits.keys());
    const { seqs } = seqRangeOf(block);
    for (const seq of seqs) {
      if ((hasLo || hasHi) && (seq < loBound || seq > hiBound)) continue;
      const text = read(seq, block);
      if (typeof text !== "string" || !text) continue;
      const lower = text.toLowerCase();
      const termHits = new Map();
      for (const t of terms) {
        const c = termCount(lower, t.text);
        if (c) { termHits.set(t.text, c); blockMatched.add(t.text); }
      }
      if (termHits.size) seqStats.push({ seq, text, termHits });
    }
    for (const t of terms) if (blockMatched.has(t.text)) df.set(t.text, (df.get(t.text) || 0) + 1);
    prepared.push({ block, card, cardTermHits, seqStats, blockMatched });
  }
  const N = Math.max(1, blocks.length);
  const idf = (t) => 0.5 + Math.log(1 + (N + 1) / ((df.get(t.text) || 0) + 1));
  const segValue = (termHits) => {
    let wsum = 0, rawTotal = 0;
    for (const t of terms) {
      const c = termHits.get(t.text);
      if (!c) continue;
      wsum += t.weight * idf(t);
      rawTotal += c;
    }
    return wsum * (1 + 0.12 * Math.log(1 + rawTotal));
  };
  const matches = [];
  for (const p of prepared) {
    const { block, card, cardTermHits, seqStats } = p;
    const matchedTerms = terms.filter((t) => p.blockMatched.has(t.text));
    const strongMatched = matchedTerms.filter((t) => t.strong).length;
    const wMatched = matchedTerms.reduce((s, t) => s + t.weight, 0);
    if (strongMatched === 0 && (matchedTerms.length < 2 || wMatched < 5)) continue;
    const cardVal = cardTermHits.size ? segValue(cardTermHits) * 2 : 0;
    const scoredSeqs = seqStats.map((s) => ({ ...s, val: segValue(s.termHits) })).sort((a, b) => (b.val - a.val) || (a.seq - b.seq));
    let seqSum = 0;
    scoredSeqs.forEach((s, idx) => { seqSum += idx < 8 ? s.val : s.val * 0.15; });
    const matchedEffective = effective.filter((t) => p.blockMatched.has(t.text)).length;
    const coverage = effective.length ? matchedEffective / effective.length : 0;
    const score = Math.max(1, Math.round((cardVal + seqSum) * (0.55 + 0.9 * coverage) * 3));
    const tw = terms.map((t) => ({ text: t.text, weight: t.weight * idf(t) }));
    const hits = [];
    if (cardTermHits.size && card) hits.push({ seq: seqRangeOf(block).min, kind: "summary", snippet: snippetAround(card, tw, 200), val: cardVal });
    for (const s of scoredSeqs.slice(0, 12)) {
      hits.push({ seq: s.seq, kind: "original", snippet: bestWindow(s.text, tw, 220), val: s.val });
    }
    matches.push({ block, score, hits, matchedCount: matchedTerms.length, queryTermCount: terms.length });
  }
  matches.sort((a, b) => (b.score - a.score) || (b.block.startSeq - a.block.startSeq));
  return matches.slice(0, max);
}
export function formatSearchResult(sid, query, matches) {
  const allBlocks = loadBlocks(sid);
  if (!matches.length) return "没有在当前会话的压缩块里找到 " + JSON.stringify(String(query || "")) + "。" + (allBlocks.length ? "可以换个关键词（如 DOI、论文标题中的连续词或更少的关键词），或用 spine_search 空查询列出最近的压缩块。" : "当前会话还没有记录任何压缩块（索引只覆盖安装本版本之后的切刀）。");
  const lines = ["本会话共 " + allBlocks.length + " 个压缩块，匹配 " + matches.length + " 个："];
  for (const { block, score, hits, matchedCount, queryTermCount } of matches) {
    const range = seqRangeOf(block);
    const covText = matchedCount && queryTermCount ? " · 命中词 " + matchedCount + "/" + queryTermCount : "";
    lines.push("- block " + String(block.id).slice(0, 8) + " · seq " + range.min + "–" + range.max + " · " + (block.knife || "?") + " · " + Number(block.tokens || 0).toLocaleString() + " token · score " + score + covText);
    if (block.cardText) lines.push("  摘要: " + snippetAround(String(block.cardText), queryTerms(query), 200));
    for (const hit of hits.filter((h) => h.kind === "original").slice(0, 3)) lines.push("  原文 seq " + hit.seq + ": " + hit.snippet);
  }
  const first = matches[0];
  const firstId = String(first.block.id).slice(0, 8);
  const firstOrig = first.hits.find((h) => h.kind === "original");
  const narrowHint = firstOrig
    ? "spine_recall({blockId: '" + firstId + "', startSeq: " + firstOrig.seq + ", endSeq: " + firstOrig.seq + "})"
    : "spine_recall({blockId: '" + firstId + "'})";
  lines.push("要原文细节：最相关片段用 " + narrowHint + "；按 seq 区间回读用 startSeq/endSeq（保留整段上下文）；单条超长 PDF 加 query: \"关键词\" 只取命中段落。");
  return lines.join("\n");
}
function excerptWindows(body, terms, budget) {
  const tw = terms.filter((t) => t.weight >= 1.8);
  const lower = body.toLowerCase();
  const positions = [];
  for (const t of tw) {
    let pos = 0, c = 0;
    while ((pos = lower.indexOf(t.text, pos)) !== -1 && c < 400) { positions.push({ pos, w: t.weight }); pos += Math.max(1, t.text.length); c += 1; }
  }
  if (!positions.length) return null;
  positions.sort((a, b) => a.pos - b.pos);
  const centers = positions.map((p) => {
    let score = 0;
    for (const q of positions) if (Math.abs(q.pos - p.pos) <= 700) score += q.w;
    return { pos: p.pos, score };
  }).sort((a, b) => b.score - a.score);
  const maxWindows = Math.max(1, Math.min(6, Math.floor(budget / 1400)));
  const picked = [];
  const half = Math.floor(Math.max(700, budget / maxWindows) / 2);
  for (const c of centers) {
    if (picked.length >= maxWindows) break;
    if (picked.some((p) => Math.abs(p - c.pos) < half * 1.5)) continue;
    picked.push(c.pos);
  }
  picked.sort((a, b) => a - b);
  const per = Math.max(400, Math.floor(budget / Math.max(1, picked.length)) - 30);
  const out = [];
  let lastEnd = -1;
  for (const center of picked) {
    const start = Math.max(0, center - Math.floor(per / 2), lastEnd > 0 ? lastEnd : 0);
    const end = Math.min(body.length, start + per);
    if (end <= start) continue;
    lastEnd = end;
    out.push((start > 0 ? "…" : "") + body.slice(start, end) + (end < body.length ? "…" : ""));
  }
  return out.length ? out.join("\n…[中间省略]…\n") : null;
}

export function recallBlock(sid, { blockId = "", startSeq, endSeq, maxChars = RECALL_MAX_CHARS, query = "" } = {}, { backend, readBody } = {}) {
  const blocks = loadBlocks(sid);
  const wanted = String(blockId || "").trim();
  const hasStart = startSeq !== undefined && startSeq !== null && Number.isFinite(Number(startSeq));
  const hasEnd = endSeq !== undefined && endSeq !== null && Number.isFinite(Number(endSeq));
  let block = wanted ? blocks.find((b) => b.id === wanted || b.id.startsWith(wanted)) : null;
  if (!block && (hasStart || hasEnd)) {
    const lo = hasStart ? Number(startSeq) : 0, hi = hasEnd ? Number(endSeq) : Number.MAX_SAFE_INTEGER;
    block = blocks.find((b) => { const r = seqRangeOf(b); return r.min <= hi && r.max >= lo && r.seqs.some((seq) => seq >= lo && seq <= hi || (r.seqs.length === 0 && lo <= r.max)); }) || null;
  }
  if (!block) return { ok: false, text: wanted ? `未找到压缩块 ${wanted}；可用 spine_search 查当前会话已有的块。` : "需要 blockId（spine_search 的结果里有）或 startSeq/endSeq。" };
  const all = seqRangeOf(block);
  const lo = Math.max(all.min, hasStart ? Number(startSeq) : all.min);
  const hi = Math.min(all.max, hasEnd ? Number(endSeq) : all.max);
  if (!(lo <= hi)) return { ok: false, text: "seq 范围为空或超出该块。" };
  const seqs = all.seqs.filter((seq) => seq >= lo && seq <= hi);
  if (!seqs.length) return { ok: false, text: "seq 范围为空或超出该块。" };
  const read = bodyReader(sid, backend, readBody);
  const cap = Math.min(120000, Math.max(2000, Number(maxChars) || RECALL_MAX_CHARS));
  const qTerms = query ? analyzeQuery(query).terms : [];
  const parts = [];
  const missingSeqs = [];
  const excerptedSeqs = [];
  const partialSeqs = [];
  let used = 0;
  let truncated = false;
  let lastSeq = null;
  let nextSeq = null;
  for (let index = 0; index < seqs.length; index += 1) {
    const seq = seqs[index];
    const body = read(seq, block);
    if (typeof body !== "string" || !body) { missingSeqs.push(seq); continue; }
    const header = "[seq " + seq + "]\n";
    const room = cap - used - header.length;
    if (room <= 0) { truncated = true; nextSeq = seq; break; }
    if (body.length <= room) {
      parts.push(header + body);
      used += header.length + body.length;
      lastSeq = seq;
      continue;
    }
    truncated = true;
    lastSeq = seq;
    if (qTerms.length && room >= 500) {
      const ex = excerptWindows(body, qTerms, Math.max(450, room - 40));
      if (ex) {
        parts.push(header + ex);
        used += header.length + ex.length;
        excerptedSeqs.push(seq);
        nextSeq = seqs[index + 1] !== undefined ? seqs[index + 1] : null;
        continue;
      }
    }
    const piece = body.slice(0, room);
    partialSeqs.push(seq);
    parts.push(header + piece);
    used += header.length + piece.length;
    nextSeq = seqs[index + 1] !== undefined ? seqs[index + 1] : null;
    break;
  }
  const where = block.id.slice(0, 8) + " (" + (block.knife || "?") + ", seq " + all.min + "–" + all.max + ", " + Number(block.tokens || 0).toLocaleString() + " token）";
  if (!parts.length) return { ok: false, text: "块 " + where + " 的原文暂时读不到（会话日志不在了，且没有原始备份）。摘要仍在：\n" + String(block.cardText || "").slice(0, 2000) };
  const notes = [];
  if (truncated) {
    if (partialSeqs.length) {
      const pSeq = partialSeqs[0];
      const afterP = seqs[seqs.indexOf(pSeq) + 1] ?? pSeq;
      notes.push("只恢复了前 " + used + " 字符（到 seq " + lastSeq + "，其中 seq " + pSeq + " 在预算处截断、后半未显示）。要继续后面的 seq 用 startSeq/endSeq 设 startSeq=" + afterP + "；若要 seq " + pSeq + " 这条本身的后半段，请调大 maxChars（最大 120000）重读或用 query 参数定位关键词，避免只改 startSeq=" + pSeq + " 后从头重读。");
    } else if (excerptedSeqs.length) {
      const exRange = excerptedSeqs[0];
      notes.push("只恢复了前 " + used + " 字符预算内的命中片段（到 seq " + lastSeq + "，共 " + excerptedSeqs.length + " 条长消息按 query 摘录，中间以 …[中间省略]… 标出，非连续全文）。后续事件从 startSeq/endSeq 设 startSeq=" + (nextSeq ?? seqs[seqs.length - 1]) + " 继续；要看某条完整原文用 startSeq=" + exRange + "&endSeq=" + exRange + "&maxChars=120000（不带 query）。还有内容未显示。");
    } else {
      const continueAt = nextSeq !== null && nextSeq !== undefined ? "；下一段可从 startSeq=" + nextSeq + " 开始" : "";
      notes.push("只恢复了前 " + used + " 字符（到 seq " + lastSeq + "）；还有内容未显示。用 startSeq/endSeq 收窄范围" + continueAt + "，或调大 maxChars（最大 120000）后重试。");
    }
  }
  if (missingSeqs.length) {
    const shown = missingSeqs.slice(0, 8).join(", ") + (missingSeqs.length > 8 ? " 等" : "");
    notes.push("另有 " + missingSeqs.length + " 条事件读不到原文（seq " + shown + "）；其余已恢复，摘要仍在。");
  }
  const note = notes.length ? "\n\n[" + notes.join(" ") + "]" : "";
  return { ok: true, text: "原文块 " + where + "，恢复了 seq " + lo + "–" + hi + " 中 " + parts.length + " 条：\n\n" + parts.join("\n\n") + note };
}

export function sessionIdOfExec(exec) {
  const a = exec?.agent || {};
  return String(exec?.sessionId || a?.session?.id || exec?.session?.id || a?.sessionId || a?.id || "").trim();
}
