// Hook script: after a write to a file under src/engine, run the engine unit and property tests.
// Reads the Kiro PostToolUse event from stdin; does nothing for any other path.
// Exits with the test run's exit code so Kiro shows failures to the agent.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

let event = {};
try {
  event = JSON.parse(readFileSync(0, "utf8"));
} catch {
  // no event: run anyway only when called with --force
}
const input = event.tool_input ?? {};
const file = input.path ?? input.file_path ?? input.filePath ?? "";
const root = process.cwd();
const rel = file ? relative(root, isAbsolute(file) ? file : resolve(root, file)).split(sep).join("/") : "";

if (!process.argv.includes("--force") && !rel.startsWith("src/engine/")) {
  console.log("engine-tests: skipped (not a src/engine file)");
  process.exit(0);
}

const r = spawnSync("npx vitest run tests/engine", { shell: true, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const tail = `${r.stdout ?? ""}${r.stderr ?? ""}`.trimEnd().split(/\r?\n/).slice(-30).join("\n");
const code = r.status ?? 1;
if (code === 0) {
  console.log(`${tail}\n\nENGINE TESTS EXIT CODE: 0`);
} else {
  console.error(`${tail}\n\nENGINE TESTS EXIT CODE: ${code}\nFix the failing engine tests and tell the owner what failed.`);
}
process.exit(code);
