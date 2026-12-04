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

- [x] 30. Pitch page accessibility fixes (found with axe-core 4.10.2 at 1280 by 720 and 375 by 812)
  - [x] 30.1 Tests first, seen failing: scene 5 has two verdict regions with different labels; the scene 9 table wrapper has tabindex 0, a label and role region; at 375 px Back, Play and Next stay in the viewport at four scroll positions of scene 6 and the end of the scene is not covered (Playwright)
    - _Requirements: 26.23, 26.24, 26.25_
  - [x] 30.2 `renderVerdict` takes an optional label, `cue` takes extra attributes, `.eval-wrap:focus-visible`, a fixed `.control-row` at 700 px and narrower with room under the scene
    - _Requirements: 26.23, 26.24, 26.25_

Tasks 31 to 40 build the family phrase (Requirement 27). In every task the tests are written first and seen failing. A task is ticked only when `npm run gate` exits 0 and `npm run eval` exits 0 with every existing number unchanged.

- [x] 31. Pin today's behavior and write the eval set before any rule change
  - [x] 31.1 Tests first: `tests/engine/family-phrase-today.test.ts` (a valid code plus money, gift cards and secrecy words connects with risk low and no pressure reason; an allow listed number also connects), `tests/fixtures/decisions-before-family-phrase.json` (every decision, risk and reasons for every caller on the main set, holdout, holdout-2 and holdout-3, written from the engine as it is today) and `tests/eval/eval-holdout-4.test.ts` (the frozen ids, kinds and labels, and the "before" numbers)
    - _Requirements: 27.14, 27.15_
  - [x] 31.2 `evals/holdout-4/` (at least 8 real family callers with a valid code, at least 7 scams with a leaked code) and `evaluateFamilyPhrase` in `evals/run.ts`, written before the engine change; record the before numbers in `evals/DECISIONS.md`
    - _Requirements: 27.14_

- [x] 32. The family phrase module (pure)
  - [x] 32.1 Tests first: normalization (case, spaces, punctuation, unicode), hash and compare (right, wrong, empty, salt differs per record, constant time compare used, same answer gives different hashes), the trigger (needs a phrase, a valid code and a pressure match; never for no code or an allow list), the limits (2 tries, 5 failed per code per day, 24 hour window); properties: the answer and hash never appear in the outcome, the run never returns a block, a caller without a valid code is never asked
    - _Requirements: 27.2, 27.4, 27.5, 27.8, 27.9_
  - [x] 32.2 `src/engine/family-phrase.ts`, the `Signals.familyPhrase` field and `AccessCodeGiven.id`, exports in `src/engine/index.ts`
    - _Requirements: 27.2, 27.4, 27.5, 27.8, 27.9_

- [x] 33. The decision rule
  - [x] 33.1 Tests first: passed connects as today with the call-back reason; failed, no answer and locked go to voicemail with risk high and the plain reason; never a block; the block list and allow list still win; property: with no `familyPhrase` signal the decision equals the pre-change decision on every eval caller (the fixture from 31.1)
    - _Requirements: 27.1, 27.6, 27.7, 27.15_
  - [x] 33.2 `decide` valid-code branch; run `npm run eval` and compare every existing number; run the holdout-4 after numbers and record them in `evals/DECISIONS.md`
    - _Requirements: 27.6, 27.7, 27.14, 27.15_

- [x] 34. Call-back wording in the summary and the live guard
  - [x] 34.1 Tests first: for a valid-code or allow-list call with a pressure match or a guard hit, "What you should do" is "Hang up and call them on the number you already have."; the guard hit's why ends with it for such calls and not for others; with and without a phrase; the grounding check passes
    - _Requirements: 27.10_
  - [x] 34.2 `FIXED.callback_number` in `src/owner/summary.ts`, the `known` argument of `addGuardLine`, the simulator passes it
    - _Requirements: 27.10_

- [x] 35. Owner state and routes
  - [x] 35.1 Tests first: set, change and remove; sanitization (dashes, length, control characters, answer inside the question); the answer shown once in the set response and in no other response, log line, alert, summary, card or trusted alert (properties over a recording logger and every route); the owner key, the rate limit and the 16 KB cap; failures pruned after 24 hours
    - _Requirements: 27.2, 27.3, 27.12, 27.13_
  - [x] 35.2 `src/owner/family-phrase.ts`, `OwnerState.familyPhrase`, routes in `owner-dashboard.ts`, `dashboardView.familyPhrase`, demo desk `POST_ROUTES`
    - _Requirements: 27.2, 27.3, 27.12, 27.13_

- [x] 36. Review card: "Revoke this code"
  - [x] 36.1 Tests first: a call that failed the phrase has a revoke action with the code id on its card; no other call has one; the plain summary says the caller asked for money and did not know the phrase; the card has no answer or hash
    - _Requirements: 27.6, 27.7_
  - [x] 36.2 `ReviewCard.revokeCode`, `renderReviewCard` button, owner page handler (the existing revoke route)
    - _Requirements: 27.7_

- [x] 37. Simulator
  - [x] 37.1 Tests first: the scenario "Cloned voice with a leaked code" ends in voicemail with the reason and risk high; the second run with the right answer connects with the call-back advice; the fixed demo phrase is labeled fictional; no code or answer in any step or summary; a caller without a code is never asked
    - _Requirements: 27.11_
  - [x] 37.2 `runSimCall` phrase step, scenario, button "See the real grandson answer it", simulator page wiring, `e2e/states.ts`, Playwright at 1280 and 375
    - _Requirements: 27.11_

- [x] 38. Owner page and demo desk setting
  - [x] 38.1 Tests first: the setting renders set, change and remove states; the answer is shown once; demo desk routes work in the sandbox only; Playwright at 1280 and 375; `e2e/states.ts`
    - _Requirements: 27.12_
  - [x] 38.2 `src/web/owner/render-phrase.ts`, dashboard wiring, demo seed
    - _Requirements: 27.12_

- [x] 39. Pitch scene 5
  - [x] 39.1 Decide with numbers: add the leaked-code scenario to scene 5 only if one play-through stays under the simulator rate limit (30 a minute) and the total stays under 170000 ms; otherwise leave the pitch as it is and say so. Result: added. 8 requests, total 150000 ms, third column compact so its reason is above the controls at 1280 by 720; pinned budget changed from 7 to 8
    - _Requirements: 26.17, 27.11_
  - [x] 39.2 `npm run eval` then `npm run pitch-facts` so the facts files are fresh
    - _Requirements: 26.11_

- [x] 40. Docs and close out
  - README (the feature, "tested in simulation; not yet tested on a real phone"), `docs/KIRO-LOG.md` line under Sessions dated 2026-12-01, list for Claude Code of what changed in the threat model
    - _Requirements: 27.16_

Tasks 41 to 43 close three gaps found after the first family phrase run (tasks.md ticks that did not match, the phone flow, and the lock-out). Tests first, each seen failing. A task is ticked only when `npm run gate` exits 0.

- [x] 41. tasks.md tells the truth
  - [x] 41.1 Tests first, seen failing: `tests/scripts/tasks-consistency.test.ts` fails when a parent task is ticked while one of its sub-tasks is open (it found tasks 32 to 39)
    - _Requirements: 27.14_
  - [x] 41.2 Check every sub-task of 32 to 40 against the code and the gate, tick what is done, run `npm run pitch-facts`
    - _Requirements: 26.11_

- [x] 42. The family phrase on the phone flow
  - [x] 42.1 Tests first, seen failing: `tests/telephony/family-phrase-flow.test.ts` in the voice harness (no phrase: TwiML byte for byte; phrase and no pressure; pressure and right answer; wrong twice; silence; a caller without a code is never asked; the minutes cap; a hash check or store that throws; nothing secret in any output) and `tests/owner/phrase-alert.test.ts`
    - _Requirements: 27.16, 27.17_
  - [x] 42.2 `phraseGate` and `canTryAgain` in `src/engine/family-phrase.ts`, `purpose` and `phrase` routes and phases in `src/telephony/flow.ts` and `session.ts`, `buildPhraseAlert` and its email text
    - _Requirements: 27.16, 27.17_

- [x] 43. A locked code does not lock real family out
  - [x] 43.1 Tests first, seen failing: a locked code with calm words is untouched, with pressure words goes to voicemail with no question (engine and phone flow), the owner is told once with Revoke this code
    - _Requirements: 27.9_
  - [x] 43.2 `runFamilyPhrase` and `phraseGate` lock only for pressure words; update the holdout-4 note in `evals/DECISIONS.md` (no number changes)
    - _Requirements: 27.9, 27.14_

Tasks 44 to 50 build the call screen (Requirement 28). Presentation only: no engine decision, eval label, telephony, alert text or existing API field changes. Tests first, each seen failing. A task and its sub-tasks are ticked only when `npm run gate` exits 0, and the e2e sub-tasks only when `npm run e2e` has passed for them.

- [x] 44. Stage logic, plain words and the fields the screen needs (pure)
  - [x] 44.1 Tests first, seen failing: `tests/owner/call-stage.test.ts` (which stage for which call state, the warning always wins, a guard hit answered or a phrase failure answered goes away, `choiceOrder` always gives three unique choices with the likely one first, `needsConfirm` is true for block only and property tested, `isConnectedNow`), `tests/web/call-labels.test.ts` (verdict words for each risk, status words, timeout words for each timeout action and for 1 second, guard words for running, not running with each reason, off), `tests/owner/card-call-fields.test.ts` (`decision`, `connectedNow`, `timeoutAction` come from the stored call and equal `timeoutAction()` of the recommendation), `tests/server/owner-state-connected.test.ts` (`connected` lists real connected calls only, existing fields unchanged)
    - _Requirements: 28.2, 28.4, 28.5, 28.6, 28.13, 28.14, 28.18_
  - [x] 44.2 `src/owner/call-stage.ts`, the label functions in `src/web/shared/labels.ts`, the three card fields, `connected` in the owner state; update any test that pins the exact card or state shape
    - _Requirements: 28.2, 28.4, 28.5, 28.6, 28.13, 28.14, 28.18_

- [x] 45. The call screen view (pure render and the DOM mount)
  - [x] 45.1 Tests first, seen failing: `tests/web/call-render.test.ts` (each stage renders its heading, icon, words and only its buttons, stage 1 has "Send to voicemail" and nothing else that acts, "number registered in" only when an area is known, never "calling from", the alertdialog has role, aria-modal, labelledby, describedby and the call-back sentence only when the stored why has it, the phrase failure variant has no "End the call", text screen never contains `<a`, `href` or a link, every string escaped). The plain words scan sits in the same file instead of a separate `call-words.test.ts`: the eight simulator call scenarios through all five stages (seen failing on "VoIP"), and the demo desk seed calls (added after the code, so not seen failing): no `ENGINE_TERMS`, no em dash, no "calling from". The focus trap, Escape, vibration, Larger text and countdown in `mount.ts` are proven by the e2e in task 46, not by unit tests
    - _Requirements: 28.3, 28.4, 28.7, 28.8, 28.9, 28.10, 28.13_
  - [x] 45.2 `src/web/call/render.ts`, `src/web/call/mount.ts` (focus trap, Escape swallowed, vibration rules, Larger text switch, Block confirmation, countdown text), `src/web/shared/call.css` (sizes in rem, 64 px buttons, 16 px gaps, palette in the design)
    - _Requirements: 28.3 to 28.17_

- [x] 46. The simulator
  - [x] 46.1 Tests first, seen failing: `e2e/call-screen.spec.ts` on two new bare servers (ports 3208 and 3209, so the simulator rate limit is not shared) at 375 by 812, 812 by 375 and 1280 by 720: each stage reachable (ghost, your turn, talking, warning, after, text), the warning takes focus and keeps it (Tab wraps, Escape does not close it), no horizontal scroll, no console error, button heights at least 64 px and gaps at least 16 px, body text at least 20 px and headings at least 32 px, 200 percent zoom keeps every button in view, the phone view toggle works, the detailed view is unchanged. First run: 9 failed (no toggle, 16 px text in the details card, no vibration before a touch was seen); a later spec, "a warning the owner cannot see does not take over the page", failed on a real bug (the hidden call screen marked part of the page inert) before the fix
    - _Requirements: 28.1, 28.2, 28.3, 28.7, 28.11, 28.16, 28.19, 28.20_
  - [x] 46.2 `src/web/call/play.ts` and the simulator wiring: phone view by default at phone widths and short landscape, "Phone view" and "Detailed view" toggle; existing simulator tests keep passing (specs that look at the detailed panels call `showDetailed` from `e2e/phone-view.ts` first)
    - _Requirements: 28.1, 28.19_

