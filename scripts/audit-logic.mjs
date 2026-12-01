// Pure decision logic for the dependency audit in the gate: no I/O, no clock.
// scripts/audit.mjs runs npm audit and prints. This file decides.
//
// Rules: a real high or critical advisory fails at once and is never retried.
// Only a network error is retried (3 tries in total). A dead network after the
// tries fails the gate with a plain message. Nothing ever passes silently.

export const MAX_TRIES = 3;

const VULNERABLE = /\b\d+\s+(high|critical)\b|severity:\s*(high|critical)\b/i;
const NETWORK =
  /ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNABORTED|EPIPE|socket hang up|audit endpoint returned an error|network (aborted|timeout|error)/i;

// result: { exitCode: number | null, stdout: string, stderr: string }
// Returns clean, vulnerable, network_error or other_failure.
export function classifyAudit(result) {
  if (result.exitCode === 0) return "clean";
  const text = String(result.stdout) + "\n" + String(result.stderr);
  if (result.exitCode !== null && VULNERABLE.test(text)) return "vulnerable";
  if (NETWORK.test(text)) return "network_error";
  return "other_failure";
}

// kinds: the classification of every run so far, oldest first.
export function decideNext(kinds) {
  const last = kinds[kinds.length - 1];
  if (kinds.includes("vulnerable") || last === "vulnerable") return { next: "fail_vulnerable" };
  if (last === "clean") return { next: "pass" };
  if (last === "other_failure") return { next: "fail_other" };
  if (kinds.length >= MAX_TRIES) return { next: "fail_network" };
  return { next: "retry" };
}

const MESSAGES = {
  pass: "audit: clean (no high or critical advisories in production dependencies)",
  fail_vulnerable: "audit: FAILED. npm audit reported a high or critical advisory (see above). Update the package, or review it and decide.",
  fail_network:
    "audit: the audit did NOT run. The npm registry could not be reached after " + MAX_TRIES + " tries, so the gate fails on purpose rather than pass without checking. Run it again when the network is back.",
  fail_other: "audit: FAILED for a reason that is not a network error and not a known advisory (see above). The gate fails closed.",
};

// runOnce: () => result (may be async). wait: (ms) => Promise<void>.
// Returns { code, message, kinds }.
export async function runAuditWithRetries(runOnce, wait, onResult) {
  const kinds = [];
  const waits = [2000, 5000];
  for (;;) {
    const result = await runOnce();
    if (onResult !== undefined) onResult(result);
    kinds.push(classifyAudit(result));
    const d = decideNext(kinds);
    if (d.next === "retry") {
      await wait(waits[kinds.length - 1] ?? 5000);
      continue;
    }
    return { code: d.next === "pass" ? 0 : 1, message: MESSAGES[d.next], kinds };
  }
}
