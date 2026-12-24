import { defaultV2 } from "./store-switch.js";
import { formatSearchResult, recallBlock, searchBlocks, sessionIdOfExec } from "./blocks.js";

const registered = new WeakSet();
const output = {
  schema: { type: "object", properties: { ok: { type: "boolean" }, text: { type: "string" } }, required: ["ok", "text"], additionalProperties: false },
  render: (_args, value) => [{ type: "text", text: String(value?.text || "") }],
};

export function createRecallTools({ backend = defaultV2 } = {}) {
  const getBackend = () => { try { return backend(); } catch { return null; } };
  return [
    {
      name: "spine_search",
      description: "Search the compressed-history blocks created by dsh-live-compact-x in THIS session. Use when a compressed checkpoint/card still exists but you need a detail (DOI, paper title, number, path, wording) that was folded away or forgot which turn it was in. Searches summaries and original bodies with multi-keyword coverage ranking: prefer 2-4 specific keywords separated by spaces, or a DOI/arXiv id, over one generic word. Returns block ids, seq ranges and verbatim snippets. Call this first, then spine_recall for the exact original text of one block/range. Empty query lists recent blocks.",
      parameters: { type: "object", properties: {
        query: { type: "string", description: "Keywords, DOI, arXiv id or title phrase; separate multiple keywords with spaces. Chinese text without spaces is segmented automatically. Empty lists the most recent compressed blocks." },
        limit: { type: "number", description: "Max blocks to return (1-20, default 5)." },
        startSeq: { type: "number", description: "Optional: only search blocks overlapping seq >= startSeq." },
        endSeq: { type: "number", description: "Optional: only search blocks overlapping seq <= endSeq." },
      }, additionalProperties: false },
      output,
      async execute(args = {}, exec) {
        const sid = sessionIdOfExec(exec);
        if (!sid) return { ok: false, text: "spine_search: no current session id available." };
        const be = getBackend();
        const query = String(args?.query ?? "");
        const matches = searchBlocks(sid, query, { limit: args?.limit, backend: be, startSeq: args?.startSeq, endSeq: args?.endSeq });
        return { ok: true, text: formatSearchResult(sid, query, matches) };
      },
    },
    {
      name: "spine_recall",
      description: "Restore the original, verbatim message text of ONE compressed block (or a seq sub-range) from this session, using the blockId returned by spine_search. Only call when exact paths, errors, numbers, citations or wording are needed — the result consumes context tokens and is capped; narrow with startSeq/endSeq if truncated. For a single very long message (such as a full paper/PDF), pass optional query to pull verbatim passages around keyword hits instead of only the first 24k characters. This is read-only: it does not change the conversation or its prefix cache.",
      parameters: { type: "object", properties: {
        blockId: { type: "string", description: "Block id (or its 8-char prefix) from spine_search." },
        startSeq: { type: "number", description: "Optional first event seq to restore (inclusive)." },
        endSeq: { type: "number", description: "Optional last event seq to restore (inclusive)." },
        maxChars: { type: "number", description: "Character cap for this result (default 24000, max 120000)." },
        query: { type: "string", description: "Optional keyword/DOI used to locate verbatim passages inside very long single messages when the whole body exceeds maxChars." },
      }, additionalProperties: false },
      output,
      async execute(args = {}, exec) {
        const sid = sessionIdOfExec(exec);
        if (!sid) return { ok: false, text: "spine_recall: no current session id available." };
        return recallBlock(sid, args || {}, { backend: getBackend() });
      },
    },
  ];
}

export function registerRecallTools(ctx, tools, options = {}) {
  if (!tools || typeof tools.register !== "function" || registered.has(tools)) return false;
  registered.add(tools);
  for (const def of createRecallTools(options)) {
    const register = () => tools.register(def);
    try {
      if (typeof ctx?.effect === "function") ctx.effect(() => register(), "spine recall: " + def.name);
      else register();
    } catch (error) { ctx?.logger?.warn?.("spine recall tool skipped: " + String(error?.message ?? error)); }
  }
  return true;
}
