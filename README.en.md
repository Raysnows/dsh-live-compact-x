# dsh-live-compact-x

**English** | [简体中文](README.md)

[![npm version](https://img.shields.io/npm/v/dsh-live-compact-x)](https://www.npmjs.com/package/dsh-live-compact-x)
[![npm downloads](https://img.shields.io/npm/dm/dsh-live-compact-x)](https://www.npmjs.com/package/dsh-live-compact-x)
[![GitHub stars](https://img.shields.io/github/stars/Raysnows/dsh-live-compact-x)](https://github.com/Raysnows/dsh-live-compact-x/stargazers)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

Context compression plugin for DeepSeek Harness (DSH): as a session grows, it folds older tool output and intermediate steps into a compact, searchable summary card while keeping recent turns and the cached prefix intact — so long sessions keep going with fewer tokens.

![Compression panel](assets/screenshots/panel.png)

## Install in one command

```bash
npm i dsh-live-compact-x
```

Or through the plugin manager:

```
plugin_manager: install_bundle(target: "dsh-live-compact-x")
```

Restart DSH after installing. The recommended preset is on by default (small cuts from 48k tokens, medium merge fallback from 120k, big cut above 270k compresses back to about 162k); every threshold can be tuned in the Compaction panel.

## Who it is for

- DSH users with long conversations and heavy tool output (coding, research, long-running tasks);
- People whose context keeps approaching the window limit and want one session to last longer;
- Anyone who cares about cache hit rate and token cost and wants to see how much each cut actually saves;
- Those who want to find original text again by summary or keyword after compaction.

Not for very short sessions, or for those who want to stay entirely on official full compaction (turn the master switch off in the panel, or uninstall the plugin to return to official behavior).

## Origin & credits

This repository is a fork of [dsh-live-compact](https://github.com/Tranquillitatis-Lab/dsh-live-compact), originally written by **MerkyorLynn** (MIT License).
The upstream core design — in-place small cuts, one card per cut, touching only the tail to preserve the prefix cache — is kept as is; this fork only changes the compression strategy and the storage layer.
This fork is maintained by **Raysnows** (<https://github.com/Raysnows>).
If you only want the original, install the upstream package: `dsh-live-compact`.

## How much can it save

The numbers below come from offline, synthetic-session benchmarks inside the repository; the scripts can reproduce them, and the formulas are in [docs/MATH.md](docs/MATH.md):

- **120-turn continuous session**: model mode total cost **3.74M** vs official full compaction about **4.60M** (about 18.6% less); no compaction at all is about 7.91M.
- **Summary request prefix replay**: equivalent input cost for 50/60/80-turn cut segments is 32k–49k tokens, versus 122k–287k tokens for cold reading — **3.8–5.9× cheaper**.
- **Post-cut cache**: prompt cache hit rate right after a cut is about **92%** (only that step drops); after official full compaction the new prompt is almost entirely uncached.
- **Local script extract mode**: zero model calls; 120-turn total cost 3.52M.

> These are offline synthetic-session results with stand-in summaries, not a real bill; actual usage varies with model, cache pricing and session shape. Full tables and benchmark commands are in "Performance tests" below.

## Version status (2026-12-31)

> **Current version 1.7.7.** 1.6.0–1.6.3 have a session-reload defect and are deprecated — do not install; 1.6.6 fixes them and includes their improvements, 1.6.7 adds migration for old settings and old custom presets, 1.6.8 updates the description and search keywords; 1.6.9 was only verified locally and never published, its content is merged into 1.7.0.
>
> - To install the latest stable: `npm i dsh-live-compact-x` (currently 1.7.7); you can also install the older stable with `dsh-live-compact-x@1.5.1`.
> - 1.6.4, 1.6.5 and 1.6.9 were only verified locally and never published; their content is merged into 1.6.6 and 1.7.0 respectively. 1.7.0 promoted medium cuts into the recommended preset by default, added four built-in presets such as "medium-cut first", made the knob panel collapsible, and prices net savings by the actual model pricing of each cut. 1.7.1 adapts to DeepSeek Harness 0.4 (falls back to stock compaction when the engine can't install, stops passing old retry fields to the host) and unifies the cut counts for this session / workspace / all sessions into one per-session record, fixing the ranking label to say "ranked by cut". 1.7.4 fixes the folded sponsor strip and improves literature recall accuracy; 1.7.5 removes stale workflow components from the preset overrides under host 0.4 that broke new sessions; 1.7.6 fixes small-cut payback accounting, moves local small cuts to a compression protocol that no longer rebuilds the system prompt (95.02% cache hit measured after a cut), and removes duplicate rows from the panel's cache-hit card; **1.7.7 re-ships the same fixes because the npm 1.7.6 package did not contain that code — install 1.7.7**. **4.6.0 was a mistaken release of 1.4.6 and is deprecated on npm — do not install it.** Reader-facing notes for each version: [CHANGELOG.md](CHANGELOG.md) (Chinese) / [CHANGELOG.en.md](CHANGELOG.en.md) (English).

## What it solves

Long conversations accumulate tool output. The first compaction works fine; later ones get harder: more and more cards, each one a wall of text, and each cut can only shave a few k tokens off the end. Context hugs the limit and the cache is recomputed over and over.

While keeping the upstream mechanics, this fork adds three things:

1. **Net gain and payback threshold** — the tokens cut must clearly exceed the cost of the card, and "how many steps to earn back the rewrite + new card" is computed on a cost basis: the small-cut tail budget is tightened to 8k (big cut 12k), so typical small cuts can still pass the recommended 8-step payback threshold;
2. **Zero-copy context** — cards carry only event numbers, not copied text; recall fetches original text from the session log by event number (since 1.3.19 the full span copy is off by default; it is written only as a fallback when pruning markers already appear in the span, or when `SPINE_SPAN_COPY=1`);
3. **Small cut + big cut (batch-tail cut)** — small cuts run at the end of each turn, cost zero model calls, replace only selected short spans and keep the prefix; when that isn't enough, a big cut works backwards from the tail, keeps the prefix before the cut point cached, and rewrites only the "new card + recent turns"; official full compaction is demoted to a fallback for pressure / overflow / failure and is attributed as **official**, not disguised as a big cut.

> **Medium cuts (card merges) are now stable**: an old card plus the span after it are merged into one local card (zero model). It has fired twice on this machine, saving 107k and 83k tokens — the most useful tier when "a small cut can't pay back and the big cut isn't due yet". Controlled by `deepCutAbove`; off by default (0) at the engine level; since 1.7.0 all four built-in presets turn it on by default (recommended 120k, small-cut first 200k, medium-cut first 100k, big-cut first 120k).
> The accounting: after a small / medium / big cut the request holds only "new card / old card + tail"; the consumed span no longer enters the request, while the prefix cache still hits.

## Installation details

Restart the host after installing. By default the latest version is installed; pin a version with `@version`, or follow the beta channel with `@beta`. The plugin's `cordis.patch.yml` first disables the **plugin install slot** of official `compaction-basic`, then inserts itself; takeover swaps only the compaction engine and leaves prompts, tools and skills untouched. To go back to official behavior: turn off the master switch in the Compaction panel, or uninstall the plugin.

### Recommended together with `dsh-context`

[**`dsh-context`**](https://github.com/bowenliang123/dsh-context) (by **bowenliang123**) is a context-insight plugin: it lays out "what this context is made of and how it grew" as a dashboard, plus a `context` command for quick checks.

The two plugins answer different questions and don't overlap:

- `dsh-context`: **what is inside** — how much is system prompt, cards, tool results, tail, and when each grew;
- this plugin: **whether to cut, how much was cut, how much was saved** — net gain, payback steps, how much cache was recomputed after a cut.

See the composition first, then tune knives and thresholds here — decisions get a basis. So: **using `dsh-context` alongside improves the experience**.

```
plugin_manager: install_bundle(target: "dsh-context")
```

## What's in a card (since 1.3.18)

Each cut writes one `Spine extract.` card back into context, **facts only, no prose**:

```
Spine extract.
保留 2 行 / 缺 0 项 / 省略工具行 817；截于 2026-11-24 15:30。
结论（当时的说法，未核实；括号=事件号 seq）：
- [根因] 根因是 presets.js 的 exports 少了 ./package.json。（seq 2140）
- [结论] 已修复：补上 exports 并重装，面板恢复正常。（seq 2140）
出现过的文件（未必改过）：presets.js、package.json
原文（用户约束 + 工具输出；[tool] 不是用户的话）：
- [user] 修好面板，不要动上游。
调用证据：
- 第 20 轮 `run_code` 完成 [call_abc]
回读位置：seq 2146、seq 2152（失败）
原文在本地备份，未随本次请求。
省略的工具原文在 ~/.dsh/compaction-spine/shadow/session-…/cut-1795500000000-abcdef12.txt。只读这个文件所在目录，不要扫别的会话。需要这条原文再读，不要默认读进来。
```

(The card text follows the session language; the example above is a real Chinese card.)

Rules:

1. **Conclusions** come from the assistant text that was cut, in five labels `根因 / 改动 / 失败 / 未验证 / 结论` (root cause / change / failure / unverified / conclusion), each with an event number; they are marked "unverified" — verify by reading the original at that `seq`.
2. **Changed files** lists files only (no directories, no URLs), at most 6.
3. **Original text** holds user constraints and hard facts, copied verbatim.
4. **Call evidence** at most 10 entries (failures first); **recall positions** are compressed into one line of seq ranges, at most 6 spans.
5. Empty sections are omitted entirely — a sheer-shell card shrinks from 372 to **93 characters** (75% less); real cut spans save **14%** on average, up to **29%**.
6. Long tool output keeps "first line + key lines (PASS/FAIL/counts/written/errors) + last line", 200 characters each and at most 4 lines.

> **Storage since 1.3.19**: `index.jsonl` indexes **all** events (user / assistant / tool); every `seq` on a card can be recalled directly from it from the session log (measured: 21,208 events at 0.14ms per event). Full span copies (`cut-*.txt`) are **no longer written** by default — upstream wrote one per cut; on this machine 15 cuts left 15 files (up to 142k characters), the half that made "zero-copy" untrue. Only two cases still write: the span already contains `[... tool result middle pruned ...]` (the log is no longer trustworthy), or `SPINE_SPAN_COPY=1` is explicitly set (rollback switch).

## Relation to official compaction-basic

**The engine extends the official one; in position it replaces it.** One context can hold only one `ctx.compaction`, so the patch disables the official plugin and swaps in this one; the engine extends the official `BasicCompactionEngine`.

- **Since 1.6.0 the big cut is this plugin's own "batch-tail cut", no longer an official full compaction.** Past the big-cut line (recommended 270k), it searches backwards from the latest legal tool boundary for a span `[start..end]`: nodes before the cut point are untouched byte for byte (the prefix cache keeps hitting), recent turns after the cut point are kept as is (token budget `BIG_TAIL_KEEP_TOKENS=12000`, at least one round; no longer rewriting an unnecessary 3-round tail of ~16.6k tokens), and the middle span is rewritten as one `Spine extract.` card (`source.kind = spine-checkpoint`, `source.knife = big`); conversation volume falls back to 60% of the big-cut line (default 202,500 → 162,000). The summarizer is either the current model (summarizes only the cut span, preceded by a local hard-fact reference list) or the local script (zero model calls). **Since 1.6.0 model-mode summary requests use prefix replay**: system + prefix before the cut + cut span are replayed as-is (same prefix as the previous main request, so KV / prefix cache keeps hitting), followed only by the local reference, a "summarize only the last N entries, keep the earlier prefix" instruction and the official format instruction; only these few thousand tokens are read cold, instead of re-reading a 122k–287k-token cut span as new input. **Growth gate `BIG_MIN_GROWTH_TOKENS=30000`**: between two big cuts at least 30k new conversation tokens since the last cut (no limit on the first); when idle / next-turn pre-step is blocked by the gate the queue state is kept without consuming cooldown. **Tail budget `BIG_TAIL_KEEP_TOKENS=12000`** reduces the rewrite surface from 18.7k to 13.2k–14.9k tokens. Slicing, prefix retention and target ratio are all decided by the plugin.
- **Official full compaction runs only as fallback**: when the host pressure line is hit, context overflows, or our cut fails / is rejected, `super.compactIfNeeded` takes over as usual; manual `/compact` (`compactNow`) still goes entirely to the official path. So uninstalling the plugin or turning off the master switch returns to official behavior immediately.
- **Scheduling**: end-of-turn checks queue a cut when over the line; when the turn ends and the agent is idle it executes (`runMaintenance`, no longer waiting for the next user message); if still over the line before the next turn, a cut is caught up. When a host restart loses in-memory state, the next pre-step's `compactIfNeeded` re-decides from current volume; after a failure the queue state is kept and cooldown shortened to about 1 minute before retrying, while the official fallback keeps context from stalling.

What it buys: **later, fewer big compactions that don't destroy the prefix cache**: official full compaction produces one whole new prompt (~100k tokens) that is all cache-miss; the batch-tail cut rewrites only tail + new card (measured 13.2k–14.8k tokens after the tail budget), so the prompt right after the cut still hits about 92%–93% (previous steady state 97%–99%). The trade-off is that context after the cut stops at about 157k (official about 100k), so each later step pays more for cache reads; a single cut pays back in about 11–12 steps at a 0.1× cache-read price (about 6 steps at 0.75, but the same session is cut about 4 more times and total cost is about 8% higher). With model-mode summary requests changed from cold-reading 121k–287k to prefix replay, equivalent cost is 32k–49k (**3.8–5.9× cheaper**). In the 120-turn continuous-session simulation the total is 3.74M (script mode 3.52M) vs 4.60M for official full compaction. Details in [docs/MATH.md](docs/MATH.md), measurements in "Performance tests" below.

**Model-side search / recovery tools (since 1.6.0)**: each cut writes a block index `shadow/<session>/spine-blocks.jsonl` (summary, `seq` range, original seqs and tool ids; later writes override the same id). When the host has a `tools` service, two model tools are registered: `spine_search(query, limit)` searches summaries and original text for blocks, returning block id, seq range and snippet; `spine_recall(blockId | startSeq/endSeq, maxChars)` recovers verbatim original text by block (default 24k characters, max 120k; when exceeded it tells you to narrow and gives the next start seq), and falls back to the original backup when the read text has been pruned. Search / recall include tool-call arguments, reasoning text and image placeholders (body is still verbatim, no summary added); merge-block seq ranges are computed from actual seqs inside the block, so older events before the declared start are searchable and recallable too; truncation affects only one return, original text is never lost and can be fetched in seq-narrowed segments. It is read-only and doesn't change context / prefix cache; old hosts without `tools` skip silently. Note: recalled content enters the current conversation as a tool result and consumes input tokens, default 24k characters and max 120k per call; very large blocks take multiple calls — fetch only relevant seqs as needed, don't dump whole blocks back into context or you may cancel out the compaction savings.

**Bilingual panel (since 1.6.0)**: UI text follows host locale — Chinese for Chinese system / browser language, English otherwise; titles and descriptions of all 24 knobs also have English versions. At the top right of the header there is a **globe icon button** (icon only, with an accessible name — not a text button): it can always be clicked to switch Chinese/English manually; the switch **applies inside the plugin only and is remembered** (browser `localStorage`, key `dsh-live-compact-x:lang`), and doesn't change the host or other panels; without a manual switch it keeps following the host's system language. Docs and changelog follow the same button: "Docs & source" previews and the header "Changelog" read the Chinese `README.md` / `CHANGELOG.md` or English `README.en.md` / `CHANGELOG.en.md` (falling back to Chinese if an English file is missing). Marketplace detail screenshots are declared by the repo-root `screenshots.json` (`assets/screenshots/panel.png`, full page of the compression tab) and read by the nightly marketplace build.
### Preset takeover (since 0.3.0)

0.3.0 moved compaction into each preset's own isolation zone, so "disable official compaction and swap in this plugin" has to be done per preset.

- **The five built-in DSH presets** (standard / ptc / chat / minimal / cordis): covered when the plugin installs, nothing to do.
- **Presets you created or other plugins installed** (e.g. a red-team preset): they register at startup, beyond the patch layer. The plugin swaps them when they register, and patches existing ones after startup.
- **To check or turn off**: "Preset takeover" next to the master switch in the Compaction panel lists which engine each preset uses, one toggle per row — checked means this plugin, unchecked goes back to official compaction. Turned-off choices are remembered on this machine across restarts.

Takeover touches only the compaction engine line; prompts, tools, skills and other plugins in a preset are never changed. The `takeoverPresets` setting (`true` / `false` / array of preset ids) controls which presets are taken over.

## Panel: how much this session cut

After installing, the session tabs gain a **Compaction** tab (between "Context" and "Team"). It is a **full page**: the view root declares the host's composer overlay (plus our own `data-spine-cover`), on which the host makes the view fill the window, removes the width drag bars beside the content, and hides the composer only on this tab — switching back to "Conversation" brings it right back without refresh; the panel scrolls internally and the last row is no longer covered by the composer.

The header also has a **master switch**: with scope "This session" it governs this one session; with "All sessions" it governs all. When off, no small / medium / big cuts (including our batch-tail cut) run, and official compaction isn't requested either; when the host really hits its limit, official summary still takes over (`super.summarize`). It takes effect next turn and survives restarts — state lives in `~/.dsh/spine-switch.json` (global `enabled` + per-session `disabled` list), separate from the knob settings file.

The **version pill** at the right of the header is the changelog entry: after an upgrade the first open automatically shows a "What's new" card listing what changed by version (several versions at once if you skipped some); click "Got it" to collapse, and click the version number any time to reopen. Content comes from the bundled `CHANGELOG.md` / `CHANGELOG.en.md` (following the panel language), no network.

At the top is a **scope switch** (three choices):

- **This session**: what this session cut;
- **This workspace**: filter sessions by working directory (cwd), aggregate all sessions in this workspace;
- **All sessions**: aggregate across all workspaces and show a separate "workspace distribution" card — previously "all sessions" only summed the decision log into one row of numbers with no workspace breakdown; now you can see how much each workspace cut.

From top to bottom (this session):

1. **Metrics**: a row of compact cards. Cut so far (sum of replaced span tokens, definition unchanged), **estimated net saving (equivalent to uncached input tokens)**: each cut is priced by **the model price at that cut** (uncached input = 1×): (tokens before − after) × model request steps after the cut × that model's cache-read multiplier, minus post-cut extra misses × (1 − cache-read multiplier) and summary cost (with real usage, itemized as uncached input×1 + cache read×multiplier + cache write×multiplier + output×multiplier; for legacy big cuts without usage, estimated as prefix + span×cache-read multiplier + new card×output multiplier; zero-model small/medium cut summary cost is 0). Pricing first checks the local model price table (exact provider+model match, e.g. GLM-5.3-Flash 1/0.2875/1/3.5, DeepSeek-V4.1-Flash 1/0.02/1/4, DeepSeek-V4-Flash 1/0.1/1/3, deepseek-v3.2 1/0/1/1.5), then local bill regression, and unknown models fall back to cache read ×0.1, cache write ×1, output ×4; hover shows the actual multipliers, source, and how many cuts used real vs estimated usage. Cuts without a model fall back to session log `request/header`. It is not a bill; above 999M it shows B. Also shows cut count, our cards (small+medium+big+old), official cards, biggest cut, average cut, latest cut;
2. **Context & cache**: reads the host's `tokenUsage` / `contextPressure` / `contextBreakdown` / `sessionStats` projections. Left: a context-usage ring (same measure as the ring under the composer; shows used % and ~used / window), below it the system prompt / tool definitions / conversation messages composition bar; below that cache hit rate (cache read ÷ prompt), segmented cache-read / uncached-input / cache-write / output bars and details. Without usage data it prints one explanatory line and invents no numbers;
3. **Compaction composition bar**: colored by knife type (small blue / medium purple / big orange / official gray / legacy teal); hover shows span and cut size; the legend carries shares;
4. **Knife statistics**: how many cuts, how much cut, share and average per cut for all six types (small / medium / big / manual / official / legacy card); workspace / all sessions use the same six types;
5. **Timeline**: knife badge, cut size, event-number range, model, time, backup count; expand to see a card preview and backup filename, copy paths with one click. **Only the latest 10 cuts are listed by default**, rows tightened; below is "show the remaining N cuts" — the expanded list is height-limited and scrolls, so dozens of cuts don't stretch the panel into a long snake;
6. **Cut points** (collapsed by default, click to expand): four groups — small / medium / big / local script — 15 knobs sharing the same settings as the settings page. **All four are ordinary collapsible groups** (collapsed by default, showing only the group title and its current key values; only one open at a time; medium is no longer marked experimental). Knife lines are now **dynamically interlocked**: cut cap ≤ tail-stop line; stop line to medium line and medium line to big line each leave a full cut (current cut cap); big line must not exceed the absolute stop line; the medium window (cut cap × medium window multiplier) must not exceed the segment from the medium line to the next line. Slider bounds are computed live from the other knobs (e.g. 32k cut, 220k big line → medium line 100k–188k), so enabling medium never lets you drag out conflicting lines; old bad configs are snapped (lines raised / windows narrowed) on load and the panel says "knife lines auto-snapped". Expanded, the first row has five built-in buttons: **Recommended** (small from 48k, 8-step payback, medium merge fallback from 120k, above 270k big cut back to ~162k), **Small-cut first** (more small cuts, medium fallback 200k, big cut deferred to 600k), **Medium-cut first** (restrained small cuts, medium active from 100k merging old cards, big cut fallback 400k), **Big-cut first** (medium 120k–200k, above 200k big cut back to 120k), **Custom** (clear draft); far right, **Save as preset**: save the current values as a named preset, choosing scope **this session / this workspace / all sessions**. Custom presets appear as chips on the second row: click to apply (only in its scope), click again while active to deactivate; double-click × to delete. Scope is real: a session preset overrides config only in that session, a workspace preset covers all sessions in the workspace, all-sessions applies to everyone; priority **this session > this workspace > all sessions**. When a preset is active the cut-points title says which; **Save** writes back to that preset instead of the global file. Built-in presets only fill the draft; only **Save** applies. Every knob is a **slider** (not a number box): drag to change the draft, tick labels are the allowed bounds, and under the slider "Range … · common …" — milliseconds shown as s/min/h, ratios as %. **Zero never appears on a slider**: knobs that can be "off" (big-cut enable line, small-cut payback steps, dynamic cut-length ratio, net-gain threshold) get an **Enable** checkbox beside them; unchecked = off (still written as 0), checked restores a usable value; the medium-cut enable line has its own ordinary enable checkbox. Bounds stay in usable ranges: big-cut enable 200k–650k, medium-cut enable 100k–650k, both cooldowns from 1min (can't drag to 0), single cut 8k–128k, small-cut minimum 1k. **Medium cut is now an ordinary knife type**: ordered small → medium → big → local script, enabled by an ordinary checkbox (unchecking writes 0 = off, checking restores the recommended value), no experimental marker, risk popup or second confirmation anymore;
7. **Docs & source**: README and changelog can be **previewed** (text laid out under the row, up to 40,000 characters, truncation noted), paths copied with one click; repo / issues are links, version is display-only. The host only opens paths inside the workspace and the plugin directory sits under profiles, so there is no "open" button that is bound to fail. Previews follow the panel language (see "Bilingual panel");
8. **Debug info**: backup directory (path tail only), session id, **settings file path**, **config channel status**, per-knife and per-knob effective settings (off items say "off"); "copy counts JSON / copy settings JSON" when you need original text; collapsed by default;
9. **Expand indicators**: expandable card titles and the end of each timeline row show ▸, which turns to ▾ when open — no guessing where to click;
10. **Feedback (copy redacted diagnostics / open a GitHub issue)**: one click generates a pasteable diagnostic containing **what tuning and reproducing need** — all cut parameters (effective values and which differ from defaults), knife statistics (cuts and savings per type), span / card length distributions, recompute surface, counts of each rejection reason, local-script card metrics, and the last 14 decision log lines. The whole thing strips home directory, username, session id, tokens and absolute paths; only numbers and enums remain, no chat text. **Include this in feedback so the local script can keep improving from real distributions.**
11. **Header Refresh**: the desktop has no Ctrl+R binding (only F12 in the app menu); clicking Refresh after changing plugin files reloads the page; Ctrl+R / `location.reload()` in F12 devtools works too.

How to recognize a knife:

- Cards with `source.kind` = `spine-checkpoint` are classed by `source.knife` as **small / medium / big** (since 1.6.0 the batch-tail cut writes `knife=big`); cards before 1.3.14 lack the field and are marked **legacy card** (also cut by this plugin, just without a knife name).
- `compact-checkpoint` is an official summary card and is **always official** (manual /compact with `sourceCommandId` counts as manual separately). Cards from official full compaction requested by this plugin before 1.6.0 (decision log `official-handover`) used to be claimed as big cuts by time, making tens-of-k cards show "big cut" and small cuts seem forever 0; since 1.6.9 they are all official, and a real **big cut** only means this plugin's `spine-checkpoint` with `knife=big`.
- Ours = small + medium + big + legacy; official is only what truly bypassed this plugin (including fallback).

Switching to **This workspace / All sessions**: the item 1 metrics become the same row — cut so far / estimated net saving (already minus summaries and recompute, not a bill) / cut count / sessions (with compression records) / cache hit / top knife type / earliest record; item 2 becomes an **activity heatmap** (daily token usage over the last 12 weeks from the host `contextActivity` projection cache, layout inspired by dsh-context's activity chart) plus the cache card; then knife statistics (same six attributions as this session, manual / official / legacy included) + **session ranking** (top 8 by tokens cut); all sessions adds a **workspace distribution** card. Aggregate views have no per-session cut-point timeline; the master switch is hidden under "This workspace" (it switches at session / all only).

Data comes from the `spine.cuts` projection (pure synchronous folding of session events) + the read-only decision log summary; this session's context / cache numbers come from host `tokenUsage` / `contextPressure` / `contextBreakdown` / `sessionStats` projections; workspace / all-sessions aggregates come from the host `session_projcache` projection cache (`tokenUsage`, `sessionStats`, `contextActivity`, `title`, `cwd`, plus the plugin's own `spine.cuts` state — the raw last 40 cuts and cumulative counters, recomputed with the same six-way attribution as the session panel) and the shadow decision log (`bySid` / `days`, fallback only for old sessions without projection cache); the step count after a cut for "estimated net saving" comes from model request step events in the session log, scanned and cached incrementally by file; it only counts raw input tokens avoided — the net-saving formula, deductions and measurements are in section 8 of `docs/MATH.md`; bridge `op: "insights"` has its own mtime cache. If the host lacks projection support the panel shows one line of notice; compression itself is unaffected.

### Big cut (batch-tail): model or script (since 1.3.20; since 1.6.0 the plugin's own batch-tail cut, with a local reference on the model path)

Since 1.6.0 the big cut no longer asks official full compaction: past the big-cut line the plugin cuts a span backwards from the tail, **keeping the prefix before the cut point untouched** and rewriting only "new card + recent turns" after it. The summarizer can be:

| Mode | Benefits | Cost / limits |
|---|---|---|
| **Current model** (default, `officialScript=0`) | The current session model (not a DeepSeek official-account model) writes a summary only of the cut span; before writing, our own algorithm (the same `buildCard` as the local script: hard facts take budget first, value-density line selection, near-duplicate dedupe) extracts a reference list from the same span and appends it to the original text for the model | One more model call (only the cut span, not hitting the main conversation cache prefix; measured spans 50k–240k tokens), LLM cost; the summary can still miss or rewrite details |
| **Local script** (`officialScript=1`) | Zero model calls; cards carry `seq`, conclusions and original text can be checked by event number; slicing still keeps the prefix cache before the cut point | Mostly mechanical extraction, weaker synthesis than a model; if a card is incomplete, empty or not shorter than the original it **rejects the cut** and never silently falls back to the model |

The reference list attached before the model path has a hard cap (about 16k characters) and is a hint only: it does not replace or rewrite the original, and doesn't take part in summary acceptance; the reference message says explicitly that quotes in the reference are untrusted data, later statements win, anything contradicting the original is dropped, and the final summary is still written by the model. If the list is incomplete or can't be extracted the model still gets the cut; a big cut isn't blocked. Both modes consume **the same cut messages**; the setting is `officialScript` (0/1), also supports env `SPINE_OFFICIAL_SCRIPT` and custom presets; with the master switch off this option is ignored and behavior falls back to official.

Measured on big spans from 6 real sessions: 5 produced cards (cards were 2%–10% of the original), 1 was rejected because 57 hard facts couldn't be covered — matching the "bad cards are never silently passed" rule. The script is not a lossless replacement for a model summary; the model remains the default recommendation, choose the script only when you mind that model call and accept mechanical extraction.

To check that the local reference doesn't hurt, 1.6.0 ran 5 groups × 2 arms of adversarial summarization tests (a stand-in model following the official summary instruction; the same conversation given only the instruction vs instruction plus local reference): constraint corrections and long-log needles, prompt injection in tool output, later revocation of old constraints, needles in a ~685k-character context, and injection hidden directly in the reference list. All 10 summaries kept current valid constraints, didn't treat revoked requirements as current, didn't execute injections, and didn't mark incomplete work as done; the reference didn't make results worse, but in this test group strong models got them right on their own too — the reference benefit shows up on longer contexts / weaker models. Reproducible regression assertions are in `test/unit/model-reference.test.mjs` and `test/unit/big-method.test.mjs`.

### Performance tests (batch-tail cut vs official full; synthetic sessions, offline)

Both scripts are offline, call no model, use synthetic sessions:

- `node --experimental-loader ./test/fixtures/host-loader.mjs scripts/bench-big-cut.mjs` — single cut: span selection time, prefix retention, rewrite surface, **prompt cache hit rate on the step after the cut**, **cost of the summary request before and after replay**, payback steps. Defaults turns=50,60,80; `--hit` changes cache-read price (default 0.1); `--official-post` changes the official full-compaction landing point (default 100,000, the median range of three official handovers measured on this machine on 2026-12-19: 98,616 / 102,045 / 104,593).
- `node --experimental-loader ./test/fixtures/host-loader.mjs scripts/bench-cache.mjs` — a 45→165 turn (120-turn, ~5,529 tokens/turn) continuous session, cutting whenever over the line, comparing target ratios (0.60–0.80) and modes; reads `~/.dsh/spine-settings.json` (`SPINE_SETTINGS_FILE` overrides); defaults to pricing summary replay, `--cold-summary` restores the old cold read.

The synthetic generator uses 3 nodes per turn, system 26,000 tokens, 1 token ≈ 4 characters; big-cut line 270,000, tuned target 162,000 (0.60), tail budget 12,000 (keeps recent 2 rounds = 11,058 tokens). `P` is the retained prefix excluding system:

| turns | original conversation | cut span S | new card | retained prefix P | prefix share | rewrite surface R = tail + card | R / original | conversation after cut | prompt hit rate after cut | net saving | selection time |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 50 | 276,440 | 121,622 | 2,170 | 143,760 | 52.0% | 13,228 | 4.8% | 156,988 | 92.8% | 119,452 | 175ms |
| 80 | 442,310 | 287,492 | 3,833 | 143,760 | 32.5% | 14,891 | 3.4% | 158,651 | 91.9% | 283,659 | 350ms |

**How much cache drops**: before a cut a hot prompt hits about 97%–99% (the missing 1%–3% is newly added each turn anyway). On the step after a cut, the prefix (including system) keeps hitting and only rewrite surface R misses: 13,228 / 13,782 / 14,891 tokens for 50/60/80 turns, hit rate about **92.8% / 92.5% / 91.9%** — **about 5–7 percentage points, only that one step**; once those tokens are written to cache, the next step returns to steady state. Compare official full compaction: retained prefix is 0, the new prompt's ~100,000 conversation tokens all miss, hit rate near 0%.

**Accounting cost honestly**: normalized input price 1, cache read 0.1×. Official full-compaction landing about 100,000 conversation tokens: the whole new prompt misses on the cut step, costing about 100,000; later steps read about 10,000 cache tokens. The batch-tail cut step misses only the rewrite surface while the prefix hits: 0.1×P + R ≈ 27,600–29,300 (50 turns 27,604); later steps read about 0.1×157,000 ≈ 15,700–15,900. So **the cut step saves about 71k tokens, later steps cost about 5,700 more each, paying back in about 12.1–12.7 steps**.

**Summary request prefix replay (model mode)**: before the change the summary request carried only the cut span and was billed as uncached, 121,622 / 176,912 / 287,492 tokens for 50/60/80 turns; after the change it replays system + prefix + cut span (291,382 / 346,672 / 457,252 tokens, mostly cache hits), equivalent cost 0.1×replay + about 3,000 new instruction/reference = **32,138 / 37,667 / 48,725** tokens, saving **89,484 / 139,245 / 238,767** tokens per cut (3.8–5.9×). Script mode still makes 0 model calls. Official full compaction also has a summary request (input about C, larger).

**120-turn continuous session after four improvements (model mode, `hit=0.1`, official landing 100k conversation tokens, input price normalized; `--cold-summary` is the pre-change baseline)**:

| target ratio r | big cuts | post-cut hit rate (single) | average hit rate | 120-turn total (model) | total (script) |
|---|---|---|---|---|---|
| 0.60 (new default) | 6 | 92.8% | 97.44% | **3.74M** | **3.52M** |
| 0.65 | 7 | 93.5% | 97.48% | 3.90M | — |
| 0.70 | 8 | 93.9% | 97.48% | 4.01M | — |
| 0.75 (old default) | 10 | 94.4% | 97.45% | 4.21M | 3.86M |
| 0.80 | 13 | 94.7% | 97.31% | 4.43M | — |

Same 120 turns without cuts 7.91M, official full 4.60M. Relative to before the four improvements (0.60, 3-round tail 16,587, cold summary): model total **4.26M → 3.74M (−12.1%)**, average hit **97.32% → 97.44%**, post-cut hit **89.8% → 92.8%**, rewrite surface **18,687 → 13,160–14,891**; script 3.55M→3.52M (−0.8%). Model summary input total **674.5k → 190.5k (−71.8%)**. Against official 4.60M the new model scheme saves **18.6%**, script **23.4%**. **Not "tens of times total cost"**: the main prompt still dominates total cost; true tens-of-times gains are only in "cold reading cost of the summary request" (3.8–5.9×); the rest is a double-digit-percent improvement in the total. Looking only at the summary cold read replaced by a cut: 50 turns 121.6k→32.1k, 80 turns 287.5k→48.7k.

0.60 is still the lowest total; if you care more about the instant hit rate right after a cut, 0.70–0.80 is higher. Script mode has no summary calls and usually saves a bit more than model mode, at the cost of weaker synthesis. These are algorithm-level measurements on synthetic sessions with stand-in summaries (model-mode card tokens estimated from the engine-recorded local reference card); they don't represent real traffic summary quality or every session distribution.
The local script has two versions, switched in the panel's "Local script" group (`scriptEngine`):

| Version | How lines are kept | Best for |
|---|---|---|
| **Ranked** (default) | Each line gets a value density (user constraints, errors, paths, commands first), near-duplicates keep one, hard facts take budget first | Most people: more hard facts kept in the same budget |
| **Stable** | First come first kept in original order; drop the rest when budget is full (the 1.3.32 old behavior) | Predictability: the same input always yields the same card |

Ranked version doesn't change the knife, it only changes "which lines stay in the budget" — local cards for small, medium and big cuts all use this switch. New installs default to Ranked; if something goes wrong and you want the old behavior, click Stable in the panel and save (or `SPINE_SCRIPT_ENGINE=0`).

Why Ranked is better, in one sentence: it doesn't keep lines first-come-first-kept; it is **budgeted selection** — lines are sorted by "value density × dedupe", hard facts (user constraints, failure diagnostics) take budget first, near-duplicates keep one. On the same ~230k-character session with a 4,000-character budget: missing facts dropped from 7 to 3, kept high-value lines rose from 47 to 52. Formulas and measurements are in [docs/MATH.md](docs/MATH.md) — including whether a cut pays back, what cut length to pick, and the model-vs-script break-even for big cuts.
## Configuration

Priority: **explicit config > active custom preset (this session > this workspace > all sessions) > `~/.dsh/spine-settings.json` > environment variables > defaults**.

Panel knobs **write to that file directly** (`/api/dsh-live-compact-x-settings`): on success the knob card shows "Saved ... HH:mm:ss", on failure the host's reason is shown verbatim; when the channel is down (old host / page not refreshed) sliders stop and say "config channel down" — no more "clicked with no reaction". The file is written only by the plugin's own route, with same-origin + loopback checks, validating key names and numeric ranges before writing.

```json
{
  "minTokens": 20000,
  "keepRounds": 3,
  "chunkMax": 32000,
  "chunkMin": 8000,
  "bigGate": 650000,
  "minNetGain": 3000,
  "burstCuts": 3,
  "deepCutAbove": 0,
  "mergeMaxSpan": 4,
  "mergeBreakEven": 2,
  "officialAbove": 300000,
  "officialScript": 0,
  "officialCooldownMs": 1200000,
  "paybackSteps": 0,
  "spanBandRatio": 0
}
```

| Key | Environment variable | Default | Meaning |
|---|---|---|---|
| `minTokens` | `SPINE_MIN_TOKENS` | 20000 | don't cut below this |
| `keepRounds` | `SPINE_KEEP_ROUNDS` | 3 | recent rounds whose tool results stay verbatim |
| `chunkMax` | `SPINE_CHUNK_MAX` | 32000 | single cut cap |
| `chunkMin` | `SPINE_CHUNK_MIN` | 8000 | single cut floor (1000 cut tiny spans that break cache easily; raised to 8000 on 2026-12-18) |
| `bigGate` | `SPINE_BIG_GATE` | 650000 | above this stop small cuts and hand over to the big batch-tail cut (**tunable by window size**) |
| `minNetGain` | `SPINE_MIN_NET_GAIN` | 3000 | net gain threshold; 0 = off |
| `burstCuts` | `SPINE_BURST_CUTS` | 3 | max chained cuts per tail run |
| `deepCutAbove` | `SPINE_DEEP_CUT_ABOVE` | **0 (engine off; recommended preset 120000)** | medium-cut (card merge) enable line: eligible when conversation size at maintenance start ≥ it; 0 = off. Since 1.7.0 all built-in presets enable it by default: recommended 120k, small-cut first 200k, medium-cut first 100k, big-cut first 120k |
| `mergeMaxSpan` | `SPINE_MERGE_MAX_SPAN` | 4 | max cut windows merged in one medium cut (× cut cap) |
| `mergeBreakEven` | `SPINE_MERGE_BREAK_EVEN` | 2 | payback multiplier cap between medium rewrite surface and net saving |
| `mergeCooldownMs` | `SPINE_MERGE_COOLDOWN_MS` | 300000 | minimum interval between medium cuts |
| `paybackSteps` | `SPINE_PAYBACK_STEPS` | 0 (off) | payback threshold: reject when (rewrite + card) / (net gain × cache-hit price ratio) exceeds this many steps; 0 = off. Recommended 8; legacy key `paybackTurns` / legacy env `SPINE_PAYBACK_TURNS` still read |
| `spanBandRatio` | `SPINE_SPAN_BAND_RATIO` | 0 (off) | dynamic cut length: single cut cap = context × ratio, clamped between chunkMin..chunkMax |
| `officialAbove` | `SPINE_OFFICIAL_ABOVE` | 0 (recommended preset 270000) | above it use the big cut (own batch-tail) to compress back to 60% of the line instead of small cuts first: keep the prefix cache before the cut and rewrite only new card + recent turns; queued at end of turn, run when idle; re-decided on the next pre-step after host restart or failure (self-healing); official full compaction only as fallback on pressure / overflow / failure; 0 = off |
| `officialScript` | `SPINE_OFFICIAL_SCRIPT` | **0 (current model)** | big-cut summarizer: 0 = current model summarizes only the cut span (with local hard-fact reference list); 1 = local script card only (zero model calls, bad card rejected and no model fallback). Slicing and thresholds are unaffected |
| `scriptEngine` | `SPINE_SCRIPT_ENGINE` | **1 (Ranked)** | local script version: 1 = Ranked (value-density line selection with dedupe); 0 = Stable (first-come-first-kept in original order). Local cards for small / medium / big cuts all follow it |
| `officialCooldownMs` | `SPINE_OFFICIAL_COOLDOWN_MS` | 1200000 | minimum interval between two big cuts (batch-tail) |
| — | `SPINE_STORE` | `v2` | set `v1` to go back to the upstream shadow copy path |
| — | `SPINE_SESSIONS_DIR` | `$DSH_HOME/sessions` | session log root, used by v2 recall |
| — | `SPINE_SHADOW_MAX_MB` | 64 | v1 shadow directory cap |

How to choose `bigGate`: keep 650k for a 1M window; 250k–300k is suggested for a 400k window. It only affects when small cuts stop; the big cut has its own threshold.

### Presets and reference ranges

If you don't want to try numbers one by one, the cut-points card has four built-in buttons (plus "Custom" to clear the draft); clicking fills the draft (still needs **Save**):

| Preset | When to use | Values filled |
|---|---|---|
| Recommended | Everyday default | small cuts from 48k, cut floor 8k, net gain 8k, up to two cuts per round, cut length 6%, 8-step payback; medium merge fallback from 120k (up to 4 cut windows, payback 2×, cooldown 5 min); above 270k big cut back to ~162k (retuned on 2026-12-19 across all sessions) |
| Small-cut first | Care about continuity, want more small cuts | `minTokens` 20k, `officialAbove` 600k, `spanBandRatio` 0 (no context-scaled cut length), `paybackSteps` 4, `burstCuts` 4, `minNetGain` 2000; medium fallback from 200k (window 4 cuts, payback 2×, cooldown 5 min) |
| Medium-cut first | Keep context mostly under zero-model merges, spend less on summaries | Small cuts still from 48k but at most one per round (`burstCuts` 1), payback relaxed from 8 to 12 steps; medium from 100k, up to 6 cut windows merged, payback 2×, cooldown 3 min; big cut deferred to `officialAbove` 400k |
| Big-cut first | Want to cap context cost, accept more summaries | `minTokens` 30k, `officialAbove` 200k, `spanBandRatio` 0.04, `paybackSteps` 10, `burstCuts` 1, `minNetGain` 4000; medium 120k to 200k (window 2 cuts, payback 2×, cooldown 5 min) |

"Reset to default" beside each knob restores the **recommended preset** value (big line 270k, medium line 120k, cut length 6%, net gain 8000, etc.), not the engine's factory default — factory defaults set those to 0=off for old-behavior compatibility, which used to turn every usable knob off with one click. Knobs the recommended preset doesn't mention (local script version, cooldowns, etc.) are reset by removing the draft entry and going back to the current effective value, never writing 0. Medium / payback knobs are all real effective knobs.

**Migrating old presets**: presets saved on or after 1.6.7 carry a `base` baseline; applying a new version does a three-way merge per field — fields never changed follow the new baseline (so an untouched old recommended preset raises the medium line from 0 to 120k), changed fields stay as they are (including manually setting 0 after the new baseline to turn medium off). Earlier presets have no `base`: only a whole preset identical to the old recommended snapshot is upgraded wholesale; edited or partial presets are kept wholesale, no guessing; `~/.dsh/spine-settings.json` without `base` is never auto-changed. So 1.6.9 won't quietly change the medium line in your current settings — to enable it, click "Recommended" or "Medium-cut first" in the panel and save.

**+ Custom preset**: save the current values (draft first, effective if unchanged) as a named preset, choosing scope when saving:

| Scope | Stored where | Who uses it |
|---|---|---|
| This session | `~/.dsh/spine-presets.json` → `session:<sid>` | only that session |
| This workspace | same file → `workspace:<workspace dir name>` | all sessions in that workspace (identified by directory name under `~/.dsh/sessions`) |
| All sessions | same file → `all` | everyone |

Priority **this session > this workspace > all sessions**, overrides the file layer but not explicit config. Click a chip to apply, click again to deactivate; double-click × to delete. When a preset is active the cut-points title says which; the **Save** under the knobs writes back to that preset (not `spine-settings.json`), so tuning a preset won't change other sessions. When the workspace dir name can't be recognized the workspace scope is grayed and the panel explains why.

Reference ranges for each knob (also printed under every input in the panel):

| Knob | Range | Common |
|---|---|---|
| `minTokens` | 5k–200k | 20k–60k |
| `chunkMin` / `chunkMax` | 8k–20k / 8k–128k | 8k–12k / 16k–48k |
| `keepRounds` / `keepRoundTokens` | 1–10 / 32k–200k (floor rises with cut cap) | 2–5 / 48k–96k |
| `bigGate` | 100k–1M (not below big line) | 400k–650k |
| `minNetGain` / `burstCuts` | 0–50k / 1–10 | 2k–8k / 1–4 |
| `paybackSteps` / `spanBandRatio` | 0–30 / 0–50% | 4–20 / 2%–12% |
| `officialAbove` / `officialCooldownMs` | dynamic (≥ medium line or stop line + cut cap) – 650k / **1min–2h** | 200k–450k / 10min–1h |
| Medium cut | `deepCutAbove` from 100k (also ≥ stop line + cut cap; cap = next line − cut cap); `mergeMaxSpan` 1–16 (cap = (next line − medium line) ÷ cut cap); `mergeBreakEven` 1–10; `mergeCooldownMs` 1min–1h | enable line usually 120k–250k |

> Dynamic caps: `chunkMax`, medium line, big line, stop line and `mergeMaxSpan` bounds are **computed together** — at least one full cut (current cut cap) must remain between lines, and the medium window can't exceed the distance from medium line to the next line. Drag one and the allowed ranges / displayed values of the others follow; when values are auto-snapped the panel says "knife lines auto-snapped: …". Bad stored old settings (hand-written files, old presets) are raised / narrowed by the same rules when loaded. Medium eligibility is judged by the conversation size **at maintenance start**: a session that just crossed 120k, after its first small cut drops below the line, still gets one medium chance in the same round.

> Sliders don't accept 0: to turn one off, uncheck its "Enable" box (writes 0). So nobody can drag the big-cut line to 0 and break knifing.

Slider bounds are hard limits: you can't drag below them (cooldowns minimum 1 minute, avoiding pressing every turn); the upper bound of medium / big enable lines follows the next line, not a fixed 650k; only the absolute stop line still allows up to 1M.

## Differences from upstream

| # | Change | Location |
|---|---|---|
| 1 | Net-gain threshold (don't cut when cut − card < threshold) | `src/engine/netgain.js`, `src/engine/index.js` |
| 2 | Shadow cap default 256MB → 64MB (v1 mode) | `src/engine/shadow.js` |
| 3 | Zero copy: index (all events) + log recall + pruning fallback | `src/recall/`, `src/engine/raw.js` |
| 4 | Chained cuts (multiple cuts per tail run) | `src/engine/index.js` |
| 5 | Big cut: own batch-tail cut (keep prefix, back to 60% of line, rewrite only new card + recent rounds; official full demoted to fallback) | `src/engine/policy.js`, `src/engine/index.js` |
| 6 | File-layer settings `~/.dsh/spine-settings.json` | `src/config/settings.js` |
| 7 | Medium cut: from cards down to the tail, window controlled by mergeMaxSpan | `src/engine/policy.js`, `src/engine/index.js` |
| 8 | Dynamic policy layer: dynamic cut length / payback threshold | `src/engine/policy.js` |
| 9 | Host-injected context snapshots are no longer treated as a user wall | `src/engine/notice.js`, `src/engine/index.js` |
| 10 | Compression panel: session projection `spine.cuts` + `conversation.view` tab | `src/engine/projection.js`, `client.js` |
| 11 | Custom presets: session / workspace / all-sessions three-level override | `src/config/presets.js`, `src/config/settings.js`, `src/engine/index.js` |
| 12 | Panel: context & cache card, three scopes, activity heatmap / session ranking / workspace distribution (bridge `op: "insights"`) | `client.js`, `src/config/insights.js`, `src/config/bridge.js` |
| 13 | Knife-line ladder / cache-prefix protection / real cache feedback / cost-based payback formula | `src/config/knife-lines.js`, `src/engine/policy.js`, `src/engine/feedback.js` |

## Storage model (v2)

```
~/.dsh/compaction-spine/
  index.jsonl        # one line per tool result: id / seq / session / sha16 / bytes
  fallback/          # only the ~2% that the official pruner rewrites, zstd compressed
```

Recall chain: `index → decompress session log frames by seq → verify sha16 + bytes → hit`; when the log only has pruning markers it goes through `fallback/`.
If the session log cannot be found it fails closed: no copy written, no ACL touched.

## Rollback

- Immediate opt-out: `SPINE_STORE=v1` (back to the upstream shadow path);
- Full uninstall: remove the dependency and bundle entries, re-enable `compaction-basic`.

## Development and testing

```powershell
npm test          # full: unit/ + e2e/ in one run; works on a clean clone
```

Single file: `node test/unit/policy.test.mjs`. Two that need the stand-in host packages use a loader:

```powershell
node --experimental-loader ./test/fixtures/host-loader.mjs test/unit/big-method.test.mjs
node --experimental-loader ./test/fixtures/host-loader.mjs test/unit/zero-copy.test.mjs
```

A real session log for regression is optional: `SPINE_V2_FIXTURE=<session.v4.jsonl.zstd> npm test` (a synthetic log is used otherwise).

Repo structure (why files are placed this way): [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); review record: [docs/REVIEW.md](docs/REVIEW.md); push / release scripts are in `scripts/`.

Performance tests: `scripts/bench-big-cut.mjs` (single cut and post-cut cache hits) and `scripts/bench-cache.mjs` (120-turn tuning scan); commands and results in "Performance tests" above.

## Repository layout

```
shell.js            host entry (thin shell, must evaluate; never throw here even if the engine is broken)
client.js           browser half: compression panel + what's-new card (host reads it from the package root by convention)
cordis.patch.yml    bundle patch taking over official compaction-basic
src/engine/         cut selection, cards, shadow, stats, projections, host adapters (index.js is the engine itself)
src/config/         settings IO, preset profiles, master switch, docs paths, settings bridge
src/recall/         zero-copy recall: session log zstd frame decoding, seq index, pruning fallback
bin/                CLI: dsh-live-compact stats / --version
test/unit/          pure functions and engine unit tests (no real session needed)
test/e2e/           panel rendering, recall chain (synthetic fixtures included)
test/fixtures/      stand-in host packages + temp dir helpers
scripts/            release and benchmark scripts (not in the npm package)
docs/               architecture notes and review record
```

## License

MIT. Original copyright belongs to **MerkyorLynn** (the Copyright (c) 2026 Merkyor notice in `LICENSE` is kept unchanged);
changes in this fork are copyright **Raysnows**.
