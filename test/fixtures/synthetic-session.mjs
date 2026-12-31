/**
 * 合成会话 + 可测的 tokenMeter：给大刀（批尾切）的选段测试和性能基线共用。
 * 不联网、不读真实会话，所有数字都由同一套字符/token 估算得出，可复现。
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { messageText } from "../../src/engine/plan.js";
import { contentHash, rawName } from "../../src/engine/raw.js";
import { shadowDirectory, sessionDir } from "../../src/engine/shadow.js";

export const CHARS_PER_TOKEN = 4;
export const DEFAULT_SYSTEM_TOKENS = 26000;

export function eventTextOf(event) {
  if (event?.type === "user/message") return messageText(event.data);
  if (event?.type === "assistant/message") return messageText(event.data?.message);
  return messageText(event.data);
}

/**
 * 给合成会话里的每条 tool/result 落一份原文备份并登记到 engine.rawSeen，
 * 让 commitSelectedSpan 的「切前必须有原文备份」校验能通过（生产里由 capture 做）。
 */
export function installRawBackups(engine, session, stateKey = session.id) {
  const dir = sessionDir(shadowDirectory(), session.id);
  mkdirSync(dir, { recursive: true });
  for (const seq of session.surface.nodes) {
    const event = session.eventAt(seq);
    if (event?.type !== "tool/result") continue;
    const id = event.data?.message?.toolCallId;
    if (!id) continue;
    const text = messageText(event.data.message);
    const buf = Buffer.from(text, "utf8");
    const path = join(dir, rawName(id));
    writeFileSync(path, buf);
    engine.rawSeen.set(`${stateKey}\0${id}`, {
      ok: true, toolCallId: id, path, sha256: contentHash(buf), bytes: buf.length, recovered: false,
    });
  }
}

/** 一条消息的 token 估算：system 走固定开销，其余按字符数 / CHARS_PER_TOKEN。 */
export function tokensOfMessage(message, charsPerToken = CHARS_PER_TOKEN, systemTokens = DEFAULT_SYSTEM_TOKENS) {
  if (message?.role === "system") return systemTokens;
  return Math.ceil(messageText(message).length / charsPerToken);
}

export function makeFakeMeter({ session, charsPerToken = CHARS_PER_TOKEN, systemTokens = DEFAULT_SYSTEM_TOKENS } = {}) {
  const tokensOfEvent = (event) => {
    if (event?.type === "system/message") return systemTokens;
    return Math.ceil(eventTextOf(event).length / charsPerToken);
  };
  return {
    estimateMessage: (message) => tokensOfMessage(message, charsPerToken, systemTokens),
    measure: () => {
      const nodes = [];
      let total = 0;
      for (const seq of session.surface.nodes) {
        const tokens = tokensOfEvent(session.eventAt(seq));
        nodes.push({ seq, tokens, heuristicTokens: tokens });
        total += tokens;
      }
      return { totalTokens: total, nodes };
    },
  };
}

/**
 * 每条工具输出生成文本文本，包含约束、报错、路径等硬事实；行尽量互不相同，避免去重把填充删光。
 */
export function makeToolText(turn, chars, lineWidth = 72) {
  const head = [
    "PASS 634 tests, 0 failed",
    "根因是 src/mod_" + turn + ".js 少了一行 ./package.json 导出；已补上并重装。",
    "必须保留 端口 " + (8000 + turn) + " 与 export 字段，不要改上游适配层。",
  ].join("\n");
  const lines = [];
  let size = head.length;
  let row = 0;
  while (size < chars) {
    const kind = row % 11 === 7
      ? "FAILED exit code 1: Error: cannot find module 'src/mod_" + turn + "_" + row + ".js'"
      : "row " + turn + "/" + row + " value=" + (row * 7 + turn) + " path=src/mod_" + turn + "/part_" + row + ".js status=ok";
    let line = kind + " " + ".".repeat(Math.max(0, lineWidth - kind.length));
    if (line.length > lineWidth) line = line.slice(0, lineWidth);
    lines.push(line);
    size += line.length + 1;
    row += 1;
  }
  return head + "\n" + lines.join("\n");
}

/**
 * 合成会话：system + 每轮（user、assistant 带 tool-call、tool/result 大输出）。
 * 默认 45 轮 × 约 6k token ≈ 27 万对话 token（大刀线 27 万的那一档）。
 */
export function makeSyntheticSession({
  turns = 45,
  toolChars = 22000,
  charsPerToken = CHARS_PER_TOKEN,
  systemTokens = DEFAULT_SYSTEM_TOKENS,
  sessionId = "session-synthetic-big",
  baseTime = 1795500000000,
} = {}) {
  const events = [];
  const nodes = [];
  const ops = [];
  const surface = { nodes, replaceGeneration: 0 };
  let nextSeq = 0;
  const appendOne = (type, data, meta = {}) => {
    const event = { type, data, seq: nextSeq, time: baseTime + nextSeq * 1000 };
    nextSeq += 1;
    events.push(event);
    ops.push({ type, seq: event.seq, meta });
    if (meta?.surfaceOp?.op === "replace") {
      const start = nodes.indexOf(meta.surfaceOp.startSeq);
      const end = nodes.indexOf(meta.surfaceOp.endSeq);
      if (start < 0 || end < start) throw new Error("synthetic replace: span not on surface");
      nodes.splice(start, end - start + 1, event.seq);
      surface.replaceGeneration += 1;
    } else if (!type.startsWith("compaction/") && !type.startsWith("turn/")) {
      nodes.push(event.seq);
    }
    return event;
  };
  const append = (typeOrInputs, data, meta) => {
    if (Array.isArray(typeOrInputs)) {
      return typeOrInputs.map((input) => {
        if (!Array.isArray(input)) throw new Error("synthetic batch input must be [type, data, meta?]");
        return appendOne(input[0], input[1], input[2] || {});
      });
    }
    return appendOne(typeOrInputs, data, meta || {});
  };
  append("system/message", { message: { role: "system", content: [{ type: "text", text: "SYSTEM PROMPT" }] } });
  const callSeqs = new Map();
  for (let turn = 0; turn < turns; turn += 1) {
    append("user/message", {
      role: "user",
      content: [{ type: "text", text: "第 " + turn + " 轮：必须保留 export 字段与端口 " + (8000 + turn) + "；不要改上游适配层。继续处理 src/mod_" + turn + ".js 并保留结论。" }],
    });
    const callId = "call_" + turn;
    const assistant = append("assistant/message", {
      message: {
        role: "assistant",
        content: [
          { type: "text", text: "第 " + turn + " 轮结论：src/mod_" + turn + ".js 的导出问题已修复，测试通过，结论保持。" },
          { type: "tool-call", id: callId, name: "shell", arguments: JSON.stringify({ command: "npm test -- mod_" + turn }) },
        ],
      },
    });
    const callSeq = assistant.seq;
    callSeqs.set(callId, callSeq);
    append("tool/result", {
      message: {
        role: "tool",
        toolCallId: callId,
        content: [{ type: "text", text: makeToolText(turn, toolChars) }],
      },
    });
  }
  const pairing = { before: new Map(), after: new Map() };
  const recomputePairing = () => {
    pairing.before.clear();
    pairing.after.clear();
    let open = 0;
    for (const seq of nodes) {
      const event = events[seq];
      pairing.before.set(seq, open === 0);
      const calls = event?.type === "assistant/message"
        ? (event.data?.message?.content || []).filter((block) => block?.type === "tool-call").length
        : 0;
      open += calls;
      if (event?.type === "tool/result") open = Math.max(0, open - 1);
      pairing.after.set(seq, open === 0);
    }
  };
  const session = {
    id: sessionId,
    get seq() { return nextSeq; },
    surface,
    ops,
    append,
    eventAt: (seq) => events[seq],
    snapshotEvents: () => events.slice(),
    deriveMessages: () => nodes.map((seq) => ({
      role: events[seq]?.type === "tool/result" ? "tool" : events[seq]?.type === "assistant/message" ? "assistant" : "user",
      content: [{ type: "text", text: eventTextOf(events[seq]) }],
    })),
    requestHeader: () => ({ config: { provider: "synthetic", model: "synthetic-model", baseURL: "https://example.invalid" } }),
    requestContext: () => ({}),
    __pairingBefore: (seq) => { recomputePairing(); return pairing.before.get(seq) === true; },
    __pairingAfter: (seq) => { recomputePairing(); return pairing.after.get(seq) === true; },
  };
  return {
    session,
    events,
    callSeqs,
    systemTokens,
    charsPerToken,
    meter: makeFakeMeter({ session, charsPerToken, systemTokens }),
  };
}
