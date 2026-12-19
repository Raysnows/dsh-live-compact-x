import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sessionDir, shadowDirectory } from "../engine/shadow.js";
import { readRawToolResult, verifiedRaw } from "../engine/raw.js";
import { hasPruneMarker } from "./fallback-store.js";
import { eventBody } from "./log-reader.js";

export const BLOCKS_NAME = "spine-blocks.jsonl";
export const RECALL_MAX_CHARS = 24000;
const MAX_RESULTS = 10;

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

export function bodyReader(sid, backend, readBody) {
  if (typeof readBody === "function") return readBody;
  let log = "";
  let reader = null;
  try { log = backend?.logPath?.(sid) || ""; reader = backend?.reader || null; } catch {}
  const dir = sessionDir(shadowDirectory(), sid);
  return (seq, block) => {
    let text = null;
    if (log && reader) { try { text = reader.readBySeq(log, seq); } catch {} }
    if (typeof text === "string" && !hasPruneMarker(text)) return text;
    const id = block?.toolIds?.[seq];
    if (id) {
      try {
        const raw = readRawToolResult({ dir, toolCallId: id, seq });
        const verified = verifiedRaw(raw);
        if (verified?.ok) return verified.text;
      } catch {}
    }
    return typeof text === "string" ? text : null;
  };
}

function queryTerms(query) {
  return [...new Set(String(query || "").toLowerCase().split(/[\s,，。;；、]+/u).map((x) => x.trim()).filter((x) => x.length >= 1))].slice(0, 8);
}
function countHits(text, terms) {
  const hay = text.toLowerCase();
  let score = 0;
  for (const term of terms) { let pos = 0; while ((pos = hay.indexOf(term, pos)) !== -1) { score += 1; pos += term.length; } }
  return score;
}
function snippetAround(text, terms, width = 140) {
  const lower = text.toLowerCase();
  let at = -1;
  for (const term of terms) { const pos = lower.indexOf(term); if (pos >= 0 && (at < 0 || pos < at)) at = pos; }
  if (at < 0) return text.replace(/\s+/g, " ").trim().slice(0, width);
  const start = Math.max(0, at - Math.floor(width / 3));
  return (start > 0 ? "…" : "") + text.slice(start, start + width).replace(/\s+/g, " ").trim() + (start + width < text.length ? "…" : "");
}

export function searchBlocks(sid, query, { limit = 5, backend, readBody } = {}) {
  const terms = queryTerms(query);
  const blocks = loadBlocks(sid);
  const read = bodyReader(sid, backend, readBody);
  const max = Math.min(MAX_RESULTS, Math.max(1, Number(limit) || 5));
  const matches = [];
  for (const block of blocks) {
    const card = String(block.cardText || "");
    let score = card ? countHits(card, terms) * 2 : 0;
    const hits = [];
    if (!terms.length) {
      matches.push({ block, score: 0, hits: [] });
      continue;
    }
    if (card && countHits(card, terms) > 0) hits.push({ seq: Number(block.startSeq), kind: "summary", snippet: snippetAround(card, terms, 180) });
    for (const seq of Array.isArray(block.seqs) ? block.seqs : []) {
      const text = read(seq, block);
      if (typeof text !== "string" || !text) continue;
      const n = countHits(text, terms);
      if (!n) continue;
      score += n;
      if (hits.length < 6) hits.push({ seq, kind: "original", snippet: snippetAround(text, terms, 180) });
    }
    if (score > 0 || (!terms.length && matches.length < max)) matches.push({ block, score, hits });
  }
  matches.sort((a, b) => (terms.length ? b.score - a.score : b.block.startSeq - a.block.startSeq));
  return matches.slice(0, max);
}

