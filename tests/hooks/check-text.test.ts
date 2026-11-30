import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { checkFiles, checkText, pathsFromEvent } from "../../scripts/hooks/check-text.mjs";

const DASH = String.fromCharCode(0x2014);
const script = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../scripts/hooks/check-text.mjs");

describe("checkText", () => {
  it("flags an em dash with its line number in any file", () => {
    const f = checkText("docs/a.md", `fine\nbad ${DASH} here\n`);
    expect(f).toEqual([expect.objectContaining({ file: "docs/a.md", line: 2, rule: "em-dash" })]);
  });

  it("accepts text with hyphens and en dashes", () => {
    expect(checkText("src/engine/a.ts", "a - b, 1\u20132, well-known")).toEqual([]);
  });

  it("flags 'calling from' in src/web and src/owner, any case", () => {
    expect(checkText("src/web/owner/a.ts", "Calling From Dallas")).toHaveLength(1);
    expect(checkText("src/owner/card.ts", "x calling from y")).toHaveLength(1);
  });

  it("allows 'calling from' outside src/web and src/owner", () => {
    expect(checkText("docs/rules.md", "never say calling from")).toEqual([]);
    expect(checkText("src/engine/a.ts", "calling from")).toEqual([]);
  });

  it("allows the approved wording", () => {
    expect(checkText("src/web/a.ts", "number issued in Dallas, TX")).toEqual([]);
  });
});

describe("pathsFromEvent", () => {
  it("reads tool_input.path from a PostToolUse event", () => {
    expect(pathsFromEvent({ hook_event_name: "PostToolUse", tool_name: "fs_write", tool_input: { path: "src/a.ts" } })).toEqual(["src/a.ts"]);
  });
  it("returns nothing for an event with no path", () => {
    expect(pathsFromEvent({ hook_event_name: "Stop" })).toEqual([]);
  });
});

describe("check-text command line", () => {
  let dir = "";
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "check-text-"));
    mkdirSync(join(dir, "src", "web"), { recursive: true });
    writeFileSync(join(dir, "src", "web", "bad.ts"), `// oops ${DASH}\nconst s = "calling from Austin";\n`);
    writeFileSync(join(dir, "src", "web", "good.ts"), "const s = 'number issued in Austin, TX';\n");
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const run = (args: string[], input = "") =>
    spawnSync(process.execPath, [script, ...args], { cwd: dir, input, encoding: "utf8" });

  it("exits 1 and names file and line for a bad file given as an argument", () => {
    const r = run(["src/web/bad.ts"]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("src/web/bad.ts:1 [em-dash]");
    expect(r.stderr).toContain("src/web/bad.ts:2 [calling-from]");
  });

  it("exits 0 for a clean file", () => {
    expect(run(["src/web/good.ts"]).status).toBe(0);
  });

  it("reads the changed file from a hook event on stdin", () => {
    const event = JSON.stringify({ hook_event_name: "PostToolUse", tool_name: "fs_write", tool_input: { path: "src/web/bad.ts" } });
    expect(run([], event).status).toBe(1);
    const clean = JSON.stringify({ tool_name: "fs_write", tool_input: { path: "src/web/good.ts" } });
    expect(run([], clean).status).toBe(0);
  });

  it("ignores files outside the workspace and missing files", () => {
    expect(checkFiles(["../outside.txt", "nope/missing.ts"], dir)).toEqual([]);
  });
});
