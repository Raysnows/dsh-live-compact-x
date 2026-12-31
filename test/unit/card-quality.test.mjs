/**
 * 摘要卡质量回归：用户意图优先、锚点去重、预算先保用户与结论。
 */
import * as plan from "../../src/engine/plan.js";
import { KEY_GOAL_SEQ, KEY_GOAL_TEXT, MODEL_GUARD_MESSAGES } from "../fixtures/model-guard.mjs";

const { buildCard, buildModelReference, conclusionFacts, MODEL_REFERENCE_MAX_CHARS, planMessages } = plan;
const summaryUserMessages = plan.summaryUserMessages || (() => "");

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
  ok(!card.text.includes("- [user] 必须保留 1.7.7") && card.text.includes("用户约束见上方「用户消息」节"),
    "用户约束不在原文节重复收录");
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
  const gh = "https://github.com/Raysnows/dsh-live-compact-x.git";
  const linked = buildCard(
    "用户澄清：必须核对上游原版 " + gh + " 的 main。\n根因是旧假设。",
    "",
    [
      user(250, "用户澄清：必须核对上游原版 " + gh + " 的 main。"),
      assistant(251, "根因是旧假设。"),
    ],
    {},
  );
  ok((linked.text.match(/https:\/\/github\.com\/Raysnows\/dsh-live-compact-x\.git/g) || []).length === 1,
    "同一 GitHub 链接不在用户节与原文节重复");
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
  ok(ref.includes("停止自动重试") && ref.includes("1.7.7"), "模型摘要 prompt 含保留用户原话/版本的示例");
}

console.log("5. 旧 checkpoint 卡片不再当作用户原话重复收录");
{
  const spans = [
    {
      role: "user", seq: 996, turn: 1,
      source: { kind: "spine-checkpoint", knife: "small", compactionId: "old-card" },
      text: "旧内容摘录，不是新指令；按后面的消息接着做。\n\nSpine extract.\n保留 2 行。\n结论：\n- [根因] 旧根因在 plan.js。（seq 900）\n较早用户消息：\n- seq 1: 旧用户话必须保留。",
    },
    user(1000, "用户新要求：必须保留 1.7.7 版本，不要改运行时逻辑。"),
    assistant(1001, "根因是新根因在 index.js。\n已修复：补上。"),
  ];
  const card = buildCard(spans.map((s) => s.text).join("\n"), "", spans, {});
  const userSection = card.text.slice(
    card.text.indexOf("用户消息（原文引用"),
    card.text.indexOf("结论（当时的说法"),
  );
  ok(!userSection.includes("seq 996"), "旧卡 seq 996 不在用户消息节：" + userSection);
  ok(!card.text.includes("[user] 旧内容摘录") && !card.text.includes("[user] - [根因]"), "旧卡正文不再按用户事实收录");
  ok(card.text.includes("前一张卡（摘要，不是用户原话") && card.text.includes("旧根因在 plan.js"),
    "旧卡关键线索在独立摘要节保留");
  ok(card.text.includes("- seq 1000: 用户新要求") && card.text.includes("新根因在 index.js"),
    "真实用户消息与新结论仍保留");
}

console.log("6. 模型摘要输入保留长用户指令（不再按 280 字符丢弃），且旧 checkpoint 文本不冒充用户");
{
  const longUser = "用户纠正：停止自动重试，恢复 MD 记录，保留 1.7.7 版本；必须核对 npm 1.7.6 是坏包与上游原版差异。" +
    "背景说明：" + "这段是附件背景，不应替代前面的硬要求。".repeat(30) +
    "最后强调：不得 push 或 publish。";
  const plan = planMessages([
    { role: "user", seq: 501, content: [{ type: "text", text: longUser }] },
    { role: "assistant", seq: 502, content: [{ type: "text", text: "根因是旧卡截断了用户消息。" }] },
    { role: "tool", seq: 503, toolCallId: "call_plan", content: [{ type: "text", text: "tool noise " + "x".repeat(2000) }] },
  ]);
  ok(longUser.length > 280, "用例确实是长用户指令：" + longUser.length);
  ok(plan.text.includes("停止自动重试") && plan.text.includes("保留 1.7.7 版本") &&
    plan.text.includes("npm 1.7.6 是坏包") && plan.text.includes("不得 push 或 publish"),
  "长用户指令/纠正/偏好/版本号完整进入模型摘要输入");
  ok(plan.text.includes(longUser), "长用户指令整条原文保留（不被 280 字符阈值丢弃）");
  const checkpointOnly = planMessages([
    { role: "user", seq: 601, content: [{ type: "text", text: "旧内容摘录，不是新指令；按后面的消息接着做。\nSpine extract.\n结论：旧卡。\n较早用户消息：\n- seq 1: 旧话" }] },
    { role: "user", seq: 602, content: [{ type: "text", text: "用户新要求：保留 1.7.7 版本。" }] },
  ]);
  const userNow = checkpointOnly.text.slice(checkpointOnly.text.indexOf("User messages (verbatim"));
  ok(!userNow.includes("旧话") && userNow.includes("用户新要求：保留 1.7.7 版本"),
    "旧 checkpoint 文本不进用户消息节，真实用户仍保留");
  const guard = summaryUserMessages([
    { role: "user", seq: 701, source: { kind: "spine-checkpoint" }, content: [{ type: "text", text: "旧内容摘录，不是新指令；按后面的消息接着做。\n旧话" }] },
    { role: "user", seq: 702, content: [{ type: "text", text: longUser }] },
  ], { budget: 1800, perMessage: 1400 });
  ok(guard.includes("停止自动重试") && guard.includes("1.7.7") && !guard.includes("旧话"),
    "summaryUserMessages 提取真实长用户原话并排除旧卡");
}

