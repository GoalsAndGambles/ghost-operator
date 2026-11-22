# Kiro log (raw notes for the write-up)

Write a line or two after each session. Put screenshots in `docs/kiro-shots/`. This becomes the Devpost "how Kiro was used" write-up, so only record what really happened.

## Before Kiro
- 2026-11-20: Claude Code drafted docs/ (rules, ideas, plan, owner steps, shot list), steering notes and a first spec draft for Graveyard Shift (now in docs/archive). No application code.
- 2026-11-22: Claude Code researched more ideas and rewrote the drafts for Ghost Operator: steering, the ghost-operator spec draft, agent drafts, KIRO-STRATEGY. No application code.
- 2026-11-22 (later): Claude Code added the protect, confuse (decoy) and report features and the opt-in owner voice to steering, the spec (Requirements 12 to 14, design, tasks 11 to 13), PLAN and OWNER-STEPS, and wrote docs/START-IN-KIRO.md. No application code.

## Sessions
| Date | Kiro surface (IDE, CLI, Web, Crew) | Mode (spec, vibe, bugfix) | What happened | What Kiro got right or wrong | Screenshot |
|---|---|---|---|---|---|
| 2026-11-22 | CLI 3.5.0 (headless `chat --no-interactive`, no tools trusted; prompt relayed by Claude Code at Tony's request) | check | Asked which steering files were loaded and to state the three jobs and decoy rules | Right: loaded product, tech, structure (the always files); stated protect, confuse, report and the decoy limits correctly. grounding and switchboard-ui did not load, as expected for fileMatch files | none |
| 2026-11-22 | CLI 3.5.0 headless, trust-all-tools (prompt relayed by Claude Code at Tony's request) | spec task | Task 1 scaffold and gate: package.json (TypeScript, Vite, Vitest, fast-check, tsx), tsconfig, node:http server with /health, smoke test, layout folders | Right: minimal deps, gate passed first run, scanned its own files for em dashes, marked the task done. Its chat summary used em dashes (files clean). Claude Code re-ran npm run gate: exit 0 | none |
| 2026-11-22 | CLI 3.5.0 headless, trust-all-tools (prompt relayed by Claude Code) | spec task | Task 2 decision engine: rules with reasons, hashed access codes with lockouts, question bank picker, pressure and evasive detectors, review text checker; 68 tests incl. fast-check properties | Right: engine is pure (node:crypto only), each property mapped to a requirement, 5.8 holds by construction. To revisit: codes use salted sha256 (fine for the demo; scrypt would resist offline guessing of short codes). Claude Code re-ran npm run gate: exit 0, 68 tests | none |

## Write-up questions from the rules (answer only what we used)
- IDE, CLI, Web, Crew: how did they differ?
- Custom agents:
- Agent hooks: which workflows, how they helped:
- Spec-driven development: how the spec was structured, how it compared to vibe coding:
- Steering: what strategy made the biggest difference:
- MCP: what it made possible:
- Property-based testing: what PBT caught that unit tests missed:
- Kiro powers:
