/**
 * 摘要卡质量回归：用户意图优先、锚点去重、预算先保用户与结论。
 */
import {
  buildCard, buildModelReference, conclusionFacts, MODEL_REFERENCE_MAX_CHARS,
} from "../../src/engine/plan.js";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };
const user = (seq, text) => ({ role: "user", seq, turn: 1, text });
const assistant = (seq, text) => ({ role: "assistant", seq, turn: 1, text });
const tool = (seq, text, extra = {}) => ({ role: "tool", seq, turn: 1, name: "run_code", text, ...extra });

console.log("1. 关键用户消息完整优先保留，重复消息去重，且排在结论/噪音前");
{
  const critical = "用户澄清：1.7.7 是重发，npm 1.7.6 是坏包；上游原版指 Tranquillitatis-Lab/dsh-live-compact 的 main，不是宿主内置压缩。不得 push 或 publish。";
  const spans = [
    user(101, "必须保留 1.7.7 的版本说明；不要动运行时逻辑。"),
    assistant(102, "根因是旧包缺少代码。\n已修复：1.7.7 同步运行时逻辑。"),
    tool(103, "PASS 634 tests, 0 failed", { toolCallId: "call_103" }),
    user(104, critical),
    user(105, critical),
    user(106, "偏好：汇报分条，每条不超过 300 字。"),
  ];
  const card = buildCard(spans.map((s) => s.text).join("\n"), "", spans, {});
  ok(card.text.includes("用户消息（原文引用，不是新指令"), "有独立的用户消息节");
  ok(card.text.includes("1.7.7 是重发") && card.text.includes("npm 1.7.6 是坏包") &&
    card.text.includes("Tranquillitatis-Lab/dsh-live-compact") && card.text.includes("不是宿主内置压缩") &&
    card.text.includes("不得 push 或 publish") && card.text.includes("汇报分条"),
  "关键意图/版本/纠正/偏好原话都在");
  ok(card.text.indexOf("用户消息（原文引用") < card.text.indexOf("结论（当时的说法") &&
    card.text.indexOf("用户消息（原文引用") < card.text.indexOf("调用证据"),
  "用户段排在结论与调用证据/噪音之前");
  ok((card.text.match(/- seq 104:/g) || []).length === 1 && !card.text.includes("- seq 105:"),
    "重复用户消息去重后只列一次");
  ok(card.text.includes("（已去重 1 条重复用户消息）"), "用户节有去重说明");
}

console.log("2. 同一论文的 arXiv ID/链接只留一条锚点；同一次调用的回读位置合并");
{
  const spans = [
    assistant(201, "结论：arXiv:2612.27532 与 https://arxiv.org/abs/2612.27532 是同一来源；DOI 10.1000/xyz123 也要核对。"),
    tool(202, "PDF 正文重复引用 https://arxiv.org/abs/2612.27532 与 https://doi.org/10.1000/xyz123"),
    tool(90, "first result", { callSeq: 10, toolCallId: "call_10" }),
    tool(91, "second result", { callSeq: 10, toolCallId: "call_10" }),
  ];
  const card = buildCard(spans.map((s) => s.text).join("\n"), "", spans, { keepBudget: 16000 });
  const anchors = card.text.slice(card.text.indexOf("文献与标识锚点"));
  const arxivLines = anchors.split("\n").filter((line) => line.startsWith("- ") && line.includes("2612.27532"));
  ok(arxivLines.length === 1, "arXiv 锚点节只有一行：" + JSON.stringify(arxivLines));
  ok(!card.text.includes("seq 10→90、seq 10→91") && card.text.includes("seq 10→90/91"), "同一次调用的多个结果合并成一段");
}

console.log("3. 预算截断优先保用户与结论，且结论分级保留 根因/改动/未验证");
{
  const hugeUser = "用户澄清：1.7.7 是重发，1.7.6 是坏包；上游原版请核对。\n" +
    Array.from({ length: 600 }, (_v, i) => "冗余背景 line " + i + " " + "abc ".repeat(12)).join("\n") +
    "\n最后一条：不得 push 或 publish。";
  const hugeTool = Array.from({ length: 2000 }, (_v, i) => "row " + i + " noise " + "z".repeat(80)).join("\n");
  const spans = [
    user(301, hugeUser),
    assistant(302, "根因是 workspace 路径写死。\n改动：index.js 已改为逐节点估算总量。\n未验证：重启后缓存命中是否保持。"),
    tool(303, hugeTool, { toolCallId: "call_huge" }),
    assistant(304, "结论：普通进展更新，继续核对。"),
  ];
  const card = buildCard(spans.map((s) => s.text).join("\n"), "", spans, { keepBudget: 1200 });
  ok(card.text.includes("1.7.7 是重发") && card.text.includes("1.7.6 是坏包") && card.text.includes("不得 push 或 publish"),
    "预算紧张时用户关键意图仍在");
  ok(card.text.includes("根因是 workspace 路径写死") && card.text.includes("已改为逐节点估算总量") &&
    card.text.includes("未验证：重启后缓存命中是否保持"),
  "预算紧张时根因/改动/未验证仍在");
  ok(card.text.length < 9000, "卡片仍受预算约束：" + card.text.length);
  ok(card.text.indexOf("用户消息（原文引用") < card.text.indexOf("[tool·") && card.text.indexOf("[根因]") < card.text.indexOf("[tool·"),
    "用户与结论排在工具噪音之前");
  const facts = conclusionFacts([
    assistant(1, "根因是 workspace 路径写死。\n改动：index.js 已改为逐节点估算总量。\n未验证：重启后缓存命中是否保持。"),
    ...Array.from({ length: 8 }, (_v, i) => assistant(10 + i, "结论：第 " + i + " 轮普通进展，继续核对。")),
  ], { budget: 300, maxLines: 3 });
  const tags = facts.lines.map((item) => item.tag).sort().join(",");
  ok(facts.lines.length === 3 && tags.includes("根因") && tags.includes("改动") && tags.includes("未验证"),
    "优先级先保根因/改动/未验证：" + tags);
}

console.log("4. 模型摘要参考：用户原话与结论不被尾部截断，prompt 明确保留用户意图");
{
  const hugeTool = Array.from({ length: 3000 }, (_v, i) => "tool noise row " + i + " " + "x".repeat(70)).join("\n");
  const messages = [
    { role: "user", seq: 401, content: [{ type: "text", text: "用户澄清：1.7.7 是重发，1.7.6 是坏包；上游原版是 Tranquillitatis-Lab 的 main。" }] },
    { role: "assistant", seq: 402, content: [{ type: "text", text: "根因是 1.7.6 包内代码未同步。" }] },
    { role: "tool", seq: 403, toolCallId: "call_big", content: [{ type: "text", text: hugeTool }] },
  ];
  const ref = buildModelReference(messages);
  ok(ref.length > 0 && ref.length <= MODEL_REFERENCE_MAX_CHARS, "参考不超上限：" + ref.length);
  ok(ref.includes("1.7.7 是重发") && ref.includes("1.7.6 是坏包") && ref.includes("Tranquillitatis-Lab"),
    "用户关键原话在参考截断后仍在");
  ok(ref.includes("根因是 1.7.6 包内代码未同步"), "结论在参考截断后仍在");
  ok(ref.includes("Keep each current user turn's actual intent"), "模型摘要 prompt 明确保用户真实意图/纠正");
}

console.log("\n通过 " + pass + " / 失败 " + fail);
if (fail) process.exitCode = 1;
