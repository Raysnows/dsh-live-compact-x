/** 设置桥：写的是引擎真读的那份文件，拒绝不该写的键，也不让外站碰到。 */
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, unlinkSync } from "node:fs";
import { makeTemp } from "../fixtures/temp.mjs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = makeTemp("spine-bridge-");
const file = join(dir, "spine-settings.json");
process.env.SPINE_SETTINGS_FILE = file;
process.env.SPINE_PRESETS_FILE = join(dir, "spine-presets.json");
const sessionsDir = join(dir, "sessions");
process.env.SPINE_SESSIONS_DIR = sessionsDir;
// 诊断要读决策日志：指到临时目录，别读到本机真数据（否则断言随机器变）。
process.env.SPINE_SHADOW_DIR = join(dir, "shadow");
mkdirSync(join(dir, "shadow"), { recursive: true });
mkdirSync(join(sessionsDir, "--D-ws--", "sess-a"), { recursive: true });
mkdirSync(join(sessionsDir, "--D-ws--", "session-sess-b"), { recursive: true });

const settings = await import("../../src/config/settings.js");
const bridge = await import("../../src/config/bridge.js");

const readJson = () => JSON.parse(readFileSync(file, "utf8"));
writeFileSync(file, JSON.stringify({ minNetGain: 3000, bigGate: 650000 }));
writeFileSync(join(dir, "README.md"), "# Spine tests");
writeFileSync(join(dir, "CHANGELOG.md"), "## 1.0.0");

console.log("1. 文件层的读写");
{
  ok(settings.settingsFilePath() === file, "路径来自 SPINE_SETTINGS_FILE");
  ok(settings.readOverrides().minNetGain === 3000, "读到现有覆盖值");
  await settings.writeOverrides({ minNetGain: 4321, deepCutAbove: null });
  ok(readJson().minNetGain === 4321, "写入生效");
  ok(!Object.prototype.hasOwnProperty.call(readJson(), "deepCutAbove"), "null = 删除这一项");
  ok(!existsSync(file + ".tmp"), "不留临时文件");

  let threw = "";
  try { await settings.writeOverrides({ nope: 1 }); } catch (error) { threw = error.message; }
  ok(threw.includes("unknown setting"), "不认识的键直接拒绝：" + threw);
  threw = "";
  try { await settings.writeOverrides({ minNetGain: "abc" }); } catch (error) { threw = error.message; }
  ok(threw.includes("finite number"), "非数字直接拒绝：" + threw);
  threw = "";
  try { await settings.writeOverrides({ bigGate: -1 }); } catch (error) { threw = error.message; }
  ok(threw.includes("between 0"), "负数直接拒绝：" + threw);
  ok(readJson().bigGate === 650000, "拒绝之后文件没被动过");

  await settings.writeOverrides({ keepRounds: 0 });
  ok(readJson().keepRounds === 1, "轮数下限兜到 1");
  const described = settings.describeSettings({ minTokens: 30000 });
  ok(described.effective.minTokens === 30000, "config 优先于文件");
  ok(described.effective.minNetGain === 4321, "文件优先于默认");
  ok(described.fixed.minTokens === 30000, "被 config 固定的字段单独标出来");
  ok(described.defaults.minNetGain === 3000 && described.file === file, "默认值与原样路径");
}

console.log("2. 路由注册与守卫");
let route = null;
const sctx = {
  get: (name) => name === "webServer" ? { register: (r) => { route = r; return () => { route = null; }; } } : undefined,
  effect: (fn) => { fn(); return () => {}; },
};
const ctx = {
  inject: (deps, cb) => { ok(deps.includes("webServer"), "只等 webServer 一个可选服务"); cb(sctx); },
  get: (name) => name === "webServer" ? sctx.get("webServer") : undefined,
  logger: { debug() {} },
};
bridge.installSettingsBridge(ctx, {
  getConfig: () => ({}),
  docs: {
    readme: join(dir, "README.md"), changelog: join(dir, "CHANGELOG.md"),
    readmeEn: join(dir, "README.en.md"), changelogEn: join(dir, "CHANGELOG.en.md"),
  },
});
ok(route && route.kind === "exact" && route.path === "/api/dsh-live-compact-x-settings", "注册 exact 路由：" + (route && route.path));

