/**
 * 可逆检索：块索引记录/搜索/按块恢复，以及注册给模型的两个工具。
 * 用临时 DSH_HOME，不碰真实会话；原文读取通过注入的 readBody 做精确断言。
 */
import { join } from "node:path";
import { makeTemp } from "../fixtures/temp.mjs";
const work = makeTemp("spine-recall-");
process.env.DSH_HOME = join(work, ".dsh");
process.env.SPINE_SHADOW_DIR = join(work, "shadow");
const blocks = await import("../../src/recall/blocks.js");
const toolsMod = await import("../../src/recall/tool.js");

let pass = 0, fail = 0;
const ok = (c, n, extra = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + extra); } };
const sid = "session-recall-test";
const idA = "aaaaaaaa-1111-2222-3333-444444444444";
const idB = "bbbbbbbb-1111-2222-3333-444444444444";
const original = { 101: "USER: 必须保留导出字段（export）和端口 8123", 102: "TOOL: UNIQUE_TOKEN_42 根因是 src/mod_7.js 的导出缺失", 103: "ASSISTANT: 已修复导出并重装，测试通过" };
const readBody = (seq) => original[seq] ?? null;

console.log("1. 记录与加载：同一 id 后写覆盖、按 startSeq 排序、缺字段不崩");
{
  ok(blocks.recordBlock(sid, { id: idA, knife: "big", startSeq: 101, endSeq: 103, seqs: [101, 102, 103], tokens: 5000, cardText: "导出字段必须保留；根因在 src/mod_7.js", toolIds: { 102: "call_7" } }) === true, "记录块 A");
  ok(blocks.recordBlock(sid, { id: idB, knife: "big", startSeq: 201, endSeq: 202, seqs: [201, 202], tokens: 3000, cardText: "另一个块：缓存命中" }) === true, "记录块 B");
  ok(blocks.recordBlock(sid, { id: idA, knife: "big", startSeq: 101, endSeq: 103, seqs: [101, 102, 103], tokens: 5000, cardText: "导出字段必须保留；根因在 src/mod_7.js（更新）", toolIds: { 102: "call_7" } }) === true, "同 id 再记一次");
  const list = blocks.loadBlocks(sid);
  ok(list.length === 2, "按 id 去重后 2 个块（" + list.length + "）");
  ok(list[0].id === idA && list[1].id === idB, "按 startSeq 排序：A 在 B 前");
  ok(list[0].cardText.includes("（更新）"), "同 id 采用后写版本");
  ok(blocks.recordBlock("", { id: idA }) === false && blocks.recordBlock(sid, {}) === false, "空 sid / 无 id 拒绝写");
  ok(blocks.loadBlocks("session-never-existed").length === 0, "没有索引文件的会话返回空数组");
}

console.log("2. 搜索：摘要加权、原文命中、空查询列最近、limit 与无命中");
{
  const bySummary = blocks.searchBlocks(sid, "导出字段", { readBody });
  ok(bySummary.length === 1 && bySummary[0].block.id === idA && bySummary[0].score >= 3, "摘要命中：块 A、score 至少 3（摘要×2 + 原文×1）");
  ok(bySummary[0].hits.some((h) => h.kind === "summary") && bySummary[0].hits.some((h) => h.kind === "original" && h.seq === 101), "命中带摘要片段与原文 seq 101 片段");
  const byOriginal = blocks.searchBlocks(sid, "UNIQUE_TOKEN_42", { readBody });
  ok(byOriginal.length === 1 && byOriginal[0].block.id === idA, "只在原文里的词也能搜到");
  ok(byOriginal[0].hits.some((h) => h.seq === 102 && h.kind === "original"), "给出原文 seq 102（模型可据此调用 recall 收窄）");
  const multi = blocks.searchBlocks(sid, "根因 导出", { readBody });
  ok(multi.length === 1 && multi[0].score >= 5, "多词查询累计得分");
  ok(blocks.searchBlocks(sid, "完全不存在_xyz", { readBody }).length === 0, "无命中返回空");
  const recent = blocks.searchBlocks(sid, "", { readBody, limit: 1 });
  ok(recent.length === 1 && recent[0].block.id === idB, "空查询 limit=1 返回最近（startSeq 最大）的块");
  ok(blocks.searchBlocks(sid, "", { readBody, limit: 99 }).length === 2, "空查询返回全部块（受可用块数限制）");
  const formatted = blocks.formatSearchResult(sid, "导出字段", bySummary);
  ok(formatted.includes("block " + idA.slice(0, 8)) && formatted.includes("101–103") && formatted.includes("spine_recall"), "格式化结果带块前 8 位、seq 范围和召回提示");
  ok(blocks.formatSearchResult("session-empty-xyz", "kv", []).includes("还没有记录任何压缩块"), "空索引给出明确说明");
}

