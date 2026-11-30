// Pure decision for the secrets scan: no I/O. scripts/secrets-scan.mjs gathers the facts and prints.
// installed: gitleaks ran. exitCodes: one per gitleaks run (null when it could not start).
// render: the RENDER environment variable. Only the exact string "true" counts as Render.

const RENDER_LINE = "secrets scan: NOT RUN on Render (gitleaks not installed); it runs in the local gate";

const INSTALL_HELP = [
  "secrets scan: gitleaks is not installed, so the gate fails closed.",
  "Install it, then run the gate again:",
  "  Windows: winget install gitleaks",
  "  macOS:   brew install gitleaks",
  "  Other:   https://github.com/gitleaks/gitleaks/releases",
].join("\n");

export function decideSecretsScan({ installed, exitCodes, render }) {
  if (!installed) {
    if (render === "true") return { code: 0, message: RENDER_LINE };
    return { code: 1, message: INSTALL_HELP };
  }
  if (exitCodes.some((c) => c === 1)) {
    return { code: 1, message: "secrets scan: gitleaks found possible secrets (see above). Remove them or, for a proven test fixture, add a narrow allowlist entry to .gitleaks.toml." };
  }
  if (exitCodes.some((c) => c !== 0)) {
    return { code: 1, message: "secrets scan: gitleaks did not finish cleanly, so the gate fails closed." };
  }
  return { code: 0, message: "secrets scan: clean (git history and uncommitted files)" };
}
