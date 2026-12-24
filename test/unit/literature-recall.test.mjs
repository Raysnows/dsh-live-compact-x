import { join } from "node:path";
import { makeTemp } from "../fixtures/temp.mjs";
const work = makeTemp("spine-lit-recall-");
process.env.DSH_HOME = join(work, ".dsh");
process.env.SPINE_SHADOW_DIR = join(work, "shadow");
process.env.SPINE_SETTINGS_FILE = join(work, "settings.json");
const plan = await import("../../src/engine/plan.js");
const recall = await import("../../src/recall/blocks.js");

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };
const tool = (seq, text) => ({ role: "tool", seq, turn: 1, name: "read_pdf", toolCallId: "c_" + seq, text });
const assistant = (seq, text) => ({ role: "assistant", seq, turn: 1, text });

console.log("1. 本地脚本卡片：文献锚点带 seq 入卡、长结论保留、0 失败不误标");
{
  const doi1 = "10.1016/j.neuron.2026.01.234";
  const doi2 = "10.1109/TPAMI.2025.3344556";
  const longFinding = "文献发现：在包含 12,840 个样本的多任务基准上，采用分层对比预训练的方法准确率提升 14.6%，在跨领域迁移子集上提升 19.2%，p < 0.01，95% CI [12.1, 17.3] 且该结论在另外三组独立重复实验中保持一致（" + "补充说明样本与超参数控制条件，".repeat(32) + "）；对应文献 DOI " + doi2;
  const spans = [
    assistant(900, longFinding + "\n已验证：全套测试 634 通过，0 失败"),
    tool(901, Array.from({ length: 80 }, (_, i) => "PAGE 1 line " + i + " " + "背景综述文字填充。".repeat(20) + " 参考 " + doi1).join("\n")),
    tool(903, ["论文正文开头摘要 Abstract", ...Array.from({ length: 60 }, (_, i) => "段落 " + i + " " + "普通叙述背景内容。".repeat(30)), "Table 5 消融实验核心对比：DOI 10.9999/mid.ablation 提升 21.5%，arXiv:2409.08877", ...Array.from({ length: 60 }, (_, i) => "尾部讨论 " + i + " " + "后续研究局限性。".repeat(25))].join("\n")),
  ];
  const text = spans.map((s) => s.text).join("\n");
  const card = plan.buildCard(text, "", spans, { keepBudget: 16000 });
  ok(card.text.includes("文献与标识锚点") && card.text.includes(doi1) && card.text.includes("（seq 901）"), "早期 DOI 进锚点节并带首次 seq 901");
  ok(card.text.includes(doi2) && card.text.includes("（seq 900）"), "assistant 长句末尾 DOI 进锚点节");
  ok(card.text.includes("10.9999/mid.ablation"), "长 PDF 中段的 Table 5 行被抽取进卡（不是只取首尾）", card.text.slice(0, 400));
  ok(card.text.includes("文献发现：在包含 12,840 个样本") || card.text.includes("14.6%"), "超过 600 字符的文献长结论不再被整条丢弃");
  ok(!card.text.includes("[失败] 已验证：全套测试") && !card.text.includes("[失败] 全套测试"), "「0 失败」不再被标成 [失败]");
  ok(card.text.includes("省略工具正文的 seq 区间") && /spine_recall/.test(card.text), "有普通文献行被省略时给出可直接回查的 seq 区间与工具提示");
  ok(card.text.includes("spine_search") && card.text.includes("DOI"), "无本地副本提示里给出精确检索工具用法");
  const plainClip = plan.clipWithAnchors("结论 ".repeat(80) + " DOI " + doi1, 180);
  ok(plainClip.length <= 180 && plainClip.includes(doi1), "clipWithAnchors 截断仍保留末尾 DOI（长度 " + plainClip.length + "）");
}

