# Kiro log (raw notes for the write-up)

Write a line or two after each session. Put screenshots in `docs/kiro-shots/`. This becomes the Devpost "how Kiro was used" write-up, so only record what really happened.

## Before Kiro
- 2026-11-20: Claude Code drafted docs/ (rules, ideas, plan, owner steps, shot list), steering notes and a first spec draft for Graveyard Shift (now in docs/archive). No application code.
- 2026-11-22: Claude Code researched more ideas and rewrote the drafts for Ghost Operator: steering, the ghost-operator spec draft, agent drafts, KIRO-STRATEGY. No application code.
- 2026-11-22 (later): Claude Code added the protect, confuse (decoy) and report features and the opt-in owner voice to steering, the spec (Requirements 12 to 14, design, tasks 11 to 13), PLAN and OWNER-STEPS, and wrote docs/START-IN-KIRO.md. No application code.
- 2026-11-22 (evening): Claude Code added the scam network (agents sharing signals, network-aware decisions, tracing problem areas, evidence packs, MCP server) to REVIEW, steering, the spec (Requirements 15 to 17, design, tasks 14 and 15) and the Scam Watch docs. No application code.
- 2026-11-22 (night): a Claude Code research subagent studied how scam calls reach the US network (docs/SCAM-TACTICS.md); Claude Code added testing steering (.kiro/steering/testing.md), Requirements 18 (spoof signals) and 19 (scam news agent), design, tasks 15 to 17, and the Scam Watch news worker requirement. No application code.
- 2026-11-22 (night, later): a second Claude Code research subagent studied voice bot, clone and translator detection (docs/VOICE-BOT-CHECK.md); Claude Code added Requirement 20 (voice bot check), design, task 15b, steering and a testing rule for callers we must not shut out. No application code.
- 2026-11-22 (late night): Claude Code committed Kiro's partial task 14.1 file (src/network/signal.ts, written by Kiro before the usage limit, not yet tested), wrote docs/STATUS.md for the team, and pushed. No application code by Claude Code.
- 2026-11-22 (late night): a Claude Code research subagent studied attacks on software updates and patches; Claude Code wrote docs/UPDATE-SECURITY.md (plan only, nothing set up). No application code.
- 2026-11-22 (late night): while Kiro was out of credits, Claude Code wrote docs/PHONE-TEST.md (no-code Twilio TwiML Bin test for task 0), docs/CALLER-SCRIPTS.md (plain-text eval scenarios for Kiro to convert), docs/DEVPOST-DRAFT.md, and ran gitleaks 8.30.1 over the full history of both repos: no leaks found. No application code.
- 2026-11-23: Claude Code added a dated countdown to Dec 4 and a check of the Devpost draft against the official rules page to docs/STATUS.md, and wrote docs/KIRO-RESUME.md and docs/KIRO-RESUME-PROMPT.txt (the prompt for Kiro to resume at task 14.1). No application code.
- 2026-11-29: Claude Code checked whether Kiro can build again: kiro-cli 3.5.0 is logged in with the owner's GitHub account, and a one-line headless prompt with no tools returned "The monthly usage limit has been reached". The Kiroween credits are not redeemed on this login yet, so task 14.1 has not resumed. No application code.

## Sessions
| Date | Kiro surface (IDE, CLI, Web, Crew) | Mode (spec, vibe, bugfix) | What happened | What Kiro got right or wrong | Screenshot |
|---|---|---|---|---|---|
| 2026-11-22 | CLI 3.5.0 (headless `chat --no-interactive`, no tools trusted; prompt relayed by Claude Code at Tony's request) | check | Asked which steering files were loaded and to state the three jobs and decoy rules | Right: loaded product, tech, structure (the always files); stated protect, confuse, report and the decoy limits correctly. grounding and switchboard-ui did not load, as expected for fileMatch files | none |
| 2026-11-22 | CLI 3.5.0 headless, trust-all-tools (prompt relayed by Claude Code at Tony's request) | spec task | Task 1 scaffold and gate: package.json (TypeScript, Vite, Vitest, fast-check, tsx), tsconfig, node:http server with /health, smoke test, layout folders | Right: minimal deps, gate passed first run, scanned its own files for em dashes, marked the task done. Its chat summary used em dashes (files clean). Claude Code re-ran npm run gate: exit 0 | none |
| 2026-11-22 | CLI 3.5.0 headless, trust-all-tools (prompt relayed by Claude Code) | spec task | Task 2 decision engine: rules with reasons, hashed access codes with lockouts, question bank picker, pressure and evasive detectors, review text checker; 68 tests incl. fast-check properties | Right: engine is pure (node:crypto only), each property mapped to a requirement, 5.8 holds by construction. To revisit: codes use salted sha256 (fine for the demo; scrypt would resist offline guessing of short codes). Claude Code re-ran npm run gate: exit 0, 68 tests | none |
| 2026-11-22 | CLI 3.5.0 headless, trust-all-tools (prompt relayed by Claude Code) | spec task | Task 3 eval: 40 scripted callers (20 real, 20 scam), npm run eval, baseline in evals/DECISIONS.md: 0 false blocks, 6 missed scams (all soft social engineering held for owner review), p50 0.00005 ms | Right: did not change engine rules to pass; reported the rules-only gap honestly. Watch: it corrected 4 of its own expected labels (voicemail to block) after seeing results, which only affects the actual-vs-expected check, not the false-block or missed-scam counts. Claude Code re-ran gate (71 tests) and eval: both exit 0 | none |
| 2026-11-22 | CLI 3.5.0 headless (prompt relayed by Claude Code) | spec task | Task 14 started: Kiro planned the network rules and wrote src/network/signal.ts (183 lines, uncommitted), then stopped: 'You've reached your monthly usage limit' (free plan) | Planning was careful (checked baseline first, fixed the flag method before results). Review note for when it resumes: its plan derives network flags from FTC counts and watch lists, which could send real callers with a few FTC reports to voicemail; the eval should also count real callers sent to voicemail, not only blocks. Gate still exits 0 | none |

## Write-up questions from the rules (answer only what we used)
- IDE, CLI, Web, Crew: how did they differ?
- Custom agents:
- Agent hooks: which workflows, how they helped:
- Spec-driven development: how the spec was structured, how it compared to vibe coding:
- Steering: what strategy made the biggest difference:
- MCP: what it made possible:
- Property-based testing: what PBT caught that unit tests missed:
- Kiro powers:
