import { FallbackStore } from "./fallback-store.js";

const pendingPruned = [];
const PENDING_LIMIT = 64;
const PENDING_TTL_MS = 120000;

function textOfBlocks(blocks) {
  if (!Array.isArray(blocks)) return "";
  return blocks.filter((b) => b && b.type === "text").map((b) => b.text || "").join("\n");
}

// 宿主在 append tool/result 之前就把正文裁掉了（只留下修剪后的结果）。
// 修剪钩子拿到的是原文和修剪结果；记下两者的对应关系，等事件真正落到会话上时
// 再由引擎用真实的 toolCallId / seq 写入 v2 索引。
export function takePrunedOriginal(prunedText) {
  const now = Date.now();
  for (let i = pendingPruned.length - 1; i >= 0; i -= 1) {
    if (now - pendingPruned[i].at > PENDING_TTL_MS) pendingPruned.splice(i, 1);
  }
  const index = pendingPruned.findIndex((item) => item.pruned === prunedText);
  if (index < 0) return null;
  return pendingPruned.splice(index, 1)[0];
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
    const prunedText = textOfBlocks(pruned);
    if (text) {
      const rec = fallback.put(text);
      pendingPruned.push({ original: text, pruned: prunedText, at: Date.now() });
      if (pendingPruned.length > PENDING_LIMIT) pendingPruned.splice(0, pendingPruned.length - PENDING_LIMIT);
      onCapture?.({ ...rec, text });
    }
    return pruned;
  };

  return () => {
    pruner.pruneContent = original;
    delete pruner.__fallbackHooked;
  };
}
