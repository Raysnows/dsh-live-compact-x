**English** | [简体中文](CHANGELOG.md)

# 1.7.7 (2026-12-31 Re-ship the 1.7.6 fixes: small cuts work again, prefix cache survives)

- **Small cuts are no longer rejected by historical usage differences**: payback accounting now uses per-node estimates, so a provider usage baseline no longer blocks every small cut.
- **One accounting method for small cuts, with regression tests**: small-cut payback, medium-cut merging and cache guards share the same estimates; new and updated tests lock the boundaries.
- **Local small cuts no longer trigger a full host rebuild**: deterministic local summaries use the host's `compaction/prune` + replace record instead of `compaction/summary`, which made the host rebuild the system prompt; model summaries, medium and big cuts are unchanged.
- **Measured after a real cut**: the next request hit 95.02% cache, the following one 98.42%, and `reset:true` was 0.
- **Install 1.7.7, not the broken npm 1.7.6 package**: the npm 1.7.6 tarball did not contain this code; the GitHub `v1.7.6` tag points to the right source, but npm 1.7.6 should be deprecated. 1.7.7 is a complete re-ship plus the summary-card improvements below.
- **The panel cache-hit card no longer repeats itself**: duplicate headings and descriptions in the value rows are removed.
- **Summary cards keep user intent and conclusions first**: a full user-message section now leads each card (chronological, newest kept first, duplicates removed; old summary cards are not treated as user quotes; versions, corrections and constraints preserved), root causes/changes/unverified notes rank above routine conclusions, duplicate paper links and low-value file/job/recall noise are reduced, and truncation protects user intent and conclusions. The model-summary reference prompt now asks the model to keep each user turn's actual intent and corrections.
- **Summary cards no longer drop long user instructions or treat old cards as user quotes**: long user instructions (including older goal instructions) are no longer hidden from model-summary input by the 280-character cutoff, and model summary cards deterministically prepend the user's original words with a larger guard budget, prioritizing key old user goals when the budget is tight; old checkpoints (including text-marker-only ones) and noise are bounded/deduplicated, with lower tool/background-job caps and tighter merged/big-cut budgets while user messages, conclusions and old-card clues keep their own budgets.

# 1.7.6 (2026-12-31 Fix small-cut triggering and post-cut cache)

- **Small cuts trigger again**: payback accounting now uses one consistent estimate, so historical usage differences no longer make small cuts look unprofitable.
- **Local small cuts no longer wipe the cached prefix**: they use the host's new pruning record, replacing only the selected old span without rebuilding the whole system prompt.
- **The prefix cache survives a host restart**: after restarting DSH, local small cuts keep the cached prefix intact instead of recomputing it.
- **95.02% cache hit measured after a real cut**: the next request after a cut jumped from near-zero caching to 95.02%, and 98.42% on the following one.
- **Model summaries, medium cuts and big cuts are unchanged**: their selection, accounting and statistics behave as before.
- **Panel cache-hit card no longer repeats itself**: duplicate headings and descriptions in the value rows are removed, so each piece of information appears once.

# 1.7.5 (2026-12-24 Fix new sessions failing after upgrading to DSH 0.4)

> 4.6.0 was a mistaken release of 1.4.6 and is deprecated on npm — do not install or upgrade to it.

- **New sessions work again after upgrading the host**: stale references to components removed by the new host are cleaned from the presets, so standard mode and other built-in presets no longer fail to load.
- **Only missing references are removed; compaction takeover is unchanged**: the engine still plugs into each preset as before, and statistics and recall behave as in 1.7.4.
- **Older hosts still work**: the cleaned preset lists keep everything valid for older versions, so users on 0.3 and earlier are not broken by the new lists.
- **Sponsor strip and literature recall keep the 1.7.4 improvements**: the folded sponsor strip keeps its text upright, and long-article / paper recall remains more accurate.
- **Update checks ignore deprecated versions**: even if npm's version tag points to a deprecated package, no update prompt appears (4.6.0 stays deprecated).
- **Restart the host fully after upgrading**: preset lists are read at startup; after restart, new sessions work again and old sessions are unaffected.

# 1.7.4 (2026-12-24 Fix folded sponsor strip, more accurate literature recall, new-host support)

> 4.6.0 was a mistaken release of 1.4.6 and is deprecated on npm — do not install or upgrade to it; use 1.7.4.

- **The folded sponsor strip no longer renders upside down**: when collapsed, the cloud icon and the three characters "腾讯云" stand upright in a vertical column, and the strip stays folded across version updates.
- **Long articles and papers no longer keep only the beginning**: cards keep citations, key numbers and event positions, so the model can follow positions back to the original text.
- **More accurate recall**: search by paper number, title or consecutive Chinese phrases finds matching snippets; results matching several keywords rank first.
- **Long messages can be fetched in segments**: when one very long tool output exceeds the recall limit, matching paragraphs can be read by keyword instead of only the first half.
- **Cards no longer falsely report failure**: when all tests pass it is not marked as failed, and long conclusions are not dropped wholesale for being too long.
- **Small tool output stays compact**: only long literature-like output keeps extra content; everyday compression size is basically unchanged.
- **New-host support and unified statistics**: the engine enables correctly on the new host, and statistics and rankings agree across this session, workspace and all sessions.

# 1.7.1 (2026-12-24 New-host support, unified statistics, corrected ranking labels)