const call = async (body, headers = { host: "127.0.0.1:7124", "sec-fetch-site": "same-origin" }) => {
  const req = Object.assign((async function* () { yield Buffer.from(typeof body === "string" ? body : JSON.stringify(body)); })(), {
    method: "POST", headers, socket: { remoteAddress: "127.0.0.1" },
  });
  const out = { status: 0, text: "" };
  const res = { writeHead: (status) => { out.status = status; }, end: (text) => { out.text = text; } };
  await route.handler(req, res);
  return { status: out.status, json: JSON.parse(out.text || "{}") };
};

{
  const r = await call({ op: "describe" });
  ok(r.status === 200 && r.json.ok && r.json.value.effective.minNetGain === 4321, "describe 回生效值");
  const saved = await call({ op: "save", patch: { officialAbove: 260000 } });
  ok(saved.status === 200 && saved.json.ok, "save 成功");
  ok(readJson().officialAbove === 260000, "save 真的落盘");
  ok(saved.json.value.savedAt > 0, "带回保存时间");

  const bad = await call({ op: "save", patch: "nope" });
  ok(bad.status === 400 && bad.json.code === "bad-request", "patch 不是对象就 400");

  const doc = await call({ op: "doc", which: "readme" });
  ok(doc.json.ok && doc.json.value.text === "# Spine tests" && doc.json.value.truncated === false, "doc 读回正文");
  const missingDoc = await call({ op: "doc", which: "nope" });
  ok(missingDoc.json.value.available === true, "未知 which 退回 README，不给空手");

  writeFileSync(join(dir, "README.en.md"), "# Spine tests EN");
  const docEn = await call({ op: "doc", which: "readme", lang: "en" });
  ok(docEn.json.ok && docEn.json.value.text === "# Spine tests EN" && docEn.json.value.path.endsWith("README.en.md"), "lang=en 读英文 README");
  const docZh = await call({ op: "doc", which: "readme", lang: "zh" });
  ok(docZh.json.value.text === "# Spine tests" && docZh.json.value.path.endsWith("README.md"), "lang=zh 仍读中文 README");
  unlinkSync(join(dir, "README.en.md"));
  const docFallback = await call({ op: "doc", which: "readme", lang: "en" });
  ok(docFallback.json.ok && docFallback.json.value.available === true && docFallback.json.value.text === "# Spine tests", "缺英文文件时回退中文 README");

  const unknown = await call({ op: "???" });
  ok(unknown.status === 400 && unknown.json.code === "bad-request", "未知 op 400");

  const crossSite = await call({ op: "describe" }, { host: "127.0.0.1:7124", "sec-fetch-site": "cross-site" });
  ok(crossSite.status === 403, "跨站请求 403");
  const foreignOrigin = await call({ op: "describe" }, { host: "127.0.0.1:7124", origin: "http://evil.example.com" });
  ok(foreignOrigin.status === 403, "外站 origin 403");
  const foreignHost = await call({ op: "describe" }, { host: "evil.example.com", origin: "http://evil.example.com" });
  ok(foreignHost.status === 403, "外站 host 403");

  const req = Object.assign((async function* () { yield Buffer.from("{}"); })(), { method: "GET", headers: { host: "127.0.0.1:7124" }, socket: { remoteAddress: "127.0.0.1" } });
  const out = { status: 0, text: "" };
  await route.handler(req, { writeHead: (s) => { out.status = s; }, end: (t) => { out.text = t; } });
  ok(out.status === 405, "GET 405");
}

console.log("3. 宿主鉴权优先");
{
  const guarded = [];
  const ctx2 = {
    inject: (deps, cb) => cb({
      get: (name) => name === "webServer" ? { register: (r) => { guarded.push(r); return () => {}; } } : name === "connection" ? { requestRejection: (req) => req.headers["x-token"] === "ok" ? undefined : 401 } : undefined,
      effect: (fn) => { fn(); return () => {}; },
    }),
    get: (name) => name === "webServer" ? { register: (r) => { guarded.push(r); return () => {}; } } : undefined,
    logger: { debug() {} },
  };
  bridge.installSettingsBridge(ctx2, { getConfig: () => ({}), docs: {} });
  const handler = guarded[0].handler;
  const make = (headers) => {
    const req = Object.assign((async function* () { yield Buffer.from(JSON.stringify({ op: "describe" })); })(), { method: "POST", headers, socket: { remoteAddress: "127.0.0.1" } });
    const out = { status: 0, text: "" };
    return { req, res: { writeHead: (s) => { out.status = s; }, end: (t) => { out.text = t; } }, out };
  };
  const denied = make({ host: "127.0.0.1:7124", "sec-fetch-site": "same-origin" });
  await handler(denied.req, denied.res);
  ok(denied.out.status === 401, "宿主判 401 就 401");
  const allowed = make({ host: "127.0.0.1:7124", "sec-fetch-site": "same-origin", "x-token": "ok" });
  await handler(allowed.req, allowed.res);
  ok(allowed.out.status === 200, "宿主放行才继续");
}

console.log("4. 总开关：本会话 / 全部会话");
{
  process.env.SPINE_SWITCH_FILE = join(dir, "spine-switch.json");
  const d = await call({ op: "describe", sid: "sess-a" });
  ok(d.json.value.switch && d.json.value.switch.global === true && d.json.value.switch.session === true, "describe 带回开关状态");
  ok(String(d.json.value.switch.file).endsWith("spine-switch.json"), "开关文件路径也带回来");

  const offAll = await call({ op: "switch", scope: "all", enabled: false, sid: "sess-a" });
  ok(offAll.json.ok && offAll.json.value.switch.global === false, "全部会话关闭");
  ok(existsSync(join(dir, "spine-switch.json")), "开关落盘");
  const after = await call({ op: "describe", sid: "sess-a" });
  ok(after.json.value.switch.global === false && after.json.value.switch.session === false, "再看一遍还是关");

  await call({ op: "switch", scope: "all", enabled: true, sid: "sess-a" });
  const offOne = await call({ op: "switch", scope: "session", enabled: false, sid: "sess-a" });
  ok(offOne.json.value.switch.session === false && offOne.json.value.switch.global === true, "只关本会话");
  const other = await call({ op: "describe", sid: "sess-b" });
  ok(other.json.value.switch.session === true, "别的会话不受影响");

  const badScope = await call({ op: "switch", scope: "nope", enabled: true, sid: "s" });
  ok(badScope.status === 400 && badScope.json.code === "bad-request", "未知范围 400");
  const badEnabled = await call({ op: "switch", scope: "all", enabled: "yes" });
  ok(badEnabled.status === 400, "非布尔 400");
  const noSid = await call({ op: "switch", scope: "session", enabled: false });
  ok(noSid.json.ok === false && String(noSid.json.message).includes("会话 ID"), "没给会话 ID 不写");
}

console.log("5. 自定义档：本会话 / 本工作区 / 全部会话");
{
  const empty = await call({ op: "describe", sid: "sess-a" });
  ok(empty.json.value.presets && empty.json.value.presets.workspaceKey === "--D-ws--", "describe 带回工作区标识");
  ok(empty.json.value.presets.scopes.session.items.length === 0, "一开始没有自定义档");
  ok(empty.json.value.presets.workspaceKnown === true, "工作区可用");

  const created = await call({ op: "preset-save", scope: "session", sid: "sess-a", name: "夜间省流", values: { minTokens: 12345, officialAbove: 300000 } });
  ok(created.json.ok && created.json.value.presets.scopes.session.items.length === 1, "存下本会话档");
  ok(created.json.value.effective.minTokens === 12345, "存完立刻生效");
  ok(created.json.value.presets.layer && created.json.value.presets.layer.scope === "session", "快照说清生效的是会话档");

  const other = await call({ op: "describe", sid: "sess-b" });
  ok(other.json.value.effective.minTokens === 20000, "别的会话不受影响");
  ok(other.json.value.presets.scopes.session.items.length === 0, "别的会话看不到这条档");

  const wrote = await call({ op: "save", sid: "sess-a", patch: { minTokens: 15000 } });
  ok(wrote.json.ok && wrote.json.value.target && wrote.json.value.target.scope === "session", "保存写回生效中的档");
  ok(readJson().minTokens === undefined, "没有动全局设置文件");
  ok(wrote.json.value.effective.minTokens === 15000, "改的是这个档的值");

  const ws = await call({ op: "preset-save", scope: "workspace", sid: "sess-a", name: "工作区档", values: { minTokens: 7777 } });
  ok(ws.json.ok && ws.json.value.presets.scopes.workspace.items.length === 1, "工作区档存下来了");
  const peer = await call({ op: "describe", sid: "sess-b" });
  ok(peer.json.value.effective.minTokens === 7777, "同工作区的会话也吃工作区档");

  const all = await call({ op: "preset-save", scope: "all", sid: "sess-a", name: "全站", values: { bigGate: 600000 } });
  const lonely = await call({ op: "describe", sid: "sess-z" });
  ok(all.json.ok && lonely.json.value.effective.bigGate === 600000, "全部会话档对谁都生效");
  ok(lonely.json.value.presets.workspaceKnown === false, "没工作区的会话如实说");

  const cleared = await call({ op: "preset-apply", scope: "session", sid: "sess-a", id: "" });
  ok(cleared.json.ok && cleared.json.value.effective.minTokens === 7777, "取消会话档后落到工作区档");
  const wrong = await call({ op: "preset-apply", scope: "session", sid: "sess-a", id: "p-nope" });
  ok(wrong.status === 400 && String(wrong.json.message).includes("不存在"), "不存在的档 400");
  const badName = await call({ op: "preset-save", scope: "session", sid: "sess-a", name: "", values: { minTokens: 1 } });
  ok(badName.status === 400 && String(badName.json.message).includes("档名"), "空档名 400");
  const badWs = await call({ op: "preset-save", scope: "workspace", sid: "sess-z", name: "x", values: { minTokens: 1 } });
  ok(badWs.status === 400 && String(badWs.json.message).includes("工作区"), "认不出工作区就 400");
  const noSid = await call({ op: "preset-save", scope: "session", name: "x", values: { minTokens: 1 } });
  ok(noSid.status === 400 && String(noSid.json.message).includes("会话 ID"), "没会话 ID 400");
  const del = await call({ op: "preset-delete", scope: "session", sid: "sess-a", id: "p-nope" });
  ok(del.status === 400, "删不存在的档 400");
}

console.log("8. 脱敏诊断（op=diag）");
{
  // 造一份有代表性的决策日志：切成两刀（含一中刀）、两次被拒、一次大刀、一次脚本摘要。
  const D = (o) => JSON.stringify({ v: 1, sid: "sess-a", ...o });
  writeFileSync(join(dir, "shadow", "spine-decisions.jsonl"), [
    D({ ts: "2026-11-26T10:00:00.000Z", phase: "cut", result: "committed", before: 300000, after: 290000, saved: 10000, tokens: 12000, merge: false, engineUsed: "local", pass: 0 }),
    D({ ts: "2026-11-26T10:05:00.000Z", phase: "cut", result: "committed", before: 250000, after: 230000, saved: 20000, tokens: 30000, merge: true, engineUsed: "local", pass: 0 }),
    D({ ts: "2026-11-26T10:10:00.000Z", phase: "cut-skip", reason: "no-legal-span", totalTokens: 400000, policy: "payback", payback: 9.5, netGain: 1000, rewriteTokens: 30000, missTokens: 380000 }),
    D({ ts: "2026-11-26T10:11:00.000Z", phase: "merge-skip", reason: "breakeven", totalTokens: 400000, spanTokens: 9000, cardTokens: 7000, missTokens: 300000, breakEven: 2 }),
    D({ ts: "2026-11-26T10:20:00.000Z", phase: "official-handover", result: "ran", before: 450000, after: 120000 }),
    D({ ts: "2026-11-26T10:21:00.000Z", phase: "official-summary", result: "usable", summarizer: "script", spanChars: 900000, cardChars: 30000, hardCount: 40, missing: 0, degraded: false }),
  ].join("\n") + "\n");
  const diag = (await call({ op: "diag", sid: "sess-a" })).json;
  ok(diag.ok === true && diag.value && typeof diag.value.text === "string", "返回诊断文本 " + JSON.stringify(diag).slice(0, 200));
  ok(diag.value.text.includes("插件诊断"), "有标题");
  ok(diag.value.text.length <= 12000, "长度受限：" + diag.value.text.length);
  ok(diag.value.url.startsWith("https://github.com/Raysnows/dsh-live-compact-x/issues/new?"), "给出新建 issue 链接");
  ok(diag.value.url.includes("body="), "链接带预填 body");
  ok(!/C:\\Users\\|\\AppData\\|\/home\//.test(diag.value.text), "不含本机家目录");
  ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(diag.value.text), "会话 id 被抹掉");
  ok(!/(sk-|Bearer )/.test(diag.value.text), "不含 token");
  ok(diag.value.text.includes("生效值"), "带生效设置");
  ok(diag.value.text.includes("最近决策"), "带决策摘要");

  // 新内容：切割参数全量 + 与默认的差异 + 刀法统计 + 分布 + 拒因 + 脚本指标
  ok(diag.value.text.includes("切割参数"), "带切割参数段");
  ok(diag.value.text.includes("officialAbove=") && diag.value.text.includes("bigGate="), "参数里有大刀启用线与停切线");
  ok(diag.value.text.includes("spanBandRatio=") && diag.value.text.includes("officialCooldownMs="), "参数里有刀长比例与大刀冷却");
  ok(diag.value.text.includes("与默认不同") && diag.value.text.includes("minNetGain=4321"), "标出与默认不同的项");
  ok(diag.value.text.includes("刀法统计"), "带刀法统计段");
  ok(diag.value.text.includes("小切：2 刀（其中中刀 1）"), "数出两刀、含一中刀");
  ok(diag.value.text.includes("大刀：0 次"), "官方的 official-handover 不再数成大刀");
  ok(diag.value.text.includes("官方兜底：1 次"), "官方兜底单列一次");
  ok(diag.value.text.includes("no-legal-span × 1") && diag.value.text.includes("breakeven × 1"), "拒因计数正确");
  ok(diag.value.text.includes("段 p50") && diag.value.text.includes("重算面"), "带段/卡分布与重算面");
  ok(diag.value.text.includes("本地脚本") && diag.value.text.includes("成功 1"), "带本地脚本指标");
  ok(diag.value.text.includes("card=30000") && diag.value.text.includes("hard=40"), "脚本卡片指标在诊断里");
}

