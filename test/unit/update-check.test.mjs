/** 更新检查：semver 比较、npm registry 超时/失败兜底、bridge update-check 路由与缓存。 */
let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };

import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "spine-update-"));
process.env.SPINE_SETTINGS_FILE = join(dir, "spine-settings.json");
process.env.SPINE_PRESETS_FILE = join(dir, "spine-presets.json");
process.env.SPINE_SESSIONS_DIR = join(dir, "sessions");
process.env.SPINE_SHADOW_DIR = join(dir, "shadow");
mkdirSync(process.env.SPINE_SESSIONS_DIR, { recursive: true });
mkdirSync(process.env.SPINE_SHADOW_DIR, { recursive: true });
writeFileSync(process.env.SPINE_SETTINGS_FILE, "{}");

const bridge = await import("../../src/config/bridge.js");

console.log("1. 版本号比较");
ok(bridge.isNewerVersion("1.7.2", "1.7.1") === true, "1.7.2 > 1.7.1");
ok(bridge.isNewerVersion("v1.8.0", "1.7.1") === true, "v1.8.0 > 1.7.1");
ok(bridge.isNewerVersion("2.0.0", "1.9.9") === true, "主版本号优先比较");
ok(bridge.isNewerVersion("1.7.1", "1.7.1") === false, "同版本不算更新");
ok(bridge.isNewerVersion("1.7.0", "1.7.1") === false, "旧版本不算更新");
ok(bridge.isNewerVersion("1.8.0", "1.8.0-beta.1") === true, "正式版高于同号预发布版");
ok(bridge.isNewerVersion("1.8.0-beta.2", "1.8.0-beta.1") === true, "预发布序号更大算更新");
ok(bridge.isNewerVersion("abc", "1.7.1") === false && bridge.isNewerVersion("", "1.7.1") === false && bridge.isNewerVersion("1.7.2", "") === false, "空或非法版本不触发更新");

console.log("2. fetchNpmLatestVersion 抓取与失败兜底");
{
  const calls = [];
  const v = await bridge.fetchNpmLatestVersion({ fetch: async (url) => { calls.push(url); return { ok: true, json: async () => ({ version: "1.7.2" }) }; } });
  ok(v === "1.7.2" && calls[0] === bridge.NPM_LATEST_URL, "从 npm registry latest 端点取版本：" + calls[0]);
  const bad = await bridge.fetchNpmLatestVersion({ fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }) });
  ok(bad === "", "registry 非 200 返回空字符串");
  const boom = await bridge.fetchNpmLatestVersion({ fetch: async () => { throw new Error("network down"); } });
  ok(boom === "", "网络异常不抛出，返回空字符串");
  const deprecated = await bridge.fetchNpmLatestVersion({ fetch: async () => ({ ok: true, json: async () => ({ version: "4.6.0", deprecated: "版本号填错了（本应是 1.4.6），请不要使用" }) }) });
  ok(deprecated === "", "最新版被标记废弃（误发的 4.6.0）时不当作可更新版本");
}

console.log("3. bridge update-check 路由与进程内缓存");
{
  let latestCalls = 0;
  let route = null;
  const webServer = { register: (r) => { route = r; return () => {}; } };
  const ctx = {
    inject: (deps, cb) => cb({ get: (n) => (n === "webServer" ? webServer : undefined), effect: (fn) => fn() }),
    get: (n) => (n === "webServer" ? webServer : undefined),
    logger: { debug() {} },
  };
  bridge.installSettingsBridge(ctx, {
    getConfig: () => ({}),
    docs: { version: "1.7.1", repo: "https://github.com/Raysnows/dsh-live-compact-x" },
    checkLatestVersion: async () => { latestCalls += 1; return "1.7.2"; },
  });
  const callOn = async (targetRoute, body) => {
    const req = Object.assign((async function* () { yield Buffer.from(JSON.stringify(body)); })(), {
      method: "POST", headers: { host: "127.0.0.1:7124", "sec-fetch-site": "same-origin" }, socket: { remoteAddress: "127.0.0.1" },
    });
    const out = { status: 0, text: "" };
    const res = { writeHead: (s) => { out.status = s; }, end: (t) => { out.text = t; } };
    await targetRoute.handler(req, res);
    return { status: out.status, json: JSON.parse(out.text || "{}") };
  };
  const call = (body) => callOn(route, body);
  const r1 = await call({ op: "update-check" });
  ok(r1.status === 200 && r1.json.ok && r1.json.value.hasUpdate === true && r1.json.value.latest === "1.7.2" && r1.json.value.current === "1.7.1", "有新版时返回 hasUpdate:true 和最新版本号");
  ok(r1.json.value.url === "https://github.com/Raysnows/dsh-live-compact-x/releases/latest", "返回升级链接 " + r1.json.value.url);
  await call({ op: "update-check" });
  ok(latestCalls === 1, "进程内缓存生效，不重复打 registry（调用 " + latestCalls + " 次）");
  await call({ op: "update-check", force: true });
  ok(latestCalls === 2, "显式 force 才重新检索");

  // 失败兜底：checkLatestVersion 抛错也要 200 + hasUpdate:false，不让面板报错
  let route2 = null;
  const ws2 = { register: (r) => { route2 = r; return () => {}; } };
  bridge.installSettingsBridge({ inject: (d, cb) => cb({ get: () => ws2, effect: (fn) => fn() }), get: () => ws2, logger: { debug() {} } }, {
    getConfig: () => ({}), docs: { version: "1.7.1" },
    checkLatestVersion: async () => { throw new Error("registry timeout"); },
  });
  const r2 = await callOn(route2, { op: "update-check" });
  ok(r2.status === 200 && r2.json.ok && r2.json.value.hasUpdate === false, "检索异常兜底为无更新、HTTP 200（" + JSON.stringify(r2.json.value) + "）");
}

console.log("\n通过 " + pass + " / 失败 " + fail);
process.exit(fail ? 1 : 0);
