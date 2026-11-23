# Where we left off (team handover)

Last updated: Nov 22, 2026 (night), by Claude Code for Tony. Contest: Kiroween 2026, due **Fri Dec 4, 2026, 4:00 pm Central**. Repo: [GoalsAndGambles/ghost-operator](https://github.com/GoalsAndGambles/ghost-operator) (private for now; must be made **public** with the MIT license before Tony submits). Companion repo: [GoalsAndGambles/scam-watch-crew](https://github.com/GoalsAndGambles/scam-watch-crew) (private).

## The one rule that matters
**Kiro writes all application code.** The contest disqualifies "insufficient use of Kiro". Claude Code (and any other AI tool) may write docs, steering and spec drafts, research, review, run tests and commit, and every such help gets a dated line in `docs/KIRO-LOG.md`. Do not hand-write app code in this repo.

## Done (verified: `npm run gate` exits 0, 71 tests; `npm run eval` exits 0)
| Commit | What | By |
|---|---|---|
| f3597ce | Planning docs, steering, first spec | Claude Code (docs only) |
| fbbf0dc | Task 1: scaffold and gate (TypeScript, Vite, Vitest, fast-check, node:http server) | Kiro CLI |
| a174bc1 | Task 2: decision engine (rules, access codes, question bank, pressure and evasive detectors, review checker) with property tests | Kiro CLI |
| e27558b | Task 3: 40 scripted callers and the rules-only baseline: 0 real callers blocked, 6 of 20 scams missed (all soft pitches) | Kiro CLI |
| 74053d5, d747acb, 60594dc | Spec: scam network (Req 15 to 17), spoof signals (Req 18), scam news agent (Req 19), voice bot check (Req 20), testing rules, research docs | Claude Code (docs only) |
| (this push) | Kiro's partial task 14.1 (`src/network/signal.ts`), handover docs | Kiro CLI (partial), Claude Code (docs) |

## In progress / blocked
- **Task 14 (scam network core)** stopped halfway: Kiro's free plan hit its monthly limit. `src/network/signal.ts` is Kiro's partial 14.1 (compiles, gate passes, not tested yet, task not marked done).
- **Kiro credits:** Tony submitted the Kiroween credit form on Nov 22 (4,000 credits, review up to 48 business hours, redeem by Dec 4). Nothing can be built until they are redeemed (or the Dec 1 monthly reset, or a Pro upgrade).

## Ready while waiting for credits
- Tony: run the no-code phone test in `docs/PHONE-TEST.md` and log the answers (they decide task 0's design).
- Kiro, first job after credits: turn `docs/CALLER-SCRIPTS.md` into eval callers alongside task 14.
- Secret scan (gitleaks, Nov 22): no leaks in either repo's history.
- Devpost text: `docs/DEVPOST-DRAFT.md` (draft; Tony rewrites in his own words).

## Next tasks, in order
1. Task 14 (finish): scoring, network rules, hotspots, evidence packs, eval with a labeled simulated network that also counts real callers sent to voicemail.
2. Task 15: spoof signals (Req 18).
3. Task 15b: voice bot check (Req 20), with eval callers we must not shut out (relay, text-to-speech, translator, stutter, elderly).
4. Task 0: real phone test on Tony's AT&T line (needs Twilio; see `docs/OWNER-STEPS.md` steps 6 to 12).
5. Tasks 4 to 13 and 16, 17 (lookups, telephony, owner page, setup, simulator, caps, report, decoy, mimic, Exchange and MCP, end to end).
Full list: `.kiro/specs/ghost-operator/tasks.md`. Day plan: `docs/PLAN.md`.

## How to build (local or cloud)
- **Local, Kiro CLI** (what we used): from the repo folder, `kiro-cli chat --no-interactive --trust-all-tools "<task prompt>"`; the prompts used for tasks 1 to 3 are summarized in `docs/KIRO-LOG.md`. Then run the checks below.
- **Cloud, Kiro CLI:** `kiro-cli chat --cloud --repo GoalsAndGambles/ghost-operator` runs in a Kiro cloud sandbox that clones the repo (the committed `.kiro` folder comes with it; local MCP servers do not). Needs: Kiro credits, and Kiro's GitHub access to the private GoalsAndGambles repo (Tony grants it). Which plans include cloud sessions is not verified.
- **Kiro IDE:** use it for Analyze Requirements, Sync Files and property-based tests (`docs/START-IN-KIRO.md`).
- **Kiro Web** (app.kiro.dev) can also open pull requests from the browser; it needs a paid plan (Pro or higher).

## Checks after every Kiro task (from `.kiro/steering/testing.md`)
1. `npm run gate` exits 0, and every eval script exits 0; numbers go in `evals/DECISIONS.md`.
2. No `.skip`, `.only`, empty tests or mocks of the unit under test.
3. No em dashes anywhere.
4. One line in `docs/KIRO-LOG.md`, then commit "Task N: ... (built in Kiro ...)" and push.

## Team access
- Collaborators on ghost-operator today: agamble33, iki789. Tony adds others under Settings, Collaborators (or the GoalsAndGambles org teams).
- Secrets never go in the repo: `.env` is gitignored. Twilio, data.gov and other keys are set by Tony.

## Key docs
`docs/PLAN.md` (day plan), `docs/OWNER-STEPS.md` (Tony-only steps), `docs/KIRO-STRATEGY.md` (how Kiro is used, for the write-up), `docs/REVIEW.md` (competitors and grades), `docs/SCAM-TACTICS.md` and `docs/VOICE-BOT-CHECK.md` (research), `docs/UPDATE-SECURITY.md` (update and patch attack plan), `docs/RULES.md` (contest rules).
