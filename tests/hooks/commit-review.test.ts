import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { commandFromEvent, decide, isGitCommit } from "../../scripts/hooks/commit-review.mjs";

const script = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../scripts/hooks/commit-review.mjs");

function run(event: unknown) {
  return spawnSync(process.execPath, [script], { input: JSON.stringify(event), encoding: "utf8" });
}

describe("commit-review hook", () => {
  it("sees git commit, also with global options or after another command", () => {
    expect(isGitCommit('git commit -m "x"')).toBe(true);
    expect(isGitCommit("git -C repo commit -am x")).toBe(true);
    expect(isGitCommit("npm run gate && git commit -m x")).toBe(true);
  });

  it("ignores other git and shell commands", () => {
    for (const c of ["git status --short", "git diff HEAD", "git log --oneline -n 20", "git commit-tree abc", "Get-Content commit.md", "npm run gate"]) {
      expect(isGitCommit(c)).toBe(false);
    }
  });

  it("blocks a commit without the reviewer verdict and lets one with it through", () => {
    expect(decide('git commit -m "fix"')).toBe(2);
    expect(decide('git commit -m "fix (REVIEW: PASS)"')).toBe(0);
  });

  it("reads tool_input.command from the event and returns empty text otherwise", () => {
    expect(commandFromEvent({ tool_input: { command: "git status" } })).toBe("git status");
    expect(commandFromEvent({})).toBe("");
    expect(commandFromEvent(null)).toBe("");
  });

  it("property: a command without the word commit never blocks", () => {
    fc.assert(
      fc.property(fc.string().filter((s) => !s.includes("commit")), (c) => {
        expect(decide(c)).toBe(0);
      }),
    );
  });

  it("the real script is silent with exit 0 for other commands and exits 2 with a reason for a commit", () => {
    const quiet = run({ hook_event_name: "PreToolUse", tool_input: { command: "git status --short" } });
    expect(quiet.status).toBe(0);
    expect(quiet.stdout + quiet.stderr).toBe("");
    const blocked = run({ hook_event_name: "PreToolUse", tool_input: { command: 'git commit -m "x"' } });
    expect(blocked.status).toBe(2);
    expect(blocked.stderr).toContain("security-reviewer");
    expect(run({}).status).toBe(0);
  });
});
