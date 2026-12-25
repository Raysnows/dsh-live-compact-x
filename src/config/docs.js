import { statSync } from "node:fs";
import { join } from "node:path";

export function hasFile(target) {
  if (!target) return false;
  try {
    return statSync(target).isFile();
  } catch {
    return false;
  }
}

export function parseChangelog(text, options = {}) {
  const limit = Math.max(1, Number(options.limit) || 2);
  const bulletChars = Math.max(40, Number(options.bulletChars) || 220);
  const source = typeof text === "string" ? text : "";
  const entries = [];
  if (!source) return { entries, truncated: false };
  let current = null;
  for (const raw of source.split(/\r?\n/)) {
    const line = String(raw).trimEnd();
    const head = /^#\s+v?(\d+\.\d+\.\d+)\s*(.*)$/.exec(line);
    if (head) {
      if (current) { entries.push(current); current = null; }
      if (entries.length >= limit) break;
      const rest = head[2].trim();
      const dateMatch = /(\d{4}-\d{2}-\d{2})/.exec(rest);
      const title = rest
        .replace(/^[（(]?\s*/, "")
        .replace(/\s*[）)]$/, "")
        .replace(/^\d{4}-\d{2}-\d{2}\s*/, "")
        .trim();
      current = { version: head[1], date: dateMatch ? dateMatch[1] : "", title, bullets: [] };
      continue;
    }
    if (!current) continue;
    const bullet = /^[-*]\s+(.*)$/.exec(line);
    if (!bullet) continue;
    const clean = bullet[1].replace(/\*\*/g, "").replace(/`/g, "").replace(/\s+/g, " ").trim();
    if (!clean) continue;
    current.bullets.push(clean.length > bulletChars ? clean.slice(0, bulletChars - 1) + "…" : clean);
  }
  if (current && entries.length < limit) entries.push(current);
  return { entries, truncated: entries.length >= limit };
}

export function docsFor(dir, extra = {}) {
  const base = typeof dir === "string" ? dir : "";
  const readme = base ? join(base, "README.md") : "";
  const changelog = base ? join(base, "CHANGELOG.md") : "";
  const readmeEn = base ? join(base, "README.en.md") : "";
  const changelogEn = base ? join(base, "CHANGELOG.en.md") : "";
  return {
    readme,
    changelog,
    readmeEn,
    changelogEn,
    readmeExists: hasFile(readme),
    changelogExists: hasFile(changelog),
    readmeEnExists: hasFile(readmeEn),
    changelogEnExists: hasFile(changelogEn),
    ...extra,
  };
}
