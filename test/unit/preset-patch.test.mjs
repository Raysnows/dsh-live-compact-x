/** 0.3.0 适配：预设声明覆盖必须真的写进 cordis.patch.yml，否则被动压缩又回到官方引擎。 */
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };

import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const patch = readFileSync(join(root, "cordis.patch.yml"), "utf8");

console.log("1. 根层仍然禁用官方引擎并插入本包");
{
  ok(/^- id: compaction-basic$/m.test(patch), "有 compaction-basic 行");
  ok(/disabled: true/.test(patch), "根层官方引擎被禁用");
  ok(/^- {2,}id: compaction-spine-x$/m.test(patch) || /id: compaction-spine-x/.test(patch), "插入本包根条目");
}

console.log("2. 五个内置预设都被覆盖（0.3.0 的隔离 compaction 组）");
{
  const ids = ["preset-standard", "preset-ptc", "preset-chat", "preset-minimal", "preset-cordis"];
  for (const id of ids) {
    const re = new RegExp("^- id: " + id + "$", "m");
    ok(re.test(patch), "覆盖 " + id);
  }
}

console.log("3. 覆盖里真的换成本包，且每个预设只换一处");
{
  // 按 preset 分块统计
  const blocks = patch.split(/^- id: preset-/m).slice(1);
  ok(blocks.length === 5, "共 5 个预设块（实际 " + blocks.length + "）");
  for (const block of blocks) {
    const id = block.split("\n")[0].trim();
    const ours = (block.match(/name: dsh-live-compact-x/g) || []).length;
    const stock = (block.match(/name: '@deepseek-ai\/dsh-compaction-basic'/g) || []).length;
    ok(ours === 1, "preset-" + id + " 换包 1 处（" + ours + "）");
    ok(stock === 0, "preset-" + id + " 组里不再留官方 compaction-basic（" + stock + "）");
  }
}

console.log("3b. DSH 0.4 已移除的 workflow 组件不得再出现在预设覆盖里（issue #6）");
{
  const active = patch.split("\n").filter((line) => !/^\s*#/.test(line)).join("\n");
  ok(!/workflow-ptc|tool-workflow|tool-ralph/.test(active), "不再引用已移除的 workflow-ptc / tool-workflow / tool-ralph");
  ok(!/workflowEngine/.test(active), "delegation 组不再声明已失效的 workflowEngine 隔离");
  const delegation = (active.match(/^\s*- id: delegation$/gm) || []).length;
  ok(delegation === 3, "standard / ptc / cordis 仍保留 delegation 组（3 处，实际 " + delegation + "）");
  ok((active.match(/^\s*- id: tool-subagent$/gm) || []).length === 3 && (active.match(/^\s*- id: tool-subagent-fork$/gm) || []).length === 3, "subagent 工具行仍保留（各 3 处）");
}

console.log("4. 隔离标记必须保留，否则压缩服务会串到别的域");
{
  const isolations = (patch.match(/isolate:\s*\n\s*compaction: true/g) || []).length;
  ok(isolations === 5, "五个预设都保留了 isolate.compaction（" + isolations + "）");
}

console.log("5. engines.dsh 覆盖到 0.4.x（否则新版宿主会被拒绝加载）");
{
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  ok(pkg.engines.dsh.includes("<0.5.0"), "engines.dsh 上限到 0.5.0（0.4.x 可用）：" + pkg.engines.dsh);
}

console.log("6. 回退文件在场，出问题能一键还原");
{
  ok(existsSync(join(root, "cordis.patch.yml.bak")), "cordis.patch.yml.bak 存在");
}

console.log("\n通过 " + pass + " / 失败 " + fail);
process.exit(fail ? 1 : 0);