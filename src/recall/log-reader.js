import { readFileSync, statSync } from "node:fs";
import { zstdDecompressSync } from "node:zlib";

const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);
const SEQ_RE = /^\{"type":"[^"]+","seq":(\d+)/;

function scanFrames(buf) {
  const frames = [];
  let i = buf.indexOf(MAGIC, 0);
  while (i !== -1) { frames.push(i); i = buf.indexOf(MAGIC, i + 1); }
  return frames;
}

function decode(buf, offsets, k) {
  const s = offsets[k], e = offsets[k + 1] ?? buf.length;
  try { return zstdDecompressSync(buf.subarray(s, e)).toString("utf8"); } catch { return null; }
}

export function eventBody(event) {
  const data = event?.data ?? {};
  const message = data.message ?? {};
  const content = message.content ?? data.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) {
    if (typeof data.text === "string") return data.text;
    if (typeof message.text === "string") return message.text;
    return "";
  }
  return content
    .filter((x) => x && typeof x.text === "string")
    .filter((x) => x.type === undefined || ["text", "input_text", "output_text"].includes(x.type))
    .map((x) => x.text)
    .join("\n");
}

// 回查用：保留旧事件里的全部可读内容（正文、推理、工具调用参数、图片引用）。
// 宿主的 readBySeq / eventBody 仍只取正文，供原备份校验等旧语义使用，不改变它们的行为。
export function recallEventBody(event) {
  const data = event?.data ?? {};
  const message = data.message ?? {};
  const content = message.content ?? data.content;
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return eventBody(event);
  const sections = [];
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const type = block.type;
    if (type === "tool-call") {
      const name = block.name ? " " + block.name : "";
      const id = block.id ? " id=" + block.id : "";
      const args = typeof block.arguments === "string" ? block.arguments : JSON.stringify(block.arguments ?? "");
      sections.push("[tool-call" + name + id + "]\n" + args);
      continue;
    }
    if (type === "reasoning" || type === "thinking" || type === "redacted_thinking") {
      const text = typeof block.text === "string" ? block.text : (typeof block.thinking === "string" ? block.thinking : "");
      if (text) sections.push("[reasoning]\n" + text);
      continue;
    }
    if (type === "image") {
      const attachment = block.attachment && typeof block.attachment === "object" ? block.attachment : {};
      const name = block.name || attachment.name || "";
      const mediaType = block.mediaType || attachment.mediaType || "";
      const id = block.attachmentId || attachment.attachmentId || "";
      sections.push("[image " + [name, mediaType, id].filter(Boolean).join(" ") + "]");
      continue;
    }
    if (typeof block.text === "string") sections.push(block.text);
  }
  return sections.join("\n");
}

export class LogReader {
  constructor({ cacheSize = 128, maxFrameBytes = 8 * 1024 * 1024 } = {}) {
    this.cacheSize = cacheSize;
    this.maxFrameBytes = maxFrameBytes;
    this.files = new Map();
    this.cache = new Map(); // "file#frame" -> text
  }

  refresh(file) {
    const st = statSync(file);
    const cur = this.files.get(file);
    if (cur && cur.size === st.size && cur.mtimeMs === st.mtimeMs) return cur;

    const buf = readFileSync(file);
    const frames = scanFrames(buf);
    const reusable = cur && buf.length >= cur.size && frames.length >= cur.frames.length &&
      cur.frames.every((off, i) => frames[i] === off);

    const entry = cur && reusable
      ? { size: st.size, mtimeMs: st.mtimeMs, buf, frames, frameSeqs: cur.frameSeqs, seqToFrame: cur.seqToFrame, indexedTo: cur.indexedTo }
      : { size: st.size, mtimeMs: st.mtimeMs, buf, frames, frameSeqs: new Map(), seqToFrame: new Map(), indexedTo: 0 };

    const from = entry === cur ? Math.max(0, Math.min(entry.indexedTo, frames.length - 1)) : 0;
    if (from === 0) { entry.frameSeqs = new Map(); entry.seqToFrame = new Map(); }
    else {
      for (let k = from; k < frames.length; k++) {
        for (const seq of entry.frameSeqs.get(k) || []) entry.seqToFrame.delete(seq);
        entry.frameSeqs.delete(k);
      }
    }

    for (let k = from; k < frames.length; k++) {
      const text = decode(buf, frames, k);
      if (text === null) continue;                       // 截断/损坏的帧跳过，下次变了再试
      const seqs = [];
      for (const line of text.split("\n")) {
        const m = SEQ_RE.exec(line);
        if (m) { const seq = Number(m[1]); seqs.push(seq); entry.seqToFrame.set(seq, k); }
      }
      entry.frameSeqs.set(k, seqs);
    }
    entry.indexedTo = frames.length;

    for (const key of [...this.cache.keys()]) if (key.startsWith(file + "#")) this.cache.delete(key);
    this.files.set(file, entry);
    return entry;
  }

  decodeFrame(file, k) {
    const key = file + "#" + k;
    const hit = this.cache.get(key);
    if (hit !== undefined) { this.cache.delete(key); this.cache.set(key, hit); return hit; }
    const e = this.refresh(file);
    const s = e.frames[k], size = (e.frames[k + 1] ?? e.buf.length) - s;
    if (size > this.maxFrameBytes) return null;           // 单帧过大，拒绝全解，交给调用方降级
    const text = decode(e.buf, e.frames, k);
    if (text === null) return null;
    if (this.cache.size >= this.cacheSize) this.cache.delete(this.cache.keys().next().value);
    this.cache.set(key, text);
    return text;
  }

  readEventBySeq(file, seq) {
    const e = this.refresh(file);
    const k = e.seqToFrame.get(seq);
    if (k === undefined) return null;
    const text = this.decodeFrame(file, k);
    if (text === null) return null;
    for (const line of text.split("\n")) {
      const m = SEQ_RE.exec(line);
      if (!m || Number(m[1]) !== seq) continue;
      try { return JSON.parse(line); } catch { continue; }
    }
    return null;
  }

  readBySeq(file, seq) {
    const event = this.readEventBySeq(file, seq);
    return event === null ? null : eventBody(event);
  }

  readRecallBySeq(file, seq) {
    const event = this.readEventBySeq(file, seq);
    return event === null ? null : recallEventBody(event);
  }

  // true = 宿主修剪后的替换事件；false = 原始 append；undefined = 旧日志没有操作信息
  prunedBySeq(file, seq) {
    const event = this.readEventBySeq(file, seq);
    if (!event) return undefined;
    const op = event.surfaceOp;
    if (op === "append") return false;
    if (op && typeof op === "object" && op.op === "replace") return event.type === "tool/result";
    return undefined;
  }

  stats() {
    const out = [];
    for (const [file, e] of this.files) out.push({ file, frames: e.frames.length, seqs: e.seqToFrame.size, bytes: e.size });
    return out;
  }
}
