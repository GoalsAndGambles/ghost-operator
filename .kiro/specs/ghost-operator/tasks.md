# Implementation plan: Ghost Operator (first draft)

Draft written outside Kiro on Nov 22, 2026. After approving requirements and design in Kiro, use Sync Files so Kiro rewrites this list. Kiro executes every task.

- [ ] 0. Spike on the real phone (do first, decides the design)
  - Prove AT&T no-answer forwarding reaches the Twilio number with the original caller ID
  - Record whether StirVerstat and ForwardedFrom arrive on forwarded calls
  - Prove keypad and spoken code entry, and a keypress during hold (Gather inside waitUrl); if hold keypress fails, use a menu before hold
  - Write results in docs/KIRO-LOG.md
  - _Requirements: 1.2, 1.3, 3.1, 6.6_

- [x] 1. Scaffold and gate
  - Vite + TypeScript + Vitest + fast-check, Node server, `npm run gate`
  - _Requirements: 11.4_

- [x] 2. Decision engine (pure)
  - [x] 2.1 Signals type, rules and reasons
    - _Requirements: 5.1 to 5.9_
  - [x] 2.2 Access code check, expiry, revoke, attempt limits
    - _Requirements: 3.2 to 3.6_
  - [x] 2.3 Question bank picker, pressure and evasive detectors
    - _Requirements: 4.1 to 4.6_
  - [x] 2.4 Review text checker
    - _Requirements: 2.4, 2.5_
  - [x] 2.5 Property-based tests for 2.1 to 2.4
    - _Requirements: 3.2, 3.3, 3.5, 5.1, 5.3, 5.4, 5.6_

- [x] 3. Eval set and baseline
  - [x] 3.1 40 scripted callers (with and without codes) and expected decisions
  - [x] 3.2 Eval runner: false blocks, missed scams, interview length, latency
  - [x] 3.3 Record the rules-only baseline in evals/DECISIONS.md

- [x] 4. Lookups with caches and timeouts
  - [x] 4.1 Twilio Lookup v2 line type and caller name
    - _Requirements: 2.1, 2.3_
  - [x] 4.2 FTC complaints API
    - _Requirements: 2.2, 2.3_
  - [x] 4.3 Area code table ("number issued in")
    - _Requirements: 2.4_
  - [x] 4.4 Scam Watch watch-list feed reader
    - _Requirements: 5.6_

- [x] 5. Telephony
  - [x] 5.1 Incoming webhook: signature check, screening and recording notice, name or code prompt
    - _Requirements: 1.1, 1.2, 1.4, 3.1_
  - [x] 5.2 Screening interview over speech gathers
    - _Requirements: 4.1 to 4.7_
  - [x] 5.3 Hold queue with music and keypress options
    - _Requirements: 6.1, 6.6_
  - [x] 5.4 Connect with whisper, voicemail, callback confirm, goodbye
    - _Requirements: 6.3, 6.4, 7.1, 7.2_
  - [x] 5.5 45 second timeout rule
    - _Requirements: 6.5_

- [x] 6. Owner page and alerts
  - [x] 6.1 Signed review links, web push, email fallback
    - _Requirements: 6.1_
  - [x] 6.2 Review card and decision buttons (switchboard theme)
    - _Requirements: 6.2, 2.5_
  - [x] 6.3 Decision log, allow and block lists, callback list, access code manager
    - _Requirements: 7.3, 3.6_
  - [x] 6.5 Real owner alerts
    - Web push provider (VAPID, service worker, Turn on call alerts button, saved subscriptions), Resend email fallback, server wiring from the environment, owner page refresh every 3 seconds with a Caller waiting banner
    - _Requirements: 6.1_

- [x] 7. Setup wizard
  - Forwarding codes, undo codes, save-contact step, test call
  - _Requirements: 8.1, 8.2, 8.3_