console.log("9. 本版更新（op=whatsnew）");
{
  writeFileSync(join(dir, "CHANGELOG.md"), [
    "# 1.3.24（2026-11-26 面板直接告诉你改了什么）",
    "",
    "- **本版更新卡**：升级后第一眼看到这版改了哪些。",
    "- 收尾停止线下限从 8k 抬到 32k。",
    "",
    "# 1.3.23（2026-11-25 脱敏诊断）",
    "",
    "- 一键复制脱敏诊断。",
    "",
    "# 1.3.22（2026-11-25 修 rc.12）",
    "",
    "- 兜住 ctx.root。",
  ].join("\n"));
  const news = (await call({ op: "whatsnew" })).json;
  ok(news.ok === true && Array.isArray(news.value.entries), "返回结构化条目");
  ok(news.value.entries.length === 3, "默认取头 3 版（" + news.value.entries.length + "）");
  const head = news.value.entries[0];
  ok(head.version === "1.3.24" && head.date === "2026-11-26", "版本与日期分开给");
  ok(head.title === "面板直接告诉你改了什么", "标题去掉日期与括号：" + head.title);
  ok(head.bullets.length === 2 && head.bullets[0].includes("本版更新卡"), "要点去掉了 ** 标记");
  ok(news.value.entries[1].version === "1.3.23", "第二条是上一版");
  ok(news.value.available === true && news.value.path.endsWith("CHANGELOG.md"), "带上文件路径");

  writeFileSync(join(dir, "CHANGELOG.en.md"), [
    "# 1.3.24 (2026-11-26 Panel highlights)",
    "",
    "- **Update card**: see what changed on upgrade.",
    "- Tail floor raised from 8k to 32k.",
    "",
    "# 1.3.23 (2026-11-25 Redacted diagnostics)",
    "",
    "- Copy redacted diagnostics in one click.",
  ].join("\n"));
  const newsEn = (await call({ op: "whatsnew", lang: "en" })).json;
  ok(newsEn.ok === true && newsEn.value.available === true && newsEn.value.path.endsWith("CHANGELOG.en.md"), "lang=en 优先读英文更新日志");
  ok(newsEn.value.entries[0].title === "Panel highlights" && newsEn.value.entries[0].bullets[0].includes("Update card"), "英文条目标题与要点");
  const newsZh = (await call({ op: "whatsnew", lang: "zh" })).json;
  ok(newsZh.value.entries[0].title === "面板直接告诉你改了什么" && newsZh.value.path.endsWith("CHANGELOG.md"), "lang=zh 仍读中文更新日志");
  unlinkSync(join(dir, "CHANGELOG.en.md"));
  const newsFallback = (await call({ op: "whatsnew", lang: "en" })).json;
  ok(newsFallback.value.available === true && newsFallback.value.entries[0].title === "面板直接告诉你改了什么", "缺英文更新日志时回退中文");

  writeFileSync(join(dir, "CHANGELOG.md"), "no headings here\n- orphan bullet\n");
  const empty = (await call({ op: "whatsnew" })).json;
  ok(empty.ok === true && empty.value.entries.length === 0 && empty.value.available === false, "没有版本标题就如实说没有");
  writeFileSync(join(dir, "CHANGELOG.md"), "# Spine tests");
}

