// Dependency audit for the gate. Runs `npm audit --omit=dev --audit-level=high`,
// retries only on a network error (up to 3 tries), and exits 1 on a real
// advisory or when the network stays down. No dependencies. The decisions are in
// scripts/audit-logic.mjs.
import { spawnSync } from "node:child_process";
import { runAuditWithRetries } from "./audit-logic.mjs";

function runNpmAudit() {
  const r = spawnSync("npm", ["audit", "--omit=dev", "--audit-level=high"], {
    encoding: "utf8",
    shell: process.platform === "win32",
    timeout: 120000,
  });
  return { exitCode: r.status, stdout: r.stdout ?? "", stderr: (r.stderr ?? "") + (r.error ? "\n" + String(r.error.code ?? r.error.message) : "") };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const outcome = await runAuditWithRetries(runNpmAudit, wait, (r) => {
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
});
console.log(outcome.message + (outcome.kinds.length > 1 ? " (tries: " + outcome.kinds.length + ")" : ""));
process.exit(outcome.code);