console.log("2. spine_search：DOI/无空格中文句/多词覆盖抗单词刷屏/最佳窗口");
{
  const sid = "session-lit-search";
  const idA = "aaaaaaaa-0000-0000-0000-000000000001";
  const idB = "bbbbbbbb-0000-0000-0000-000000000002";
  const idC = "cccccccc-0000-0000-0000-000000000003";
  recall.recordBlock(sid, { id: idA, knife: "big", startSeq: 1000, endSeq: 1004, seqs: [1000, 1001, 1002, 1003, 1004], tokens: 9000, cardText: "关于强化学习样本效率的文献整理：DOI 10.48550/arxiv.2405.12345" });
  recall.recordBlock(sid, { id: idB, knife: "big", startSeq: 2000, endSeq: 2005, seqs: [2000, 2001, 2002, 2003, 2004, 2005], tokens: 12000, cardText: "实验日志：样本、强化、数据预处理记录（无关文献背景）" });
  recall.recordBlock(sid, { id: idC, knife: "merge", startSeq: 3000, endSeq: 3003, seqs: [3000, 3001, 3002, 3003], tokens: 14000, cardText: "另一篇方法综述，未写编号" });
  const deepFiller = "无关的中间铺垫语句。".repeat(3200);
  const bodies = {
    1001: "某篇论文引用 DOI 10.48550/arxiv.2405.12345 讨论离线数据集",
    1003: "结论段落：偏好对齐的样本效率在多轮评测中决定了上限，样本效率提升后收敛更快。",
    2001: "样本 批次、样本 清洗、样本 编号。" + "样本 ".repeat(160),
    2002: "样本 列表继续。" + "样本 ".repeat(120),
    3002: deepFiller + "【关键结论】强化学习与样本效率联合优化，统计显著性 p < 0.001，CRUCIAL_LITERATURE_TARGET 在实验组表现最佳。" + deepFiller,
  };
  const readBody = (seq) => bodies[seq] ?? null;
  const byDoi = recall.searchBlocks(sid, "10.48550/arxiv.2405.12345", { readBody });
  ok(byDoi.length >= 1 && byDoi[0].block.id === idA, "按完整 DOI 精确排到块 A 第一");
  const cjkUnspaced = recall.searchBlocks(sid, "偏好对齐的样本效率问题", { readBody });
  ok(cjkUnspaced.length >= 1 && cjkUnspaced[0].block.id === idA, "无空格中文长句「偏好对齐的样本效率问题」命中块 A（原句并非全文连续子串）");
  const twoKw = recall.searchBlocks(sid, "样本 统计显著性", { readBody });
  ok(twoKw.length >= 1 && twoKw[0].block.id === idC, "「样本 统计显著性」两个词都中一次的块 C 压过「样本」刷屏 280 次的块 B（top=" + twoKw[0]?.block.id?.slice(0, 8) + "）");
  const origHit = (twoKw.find((m) => m.block.id === idC) || { hits: [] }).hits.find((h) => h.kind === "original" && h.seq === 3002);
  ok(origHit && origHit.snippet.includes("CRUCIAL_LITERATURE_TARGET"), "深埋 1.5 万字后的命中给出聚焦该处的摘要片段，而非开头");
  const ranged = recall.searchBlocks(sid, "样本 统计显著性", { readBody, startSeq: 2900, endSeq: 3100 });
  ok(ranged.length === 1 && ranged[0].block.id === idC, "spine_search startSeq/endSeq 范围过滤生效");

  console.log("3. spine_recall：query 定位长单条内部段落、逐字可校验、消除截断死循环");
  const plainCut = recall.recallBlock(sid, { blockId: idC, maxChars: 20000 }, { readBody });
  ok(plainCut.ok && !plainCut.text.includes("CRUCIAL_LITERATURE_TARGET") && plainCut.text.includes("query"), "不带 query 只给前半段并提示可用 query 定位");
  const qCut = recall.recallBlock(sid, { blockId: idC, maxChars: 20000, query: "CRUCIAL_LITERATURE_TARGET" }, { readBody });
  ok(qCut.ok && qCut.text.includes("CRUCIAL_LITERATURE_TARGET") && qCut.text.includes("命中片段"), "带 query 一次取回 5 万字之后的命中段落");
  // 校验所有摘录片段都是原文逐字子串（不加高亮、不改字）
  const segStart = qCut.text.indexOf("[seq 3002]\n") + "[seq 3002]\n".length;
  const segEnd = qCut.text.lastIndexOf("\n\n[");
  const bodyText = qCut.text.slice(segStart, segEnd);
  const pieces = bodyText.split("\n…[中间省略]…\n").map((p) => p.replace(/^…/, "").replace(/…$/, ""));
  ok(pieces.every((p) => p.length > 0 && bodies[3002].includes(p)), "摘录片段全部逐字包含于原消息（verbatim 校验）");
}

console.log("\n通过 " + pass + " / 失败 " + fail);
process.exit(fail ? 1 : 0);