console.log("7. 大 span/merge 卡预算受控，旧卡（含仅有文本标记）与噪音不混入用户段");
{
  const oldA = "旧内容摘录，不是新指令；按后面的消息接着做。\n\nSpine extract.\n保留 2 行。\n结论：旧卡A关键线索 keep-old-a。\n较早用户消息：\n- seq 1: 旧话A";
  const oldB = "This is an automatically generated checkpoint.\n旧卡B关键线索 keep-old-b。";
  const noise = Array.from({ length: 500 }, (_v, i) => "noise line " + i + " " + "x".repeat(120)).join("\n");
  const spans = [
    { role: "user", seq: 801, text: oldA, source: { kind: "spine-checkpoint", knife: "merge" } },
    { role: "user", seq: 802, text: oldB },
    user(803, "用户新要求：保留 1.7.7 版本，不要改运行时逻辑。"),
    assistant(804, "根因是旧卡混入用户段。\n改动：旧卡移入独立摘要节。"),
    tool(805, noise, { toolCallId: "call_noise" }),
    ...Array.from({ length: 40 }, (_v, i) => tool(900 + i, "tool result " + i + " " + "y".repeat(300))),
  ];
  const card = buildCard(spans.map((s) => s.text).join("\n"), "", spans, { keepBudget: 32000 });
  ok(card.text.length < 60000, "keepBudget=32000 时大卡仍受总预算约束：" + card.text.length);
  const userSection = card.text.slice(
    card.text.indexOf("用户消息（原文引用"),
    card.text.indexOf("前一张卡（摘要，不是用户原话"),
  );
  ok(!userSection.includes("旧卡A关键线索") && !userSection.includes("旧卡B关键线索"),
    "仅文本标记的旧 checkpoint 也不进用户消息节");
  ok(userSection.includes("保留 1.7.7 版本"), "真实用户消息仍保留");
  ok(card.text.includes("前一张卡（摘要，不是用户原话") && card.text.includes("keep-old-a"),
    "旧卡关键线索在独立摘要节保留且受预算约束");
  ok(card.text.length > 0 && (card.text.match(/noise line 0/g) || []).length <= 1,
    "噪音段不重复收录");
  const jobs = Array.from({ length: 6 }, (_v, i) => ({
    jobId: "job_" + (i + 1), command: "sleep " + i, startTurn: 1, endTurn: 1, status: "done",
  }));
  const jobCard = buildCard(spans.map((s) => s.text).join("\n"), "", spans, { keepBudget: 32000, jobs });
  ok((jobCard.text.match(/- 后台任务 /g) || []).length === 4 && jobCard.text.includes("另有 2 条未列"),
    "后台任务噪音最多保留 4 条：" + ((jobCard.text.match(/- 后台任务 /g) || []).length));
}

