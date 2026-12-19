import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { zstdCompressSync, zstdDecompressSync } from "node:zlib";

export const PRUNE_MARKER = "[... tool result middle pruned ...]";

// 真正的修剪标记由宿主裸插在截断正文中间；源码/文档里引用这个常量时常带引号或反引号，
// 不能因为工具输出读到了本插件自己的源码就误判成「已经被修剪」。
const PRUNE_QUOTES = new Set(['"', "'", "`"]);
export function hasPruneMarker(text) {
  const value = String(text ?? "");
  let from = 0;
  while (from <= value.length) {
    const at = value.indexOf(PRUNE_MARKER, from);
    if (at < 0) return false;
    const before = value[at - 1] || "";
    const after = value[at + PRUNE_MARKER.length] || "";
    if (!(PRUNE_QUOTES.has(before) && PRUNE_QUOTES.has(after))) return true;
    from = at + PRUNE_MARKER.length;
  }
  return false;
}

export class FallbackStore {
  constructor(dir) {
    this.dir = dir;
    mkdirSync(dir, { recursive: true });
  }

  static sha(text) { return createHash("sha256").update(text).digest("hex").slice(0, 16); }

  put(text) {
    const sha = FallbackStore.sha(text);
    const f = join(this.dir, sha + ".zst");
    if (!existsSync(f)) {
      const packed = zstdCompressSync(Buffer.from(text, "utf8"));
      writeFileSync(f, packed);
      return { sha, bytes: text.length, packed: packed.length, stored: true };
    }
    return { sha, bytes: text.length, packed: statSync(f).size, stored: false };
  }

  get(sha) {
    const f = join(this.dir, sha + ".zst");
    if (!existsSync(f)) return null;
    try { return zstdDecompressSync(readFileSync(f)).toString("utf8"); } catch { return null; }
  }

  size() {
    let n = 0, b = 0;
    for (const name of readdirSync(this.dir)) { n++; b += statSync(join(this.dir, name)).size; }
    return { files: n, bytes: b };
  }
}