- [x] 8. Text screening
  - [x] 8.1 SMS webhook, plain-text link domain extraction (no fetching), red flags, paste-in review
    - _Requirements: 9.1, 9.2, 9.3, 9.4_
  - [x] 8.2 Reply path behind SMS_REPLIES_ENABLED, plan and approval checks, STOP handling
    - _Requirements: 9.5, 9.6, 9.7_

- [x] 9. Judge simulator (calls with and without a code, and texts)
  - _Requirements: 10.1, 10.2_

- [x] 10. Safety and caps
  - Daily caps, rules-only fallback, community sharing limited to number, category and area code
  - _Requirements: 11.1, 11.2, 11.3_

- [x] 11. Report scammers
  - [x] 11.1 Report draft builder (pure) and property tests
    - _Requirements: 14.1, 14.3_
  - [x] 11.2 "Report ready, tap to file" on the owner page: copy text, open FTC or Do Not Call page, mark filed
    - _Requirements: 14.2, 14.3, 14.4_

- [x] 12. Confuse scammers (decoy mode)
  - [x] 12.1 High-confidence scam rule and decoy line checker (pure) with property tests
    - _Requirements: 13.1, 13.2, 13.3, 13.5_
  - [x] 12.2 Stall bank, decoy loop over speech gathers, 10 minute and daily caps, recording
    - _Requirements: 13.4, 13.6, 13.7_

- [x] 13. Mimic the owner's voice (opt-in)
  - [x] 13.1 Consent recording, live clip recording, delete-all
    - _Requirements: 12.1, 12.3, 12.4_
  - [x] 13.2 Play owner clips in decoy mode only with consent; plain voice otherwise
    - _Requirements: 12.2, 12.5_

- [x] 14. Scam network core (pure)
  - [x] 14.1 Signal type, build and HMAC sign, verify, replay check
    - _Requirements: 15.1, 15.2, 15.8_
  - [x] 14.2 Number scoring with dedupe, young-install weight, decay, counter-signals
    - _Requirements: 15.4, 15.5, 15.6, 15.7_
  - [x] 14.3 Engine rules for network flags
    - _Requirements: 16.1, 16.2, 16.3_
  - [x] 14.4 Hotspots and evidence packs
    - _Requirements: 17.1, 17.2, 17.3, 17.4_
  - [x] 14.5 Property tests and a "with simulated network" eval run next to the baseline in evals/DECISIONS.md; every eval reports false blocks, real callers sent to voicemail, and missed scams
    - _Requirements: 16.4_

- [x] 15. Spoofing and number-cycling signals (pure)
  - [x] 15.1 spoof.ts signals with reasons and sources, spoof watch list config, NANPA table loader (from a saved file)
    - _Requirements: 18.1 to 18.9_
  - [x] 15.2 Feed spoof results into decide() without new block paths
    - _Requirements: 18.3, 18.9_
  - [x] 15.3 Property tests and an eval row with spoof signals
    - _Requirements: 18.2, 18.3_

- [x] 15b. Voice bot check (pure)
  - [x] 15b.1 bot.ts signals, score with reasons, exemptions (911, relay), call-tied challenge with keypad answer
    - _Requirements: 20.1, 20.2, 20.4, 20.5, 20.6, 20.8_
  - [x] 15b.2 Bot score into decide() as voicemail-only, never block
    - _Requirements: 20.3, 20.7_
  - [x] 15b.3 Eval callers: scripted bots plus relay, text-to-speech, translator, stutter and elderly callers; property tests
    - _Requirements: 20.3, 20.4, 20.5_

- [x] 16. Scam Exchange service and MCP server
  - [x] 16.1 Exchange HTTP routes, storage, 1 second lookup from the call flow
    - _Requirements: 15.3_
  - [x] 16.2 MCP server with lookup_number, recent_signals, hotspots, publish_watchlist (key-limited)
    - _Requirements: 17.5_
  - [x] 16.3 Owner page: hotspots view and evidence pack copy
    - _Requirements: 17.1, 17.4_

- [x] 17. End to end and deploy prep
  - Playwright through the simulator; Render config with `npm run gate` as pre-deploy (deploy needs owner OK)