export function formatSearchResult(sid, query, matches) {
  if (!matches.length) return `没有在当前会话的压缩块里找到 ${JSON.stringify(String(query || ""))}。` + (loadBlocks(sid).length ? "可以换个关键词，或用 spine_search 空查询列出最近的压缩块。" : "当前会话还没有记录任何压缩块（索引只覆盖安装本版本之后的切刀）。");
  const lines = [`本会话共 ${loadBlocks(sid).length} 个压缩块，匹配 ${matches.length} 个：`];
  for (const { block, score, hits } of matches) {
    lines.push(`- block ${String(block.id).slice(0, 8)} · seq ${block.startSeq}–${block.endSeq} · ${block.knife || "?"} · ${Number(block.tokens || 0).toLocaleString()} token · score ${score}`);
    if (block.cardText) lines.push("  摘要: " + snippetAround(String(block.cardText), queryTerms(query), 180));
    for (const hit of hits.filter((h) => h.kind === "original").slice(0, 3)) lines.push(`  原文 seq ${hit.seq}: ${hit.snippet}`);
  }
  lines.push("要原文细节：spine_recall({blockId: \"<前 8 位>\"})；需要缩小范围时带 startSeq / endSeq。");
  return lines.join("\n");
}

export function recallBlock(sid, { blockId = "", startSeq, endSeq, maxChars = RECALL_MAX_CHARS } = {}, { backend, readBody } = {}) {
  const blocks = loadBlocks(sid);
  const wanted = String(blockId || "").trim();
  let block = wanted ? blocks.find((b) => b.id === wanted || b.id.startsWith(wanted)) : null;
  if (!block && (startSeq !== undefined || endSeq !== undefined)) {
    const lo = Number(startSeq ?? 0), hi = Number(endSeq ?? Number.MAX_SAFE_INTEGER);
    block = blocks.find((b) => Number(b.startSeq) <= hi && Number(b.endSeq) >= lo) || null;
  }
  if (!block) return { ok: false, text: wanted ? `未找到压缩块 ${wanted}；可用 spine_search 查当前会话已有的块。` : "需要 blockId（spine_search 的结果里有）或 startSeq/endSeq。" };
  const lo = Math.max(Number(block.startSeq), Number.isFinite(Number(startSeq)) ? Number(startSeq) : Number(block.startSeq));
  const hi = Math.min(Number(block.endSeq), Number.isFinite(Number(endSeq)) && endSeq !== undefined ? Number(endSeq) : Number(block.endSeq));
  if (!(lo <= hi)) return { ok: false, text: "seq 范围为空或超出该块。" };
  const seqs = (Array.isArray(block.seqs) ? block.seqs : []).filter((seq) => seq >= lo && seq <= hi).sort((a, b) => a - b);
  const read = bodyReader(sid, backend, readBody);
  const cap = Math.min(120000, Math.max(2000, Number(maxChars) || RECALL_MAX_CHARS));
  const parts = [];
  let used = 0;
  let truncated = false;
  for (const seq of seqs) {
    const body = read(seq, block);
    if (typeof body !== "string" || !body) continue;
    const header = `[seq ${seq}]\n`;
    const room = cap - used - header.length;
    if (room <= 0) { truncated = true; break; }
    const piece = body.length > room ? body.slice(0, room) : body;
    if (piece.length < body.length) truncated = true;
    parts.push(header + piece);
    used += header.length + piece.length;
    if (truncated) break;
  }
  const where = `${block.id.slice(0, 8)} (${block.knife || "?"}, seq ${block.startSeq}–${block.endSeq}, ${Number(block.tokens || 0).toLocaleString()} token）`;
  if (!parts.length) return { ok: false, text: `块 ${where} 的原文暂时读不到（会话日志不在了，且没有原始备份）。摘要仍在：\n${String(block.cardText || "").slice(0, 2000)}` };
  const note = truncated ? `\n\n[只恢复了前 ${used} 字符；还有内容未显示。用 startSeq/endSeq 收窄范围，或调大 maxChars 后重试。]` : "";
  return { ok: true, text: `原文块 ${where}，恢复了 seq ${lo}–${hi} 中 ${parts.length} 条：\n\n${parts.join("\n\n")}${note}` };
}

export function sessionIdOfExec(exec) {
  const a = exec?.agent || {};
  return String(exec?.sessionId || a?.session?.id || exec?.session?.id || a?.sessionId || a?.id || "").trim();
}