- [x] 47. The demo desk
  - [x] 47.1 Tests in `e2e/call-screen.spec.ts`: the demo desk "See an incoming call" reaches the ghost, your turn, after, talking and both warnings, and "See an incoming text" reaches the text screen, at the three sizes; `e2e/states.ts` walks every stage and the text screen so the contrast and target size checks cover them; a 7 to 1 contrast check on the warning text and buttons. Honest note: the desk buttons were wired before these desk tests were written, so they were not seen failing for a missing button; their first run failed on the 32 px heading rule (a real CSS bug, fixed)
    - _Requirements: 28.1, 28.12, 28.20_
  - [x] 47.2 Wire the two buttons on the demo desk (labeled simulated), add every stage to `e2e/states.ts`
    - _Requirements: 28.1, 28.20_

- [x] 48. The owner page and the review link
  - [x] 48.1 Tests first, seen failing (3 of 3): `e2e/call-screen-owner.spec.ts` in the voice harness (signed test caller, no Twilio): the owner page shows "Your turn" for a waiting call with the plain timer words, "See the details" opens the existing review card with its four buttons, Answer, voicemail and Block (with its one confirmation) record the right decision, a connected call shows "You are talking" with the guard words, and the review link page shows the same call screen; `e2e/caller-waiting.spec.ts` is updated only to open "See the details" first (that edit was not seen failing first: the unedited spec passed once on a server that still held earlier calls). The voice-harness server got a fixture `OWNER_LINK_SECRET` so the spec can sign a review link
    - _Requirements: 28.1, 28.4, 28.5, 28.6, 28.14, 28.19_
  - [x] 48.2 `mountWaiting` and `loadReview` draw the call screen, the old banner and card sit under "See the details", polling and the hidden tab rule are unchanged
    - _Requirements: 28.1, 28.19_

- [x] 49. Pitch page: decide with numbers
  - [x] 49.1 Decide: show the call screen in the scene that plays the gift card scenario only if the request budget (8 per play-through) and the time cap (170000 ms) stay as they are and no pitch test changes meaning; otherwise leave the pitch as it is and say so. Result: left as it is. The budget and the cap would hold (the scene already has the result), but scene 6 already swaps the guard timeline for the summary in 18 s, and the real warning is a fixed, focus-trapping alert dialog that would cover the pitch controls and break keyboard play. Showing it would need a new static, non-modal preview and new pitch layout checks, which is not cheap. The pitch page code is unchanged; only `src/web/pitch/facts.json` is rebuilt by `npm run pitch-facts`
    - _Requirements: 26.17, 28.1_

- [x] 50. Docs and close out
  - [x] 50.1 README (the call screen, with the honest limit, the sizes and the palette contrast pairs), `docs/KIRO-LOG.md` line under Sessions dated 2026-12-01, `npm run eval` and `npm run pitch-facts` so the facts files are fresh, ticks match what the run says
    - _Requirements: 28.1, 28.18_

Task 51 fixes three findings from an axe-core and screenshot check at 375 by 812 after task 50. Presentation only, tests first and seen failing, ticked only when `npm run gate` exits 0 and the e2e for it has passed.

- [x] 51. Call screen follow-up fixes
  - [x] 51.1 F1 landmark names. Test first, seen failing: an e2e check (`e2e/landmarks.ts`, used by `e2e/call-screen-a11y.spec.ts`) that no two landmarks on the page share a role and an accessible name, run at each call screen stage in the simulator and the demo desk. It failed on "Plain summary" twice in the simulator and on "Plain summary" and "Suggested decision" twice on the desk with a log card open. Fix: the plain summary and the review card copied inside the call screen are not landmarks (no region role), through a `landmark` option on `renderSummary`, `renderReviewCard` and `renderCardGuard` that defaults to the old output, so the call screen never repeats a name the detailed panels or the desk use
    - _Requirements: 28.19, 28.20_
  - [x] 51.2 F2 the call screen comes into view. Test first, seen failing: after tapping "See an incoming call" or "See an incoming text" on the demo desk, the stage heading is inside the viewport and has focus at 375 by 812 and 812 by 375; the same check after picking a scenario in the simulator. It failed on the desk at 375 by 812 (both the normal and the reduced motion test) and in the simulator after a second pick at 375 by 812 and 812 by 375; the first simulator pick was already in view. Fix: `bringIntoView` in `src/web/call/play.ts` scrolls the call screen to the top of the viewport (no smooth scrolling with prefers-reduced-motion) and moves focus to its heading, on the desk and in the simulator's phone view
    - _Requirements: 28.1, 28.16_
  - [x] 51.3 F3 the family phrase warning line. Test first, seen failing, in `tests/web/call-render.test.ts`: the phrase warning ends with "This call already went to voicemail. Nothing else happens unless you choose." and not the live guard line; the guard warning keeps "The guard never hangs up or blocks by itself. You choose."
    - _Requirements: 28.7_
  - [x] 51.4 `npm run pitch-facts`, gate, e2e, the 2026-12-01 call screen row in `docs/KIRO-LOG.md` extended, ticks match
    - _Requirements: 28.20_

Tasks 52 to 56 build the GuardMail features (Requirements 29 to 33), in this order: the link guard (A), spot the scam practice (B), check an email (C), the monthly report (D), who they say they are (E). Engine decisions for calls and texts, and every existing eval number, stay as they are. Tests first, each seen failing. A task and its sub-tasks are ticked only when `npm run gate` exits 0 and the e2e sub-tasks only when `npm run e2e` has passed for them.