Tasks 18 and 19 run first. In every sub-task the tests are written first and seen failing. A task is done only when `npm run gate` exits 0 and `npm run eval` exits 0 with the existing numbers unchanged for screening.

- [x] 18. Gate robustness: audit wrapper (extra task 0a)
  - [x] 18.1 Tests first: `tests/audit-logic.test.ts` for `classifyAudit` (clean, vulnerable, ECONNRESET, "audit endpoint returned an error", vulnerable text that also mentions network) and `decideNext` (retries only on network errors, at most 3 tries, vulnerable never retried, dead network fails); property: no input sequence of vulnerable or network results ever yields `pass`
    - _Requirements: 25.1, 25.2, 25.3, 25.4_
  - [x] 18.2 `scripts/audit-logic.mjs` (pure) and `scripts/audit.mjs` (spawn, back-off, exit code and plain message); `package.json` audit script; test the script with a fake runner
    - _Requirements: 25.1 to 25.5_

- [x] 19. Secrecy and fake-emergency pressure (extra task 0b, bugfix through the scam-analyst rules)
  - [x] 19.1 Write `evals/holdout-3` FIRST: at least 6 scams (secrecy or fake family emergency plus a money ask in other words) and at least 8 real callers (hospital about a relative, school nurse, surprise party planner, bail bond office returning the owner's call, bank, and more); run the eval and record the numbers BEFORE any rule change
    - _Requirements: 24.3, 24.5_
  - [x] 19.2 Red tests: `detectPressure` misses the scam phrases; property tests: a money word alone, a secrecy phrase alone or an emergency phrase alone never match; every holdout-3 real caller yields no pressure signal
    - _Requirements: 24.1, 24.2_
  - [x] 19.3 Add `detectSecrecyEmergency` (two groups, both required) into `detectPressure`; run all sets; if any real caller is blocked, voicemailed or challenged on any set, remove the rule and report
    - _Requirements: 24.1, 24.3, 24.4_
  - [x] 19.4 Record before and after in `evals/DECISIONS.md`; add holdout-3 to `evals/run.ts` output
    - _Requirements: 24.5_

- [x] 20. Plain call summary (feature A)
  - [x] 20.1 Tests first: summary builder unit tests per decision type (connect, block, voicemail, hold, decoy, text); wording tests ("number registered in", never "calling from"); property tests: every sentence passes the grounding check, no access code value in any summary, no dash, at most one action in "What you should do", "report filed" never appears unless marked filed
    - _Requirements: 21.1 to 21.7, 21.10_
  - [x] 20.2 `src/owner/summary.ts` (pure) with `checkSummary`, sentence templates, drop-on-fail
    - _Requirements: 21.1 to 21.7, 21.10_
  - [x] 20.3 Hook into the review card, decision log entry and simulator result; text summaries from the SMS review
    - _Requirements: 21.8, 21.9_
  - [x] 20.4 UI: shared renderer in `src/web/shared`, 20 px type, simulator, owner card, demo desk; Playwright at 1280 and 375; add states to `e2e/states.ts`
    - _Requirements: 21.9_

- [x] 21. Live call guard (feature B)
  - [x] 21.1 Tests first: scanner and guard record (hits per category once, caps, `muted`, not_running reasons); property tests: no guard function returns a call action, the guard modules contain no hang up or block path, an access code never appears in a warning or the guard record, caller words never reach a model (no model import), callbacks with a bad signature, wrong track or malformed data change nothing
    - _Requirements: 22.3 to 22.8_
  - [x] 21.2 `src/engine/guard.ts`, `src/owner/guard.ts` (pure); `guardMinutes` cap in `caps.ts`; `OwnerState.settings.liveGuard`; store migration
    - _Requirements: 22.1, 22.9, 22.11_
  - [x] 21.3 Telephony: `Start Transcription` on accept, `guard-transcript` route behind the signature check, timeout timer, fallback to `not_running`
    - _Requirements: 22.2, 22.3, 22.4, 22.9_
  - [x] 21.4 Owner side: push alert, `guardWarnings` in the dashboard view, respond routes (owner key and review link), `TwilioRest.endCall`, owner setting route; retention test for guard lines
    - _Requirements: 22.5, 22.6, 22.7, 22.10_
  - [x] 21.5 Simulator scenario "Friendly at first, then asks for gift cards" with the timeline, warning, two buttons and summary; `e2e/states.ts`; Playwright at 1280 and 375
    - _Requirements: 22.13_
  - [x] 21.6 Live guard eval: replay `evals/callers/real-*` as connected transcripts plus `evals/guard/` (6 or more honest real scripts written before tuning, and scam mid-call asks); report real callers warned and scam asks caught; record in `evals/DECISIONS.md`; tighten only through a red then green test
    - _Requirements: 22.14_

- [x] 22. Trusted contact (feature C)
  - [x] 22.1 Tests first: token sign, verify, expiry, tamper, removed contact; alert text has no transcript, no code, no owner number, masked number; limits; property tests: nothing is sent before confirmation, an alert never contains an access code, the demo desk sends nothing
    - _Requirements: 23.2 to 23.6, 23.8, 23.9_
  - [x] 22.2 `src/owner/trusted.ts` (pure), `OwnerState.trusted`, mail sender in `alert-providers.ts`, "email not set up" state
    - _Requirements: 23.1, 23.2, 23.7_
  - [x] 22.3 Routes: owner add and remove, public confirm and stop pages (GET shows, POST acts), triggers from guard hit and high-risk block
    - _Requirements: 23.3, 23.4, 23.6, 23.10_
  - [x] 22.4 Owner page and demo desk setting (sandbox-only confirm, no email); Playwright at 1280 and 375; `e2e/states.ts`
    - _Requirements: 23.9_

- [x] 23. Docs and close out
  - README: the three features under what is built, each "tested in simulation; not yet tested on a real phone"; `docs/KIRO-LOG.md` line under Sessions dated 2026-12-01; list for Claude Code of what changed in the threat model
    - _Requirements: 21 to 25_

Tasks 24 to 28 build the pitch page (Requirement 26). In every sub-task the tests are written first and seen failing. A task is ticked only when `npm run gate` exits 0, and `npm run eval` exits 0 with every existing number unchanged.

- [x] 24. Simulator wording fixes (display only, no engine decision changes)
  - [x] 24.1 Tests first, seen failing: after an owner connect with a guard warning the verdict word is "Connected" and not "Held for you", and the lamp text says live guard warning; the decoy note says the tactic was not heard "during screening" and mentions the later guard warning; the summary names the line type as "a landline", "a mobile line", "an internet phone line" or "another kind of phone line" and never "a landline line"; property: for every line type and area, the sentence passes the summary grounding check and has no "calling from"
    - _Requirements: 26.18, 26.19, 26.20, 26.21_
  - [x] 24.2 `verdictFor` and `guideLine` in `src/web/simulator/render.ts`, the `why` text in `src/engine/scam.ts` (words only), the decoy note in `src/server/simulator.ts`, `renderWhere` in `src/owner/summary.ts`; run `npm run eval` and compare every number with the run before
    - _Requirements: 26.18 to 26.21_

- [x] 25. Pitch facts and eval results (nothing hand-typed)
  - [x] 25.1 Tests first, seen failing: `tests/scripts/pitch-facts-logic.test.ts` (counts of requirements, tasks, steering, hooks, agents, MCP tools, `fc.assert`; the EARS excerpt, the steering rule and the hook are substrings of their source files; a problem number is dropped when its source is missing from the doc; "not yet tested on a real phone" items are listed; property: no number appears in the facts that is not derived from the inputs, and building twice gives the same output), `tests/scripts/pitch-facts-fresh.test.ts` (rebuilds from the repo and compares with `src/web/pitch/facts.json`), `tests/eval/results-fresh.test.ts` (recomputes and compares with `evals/results.json`)
    - _Requirements: 26.7, 26.11, 26.12_
  - [x] 25.2 `evals/results.ts` (builds the numbers from `evaluate` and `evaluateGuard`, no timing), `npm run eval` writes `evals/results.json`; `evaluate` gets an optional `timed` flag (default on) so the freshness test is fast
    - _Requirements: 26.11, 26.12_
  - [x] 25.3 `scripts/pitch-facts-logic.mjs` (pure) and `scripts/pitch-facts.mjs` (reads the repo, writes `src/web/pitch/facts.json`), `npm run pitch-facts`
    - _Requirements: 26.7, 26.11_

- [x] 26. Pitch scenes and player (pure)
  - [x] 26.1 Tests first, seen failing: `tests/web/pitch-scenes.test.ts` (11 scenes in order, every criterion is one of the five names, total at most 170000 ms and at least 130000 ms, scenes 3 to 7 name simulator scenario ids that exist in `SIM_SCENARIOS`, scene ids are unique), `tests/web/pitch-player.test.ts` (poster first, start, next, back, jump, restart, tick advances by the scene time, pause stops it, reduced motion never ticks and never starts playing; property: index always in range, elapsed never above the scene time, total time of a full play-through equals the sum of the configured times)
    - _Requirements: 26.3, 26.4, 26.5, 26.6_
  - [x] 26.2 `src/web/pitch/scenes.ts`, `src/web/pitch/player.ts`
    - _Requirements: 26.3 to 26.6_

- [x] 27. Pitch page
  - [x] 27.1 Tests first, seen failing: `tests/web/pitch-render.test.ts` (scenes 3 to 7 built from real `runSimCall` and `runSimText` results show every verdict word, reason, transcript line and summary part the simulator shows, and the word "Simulated"; a failed fetch renders the plain failure and the simulator link and no result text; every scene has a label and one criterion tag; facts are escaped; scene 9 shows every eval number from `evals/results.json` including non-zero real-caller figures; scene 11 lists every README item marked "not yet tested on a real phone"; no "calling from", no em dash, no outside product names; property: no rendered scene contains an http link other than the three allowed end card links), `tests/web/pitch-source.test.ts` (the pitch source has no `fetch` to anything but `/api/sim/`, no external URL in a script or style, no audio or video element, and the CSP constant is unchanged)
    - _Requirements: 26.7 to 26.14, 26.16, 26.17_
  - [x] 27.2 `pitch.html`, `src/web/pitch/render.ts`, `pitch.css`, `main.ts` (poster, controls, keyboard, cues, aria-live, error message), Vite input, link "Watch the 2 minute pitch" on the home page and a link on the simulator page
    - _Requirements: 26.1 to 26.17_

- [x] 28. Pitch end to end, docs and close out
  - [x] 28.1 Tests first, seen failing: `e2e/pitch.spec.ts` at 1280 and 375 (the poster, Play, every scene reachable, Next and Back, keyboard, reduced motion shows no auto-advance, every simulated scene shows "Simulated", the configured total under 2 minutes 50 seconds, no console errors, no external request, failed API shows the plain message); the pitch states added to `e2e/states.ts` so the contrast and target-size checks cover them; pitch specs and states use their own local servers (simulator rate limit)
    - _Requirements: 26.2 to 26.17_
  - [x] 28.2 README "Try it in 2 minutes" and layout; `docs/KIRO-LOG.md` line under Sessions dated 2026-12-01
    - _Requirements: 26.1_

- [x] 29. Pitch page: one marked future idea in scene 11
  - [x] 29.1 Tests first, seen failing: the item is present under what is next with the exact words and "not built" in the same list item; it has no link, image or partnership word; Ring and Amazon appear in no other scene or source file; scene 11 time is at least 12 s and the total stays under the cap
    - _Requirements: 26.14, 26.22_
  - [x] 29.2 `IDEA_NOT_BUILT` in `src/web/pitch/render.ts`, scene 11 time 13 s, end card later; e2e check; `npm run pitch-facts`; extend the KIRO-LOG line
    - _Requirements: 26.22_
