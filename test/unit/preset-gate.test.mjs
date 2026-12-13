/** 预设接管：0.3.0 的隔离 compaction 组要能被换成本包，且接管过程留下文件级证据。 */
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };

import { readFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { makeTemp } from "../fixtures/temp.mjs";

const dir = makeTemp("spine-gate-");
process.env.SPINE_SHADOW_DIR = join(dir, "shadow");

const gate = await import("../../src/engine/gate.js");
const loadable = gate.packageLoadable();

console.log("1. 0.3.0 预设声明：plugins 里的隔离 compaction 组要换成本包");
{
  const group = {
    id: "compaction", name: "cordis:group", group: true,
    isolate: { compaction: true, toolResultPruner: true },
    config: [
      { id: "compaction-basic", name: "@deepseek-ai/dsh-compaction-basic" },
      { id: "command-compact", name: "@deepseek-ai/dsh-command-compact" },
    ],
  };
  const decl = { id: "standard", order: 1, plugins: [{ id: "persona", name: "@deepseek-ai/dsh-persona" }, group] };
  const out = gate.rewritePresetConfig(decl, loadable, {}, { id: "preset-standard" }, true);
  const g = out.plugins.find((p) => p.id === "compaction");
  ok(g.config.some((c) => c.name === "dsh-live-compact-x"), "compaction-basic 换成 dsh-live-compact-x");
  ok(g.config.filter((c) => c.name === "dsh-live-compact-x").length === 1, "只换一处，不重复插入");
  ok(g.config.some((c) => c.id === "command-compact"), "同组其它行原样保留");
  ok(g.isolate && g.isolate.compaction === true, "隔离标记原样保留（否则会串服务）");
}

console.log("2. 隔离组自身作为入口时也能换");
{
  const group = {
    id: "compaction", name: "cordis:group", group: true,
    isolate: { compaction: true },
    config: [{ id: "compaction-basic", name: "@deepseek-ai/dsh-compaction-basic" }],
  };
  const out = gate.rewritePresetConfig(group.config, loadable, {}, group, true);
  ok(out.some((c) => c.name === "dsh-live-compact-x"), "直接给组也能换包");
}

console.log("3. 不接管时保持原样");
{
  const decl = { id: "standard", plugins: [{ id: "compaction", name: "cordis:group", group: true, isolate: { compaction: true }, config: [{ id: "compaction-basic", name: "@deepseek-ai/dsh-compaction-basic" }] }] };
  const off = gate.rewritePresetConfig(decl, loadable, {}, { id: "preset-standard" }, false);
  ok(off === decl, "takeoverPresets=false 时原样返回");
  const nonPreset = gate.rewritePresetConfig({ id: "other-preset", plugins: [{ id: "x", name: "@deepseek-ai/dsh-compaction-basic" }] }, loadable, {}, { id: "include:whatever" }, true);
  ok(nonPreset.plugins[0].name === "@deepseek-ai/dsh-compaction-basic", "非预设行不碰");
}

console.log("4. 接管留痕：preset-gate.jsonl 可写可读");
{
  gate.traceGate({ phase: "config", id: "standard", changed: true, engine: "dsh-live-compact-x" });
  const file = join(gate.gateTraceDir(), "preset-gate.jsonl");
  ok(existsSync(file), "诊断文件已生成");
  const line = JSON.parse(readFileSync(file, "utf8").trim().split("\n").pop());
  ok(line.phase === "config" && line.id === "standard" && line.changed === true, "记下了预设 id 与是否换包：" + JSON.stringify(line));
  ok(typeof line.ts === "string" && !Number.isNaN(Date.parse(line.ts)), "带可解析时间戳");
}

console.log("5. 诊断目录跟随 SPINE_SHADOW_DIR，不会写死用户目录");
{
  ok(gate.gateTraceDir() === join(dir, "shadow"), "用环境变量里的目录：" + gate.gateTraceDir());
  const before = process.env.SPINE_SHADOW_DIR;
  process.env.SPINE_SHADOW_DIR = "";
  const fallback = gate.gateTraceDir();
  process.env.SPINE_SHADOW_DIR = before;
  ok(fallback.includes("compaction-spine") && fallback.includes("shadow"), "没配环境变量时回落到默认目录：" + fallback);
}

rmSync(dir, { recursive: true, force: true });
console.log("\n通过 " + pass + " / 失败 " + fail);
process.exit(fail ? 1 : 0);