console.log("3. 按块恢复：逐字原文、缩窄范围、截断提示、缺块/空范围/读不到");
{
  const full = blocks.recallBlock(sid, { blockId: idA.slice(0, 8) }, { readBody });
  ok(full.ok === true && full.text.includes("[seq 101]\n" + original[101]) && full.text.includes("[seq 102]\n" + original[102]) && full.text.includes("[seq 103]\n" + original[103]), "按前 8 位取块，3 条原文逐字完整");
  const narrowed = blocks.recallBlock(sid, { blockId: idA, startSeq: 102, endSeq: 102 }, { readBody });
  ok(narrowed.ok === true && narrowed.text.includes(original[102]) && !narrowed.text.includes(original[101]) && !narrowed.text.includes(original[103]), "startSeq/endSeq 缩窄到单条");
  const byRange = blocks.recallBlock(sid, { startSeq: 201, endSeq: 201 }, { readBody });
  ok(byRange.ok === false, "块 B 没有 seq 201 的正文（空正文按读不到处理）");
  const cutoff = blocks.recallBlock(sid, { blockId: idA, maxChars: 2000 }, { readBody: () => "X".repeat(3000) });
  ok(cutoff.ok === true && cutoff.text.includes("只恢复了前") && cutoff.text.includes("startSeq/endSeq"), "maxChars 截断并提示收窄范围");
  ok(blocks.recallBlock(sid, { blockId: "does-not-exist" }, { readBody }).ok === false, "未知块 fail-closed");
  ok(blocks.recallBlock(sid, {}, { readBody }).ok === false, "没有 blockId 也没有 seq 范围 → 拒绝");
  ok(blocks.recallBlock(sid, { blockId: idA, startSeq: 999 }, { readBody }).ok === false, "范围超出块 → 拒绝");
  const lost = blocks.recallBlock(sid, { blockId: idA }, { readBody: () => null });
  ok(lost.ok === false && lost.text.includes("原文暂时读不到") && lost.text.includes("摘要仍在"), "原文读不到时保留摘要并明确说明");
}

console.log("4. 模型工具定义与执行：spine_search / spine_recall，按当前会话隔离");
{
  const fakeBackend = { logPath: () => "fake.log", reader: { readBySeq: (_file, seq) => original[seq] ?? null } };
  const defs = toolsMod.createRecallTools({ backend: () => fakeBackend });
  ok(defs.length === 2 && defs[0].name === "spine_search" && defs[1].name === "spine_recall", "两个工具名正确");
  ok(defs.every((d) => d.parameters?.properties && d.output?.render && typeof d.execute === "function"), "每个工具都有参数、输出渲染与 execute");
  ok(defs[0].description.includes("THIS session") && defs[1].description.includes("verbatim") && defs[1].description.includes("does not change"), "描述写明会话范围、逐字恢复和只读不改上下文");
  const exec = { agent: { session: { id: sid } } };
  const found = await defs[0].execute({ query: "UNIQUE_TOKEN_42" }, exec);
  ok(found.ok === true && found.text.includes(idA.slice(0, 8)) && found.text.includes("seq 102"), "spine_search 用 exec.agent.session.id 找到原文块");
  const got = await defs[1].execute({ blockId: idA.slice(0, 8), startSeq: 102, endSeq: 102 }, exec);
  ok(got.ok === true && got.text.includes(original[102]) && !got.text.includes(original[101]), "spine_recall 按当前会话恢复指定 seq");
  ok((await defs[0].execute({ query: "x" }, {})).ok === false, "没有会话 id 时搜索返回 ok=false");
  ok((await defs[1].execute({ blockId: idA }, {})).ok === false, "没有会话 id 时召回返回 ok=false");
  const otherSession = await defs[0].execute({ query: "UNIQUE_TOKEN_42" }, { agent: { session: { id: "another-session" } } });
  ok(otherSession.ok === true && otherSession.text.includes("还没有记录任何压缩块"), "会话隔离：别的会话搜不到当前会话的块");
}

console.log("5. 注册器：同一 tools 只注册一次、effect 绑定、可卸载");
{
  const defs = []; const disposers = [];
  const toolsSvc = { register(def) { defs.push(def); return () => { disposers.push(def.name); }; } };
  const ctx = { effect(fn) { return fn(); }, logger: { warn() {} } };
  ok(toolsMod.registerRecallTools(ctx, toolsSvc) === true, "第一次注册成功");
  ok(toolsMod.registerRecallTools(ctx, toolsSvc) === false, "同一 tools 第二次幂等跳过");
  ok(defs.length === 2 && defs.map((d) => d.name).join(",") === "spine_search,spine_recall", "只注册两个工具");
  ok(toolsMod.registerRecallTools(ctx, {}) === false && toolsMod.registerRecallTools(ctx, null) === false, "没有 tools.register 的旧宿主静默跳过");
}

console.log("\n通过 " + pass + " / 失败 " + fail);
process.exit(fail ? 1 : 0);
