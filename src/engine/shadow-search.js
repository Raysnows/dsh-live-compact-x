import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { listPluginShadows, sessionDir } from "./shadow.js";

const DEFAULT_MAX_FILE_BYTES = 8 * 1024 * 1024;
const DEFAULT_LIMIT = 50;
const SESSION_HEADER = /^# spine-session (\S+)\s*$/;

export function searchShadow(options = {}) {
  const directory = resolveTargetDirectory(options);
  const pattern = options.pattern;
  if (typeof pattern !== "string" || pattern === "") {
    throw new TypeError("searchShadow: pattern is required (a keyword, or a regular expression when regex is true)");
  }
  const limit = Number.isFinite(options.limit) && options.limit > 0 ? Math.floor(options.limit) : DEFAULT_LIMIT;
  const maxFileBytes = Number.isFinite(options.maxFileBytes) && options.maxFileBytes > 0
    ? Math.floor(options.maxFileBytes)
    : DEFAULT_MAX_FILE_BYTES;
  const matcher = options.regex === true
    ? new RegExp(pattern, options.ignoreCase === true ? "i" : "")
    : null;
  const needle = options.ignoreCase === true ? pattern.toLowerCase() : pattern;

  const matches = [];
  let scanned = 0;
  let skipped = 0;
  let matchedFiles = 0;
  let truncated = false;

  for (const file of listPluginShadows(directory)) {
    if (file.size > maxFileBytes) {
      skipped += 1;
      continue;
    }
    let text;
    try {
      text = readFileSync(file.path, "utf8");
    } catch {
      skipped += 1;
      continue;
    }
    scanned += 1;
    let hitThisFile = false;
    const lines = text.split("\n");
    const headerMatch = SESSION_HEADER.exec(lines[0] ?? "");
    const sessionKey = headerMatch === null ? file.sessionKey : headerMatch[1];
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (SESSION_HEADER.test(line)) continue;
      const hit = matcher === null
        ? (options.ignoreCase === true ? line.toLowerCase().includes(needle) : line.includes(needle))
        : matcher.test(line);
      if (!hit) continue;
      hitThisFile = true;
      matches.push({
        file: file.path,
        sessionKey,
        line: index + 1,
        text: line.length > 400 ? `${line.slice(0, 400)}…` : line,
      });
      if (matches.length >= limit) {
        truncated = true;
        break;
      }
    }
    if (hitThisFile) matchedFiles += 1;
    if (truncated) break;
  }

  return { directory, scanned, skipped, matchedFiles, truncated, matches };
}

function resolveTargetDirectory(options) {
  if (typeof options.dir === "string" && options.dir !== "") return resolve(options.dir);
  if (typeof options.root === "string" && options.root !== "" && typeof options.sessionKey === "string" && options.sessionKey !== "") {
    return resolve(sessionDir(options.root, options.sessionKey));
  }
  throw new TypeError(
    "searchShadow: pass either dir (a session backup directory) or root + sessionKey; "
    + "searching a whole shadow root is not supported on purpose",
  );
}
