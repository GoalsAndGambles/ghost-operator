# Resume Kiro at task 14.1 (paste-ready)

Use after the Kiroween credits are redeemed. Drafted by Claude Code on Nov 23, 2026; Kiro writes all code.

## How to run it
Kiro CLI, from the repo folder (PowerShell):
```powershell
cd C:\Users\agamb\Code\kiroween-2026
```
```powershell
kiro-cli chat --no-interactive --trust-all-tools (Get-Content docs\KIRO-RESUME-PROMPT.txt -Raw)
```
Or paste the prompt below into a Kiro IDE chat (spec mode) with the ghost-operator spec open. The IDE is better for the write-up: screenshot the task list and property tests for `docs/kiro-shots/`.

## The prompt
```text
Resume the ghost-operator spec at task 14 (scam network core). Read .kiro/specs/ghost-operator/requirements.md (Requirements 15 to 17), design.md and tasks.md, and all steering in .kiro/steering, especially testing.md.

State now: tasks 1 to 3 are done; npm run gate passes with 71 tests. You started 14.1 earlier and wrote src/network/signal.ts before hitting the usage limit; it compiles but has no tests and 14.1 is not marked done.

Do, in order, one subtask at a time:
1. 14.1: review src/network/signal.ts against Requirements 15.1, 15.2 and 15.8, finish it, add unit and fast-check property tests (sign then verify round-trips; any changed byte fails verify; a replayed signal is rejected). Mark 14.1 done only when npm run gate exits 0.
2. 14.2 to 14.4 the same way.
3. 14.5: property tests, and turn sections B and D of docs/CALLER-SCRIPTS.md into eval callers in the existing evals/callers format. Add a "with simulated network" eval run next to the baseline in evals/DECISIONS.md.

Rules:
- Every eval report shows separately: real callers blocked, real callers sent to voicemail, real callers challenged, scams caught, scams missed. A real caller with one or a few FTC reports must not be sent to voicemail on that alone.
- If the engine disagrees with an expected label, report it; do not change the label or the rules just to pass.
- No .skip, .only, empty tests or mocks of the unit under test. No em dashes in any file or message.
- After each subtask: run npm run gate, give the exit code and test count, and add one line to docs/KIRO-LOG.md (date, surface, what you did, what went right or wrong).
- Stop after 14.5 and summarize. Do not start task 15 or touch telephony.
```

## After Kiro finishes
1. Run `npm run gate` and `npm run eval` yourself; both must exit 0. Paste the numbers into `evals/DECISIONS.md` if Kiro did not.
2. Check the diff for `.skip`, `.only` and em dashes.
3. Commit: `Task 14: scam network core (built in Kiro CLI)` and push.
4. Next prompt: task 5 (telephony), using the phone test answers in `docs/KIRO-LOG.md`. See the countdown in `docs/STATUS.md`.
