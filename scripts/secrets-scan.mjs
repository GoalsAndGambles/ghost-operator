// Secrets scan for the gate. Runs gitleaks over the git history and over files not yet committed.
// No dependencies. Exit codes: see secrets-scan-logic.mjs (leak: 1; gitleaks missing: 1 locally,
// 0 with one plain line on Render, where the RENDER variable is "true").
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { decideSecretsScan } from "./secrets-scan-logic.mjs";

const CONFIG = join(dirname(fileURLToPath(import.meta.url)), "..", ".gitleaks.toml");
const SKIP = /^(node_modules|dist|test-results|data)\//;
const COMMON = ["--no-banner", "--redact", "--config", CONFIG];

function installed() {
  const r = spawnSync("gitleaks", ["version"], { encoding: "utf8" });
  return !r.error && r.status === 0;
}

function gitLines(args) {
  const r = spawnSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout.split(/\r?\n/).filter(Boolean) : [];
}

function gitleaks(args) {
  const r = spawnSync("gitleaks", args, { stdio: "inherit" });
  return r.error ? null : r.status;
}

const render = process.env.RENDER;
const exitCodes = [];
const present = installed();

if (present) {
  exitCodes.push(gitleaks(["git", ".", ...COMMON, "--exit-code", "1"]));
  // Files not committed yet: untracked (not ignored) and modified tracked files, one run per
  // file so node_modules, dist, test-results and data are skipped without any allowlist.
  const files = [
    ...new Set([...gitLines(["ls-files", "--others", "--exclude-standard"]), ...gitLines(["ls-files", "--modified"])]),
  ].filter((f) => !SKIP.test(f) && existsSync(f));
  for (const f of files) exitCodes.push(gitleaks(["dir", f, ...COMMON, "--exit-code", "1"]));
}

const { code, message } = decideSecretsScan({ installed: present, exitCodes, render });
(code === 0 ? console.log : console.error)(message);
process.exit(code);