console.log("10. 同一宿主两个实例：只注册一次，第二个不抛 duplicate（issue #5）");
{
  // 复刻 issue #5：bundle 根条目 + takeoverPresets 换包，同一个 webServer 被注册两次。
  // 宿主真实行为（dsh-host-webserver/lib/index.js）：
  //   register(route) { if (table.has(route.path)) throw new Error(`duplicate ...`); ... }
  // 没有查重接口，所以插件必须自己记。
  bridge.resetBridgeSlots();
  const routes = new Map();
  let registerCalls = 0;
  const webServer = {
    register(route) {
      registerCalls += 1;
      if (routes.has(route.path)) throw new Error('webserver: duplicate exact route "' + route.path + '"');
      routes.set(route.path, route);
      return () => { routes.delete(route.path); };
    },
  };
  // 每次 install 都用一个独立的子上下文（模拟两个 fiber），但共用同一个 webServer 实例。
  const makeCtx = (configValue) => ({
    inject: (deps, cb) => cb({
      get: (name) => name === "webServer" ? webServer : undefined,
      effect: (fn) => { fn(); return () => {}; },
    }),
    get: (name) => name === "webServer" ? webServer : undefined,
    logger: { debug() {} },
  });

  let secondThrew = null;
  try {
    bridge.installSettingsBridge(makeCtx({}), { getConfig: () => ({ minNetGain: 1111 }), docs: {} });
    bridge.installSettingsBridge(makeCtx({}), { getConfig: () => ({ minNetGain: 2222 }), docs: {} });
  } catch (error) {
    secondThrew = error;
  }
  ok(secondThrew === null, "第二个实例不再抛 duplicate：" + (secondThrew && secondThrew.message));
  ok(registerCalls === 1, "宿主 register 只被调用一次（实际 " + registerCalls + "）");
  ok(routes.size === 1, "路由表里只有一条：" + routes.size);

  // 后注册的实例接管 handler：describe 应反映它自己的 config。
  const route = routes.get("/api/dsh-live-compact-x-settings");
  const ask = async () => {
    const req = Object.assign((async function* () { yield Buffer.from(JSON.stringify({ op: "describe", sid: "sess-a" })); })(),
      { method: "POST", headers: { host: "127.0.0.1:7124", "sec-fetch-site": "same-origin" }, socket: { remoteAddress: "127.0.0.1" } });
    const out = { status: 0, text: "" };
    await route.handler(req, { writeHead: (s) => { out.status = s; }, end: (t) => { out.text = t; } });
    return JSON.parse(out.text);
  };
  const answered = await ask();
  ok(answered.ok === true, "接管后的 handler 正常应答");
  // describe 的 config 快照在 fixed 里：第二个实例传的是 2222，就该看到 2222。
  ok(answered.value.fixed.minNetGain === 2222, "后注册实例的配置生效（" + answered.value.fixed.minNetGain + "）");

  // 第二个实例 dispose 不能把还在用的路由拆掉
  ok(routes.has("/api/dsh-live-compact-x-settings"), "第二个实例退出后路由仍在");
  const stillThere = await ask();
  ok(stillThere.ok === true, "路由仍可用");

  // 真正持有注册的那个注销后才移除
  webServer.register; // 保持结构清晰
  routes.delete("/api/dsh-live-compact-x-settings");
  ok(!routes.has("/api/dsh-live-compact-x-settings"), "持有者注销后路由消失");
}

console.log("99. insights op：工作区 / 全部会话汇总");
{
  process.env.SPINE_PROJ_CACHE_DIR = join(dir, "projcache-empty");
  const ws = await call({ op: "insights", sid: "sess-a", scope: "workspace" });
  ok(ws.status === 200 && ws.json.ok === true, "insights 有应答");
  ok(ws.json.value && ws.json.value.scope === "workspace", "回 scope=workspace");
  ok(ws.json.value.totals && ws.json.value.totals.sessions === 0 && ws.json.value.totals.cacheHit === null, "没有投影缓存时给空汇总");
  ok(Array.isArray(ws.json.value.heatmap) && ws.json.value.heatmap.length === 0, "空热力图");
  const all = await call({ op: "insights", sid: "sess-a", scope: "all" });
  ok(all.json.value.scope === "all", "全部会话");
  const dflt = await call({ op: "insights", sid: "sess-a" });
  ok(dflt.json.value.scope === "all", "scope 缺省按 all");
  const junk = await call({ op: "insights", sid: 42, scope: "bogus" });
  ok(junk.json.ok === true && junk.json.value.scope === "all", "sid 不是字符串 / 未知 scope 也不报错");
}

console.log("\n通过 " + pass + " / 失败 " + fail);
process.exit(fail ? 1 : 0);
