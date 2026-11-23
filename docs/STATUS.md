# Where we left off (team handover)

Last updated: Nov 23, 2026, by Claude Code for Tony (countdown and rules check added; no app code). Contest: Kiroween 2026, due **Fri Dec 4, 2026, 4:00 pm Central**. Repo: [GoalsAndGambles/ghost-operator](https://github.com/GoalsAndGambles/ghost-operator) (private for now; must be made **public** with the MIT license before Tony submits). Companion repo: [GoalsAndGambles/scam-watch-crew](https://github.com/GoalsAndGambles/scam-watch-crew) (private).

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

## Countdown to Dec 4 (written Mon Nov 23, 2026)

"Latest safe day" means: if it slips past that day, something later in the list gets cut. Hard deadline is **Fri Dec 4, 4:00 pm CT**; target submit is **noon CT**. Dates assume Tony travels Nov 24 to 30 (from `docs/PLAN.md`); move them if that changed. Thanksgiving is Thu Nov 26, so the credit review (up to 48 business hours, counted from Nov 22) may not land before Mon Nov 30.

### Tony (only Tony can do these)
| Do | Latest safe day | Notes |
|---|---|---|
| Watch for the Kiroween credit code; redeem it the same day while signed in to Kiro ("Kiroupon successfully redeemed!") | the day it arrives; hard stop Fri Dec 4 | Unredeemed codes expire Dec 4 and are not replaced. Redeemed credits expire Dec 31. |
| If no code yet, ask the Hackathon Manager (listed on the hackathon site) about the request | Fri Nov 27 | The rules say disputes go through the Hackathon Manager. |
| Decide the fallback if credits still have not arrived: Kiro Pro first upgrade (rest of month free plus 500 trial credits, card needed), or wait for the Dec 1 free reset (50 credits, too few) | Mon Nov 30, noon CT | Your money, your call. Without credits nothing below in the Kiro table gets built. |
| Run the 20-minute phone test in `docs/PHONE-TEST.md` (needs the Twilio number and a second phone) and log the answers in `docs/KIRO-LOG.md` | Sat Nov 28 (best: today or tomorrow, before travel) | Task 5 (telephony) is designed from these answers. If forwarding fails, stop and rethink before Dec 1. |
| Invite teammates on Devpost (team max 3, including you) and decide: enter as yourself or as Goals and Gambles LLC with you as Representative | Sun Nov 29 | Each team member can request their **own** 4,000 credits, but only until **Tue Dec 1, 2:00 pm CT**, and they need a few days for review. Prizes are paid to the individual, the team Representative, or the LLC. |
| Teammates (if any) submit their own credit request | Tue Dec 1, 2:00 pm CT (hard) | |
| In the Kiro IDE, create the hooks (prompts in `docs/PLAN.md`) and the 3 custom agents (drafts in `docs/agents-draft/`); add Playwright MCP | Tue Dec 1 | `.kiro/hooks/` and `.kiro/agents/` are empty today; the write-up and judging ask about both. Must be made in Kiro, not by Claude Code. |
| Approve the Render deploy (you set env vars yourself) | Wed Dec 2, evening | The judge URL must work free, with no login, until Jan 29, 2027. |
| Record content: demo video per `docs/SHOT-LIST.md` (real phone, under 3:00), plus Kiro screen captures for shot 8 | Wed Dec 2 night, at the latest Thu Dec 3 noon | Shots 4 to 6 need real calls through the deployed app. |
| Upload the video to YouTube as **public** | Thu Dec 3 | |
| Write and publish the blog post (must say it is written for the Kiroween 2026 hackathon) and the social post (must **start** with `#KiroweenHackathon26`), in your own words | Thu Dec 3 | Social Blitz is judged on "original thoughts vs AI writing". |
| Make both repos public (`ghost-operator`, `scam-watch-crew`) and check each About box shows "MIT License" | Thu Dec 3 | Both are private today; GitHub already detects MIT on both. |
| Fill and save the full Devpost draft (gaps below) | Thu Dec 3, night | |
| Submit | Fri Dec 4, noon CT (hard 4:00 pm CT) | Final checklist: `docs/OWNER-STEPS.md` step 22. |

### Kiro (all app code; nothing here may be written by Claude Code)
Paste-ready resume prompt: `docs/KIRO-RESUME.md`. Order below puts the judge-facing demo ahead of the extras, which differs from "Next tasks, in order" further down; Tony picks.

| Kiro task | Latest safe day | Why it matters |
|---|---|---|
| 14.1 finish and test (`src/network/signal.ts` exists, untested), then 14.2 to 14.5, plus convert `docs/CALLER-SCRIPTS.md` sections B and D into eval callers | Mon Nov 30 | Closes the 6 missed soft scams from the baseline; eval must also count real callers sent to voicemail. |
| 5 Telephony (webhook, screening, hold, connect, voicemail, 45 s rule), using the phone test answers | Tue Dec 1 | Every video shot 4 to 6 depends on it. |
| 6 Owner page and alerts (review card, decision buttons, lists) | Tue Dec 1 | "You decide while they hold" is the pitch. |
| 9 Judge simulator | Wed Dec 2, noon | The judge URL. Never cut. |
| 11 Report drafts, 12 Decoy (plain voice) | Wed Dec 2, 6 pm (feature freeze) | Protect, confuse, report story. |
| 7 Setup wizard, 10 Safety and caps | Wed Dec 2, 6 pm | Caps keep the free demo alive to Jan 29. |
| 17 End to end (Playwright) and Render config with `npm run gate` as pre-deploy | Wed Dec 2, 6 pm | Deploy needs Tony's OK. |
| 15 Spoof signals, 15b Voice bot check, 4 Lookups, 8 Text screening, 16 Exchange and MCP, 13 Mimic voice | only if time allows, by Wed Dec 2, 6 pm | Cut first if credits or time run short (cut list in `docs/PLAN.md`). |
| One real bug through a Bugfix Spec; one honest vibe-mode session for comparison | Wed Dec 2 | Answers the "compared to vibe coding" write-up question. |

## Devpost draft vs the official rules (checked Nov 23, 2026)
Read from https://kiroween.devpost.com/rules (still "Updated November 16, 2026"; no changes since `docs/RULES.md` was written). Gaps in `docs/DEVPOST-DRAFT.md` and the repo:

1. **Video missing.** The draft has no video section or link. Rules: under 3 minutes (judges stop at 3:00), shows the app working on the device it was built for, public on YouTube, no third-party trademarks or copyrighted music without permission. Shot 7 in `docs/SHOT-LIST.md` shows a Discord or Telegram chat; avoid showing their logos (and the AT&T and Apple marks) or get permission.
2. **App URL and testing instructions missing.** Rules require a URL to the working app, kept free and unrestricted until Jan 29, 2027. Add the simulator URL and a testing note (no login, simulator works anywhere, real calls US only).
3. **Repos are private.** Both must be public GitHub repos before submitting. LICENSE is MIT and GitHub detects it on both (checked with `gh repo view`), so that part passes.
4. **README has no run instructions.** Rules: the repo must hold "all necessary source code, assets, and instructions". README still says "Repo layout (planned)" and has no install or run steps. Update it after Kiro builds the server and simulator.
5. **Kiro write-up sections not yet covered.** The rules ask about IDE, CLI, Web and Crew (how they differed), custom agents, agent hooks, spec-driven vs vibe coding, steering, MCP, property-based tests and Kiro powers. The draft covers spec, CLI, steering and PBT only. Today `.kiro/` has specs and steering but **no `hooks/` and no `agents/`**, and no MCP settings. These are examples ("e.g."), not hard requirements, but Technological Implementation (20%) asks for "a variety of Kiro tools". Only write up what really happens.
6. **"[not built yet]" items.** Rules: the project must "function as depicted in the video and/or expressed in the text description". Every "[not built yet]" line must be built or removed by Dec 3.
7. **Bonus prize fields missing.** Startup: confirm founder, LinkedIn URL, startup website. Kiro Crew: public `scam-watch-crew` repo URL and a features write-up; its GitHub account must match the main submission (both are under GoalsAndGambles, so they match if submitted the same way). Blog: post URL. Social Blitz: post URL. None are in the draft yet.
8. **Prior art missing from the draft.** The README names O2's Daisy (2024) and what is different; the Devpost text should too (`docs/OWNER-STEPS.md` checklist).
9. **Entrant type and team undecided.** Individual or LLC with Tony as Representative; team max 3.
10. **Third-party data.** The rules require being authorized to use any third-party API or data (Twilio, FTC data.gov API, NANPA files). Name them in "Built with" once used.
11. **Disclosure is fine as written.** Rules ask to disclose pre-existing work; the draft's Claude Code disclosure covers planning docs and research. Keep it.

Not checked: the Devpost submission form itself (needs Tony's sign-in), the Kiroween 2025 gallery, the PIRG and ConsumerAffairs figures in the draft (not re-read today).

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