- [x] 52. Link guard (A)
  - [x] 52.1 Tests first, seen failing: `tests/owner/link-check.test.ts` (token round trip, tampered, expired, wrong secret, other domain tags, non http schemes, credentials flagged, very long URL capped, verdict words, punycode mixed script, never approvable list, property: no token for another URL verifies), `tests/owner/approved-sites.test.ts` (approve, remove, count, refuse unapprovable, registrable domain match, cap), `tests/server/link-routes.test.ts` (bad token gives a plain page and never a `Location`, approved gives a 303 only with `a = 1`, share token never skips, approve needs the owner key, rate limits, no URL in any log line, the manifest share target, `/share` route), `tests/web/check-render.test.ts` (words, buttons per verdict, no anchor to the raw URL, escaping). Honest note: the three module and route test files were written before the code and failed on the missing modules, the manifest test failed on the missing entry, and the check page test failed once on a wrong expectation of mine (the page does not show the address at all). `tests/web/links-render.test.ts` and `tests/server/simulator-links.test.ts` were written after the code they test, so they were not seen failing
    - _Requirements: 29.1 to 29.10, 29.13_
  - [x] 52.2 `src/owner/link-check.ts`, `src/owner/approved-sites.ts`, state fields, store loading, `src/server/link-routes.ts`, owner and demo routes, `public/manifest.webmanifest`, `check.html`, `src/web/check/*`
    - _Requirements: 29.1 to 29.10, 29.13_
  - [x] 52.3 Guarded links in the text view, texts list, paste in and the "Check a link" box on the owner page and the demo desk, the "Approved sites" list, two new simulator scenarios
    - _Requirements: 29.9, 29.11, 29.12, 29.14_
  - [x] 52.4 e2e `e2e/link-guard.spec.ts` on its own bare server (port 3210) at 375 by 812, 812 by 375 and 1280 by 720, and the new states in `e2e/states.ts`. Honest note: the e2e specs were written after the code, so they were not seen failing first. Their first run failed once on a test mistake (`page.goto` to a redirect that the test itself answers), fixed in the test. Existing e2e that said a text screen has no link or `#output a` has no anchor were changed to say no live link to a raw address (Requirement 29.14), and the scenario counts went from 10 to 12
    - _Requirements: 29.15_

- [x] 53. Spot the scam practice (B)
  - [x] 53.1 Tests first, seen failing: `tests/server/practice.test.ts` (every item has a label, label and engine verdict agree or the item has a miss note, a note only on a scam the engine really misses, nothing stored; it failed first on the soft scam call, which the engine does not flag, and that call now carries a miss note), `tests/web/practice-render.test.ts`
    - _Requirements: 30.1 to 30.5_
  - [x] 53.2 `src/server/practice.ts`, a `label` on every simulator scenario, `practice.html`, `src/web/practice/*`, links from the home page, the demo desk and the call screen's "Done"
    - _Requirements: 30.1 to 30.5_
  - [x] 53.3 e2e `e2e/practice.spec.ts` (port 3211) at the three sizes and the states in `e2e/states.ts`
    - _Requirements: 30.6_

- [x] 54. Check an email (C)
  - [x] 54.1 Tests first, seen failing: `tests/engine/email.test.ts`, `tests/eval/eval-email.test.ts` (at least 12 real and 12 scam), `tests/server/email-routes.test.ts`, `tests/web/email-render.test.ts`
    - _Requirements: 31.1 to 31.4_
  - [x] 54.2 `src/engine/email.ts`, `evals/email/*.json`, `evals/email.ts`, `evals/run.ts` and `evals/results.ts` (a new `email` block only; compared with the old file, every other number is identical). Result: 14 real and 15 scam emails; 2 real emails flagged (a water bill and a PayPal receipt, both because they say payment), 13 scams caught, 2 missed (a prize email and an inheritance email with no link, threat or payment word). Labels and rules were not changed to improve this, the route, the form on the owner page and the demo desk, the "An email arrived" view
    - _Requirements: 31.1 to 31.4_
  - [x] 54.3 e2e `e2e/email-check.spec.ts` (port 3212) at the three sizes and the states in `e2e/states.ts`
    - _Requirements: 31.5_

- [x] 55. Monthly family report (D)
  - [x] 55.1 Tests first, seen failing: `tests/owner/month-report.test.ts` (counts from the store only, zero states, top three flags), `tests/web/month-render.test.ts`
    - _Requirements: 32.1 to 32.3_
  - [x] 55.2 `src/owner/month-report.ts`, the owner tab with a print layout, the demo version (`e2e/month-filter.spec.ts` checks the print layout with print media emulation)
    - _Requirements: 32.1 to 32.3_

- [x] 56. Who they say they are (E)
  - [x] 56.1 Tests first, seen failing: `tests/owner/claims.test.ts` (each category, Unknown, never hides a waiting call or a warning), `tests/web/log-filter.test.ts`
    - _Requirements: 33.1 to 33.3_
  - [x] 56.2 `src/owner/claims.ts`, the filter buttons with counts on the decision log
    - _Requirements: 33.1 to 33.3_

- [x] 57. Docs and close out
  - [x] 57.1 README (each feature with the honest limits), `docs/KIRO-LOG.md` line under Sessions dated 2026-12-02, `npm run eval`, `npm run pitch-facts`, gate, e2e, ticks match. Pitch page: the link guard was not added to a scene. The scenes are pinned by the 2:50 cap and the request budget and a new scene would need new layout checks, so it was left as it is. `docs/THREAT-MODEL.md` was not edited: the new entry points are listed at the end of `design.md` for Claude Code
    - _Requirements: 29 to 33_

Tasks 58 to 61 tighten the live guard and close two link guard gaps (Requirements 34 and 29.16 to 29.19). Tests first, each seen failing. A task is ticked only when `npm run gate` exits 0, `npm run eval` exits 0 with every other number unchanged, and, for e2e sub-tasks, `npm run e2e` has passed.

- [x] 58. Live guard stays quiet on honest money talk (G1)
  - [x] 58.1 Write `evals/guard-holdout` FIRST (at least 10 honest money-talk calls, at least 10 scam money asks, labelled SIMULATED, hashed and pinned by `tests/eval/eval-guard-holdout.test.ts`); do not run it until 58.3 is done; record in `evals/DECISIONS.md` that it was written first and frozen
    - _Requirements: 34.4_
  - [x] 58.2 Tests first, seen failing: `tests/engine/guard.test.ts` for each of the 3 false warnings (doctor balance, delivery verification code, tax preparer), that each existing scam catch still warns, that the mention words warn with urgency, that "do not share the code" does not warn, that "stay on the line while you go to the store" warns, and that `INFORMATIONAL` is unchanged
    - _Requirements: 34.1, 34.2, 34.3, 34.7_
  - [x] 58.3 `src/engine/guard.ts` and `hasSecrecyOrUrgency` in `src/engine/pressure.ts`; `evaluateGuardHoldout` and the `guardHoldout` results block; run `npm run eval` and compare `evals/results.json` with the old file
    - _Requirements: 34.1, 34.2, 34.5, 34.6_
  - [x] 58.4 Record before and after in `evals/DECISIONS.md`, frozen holdout numbers reported as they came out
    - _Requirements: 34.4, 34.5_

