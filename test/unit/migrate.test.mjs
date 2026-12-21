/** 旧版配置迁移：完全没改过的旧推荐快照整套升级；定制过的旧档整套原样保留（含故意的 1K 下限）。 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { makeTemp } from "../fixtures/temp.mjs";

let pass = 0, fail = 0;
const ok = (c, n, x = "") => { if (c) { pass++; console.log("  ok  " + n); } else { fail++; console.log("  FAIL  " + n + " " + x); } };

const work = makeTemp("spine-migrate-");
const presetsFile = join(work, "spine-presets.json");
const settingsFile = join(work, "spine-settings.json");
process.env.SPINE_PRESETS_FILE = presetsFile;
process.env.SPINE_SESSIONS_DIR = join(work, "sessions");
process.env.SPINE_SETTINGS_FILE = settingsFile;

const M = await import("../../src/config/migrate.js");
const { LEGACY_BASELINES, CURRENT_BASELINE, RECOMMENDED, migrateValues, legacyBaselineFor } = M;
const settings = await import("../../src/config/settings.js");
const P = await import("../../src/config/presets.js");

const LEGACY = LEGACY_BASELINES[0];

console.log("1. 历史基线识别");
{
  ok(legacyBaselineFor(LEGACY) === LEGACY_BASELINES[0], "1.5.1 时代的整套快照认到 1.3.24–1.5.1 基线");
  const early = { ...LEGACY, keepRoundTokens: 32000 };
  ok(legacyBaselineFor(early) === LEGACY_BASELINES[1], "更早的 32k 收尾线快照认到早期基线");
  ok(legacyBaselineFor({ officialAbove: 450000 }) === null, "只写了一两个旧值的设置不当作旧快照");
  ok(legacyBaselineFor(CURRENT_BASELINE) === null, "当前基线不迁移");
  const currentWithOldValue = { ...CURRENT_BASELINE, officialAbove: 450000 };
  ok(legacyBaselineFor(currentWithOldValue) === null, "新版里故意调回 45 万不被当成旧快照");
  ok(legacyBaselineFor({ ...LEGACY, officialAbove: 500000 }) === null, "旧基线改过一项就是自定义档，不算旧快照");
  ok(legacyBaselineFor({ ...LEGACY, chunkMin: 1000, officialAbove: 500000 }) === null, "同样是 1K 下限但整份有改动：保留自定义，不按旧快照处理");
  ok(Object.keys(RECOMMENDED).every((k) => CURRENT_BASELINE[k] === RECOMMENDED[k]), "推荐档与完整基线一致");
  const client = readFileSync(new URL("../../client.js", import.meta.url), "utf8");
  const at = client.indexOf('id: "recommended"');
  const valuesAt = client.indexOf("values: {", at);
  const block = client.slice(valuesAt, client.indexOf("},", valuesAt));
  ok(at > 0 && Object.keys(RECOMMENDED).every((k) => {
    const hit = new RegExp("\\b" + k + "\\s*:\\s*([0-9.]+)").exec(block);
    return hit && Number(hit[1]) === RECOMMENDED[k];
  }), "服务端基线跟界面推荐档逐项一致（以后改推荐档别忘了同步迁移基线）");
}

console.log("2. 旧整套快照 → 新版基线；改过的旧档整套保留（含故意设的 1K 下限）");
{
  const all = migrateValues(LEGACY);
  ok(all.legacy === true && all.changed === true, "旧快照被识别并迁移");
  ok(Object.keys(LEGACY).every((k) => all.values[k] === CURRENT_BASELINE[k]), "未改过的项全部换成新版基线");
  ok(all.values.deepCutAbove === 120000, "未改过的旧推荐快照：中刀线跟着推荐档开放到 120000");
  ok(all.values.minTokens === 48000 && all.values.chunkMin === 8000 && all.values.officialAbove === 270000 && all.values.burstCuts === 2 && all.values.minNetGain === 8000,
    "大刀线 45 万→27 万、小刀起点/净收益等换成新版");
  const tweaked = { ...LEGACY, minTokens: 30000, keepRounds: 4, deepCutAbove: 120000, officialScript: 1, paybackTurns: 8 };
  delete tweaked.paybackSteps;
  const got = migrateValues(tweaked);
  ok(got.legacy === false && got.changed === false, "改过的旧档不当作未改快照，不自动改任何数值");
  ok(got.values.minTokens === 30000 && got.values.keepRounds === 4 && got.values.deepCutAbove === 120000 && got.values.officialScript === 1, "用户改过的值保留");
  ok(got.values.chunkMin === 1000 && got.values.officialAbove === 450000 && got.values.minNetGain === 3000 && got.values.burstCuts === 3, "旧档里其它旧值也整套保留，不被猜成「没改过」");
  ok(got.values.paybackSteps === 8 && got.values.paybackTurns === undefined, "旧别名仍并入 paybackSteps");
  ok(got.values.paybackTurns === undefined, "旧别名不再留在值里");
  const again = migrateValues(got.values, { base: got.base });
  ok(again.changed === false && JSON.stringify(again.values) === JSON.stringify(got.values), "再次迁移幂等、不再改动");
  const oldLow = migrateValues({ ...LEGACY, officialAbove: 500000, paybackTurns: 8 });
  ok(oldLow.values.chunkMin === 1000 && oldLow.values.officialAbove === 500000 && oldLow.values.minTokens === 20000, "旧自定义档故意设的 1K 下限整套保留，不抬回 8K");
  const future = { minTokens: 60000, chunkMin: 8000, officialAbove: 300000, keepRounds: 3 };
  const explicit = migrateValues({ minTokens: 48000, chunkMin: 8000, officialAbove: 450000, keepRounds: 3 }, {
    base: { minTokens: 48000, chunkMin: 8000, officialAbove: 270000, keepRounds: 3 },
    current: future, defaults: { minTokens: 20000 },
  });
  ok(explicit.values.minTokens === 60000 && explicit.values.officialAbove === 450000 && explicit.values.chunkMin === 8000,
    "记了基线的档：与基线相同的跟进新版，不同的保留（今后升级同一套逻辑）");
  const explicitLow = migrateValues({ minTokens: 48000, chunkMin: 1000, officialAbove: 270000 }, {
    base: { minTokens: 48000, chunkMin: 8000, officialAbove: 270000 }, current: future,
  });
  ok(explicitLow.values.minTokens === 60000 && explicitLow.values.chunkMin === 1000 && explicitLow.values.officialAbove === 300000,
    "记了基线的新版档：故意设的 1K 下限低于基线，升级时保留");
  const oldBase = { ...CURRENT_BASELINE, deepCutAbove: 0 };
  const upgraded = migrateValues({ ...oldBase, officialAbove: 500000 }, { base: oldBase });
  ok(upgraded.values.deepCutAbove === 120000, "1.6.7–1.6.8 旧基线的档：没动过的中刀线跟到新版推荐 120000");
  ok(upgraded.values.officialAbove === 500000 && upgraded.values.minTokens === CURRENT_BASELINE.minTokens, "同一份旧档里改过的 50 万保留、没改过的项才跟新版");
  const futureBase = { ...CURRENT_BASELINE, deepCutAbove: 120000 };
  const explicitOff = migrateValues({ ...futureBase, deepCutAbove: 0 }, { base: futureBase, current: futureBase });
  ok(explicitOff.values.deepCutAbove === 0, "新版保存后显式关掉中刀（0 与基线 120000 不同）：升级时保留 0");
}

console.log("3. 自定义档文件：旧档迁移、新版档不动、读不落盘、写时落盘并带基线");
{
  const legacyPreset = { ...LEGACY, officialAbove: 500000, deepCutAbove: 120000, paybackTurns: 8 };
  const fileV1 = {
    version: 1,
    scopes: {
      all: {
        active: "p-old",
        items: [
          { id: "p-old", name: "老档改过一点", values: legacyPreset, createdAt: 1, updatedAt: 2 },
          { id: "p-pure", name: "整份没改过的旧推荐档", values: { ...LEGACY, paybackTurns: 8, paybackSteps: undefined }, createdAt: 7, updatedAt: 8 },
          { id: "p-new", name: "新版故意 45 万", values: { ...CURRENT_BASELINE, officialAbove: 450000 }, createdAt: 3, updatedAt: 4 },
          { id: "p-part", name: "只存两项", values: { minTokens: 12345, officialAbove: 220000 }, createdAt: 5, updatedAt: 6 },
        ],
      },
    },
  };
  const originalText = JSON.stringify(fileV1, null, 2) + "\n";
  writeFileSync(presetsFile, originalText, "utf8");
  const snap = P.presetsSnapshot("sess-migrate");
  const items = snap.scopes.all.items;
  ok(items.length === 4, "四个档都读出来了");
  ok(items.every((item) => !Object.prototype.hasOwnProperty.call(item, "base")), "对外快照不暴露内部基线字段");
  const oldItem = items.find((i) => i.id === "p-old");
  ok(oldItem.values.officialAbove === 500000 && oldItem.values.deepCutAbove === 120000 && oldItem.values.minTokens === 20000 && oldItem.values.chunkMin === 1000 && oldItem.values.burstCuts === 3 && oldItem.values.minNetGain === 3000,
    "改过的旧自定义档整套保留：50 万/中刀线 12 万/故意 1K 下限都不动");
  ok(oldItem.values.paybackSteps === 8 && oldItem.values.paybackTurns === undefined, "旧档别名并入新键");
  const pureItem = items.find((i) => i.id === "p-pure");
  ok(Object.keys(CURRENT_BASELINE).every((k) => pureItem.values[k] === CURRENT_BASELINE[k]), "整份没改过的旧推荐档：全部换成新版基线");
  const layer = P.presetLayerFor("sess-migrate");
  ok(layer.officialAbove === 500000 && layer.chunkMin === 1000 && layer.minNetGain === 3000 && layer.minTokens === 20000, "生效层保留改过的旧自定义档原样");
  const newItem = items.find((i) => i.id === "p-new");
  ok(newItem.values.officialAbove === 450000 && newItem.values.minTokens === 48000, "新版里故意设的旧值不动");
  const partItem = items.find((i) => i.id === "p-part");
  ok(partItem.values.minTokens === 12345 && partItem.values.officialAbove === 220000 && Object.keys(partItem.values).length === 2, "只存两项的档原样保留");
  ok(readFileSync(presetsFile, "utf8") === originalText, "只读不改磁盘上的旧文件");

  await P.applyPreset({ scope: "all", sid: "sess-migrate", id: "p-new" });
  const written = JSON.parse(readFileSync(presetsFile, "utf8"));
  ok(written.version === 2, "落盘升到新结构");
  const persistedOld = written.scopes.all.items.find((i) => i.id === "p-old");
  ok(persistedOld.values.officialAbove === 500000 && persistedOld.values.chunkMin === 1000 && persistedOld.values.minNetGain === 3000 && persistedOld.values.paybackSteps === 8 && persistedOld.values.paybackTurns === undefined,
    "改过的旧档原值落盘（只归一别名）");
  ok(persistedOld.base && persistedOld.base.minTokens === 48000 && persistedOld.base.officialAbove === 270000, "旧档也补上当前基线");
  const persistedPure = written.scopes.all.items.find((i) => i.id === "p-pure");
  ok(persistedPure.values.chunkMin === 8000 && persistedPure.values.officialAbove === 270000 && persistedPure.values.minTokens === 48000 && persistedPure.values.paybackSteps === 8,
    "整份没改过的旧档升级值落盘");
  ok(written.scopes.all.active === "p-new", "套用操作照常");

  const saved = await P.savePreset({ scope: "session", sid: "sess-migrate", name: "新档", values: { minTokens: 54321 } });
  const after = JSON.parse(readFileSync(presetsFile, "utf8"));
  const savedRaw = after.scopes["session:sess-migrate"].items.find((i) => i.id === saved.id);
  ok(savedRaw && JSON.stringify(savedRaw.base) === JSON.stringify(CURRENT_BASELINE), "新存的档记下当前基线");
}

console.log("4. 保存的旧设置：没改过的整套升级、改过的整套保留；内存迁移、下次保存落盘");
{
  const legacySettings = { ...LEGACY, minNetGain: 4321, deepCutAbove: 120000, paybackTurns: 8 };
  delete legacySettings.paybackSteps;
  const originalText = JSON.stringify(legacySettings, null, 2) + "\n";
  writeFileSync(settingsFile, originalText, "utf8");
  const view = settings.readOverrides();
  ok(view.minNetGain === 4321 && view.deepCutAbove === 120000 && view.chunkMin === 1000 && view.officialAbove === 450000 && view.minTokens === 20000, "改过的旧设置整套保留，含 1K 下限与 45 万线");
  ok(view.paybackSteps === 8 && view.paybackTurns === undefined, "旧设置别名并入新键");
  ok(readFileSync(settingsFile, "utf8") === originalText, "只读不改磁盘上的设置文件");
  const effective = settings.readSettings({}, {});
  ok(effective.chunkMin === 1000 && effective.minNetGain === 4321 && effective.officialAbove === 450000 && effective.paybackSteps === 8 && effective.deepCutAbove === 120000,
    "引擎读到保留后的生效值");
  await settings.writeOverrides({ minTokens: 55000 });
  const persisted = JSON.parse(readFileSync(settingsFile, "utf8"));
  ok(persisted.minTokens === 55000 && persisted.minNetGain === 4321 && persisted.deepCutAbove === 120000 && persisted.chunkMin === 1000 && persisted.officialAbove === 450000 && persisted.paybackSteps === 8 && persisted.paybackTurns === undefined,
    "用户再次保存时写入保留的原值和本次修改");

  const pureLegacy = { ...LEGACY, paybackTurns: 8 };
  delete pureLegacy.paybackSteps;
  writeFileSync(settingsFile, JSON.stringify(pureLegacy), "utf8");
  const pureView = settings.readOverrides();
  ok(pureView.chunkMin === 8000 && pureView.officialAbove === 270000 && pureView.minTokens === 48000 && pureView.burstCuts === 2 && pureView.minNetGain === 8000 && pureView.paybackSteps === 8 && pureView.paybackTurns === undefined,
    "完全没改过的旧设置整套：全部升到新版基线，别名归一");
  const pureEff = settings.readSettings({}, {});
  ok(pureEff.chunkMin === 8000 && pureEff.officialAbove === 270000 && pureEff.minTokens === 48000 && pureEff.paybackSteps === 8, "引擎读到升级后的整套值");

  writeFileSync(settingsFile, JSON.stringify({ officialAbove: 450000 }), "utf8");
  ok(settings.readOverrides().officialAbove === 450000, "只改一个旋钮的旧值设置不被当作整套旧快照");
  writeFileSync(settingsFile, JSON.stringify({ ...CURRENT_BASELINE, officialAbove: 450000 }), "utf8");
  ok(settings.readOverrides().officialAbove === 450000, "新版整套里故意写的 45 万不动");
  writeFileSync(settingsFile, JSON.stringify({ paybackTurns: 7 }), "utf8");
  ok(settings.readSettings({}, {}).paybackSteps === 7 && settings.readOverrides().paybackTurns === undefined, "单独旧别名 paybackTurns 照读并归一");
}

console.log("\n通过 " + pass + " / 失败 " + fail);
process.exit(fail ? 1 : 0);
