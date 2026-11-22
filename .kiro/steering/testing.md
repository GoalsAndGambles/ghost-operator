---
inclusion: always
---

# Testing rules (every task)

Tony's rule: every step is proven by tests that really run and pass.

## Done means proven
- A task is done only when `npm run gate` exits 0 AND every eval script that exists (`npm run eval`, and `npm run eval:network` once it exists) exits 0.
- Print the gate exit code in your final summary. Never mark a task done without it.
- When a task changes decisions, write the new eval numbers, date and method to `evals/DECISIONS.md`.

## Bug fixes: red, then green
- First add a test that fails on the bug and show it failing. Then fix. Then show it passing.

## Real tests only
- Tests call the real module. Never mock the unit under test (mock only outside I/O such as network or Twilio).
- No `.skip`, `.only`, `.todo`, empty tests or assertions that cannot fail.
- Every "never" and "always" rule in the requirements gets a fast-check property test.

## Honest evals
- Report false blocks AND real callers sent to voicemail, plus missed scams.
- Never change rules or expected labels to make an eval look better. If a result looks wrong, report it.
- Label any simulated data "simulated", in files and on screen.
- Bot and spam checks must be measured on callers they must not shut out: relay calls, text-to-speech users, translator users, people who stutter and elderly slow speakers. Report how many of them were challenged or sent to voicemail.

## After every Kiro run (Claude Code check, logged in docs/KIRO-LOG.md)
Re-run the gate and evals, search tests for `.skip`, `.only` and mocks of the unit under test, scan for em dashes, read the rules diff. Commit and push only if all pass.