- [x] 59. Link report only counts the owner's checks (G2)
  - [x] 59.1 Tests first, seen failing: a token from `/share` plus `/api/link/check` leaves `linkChecks` unchanged; a Ghost made token records; the owner key records; a token with no `r` does not record; `tests/owner/link-check.test.ts` for the `r` field
    - _Requirements: 29.16, 29.19_
  - [x] 59.2 `signLinkToken`, `verifyLinkToken`, `guardedLinksIn`, `LinkRouteOptions.ownerKey` and the route in `src/server/link-routes.ts`
    - _Requirements: 29.16_

- [x] 60. Approving one site never approves a whole country ending (G3)
  - [x] 60.1 Tests first, seen failing: approving a link on shop.example.co.za approves example.co.za and not evil.co.za; `registrableDomain` for the fixed list; `approveSite` refuses a public ending; `isApproved` ignores a stored public ending; property: a registrable domain is never a public ending for a host with a label in front
    - _Requirements: 29.17, 29.18, 29.19_
  - [x] 60.2 `TWO_PART_SUFFIXES` and `isPublicEnding` in `src/engine/sms-flags.ts`, `assessLink`, `approveSite`, `isApproved`; run `npm run eval` and compare
    - _Requirements: 29.17, 29.18_

- [x] 61. Docs and close out
  - [x] 61.1 `evals/DECISIONS.md`, `docs/KIRO-LOG.md` line under Sessions dated 2026-12-02, `npm run eval`, `npm run pitch-facts`, gate, e2e, ticks match, list for Claude Code of the threat model changes
    - _Requirements: 29.16 to 29.19, 34_

Tasks 62 to 68 cover Requirement 35. Tests first, each seen failing. A task is ticked only when `npm run gate` exits 0, `npm run eval` exits 0 with every number identical to `evals/results.json` from before, and, for e2e sub-tasks, `npm run e2e` has passed.

- [x] 62. Stop code guessing across numbers (C1)
  - [x] 62.1 Tests first, seen failing: `tests/engine/code-guard.test.ts`, `tests/telephony/code-global-limit.test.ts` (10 numbers trip the pause; a correct code in the pause is still screened; the pause ends after the hour; one alert; restart through a file store; per-call and per-number limits unchanged; a 4 and a 6 digit code both connect; the gather has `finishOnKey` and no `numDigits`; worst case guesses per day measured)
    - _Requirements: 35.1 to 35.5, 35.8, 35.9_
  - [x] 62.2 `src/engine/code-guard.ts`, `OwnerState.codeGuard`, the pause in `flow.ts` `code()`, `buildCodesPausedAlert`
    - _Requirements: 35.1 to 35.4_
  - [x] 62.3 The same limit for a code in a text (`src/owner/texts.ts`), test first
    - _Requirements: 35.6_

- [x] 63. 6 digit codes and the owner desk note (C1)
  - [x] 63.1 Tests first, seen failing: `addAccessCode` with format `new` refuses 4 digits and letters and accepts 6 digits; the route refuses a 4 digit code; the dashboard view reports the note while an old code is live
    - _Requirements: 35.7_
  - [x] 63.2 `CodeRecord.length`, `addAccessCode` format, route, desk note and form hint
    - _Requirements: 35.7_

- [x] 64. One-time codes (C2)
  - [x] 64.1 Tests first, seen failing: `tests/owner/one-time-code.test.ts` (spent fails and counts as wrong, expired fails, value never stored or logged, share line has no em dash, revoke, list has no value), `tests/server/one-time-code-route.test.ts` (owner key required, default 24 hours, three choices only)
    - _Requirements: 35.10 to 35.13_
  - [x] 64.2 `makeOneTimeCode`, `isCodeUsable`, `markCodeSpent`, the route, the owner desk panel and list
    - _Requirements: 35.10 to 35.13_

- [x] 65. Caller summary (C3)
  - [x] 65.1 Tests first, seen failing: `tests/owner/caller-summary.test.ts` (FORNEY, TX, forwarded from, caller ID not checked, unknown for blanks, code results, said name, no "calling from", no em dash), push bodies carry no number or name, email unchanged, a call from the real flow keeps FromCity and FromState
    - _Requirements: 35.14 to 35.16_
  - [x] 65.2 `src/owner/caller-summary.ts`, `parseInbound`, `CallInfo`, `ReviewCard.callerSummary`, the card renderer
    - _Requirements: 35.14 to 35.16_

