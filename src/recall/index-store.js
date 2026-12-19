import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

export class IndexStore {
  constructor(file) {
    this.file = file;
    mkdirSync(dirname(file), { recursive: true });
    this.byId = new Map();
    this.bySeq = new Map();
  }

  static key(session, seq) { return session + ":" + seq; }
  static idKey(session, id) { return session + "#" + id; }

  append(rec) {
    appendFileSync(this.file, JSON.stringify({ i: rec.id || "", s: rec.seq, f: rec.session, h: rec.sha, b: rec.bytes }) + "\n");
    this.remember(rec);
  }

  remember(rec) {
    if (rec.id) this.byId.set(IndexStore.idKey(rec.session, rec.id), rec);
    this.bySeq.set(IndexStore.key(rec.session, rec.seq), rec);
  }

  load() {
    if (!existsSync(this.file)) return this;
    for (const line of readFileSync(this.file, "utf8").split("\n")) {
      if (!line.trim()) continue;
      let o; try { o = JSON.parse(line); } catch { continue; }
      this.remember({ id: o.i, seq: o.s, session: o.f, sha: o.h, bytes: o.b });
    }
    return this;
  }

  lookup({ session, id, seq }) {
    if (Number.isInteger(seq)) {
      const bySeq = this.bySeq.get(IndexStore.key(session, seq));
      if (bySeq) return bySeq;
    }
    if (id) return this.byId.get(IndexStore.idKey(session, id)) || null;
    return null;
  }
}