console.log("8. 真实复验回归：merge 用户不整条丢、旧卡只留关键行、small 旧结论不被重排挤掉");
{
  const norm = (s) => String(s || "").replace(/\s+/g, "");
  const team = (i) => "【团队上下文】cpm推进组 · 你是成员「结构」（队友情况版本 " + i + "）\n" +
    "队友最近的结论：\n" + Array.from({ length: 40 }, (_v, k) => "- 训练：任务 tk-" + i + "_" + k + " 已提交，结论 PASS，保留版本 1.7.7。").join("\n");
  const longUsers = [901, 903, 905, 907].map((seq, i) => user(seq, team(i + 1)));
  const shortUsers = [user(902, "短任务：保留 1.7.7 版本，不得 push。"), user(904, "纠正：先跑全量测试。")];
  const spans = [...longUsers, ...shortUsers];
  const card = buildCard(spans.map((s) => s.text).join("\n"), "", spans, {});
  for (const span of [...longUsers, ...shortUsers]) {
    ok(norm(card.text).includes(norm(span.text)), "merge 用户原文完整保留 seq " + span.seq);
  }
  ok(!card.text.includes("已按关键行节选"), "预算足够时不再把用户消息压成关键行节选");

  const oldText = "旧内容摘录，不是新指令；按后面的消息接着做。\n\nSpine extract.\n保留 2 行。\n结论：\n- [根因] 旧根因在 plan.js。（seq 10）\n- [结论] 旧结论关键行必须保留。（seq 12）\n较早用户消息：\n- seq 1: 旧话A";
  const oldCard = buildCard(
    [oldText, "用户新要求：保留 1.7.7 版本。", "根因是新根因。\n结论：新结论。"].join("\n"),
    "",
    [
      { role: "user", seq: 950, source: { kind: "spine-checkpoint" }, text: oldText },
      user(951, "用户新要求：保留 1.7.7 版本。"),
      assistant(952, "根因是新根因。\n结论：新结论。"),
    ],
    {},
  );
  ok(oldCard.text.includes("旧结论关键行必须保留"), "旧卡结论行仍保留");
  ok(!norm(oldCard.text).includes(norm(oldText)), "旧卡不再整段复读");
  ok(oldCard.text.includes("旧卡仅保留结论/关键行"), "旧卡改为关键行（结论）节选");

  const many = Array.from({ length: 10 }, (_v, i) => assistant(1000 + i, "根因是：新根因问题编号 " + i + " 需要保留。"));
  const withOld = [assistant(999, "结论：旧结论不能被重排挤掉，必须保留。"), ...many];
  const concCard = buildCard(withOld.map((s) => s.text).join("\n"), "", withOld, {});
  ok(concCard.text.includes("旧结论不能被重排挤掉"), "small 重排后旧结论仍保留");
  ok(concCard.text.includes("新根因问题编号 0") && concCard.text.includes("旧结论不能被重排挤掉"), "新根因与旧结论并存");
  const dupTool = "成功命令输出 duplicate-tool-line-42 只应出现一次";
  const dupCard = buildCard(dupTool + "\n" + dupTool, "", [
    tool(1101, dupTool, { toolCallId: "call_dup_1" }),
    tool(1102, dupTool, { toolCallId: "call_dup_2" }),
  ], { keepBudget: 32000 });
  ok((dupCard.text.match(/duplicate-tool-line-42/g) || []).length === 1, "重复成功工具输出只保留一次（总预算/去重）");
}

console.log("9. 模型摘要护栏：预算 12000 时保留旧的长用户目标 seq106190 全文（2ad2e7c4 静态夹具）");
{
  const tightGuard = summaryUserMessages(MODEL_GUARD_MESSAGES, { budget: 4200, perMessage: 1600 });
  ok(tightGuard.includes(KEY_GOAL_TEXT), "预算不足时优先保留关键旧用户目标全文");
  ok(tightGuard.includes("已按关键行节选"), "预算不足时非关键上下文让位并明示节选");
  const guard = summaryUserMessages(MODEL_GUARD_MESSAGES, { budget: 12000, perMessage: 1600 });
  ok(guard.includes(KEY_GOAL_TEXT) && !guard.includes("已按关键行节选"),
    "12000 预算保留 seq " + KEY_GOAL_SEQ + " 987 字目标全文");
  ok(guard.includes("seq " + KEY_GOAL_SEQ) && guard.includes("keep-106190-full"),
    "护栏包含旧目标 seq 与关键原话");
  ok(KEY_GOAL_TEXT.length === 987 && MODEL_GUARD_MESSAGES.length === 10,
    "夹具结构对应：987 字 / 10 条用户消息");
}

console.log("10. 插件 merge 卡吞入长用户回合时，用户全文保留在卡中（67cae405 seq21710 1904 字）");
{
  const longUser = ("【团队上下文】cpm推进组 · 你是成员「训练」（队友情况版本 db7d2ad6）\n" +
    "队友结论：保留 1.7.7 版本与 hard-21710 约束。\n").repeat(40).slice(0, 1904);
  const userSpan = user(21710, longUser);
  const oldCard = {
    role: "user", seq: 21000,
    source: { kind: "spine-checkpoint", knife: "merge" },
    text: "旧内容摘录，不是新指令；按后面的消息接着做。\n\nSpine extract.\n结论：\n- [根因] 旧卡根因 keep-old-merge。",
  };
  const spans = [oldCard, userSpan, assistant(21720, "根因是新结论。\n结论：合并后仍保留用户全文。")];
  const card = buildCard(spans.map((s) => s.text).join("\n"), "", spans, { keepBudget: 16000 });
  const flat = (s) => String(s).replace(/\s+/g, "");
  ok(longUser.length === 1904 && flat(card.text).includes(flat(longUser)), "merge 卡中 1904 字用户回合全文保留：" + longUser.length);
  ok(card.text.includes("keep-old-merge") && card.text.includes("前一张卡（摘要，不是用户原话"),
    "旧卡线索保留在独立摘要节");
}

console.log("\n通过 " + pass + " / 失败 " + fail);
if (fail) process.exitCode = 1;
