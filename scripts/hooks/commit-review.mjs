// Hook script: security review before a git commit (PLAN hook 4). Plain Node, no dependencies.
//
// Kiro hook matchers select a tool (shell), not the command text, so this script reads the
// PreToolUse event on stdin and looks at tool_input.command itself.
//   - Not a git commit: exit 0 with no output, so other shell calls are never held up.
//   - A git commit whose message does not carry "REVIEW: PASS": exit 2 (Kiro blocks the call and
//     sends stderr to the agent) asking for the security-reviewer agent first.
//   - A git commit that carries "REVIEW: PASS" (the reviewer's verdict line): exit 0.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// "git commit", also with global options such as "git -C dir commit". Not "git commit-tree".
const COMMIT = /(?:^|[\s;&|(])git(?:\s+-\S+(?:\s+[^\s-]\S*)?)*\s+commit(?![\w-])/;
const PASS = /REVIEW: PASS/;

/** The shell command in a Kiro hook event, or "" when there is none. */
export function commandFromEvent(event) {
  if (!event || typeof event !== "object") return "";
  const input = event.tool_input;
  if (input && typeof input === "object" && typeof input.command === "string") return input.command;
  return "";
}

export function isGitCommit(command) {
  return COMMIT.test(command);
}

/** 0 = let it run, 2 = block and ask for the review. */
export function decide(command) {
  if (!isGitCommit(command)) return 0;
  return PASS.test(command) ? 0 : 2;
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
  let command = "";
  try {
    command = commandFromEvent(JSON.parse(readStdin().trim() || "{}"));
  } catch {
    command = "";
  }
  const code = decide(command);
  if (code === 2) {
    console.error(
      "commit-review: run the security-reviewer agent on the diff first. Commit only after it reports REVIEW: PASS, and put REVIEW: PASS in the commit message.",
    );
  }
  return code;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
