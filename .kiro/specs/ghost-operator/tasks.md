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

- [ ] 12. Confuse scammers (decoy mode)
  - [x] 12.1 High-confidence scam rule and decoy line checker (pure) with property tests
    - _Requirements: 13.1, 13.2, 13.3, 13.5_
  - [x] 12.2 Stall bank, decoy loop over speech gathers, 10 minute and daily caps, recording
    - _Requirements: 13.4, 13.6, 13.7_

- [ ] 13. Mimic the owner's voice (opt-in)
  - [ ] 13.1 Consent recording, live clip recording, delete-all
    - _Requirements: 12.1, 12.3, 12.4_
  - [ ] 13.2 Play owner clips in decoy mode only with consent; plain voice otherwise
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