- [x] 66. Owner text alert, built and off (C4)
  - [x] 66.1 Tests first, seen failing: `tests/owner/owner-sms.test.ts` (each missing setting sends nothing, shared sender refused, only the owner's number, no code value, one guarded link only, 1 per call, 30 per day)
    - _Requirements: 35.17 to 35.19_
  - [x] 66.2 `src/owner/owner-sms.ts`, `OwnerState.ownerSms`, the hook in the flow, `.env.example` and `render.yaml`
    - _Requirements: 35.17 to 35.19_

- [x] 67. Simulator and demo
  - [x] 67.1 Check `src/server/simulator.ts` and `sim-scenarios.ts` for the new card field and the code length; add nothing the tests do not need
    - _Requirements: 35.14, 35.15_

- [x] 68. Docs and close out
  - [x] 68.1 README, `evals/DECISIONS.md` (no decision changed), `docs/KIRO-LOG.md` line under Sessions dated 2026-12-02, `npm run eval` compared with the file from before, `npm run pitch-facts`, gate, e2e, ticks match, threat model list for Claude Code
    - _Requirements: 35_

Tasks 69 to 72 cover Requirement 36 (Part D). Tests first, each seen failing.

- [x] 69. Three chances for each number, saved (D1)
  - [x] 69.1 Tests first, seen failing: 2 wrong on call one and 1 on call two locks; the lock survives a restart; a correct code on try 1 or 2 works; a locked number is not told; text path same rule
    - _Requirements: 36.1 to 36.4_
  - [x] 69.2 `NumberAttemptState` and `checkCode`, `OwnerState.codeNumbers`, `flow.ts` uses the store, `texts.ts` unchanged shape
    - _Requirements: 36.1 to 36.4_

- [x] 70. Longer pauses (D2)
  - [x] 70.1 Tests first, seen failing: 1 hour, 4 hours, 24 hours, 24 again, reset after 7 quiet days, one alert saying how long, worst case measured
    - _Requirements: 36.5 to 36.7_
  - [x] 70.2 `code-guard.ts` steps and strikes, `buildCodesPausedAlert` with the length, flow and texts pass it
    - _Requirements: 36.5 to 36.7_

- [x] 71. Caller text check, built and off (D3)
  - [x] 71.1 Tests first, seen failing: any missing setting sends nothing, wrong text code counts as a wrong entry, value never stored or logged, 10 minute expiry, 1 per call, 3 per number, 50 per owner, no link, confirmed on the card, ring through setting
    - _Requirements: 36.8 to 36.12_
  - [x] 71.2 `src/owner/caller-text-check.ts`, `textcode` route and phase, `OwnerState.callerCheck`, setting, summary row, `.env.example` and `render.yaml`
    - _Requirements: 36.8 to 36.12_

- [x] 72. Part D close out
  - [x] 72.1 Docs, KIRO-LOG line, eval compared with the file from before, pitch-facts, gate
    - _Requirements: 36_

Tasks 73 to 80 cover Requirement 37 (Part U). Tests first, each seen failing.

- [x] 73. Settings that switches can change (U2)
  - [x] 73.1 Tests first, seen failing: each switch saves and reads back, a bad key or type is refused, codes are ignored while off (calls and texts), family phrase off is not asked, auto-open off sends an approved site to the check page, push and email off send nothing on the channel, the two text switches off send no text
    - _Requirements: 37.14, 37.15_
  - [x] 73.2 `settings.ts`, `/api/owner/settings`, `flow.ts`, `texts.ts`, `link-routes.ts`, `index.ts` alert wrappers
    - _Requirements: 37.14, 37.15_

- [x] 74. One set of numbers (U3)
  - [x] 74.1 Tests first, seen failing: `desk-stats` tiles per period, chart days, city and state with an unknown row, protection letter from settings only, simple status line and its empty sentence, 30 day tiles equal the monthly report, code events kept
    - _Requirements: 37.4, 37.9 to 37.12, 37.16, 37.17_
  - [x] 74.2 `src/owner/desk-stats.ts`, `OwnerState.codeEvents`, `dashboardView` fields, demo seed
    - _Requirements: 37.9 to 37.13, 37.16_

- [x] 75. Simple view (U1)
  - [x] 75.1 Tests first, seen failing: render tests for the home, tiles, bottom bar, help page with and without a trusted contact, text size
    - _Requirements: 37.3 to 37.7_
  - [x] 75.2 `render-simple.ts`, `icons.ts`, `desk.css`, `view-pref.ts`
    - _Requirements: 37.3 to 37.7_

- [x] 76. Full view (U2)
  - [x] 76.1 Tests first, seen failing: render tests for tiles, protection card, chart with text table, where from, panels, switches
    - _Requirements: 37.8 to 37.14_
  - [x] 76.2 `render-full.ts`, `render-switches.ts`, the Overview tab
    - _Requirements: 37.8 to 37.14_

- [x] 77. The switch between views (U1)
  - [x] 77.1 Tests first, seen failing: default simple, device choice wins, owner setting used, saved both places, demo per tab
    - _Requirements: 37.1, 37.2_
  - [x] 77.2 `dashboard.ts` frame choice, "Show the full view" and "Show the simple view"
    - _Requirements: 37.1, 37.2_

- [x] 78. End to end and accessibility (U4)
  - [x] 78.1 `e2e/desk-views.spec.ts` at 375 and 1280 (both views, switch, no sideways scroll, focus, headings, labelled switches, chart table, contrast and target size), existing specs set to the full view, axe run once from outside the repository
    - _Requirements: 37.18_

- [x] 79. Pitch page facts (U4)
  - [x] 79.1 `npm run pitch-facts`, pitch tests
    - _Requirements: 37_

- [x] 80. Part U close out
  - [x] 80.1 README, KIRO-LOG line, eval compared with the file from before, pitch-facts, gate, e2e, ticks match, threat model list for Claude Code
    - _Requirements: 37_


Tasks 81 to 89 cover Requirement 38 (owner desk polish). Tests first, each seen failing.

- [x] 81. Spec (this section)
  - [x] 81.1 Requirement 38, design section, tasks
    - _Requirements: 38_

- [x] 82. One day for links, and verdict counts (P8, P5)
  - [x] 82.1 Tests first, seen failing: tile equals panel rows for each period and offset; verdicts add up to calls screened
    - _Requirements: 38.7, 38.10_
  - [x] 82.2 `desk-stats.ts` (verdicts, links, linksTotal, tzOffsetMinutes), `render-full.ts` owner time
    - _Requirements: 38.7, 38.10_

- [x] 83. Icons and mascot (P2, P3)
  - [x] 83.1 Tests first: badge table contrast 4.5:1, aria-hidden, no image files
    - _Requirements: 38.2, 38.3_
  - [x] 83.2 `icons.ts` badges and ghost
    - _Requirements: 38.2, 38.3_

- [x] 84. Seven tiles, Blocked calls, Family (P1)
  - [x] 84.1 Tests first: order, targets, Unblock markup and route
    - _Requirements: 38.1_
  - [x] 84.2 `render-simple.ts`, `dashboard.ts`
    - _Requirements: 38.1_

- [x] 85. Profile and the view switch (P4)
  - [x] 85.1 Tests first: no view link on home, bar items, confirm asks once, Stay here changes nothing
    - _Requirements: 38.4, 38.5_
  - [x] 85.2 Profile page, bottom bar, full view Simple view control
    - _Requirements: 38.4, 38.5_

- [x] 86. Full view layout (P5)
  - [x] 86.1 `render-full.ts`, `desk.css`: left menu, tiles with icons, line chart, Verdicts ring
    - _Requirements: 38.6, 38.7_

- [x] 87. Demo line (P7)
  - [x] 87.1 `main.ts`, incoming call buttons moved, e2e steps updated
    - _Requirements: 38.9_

- [x] 88. One product (P6)
  - [x] 88.1 `theme.css`, index.html, owner header, badges on other pages
    - _Requirements: 38.8_

- [x] 89. Close out
  - [x] 89.1 e2e rewrite, axe from outside the repository, eval unchanged, pitch-facts, gate, e2e, KIRO-LOG line
    - _Requirements: 38.11_

Tasks 90 to 95 cover the Requirement 38 follow-up (a compact desk, 2026-12-03). Tests first, each seen failing.

- [x] 90. Spec (this section)
  - [x] 90.1 Requirement 38.12 to 38.20, design paragraph, tasks 90 to 95
    - _Requirements: 38.12 to 38.20_

- [x] 91. Tests first
  - [x] 91.1 Render tests: top bar, banner, tile help as description, Overview without the full checklist, switches, links, notes and reports; moved panels in their tabs with the same data; See all and See what to raise markup
    - _Requirements: 38.13, 38.15, 38.16, 38.17, 38.18_
  - [x] 91.2 e2e layout checks: simple home at 390 by 844 (demo and real desk), Overview at 1440 by 900 at most 1350 px, the links open the right tab
    - _Requirements: 38.12, 38.17, 38.18, 38.20_

- [x] 92. Simple home on a phone
  - [x] 92.1 
ender-simple.ts, main.ts, dashboard.ts, waiting.ts, desk.css, demo.ts
    - _Requirements: 38.12 to 38.16_

- [x] 93. Full view Overview
  - [x] 93.1 
ender-full.ts, 
ender-dashboard.ts, dashboard.ts, desk.css
    - _Requirements: 38.17 to 38.19_

- [x] 94. Existing e2e steps that relied on the old positions
  - [x] 94.1 desk-views.spec.ts, demo-desk.spec.ts and any other spec that read a moved panel
    - _Requirements: 38.18_

- [x] 96. Follow-up: panel order with a call active, and an e2e that does not depend on other specs
  - [x] 96.1 e2e/desk-compact.spec.ts: own server (port 3214, own owner data file removed at start); no-call fit test; call-active test (call card above the desk, the three panels below, in position and in page order), seen failing first
    - _Requirements: 38.12, 38.14_
  - [x] 96.2 src/web/owner/desk-order.ts moves the three panels after the desk in the page itself on the simple home; dashboard.ts calls it; 38.14 wording and the fit exception
    - _Requirements: 38.14_

- [x] 95. Close out
  - [x] 95.1 axe-core from outside the repository, gate, e2e, eval unchanged, KIRO-LOG line
    - _Requirements: 38.20_


Tasks 97 to 103 cover Requirement 39 (owner alerts, formatted and short, 2026-12-03). Tests first, each seen failing.

- [x] 97. Spec (this section)
  - [x] 97.1 Requirement 39, design section, tasks 97 to 103
    - _Requirements: 39.1 to 39.14_

- [x] 98. Tests first
  - [x] 98.1 Email html and text for each kind, escaping, missing values, support lines, contrast
    - _Requirements: 39.1 to 39.6, 39.13_
  - [x] 98.2 Short link create, redirect, expiry, unknown page, rate limit; push lengths; text length
    - _Requirements: 39.7 to 39.12_

- [x] 99. Pure modules
  - [x] 99.1 src/owner/alert-facts.ts, alert-email.ts, short-links.ts; alerts.ts builders
    - _Requirements: 39.1 to 39.6, 39.7, 39.10, 39.11_

- [x] 100. Server and flow
  - [x] 100.1 short-link-routes.ts, index.ts wiring, flow.ts passes facts and the short linker, email factory sends html and text, support settings, .env.example
    - _Requirements: 39.7 to 39.10, 39.13_

- [x] 101. Owner text template
  - [x] 101.1 owner-sms.ts uses the section 4 template and the short link
    - _Requirements: 39.12_

- [x] 102. Samples
  - [x] 102.1 One html and one text sample for each kind in docs/alert-samples/ (made up data)
    - _Requirements: 39.1_

- [x] 103. Close out
  - [x] 103.1 gate, e2e, eval unchanged, KIRO-LOG line
    - _Requirements: 39.14_

- [x] 104. Live call test script: tests first
  - [x] 104.1 tests/scripts/live-calls.test.ts: TwiML builder (escaping, digits only, no secrets), result classifier, redactor, argument parsing, preflight warnings
    - _Requirements: 40.2, 40.3, 40.5, 40.7_
  - [x] 104.2 Same file: runner against a local fetch stub (dry run calls nothing, cleanup on failure and on interrupt, Twilio refuses From, never prints a code)
    - _Requirements: 40.6, 40.8, 40.10_

- [x] 105. Live call test script: build
  - [x] 105.1 scripts/live-calls.ts and the "live-calls" npm script
    - _Requirements: 40.1 to 40.10_

- [x] 106. Live call test script: docs
  - [x] 106.1 docs/LIVE-CALLS.md
    - _Requirements: 40.11_

- [x] 107. Close out
  - [x] 107.1 gate, e2e, eval unchanged, KIRO-LOG line
    - _Requirements: 40.1 to 40.11_

- [x] 108. Owner text commands: tests first
  - [x] 108.1 tests/owner/command-refs.test.ts and tests/owner/text-commands.test.ts: reference alphabet and shape, one live reference per call, expiry, parser (case, spacing, bad shapes), each command, no state change without a live reference, no code value or family phrase in any output (fast-check)
    - _Requirements: 41.2 to 41.7_
  - [x] 108.2 tests/server/sms-commands.test.ts: owner number plus valid reference acts; other number, missing, expired or wrong reference does nothing; rate limit; unsigned refused; no sender called; no code in any email subject or log
    - _Requirements: 41.1, 41.4, 41.8, 41.9, 41.11, 41.14_
  - [x] 108.3 Alert, email, push, owner text template, decision log and help tests for the reference lines and "by text"
    - _Requirements: 41.3, 41.10, 41.12, 41.13_

- [x] 109. Owner text commands: build
  - [x] 109.1 command-refs, text-commands, command-runner, sms-route branch, alert and email lines, log label, help text, waiting ref for the owner key
    - _Requirements: 41.1 to 41.14_
  - [x] 109.2 docs/ALERT-COPY.md
    - _Requirements: 41.12_

- [x] 110. Signed live scenarios: tests first
  - [x] 110.1 tests/scripts/live-calls.test.ts: signature built as Twilio does, classifiers for text-scam, text-command, calls-per-hour and global-pause, flag parsing, dry run, no secret in output
    - _Requirements: 42.1 to 42.6_

- [x] 111. Signed live scenarios: build and docs
  - [x] 111.1 scripts/live-calls.ts and docs/LIVE-CALLS.md
    - _Requirements: 42.1 to 42.7_

- [x] 112. Close out
  - [x] 112.1 gate, e2e, eval unchanged, KIRO-LOG line
    - _Requirements: 41.1 to 42.7_

- [x] 113. Abuse and spend caps: spec
  - [x] 113.1 Requirement 43, design section (inventory and caps), these tasks
    - _Requirements: 43.1_

- [x] 114. Abuse and spend caps: tests first
  - [x] 114.1 meter and limits: tests/server/meter.test.ts (meter and abuse limits together)
    - _Requirements: 43.2_
  - [x] 114.2 tests/telephony/line-caps.test.ts: line hour and day, busy line, valid code at the cap, allow and block lists, number day, call length, silent caller bounded, decoy 3 minutes
    - _Requirements: 43.3 to 43.6_
  - [x] 114.3 alert budget, usage alert route, usage-trigger script, text sender cap, public limit, lookup cap, desk render
    - _Requirements: 43.7 to 43.13_

- [x] 115. Abuse and spend caps: build
  - [x] 115.1 meter, abuse-limits, flow changes, rest TimeLimit, alert budget wiring, sms cap, public limiter
    - _Requirements: 43.2 to 43.9, 43.12_
  - [x] 115.4 Connected cap: CAP_CONNECTED_SECONDS (default 14400) on the owner Dial and the Connect call; CAP_CALL_SECONDS only for screening, hold and voicemail
    - _Requirements: 43.5_
  - [x] 115.2 usage-alert route and scripts/usage-trigger.ts
    - _Requirements: 43.10, 43.11_
  - [x] 115.3 desk counters
    - _Requirements: 43.13_
  - [x] 115.4 docs/CAPS.md, threat model, .env.example, render.yaml
    - _Requirements: 43.14_

- [x] 116. Close out
  - [x] 116.1 gate, e2e, eval unchanged, KIRO-LOG line
    - _Requirements: 43.15_

- [x] 117. Record a live test call: spec
  - [x] 117.1 Requirement 44, design section, these tasks
    - _Requirements: 44.1_

- [x] 118. Record a live test call: tests first
  - [x] 118.1 tests/scripts/live-calls-record.test.ts: Record parameters only with the flag, repository path refused, mp3 saved, recording deleted after download and kept when the download fails, no secret printed, dry run, signed scenarios
    - _Requirements: 44.1 to 44.6_

- [x] 119. Record a live test call: build and close out
  - [x] 119.1 scripts/live-calls.ts (--record, LIVE_RECORD_DIR) and docs/LIVE-CALLS.md
    - _Requirements: 44.1 to 44.7_
  - [x] 119.2 gate, e2e, eval unchanged, KIRO-LOG line
    - _Requirements: 44.8_

- [x] 120. Light senior-first look on every page: spec and tests first
  - [x] 120.1 Requirement 45 and this task list; e2e/senior-light.spec.ts written first and seen failing
    - _Requirements: 45.10_
- [x] 121. Light theme everywhere
  - [x] 121.1 switchboard.css tokens become the light ones; call.css, check.css, practice.css, pitch.css, desk.css, month.css follow; no serif font
    - _Requirements: 45.1, 45.2, 45.3_
- [x] 122. Simulator answer first
  - [x] 122.1 Compact two column tiles, result panel with the verdict first and the rest behind See the details
    - _Requirements: 45.4, 45.5_
- [x] 123. Recent calls rows and scrolling filter chips
  - [x] 123.1 Compact rows, relative time, tap to open the card
    - _Requirements: 45.6_
- [x] 124. Call screen, setup, privacy, pitch and 404
  - [x] 124.1 Light call and text screens, setup steps as cards, short privacy sections, light pitch and 404
    - _Requirements: 45.7, 45.8_
- [x] 125. Build close out
  - [x] 125.1 Old color and layout tests updated, axe checks on every page, gate, e2e, eval unchanged, KIRO-LOG line
    - _Requirements: 45.9, 45.10, 45.11_
- [x] 126. Answer first, second pass: spec and tests first
  - [x] 126.1 Requirement 45 criteria 12 to 18 and these tasks; tests/web/phone-format.test.ts, tests/web/call-render.test.ts additions and e2e/senior-light.spec.ts additions written first and seen failing
    - _Requirements: 45.18_
- [x] 127. Phone number formatter and display pass
  - [x] 127.1 src/web/shared/phone.ts (pure), phone-display.ts (text nodes only), nowrap style, wired on the simulator, desk and pitch pages
    - _Requirements: 45.13_
- [x] 128. Verdict first on the call screen and the simulator result
  - [x] 128.1 Heading is the verdict with its icon, then the first plain reason, the caller, a slim Simulated chip, the actions; lamp below; simulator detailed result in the same order
    - _Requirements: 45.12_
- [x] 129. Recent calls rows, demo banner and Try a made-up call
  - [x] 129.1 No cut why line (2 line clamp), Report chip inside the row, one slim demo bar, a full width Try a made-up call button
    - _Requirements: 45.14, 45.15, 45.16_
- [x] 130. Privacy short version
  - [x] 130.1 The short version card and closed sections
    - _Requirements: 45.17_
- [x] 131. Close out
  - [x] 131.1 Gate, e2e, eval unchanged, pitch-facts if asked, KIRO-LOG line
    - _Requirements: 45.18_
- [x] 132. Audit hardening: spec and tests first
  - [x] 132.1 Requirement 46 and these tasks; tests/web/phone-display.test.ts, tests/web/raw-number-reads.test.ts, tests/server/trusted-alert-mask.test.ts and tests/server/key-matches.test.ts written first
    - _Requirements: 46.1, 46.2, 46.3, 46.4_
- [x] 133. Editable regions are never rewritten by the display pass
  - [x] 133.1 inEditable skip in src/web/shared/phone-display.ts
    - _Requirements: 46.1_
- [x] 134. Raw numbers in copies and requests, trusted alert mask, keyMatches
  - [x] 134.1 Checked and pinned by tests; fix only where a test fails
    - _Requirements: 46.2, 46.3, 46.4, 46.5_
- [x] 135. Close out
  - [x] 135.1 Gate, eval unchanged, pitch-facts if asked (e2e and the KIRO-LOG line are done by Claude Code)
    - _Requirements: 46.5_