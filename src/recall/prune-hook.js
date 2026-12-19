import { FallbackStore, PRUNE_MARKER } from "./fallback-store.js";

function textOfBlocks(blocks) {
  if (!Array.isArray(blocks)) return "";
  return blocks.filter((b) => b && b.type === "text").map((b) => b.text || "").join("\n");
}

export function installPruneHook(pruner, fallback, { onCapture } = {}) {
  if (!pruner || typeof pruner.pruneContent !== "function") return () => {};
  if (pruner.__fallbackHooked) return () => {};
  pruner.__fallbackHooked = true;
  const original = pruner.pruneContent.bind(pruner);

  pruner.pruneContent = function hookedPrune(blocks) {
    const pruned = original(blocks);
    if (pruned == null) return pruned;           // 没超预算，不会改写
    const text = textOfBlocks(blocks);
    if (text && !text.includes(PRUNE_MARKER)) {
      const rec = fallback.put(text);
      onCapture?.({ ...rec, text });
    }
    return pruned;
  };

  return () => {
    pruner.pruneContent = original;
    delete pruner.__fallbackHooked;
  };
}
