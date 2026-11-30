// Hook script: run `npm run gate`, print the tail of its output and the exit code.
// Plain Node so it behaves the same in cmd and PowerShell. Exits with the gate's exit code,
// so Kiro shows stderr to the agent when the gate fails.
import { spawnSync } from "node:child_process";

const r = spawnSync("npm run gate", { shell: true, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const out = `${r.stdout ?? ""}${r.stderr ?? ""}`.trimEnd().split(/\r?\n/);
const tail = out.slice(-30).join("\n");
const code = r.status ?? 1;
const text = `${tail}\n\nGATE EXIT CODE: ${code}`;
if (code === 0) {
  console.log(text);
} else {
  console.error(text);
  console.error("The gate failed. Do not call this task done until npm run gate exits 0.");
}
process.exit(code);