- **DSH 0.4 support**: fixes the new host rejecting old retry fields, which kept the compaction engine from installing; when takeover fails it falls back to the original compaction, so manual and automatic compaction keep working.
- **Statistics no longer disagree across scopes**: this session, current workspace and all sessions share one per-session record for "cut so far"; totals equal the sum of the ranking and the sum of knife types; history beyond the latest 40 cuts is no longer lost.
- **Per-type knife usage no longer accumulates twice**: with repeated cuts in one session, each type records only its own cut, so totals match details.
- **Ranking labels match the numbers**: "ranked by tokens saved" becomes "ranked by tokens cut", and "saved" in workspace distribution becomes "cut"; estimated net saving per session is also added.
- **Old settings stay compatible**: old retry settings are still read but no longer passed to the new host; the now-useless knob is hidden in the panel.
- **Note on small-cut triggering**: trigger lines are unchanged; prioritising the big cut above 270k context is the existing preset design — switch to the "Small-cut first" preset to cut small more often.

# 1.7.0 (2026-12-22 Medium cuts stable, four presets, collapsible knobs, net saving by real model price)

> 1.6.9 was only verified locally and never published; its content is fully merged into this version. 1.6.0–1.6.3 have a session-reload defect and are deprecated; use 1.7.0 directly.

- **Medium cuts are officially stable**: no longer marked experimental, enabled directly in the recommended preset. When small cuts don't pay, old cards merge into one local card without calling a model; measured twice on this machine, saving 107k and 83k tokens.
- **Four built-in presets to choose from**: Recommended for daily use, Small-cut first for continuity, the new Medium-cut first uses more zero-model merges, Big-cut first keeps context smaller. After upgrading and restarting, pick one and click Save.
- **Better knob panel**: small, medium, big and local-script groups are collapsed by default, and title rows show current key values directly; click a group to open it, one open at a time — no need to scroll 15 knobs to find a setting.
- **Upgrades no longer change your settings**: untouched old recommended presets follow the new version, while edited values stay as they are; the current settings file is not auto-changed — to turn on medium cuts, click Recommended or Medium-cut first and save.
- **Small cuts run only when they pay, and net saving is no longer inflated**: payback accounting is more accurate and the small-cut tail is tightened; cumulative net saving deducts summaries and post-cut recompute at each cut's actual model price, showing B above 999M.
- **More accurate statistics and recall**: official full-compaction fallback is no longer counted as a plugin big cut; compacted tool-call arguments, reasoning and image markers can be recovered verbatim; events missed during a medium merge are searchable too.
- **Upgrade note**: takes effect after a full host restart and page refresh. Afterwards pick presets, tune and save in the Compaction tab; if something goes wrong, copy redacted diagnostics in the panel.

# 1.6.8 (2026-12-20 Easier to find: README first screen, repo and npm descriptions updated)

- Repo description and topics add search terms such as context compression, token saving, cache prefix and memory, making it easier to find on GitHub / npm.
- The README first screen now covers "what it is, who it's for, how much it saves, how to install", with a screenshot of the compaction panel; an English summary and reproducible benchmark numbers were added, with details kept below.
- Runtime code and default behavior unchanged; 1.6.7 config migration and all fixes kept.

# 1.6.7 (2026-12-20 Auto-adapt old settings and old custom presets after upgrading)

- After upgrading from an old version, a fully untouched old recommended-preset snapshot automatically follows the new recommended preset.
- Whenever a custom preset or old saved settings contain values you edited, the whole set is kept as is (for example a deliberately set 1K cut floor is not raised back to 8K); only old setting key names are merged, defaults are never used to guess what you changed.
- Presets saved by the new version record the default baseline of their time: on future upgrades untouched default items follow the new version, while edited values (including a 1K floor below the default) are always kept.
- Settings and presets are not modified on disk when read; the new format is written only the next time you save in the panel.
- The old key `paybackTurns` is merged into `paybackSteps` automatically.

# 1.6.6 (2026-12-20 More reliable compaction, UI text and layout fixed)

- Fixed compaction not triggering or repeatedly failing in long conversations; compaction completes normally, reopened sessions no longer error or disappear from the workspace list.
- Compaction changes only the session tail: earlier content stays as is, recent rounds are kept whole, and only old content in the middle is folded into one summary card; the cached prefix needn't be recomputed.
- Tool output in old conversations is no longer falsely judged as pruned; when original text is truly missing it is noted on the card and the cut still completes instead of stalling and failing.
- The panel's language button now switches only this plugin's text, not the whole UI; the tab name returns to "Compaction" in Chinese.
- "Refresh" under "All sessions" is no longer pushed onto a second line; the language icon is smaller and header spacing is tighter.
- The compaction panel supports Chinese and English, and shows context usage, cache hits, all-sessions aggregates and cut-point records; compacted old content can be recalled by summary or keyword.
- 1.6.0–1.6.3 have a session-reload defect and are deprecated and no longer installed by default — do not install; 1.6.4 and 1.6.5 were only verified locally and never published, their content is merged into this version.
- This version's release notes are reader-facing and no longer contain program names, test names, session ids or local paths.

# 1.6.3 (2026-12-20 Deprecated, do not install; content merged into 1.6.6)

- This version could corrupt session records when compacting mid-turn; reopened sessions might error or even disappear from the list; use 1.6.6 or stable 1.5.1 instead.

# 1.6.2 (2026-12-19 Deprecated, do not install; content merged into 1.6.6)

- The session-reload defect is not fixed; do not install; its fixes are merged into 1.6.6.

# 1.6.1 (2026-12-19 Deprecated, do not install; content merged into 1.6.6)

- The session-reload defect is not fixed; do not install; its language button, icon and screenshot fixes are merged into 1.6.6.

# 1.6.0 (2026-12-19 Deprecated, do not install; content merged into 1.6.6)

- This version introduced tail-only compaction, recall of compacted original text, a bilingual panel and context & cache views, but has the session-reload defect and is deprecated; install 1.6.6 directly.

---

Older versions and maintainer-facing technical details are kept in the [Chinese changelog](CHANGELOG.md).
