// Hook script: print the current git status and diff (staged and unstaged, against HEAD)
// so a review agent starts with the change in context. Read-only. Output is capped.
import { execFileSync } from "node:child_process";

const MAX = 60000;
function git(args) {
  try {
    return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    return `(git ${args.join(" ")} failed: ${e instanceof Error ? e.message : String(e)})\n`;
  }
}

const status = git(["status", "--short"]);
const stat = git(["diff", "HEAD", "--stat"]);
let diff = git(["diff", "HEAD"]);
if (diff.length > MAX) diff = `${diff.slice(0, MAX)}\n... diff cut at ${MAX} characters; run git diff HEAD -- <path> for the rest.\n`;

console.log(`## git status (untracked files start with ??; read them directly)\n${status || "(clean)\n"}`);
console.log(`## git diff HEAD --stat\n${stat || "(no tracked changes)\n"}`);
console.log(`## git diff HEAD\n${diff || "(no tracked changes)\n"}`);
