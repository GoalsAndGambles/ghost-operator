// Hook script: text rules for changed files. Plain Node, no dependencies, works in cmd and PowerShell.
//
// Rules:
//   1. No em dashes in any changed text file.
//   2. The phrase "calling from" must not appear in src/web or src/owner (product rule:
//      area wording is always "number issued in <city, state>").
//
// Input (first match wins):
//   - command line arguments are file paths
//   - JSON on stdin from a Kiro hook event (tool_input.path, file_path, filePath, or paths)
//   - otherwise the files git reports as changed or untracked
// Exit 0 when clean, exit 1 with the findings on stderr (Kiro sends stderr to the agent).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const EM_DASH = "\u2014";
const PHRASE = /calling from/i;
const SKIP_EXT = new Set([".png", ".jpg", ".jpeg", ".gif", ".ico", ".wav", ".mp3", ".webp", ".woff", ".woff2", ".lock"]);
const SKIP_DIRS = ["node_modules/", "dist/", "coverage/", "test-results/", ".git/"];

function norm(p) {
  return p.split(sep).join("/").replace(/^\.\//, "");
}

/** Pure check of one file's text. `relPath` uses forward slashes, relative to the repo root. */
export function checkText(relPath, text) {
  const findings = [];
  const lines = text.split(/\r?\n/);
  const guardPhrase = relPath.startsWith("src/web/") || relPath.startsWith("src/owner/");
  lines.forEach((line, i) => {
    if (line.includes(EM_DASH)) {
      findings.push({ file: relPath, line: i + 1, rule: "em-dash", message: "em dash found; use a comma, period or colon" });
    }
    if (guardPhrase && PHRASE.test(line)) {
      findings.push({
        file: relPath,
        line: i + 1,
        rule: "calling-from",
        message: 'the phrase "calling from" is not allowed here; write "number issued in <city, state>"',
      });
    }
  });
  return findings;
}

/** Pull file paths out of a Kiro hook event (PostToolUse or file events). */
export function pathsFromEvent(event) {
  const out = [];
  const input = event && typeof event === "object" ? event.tool_input ?? event : {};
  for (const key of ["path", "file_path", "filePath", "file"]) {
    if (typeof input[key] === "string") out.push(input[key]);
  }
  for (const key of ["paths", "files"]) {
    if (Array.isArray(input[key])) out.push(...input[key].filter((v) => typeof v === "string"));
  }
  if (event && typeof event === "object") {
    for (const key of ["path", "file_path", "filePath"]) {
      if (typeof event[key] === "string") out.push(event[key]);
    }
  }
  return [...new Set(out)];
}

function gitChanged(root) {
  const run = (args) => {
    try {
      return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    } catch {
      return "";
    }
  };
  const names = [
    ...run(["diff", "--name-only", "HEAD"]).split("\n"),
    ...run(["ls-files", "--others", "--exclude-standard"]).split("\n"),
  ];
  return [...new Set(names.map((n) => n.trim()).filter(Boolean))];
}

export function checkFiles(paths, root) {
  const findings = [];
  for (const p of paths) {
    const abs = isAbsolute(p) ? p : resolve(root, p);
    const rel = norm(relative(root, abs));
    if (rel.startsWith("..") || SKIP_DIRS.some((d) => rel.startsWith(d) || rel.includes("/" + d))) continue;
    if (SKIP_EXT.has(extname(rel).toLowerCase()) || rel === "package-lock.json") continue;
    if (!existsSync(abs) || !statSync(abs).isFile()) continue;
    findings.push(...checkText(rel, readFileSync(abs, "utf8")));
  }
  return findings;
}

function readStdin() {
  if (process.stdin.isTTY) return "";
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

function main() {
  const root = process.cwd();
  let paths = process.argv.slice(2);
  if (paths.length === 0) {
    const raw = readStdin().trim();
    if (raw) {
      try {
        paths = pathsFromEvent(JSON.parse(raw));
      } catch {
        paths = [];
      }
    }
  }
  if (paths.length === 0) paths = gitChanged(root);
  const findings = checkFiles(paths, root);
  if (findings.length === 0) {
    console.log(`check-text: ${paths.length} file(s) clean`);
    return 0;
  }
  for (const f of findings) console.error(`check-text: ${f.file}:${f.line} [${f.rule}] ${f.message}`);
  console.error("check-text: fix the text above, then continue.");
  return 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
