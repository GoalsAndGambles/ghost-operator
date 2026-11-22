# Implementation plan: Graveyard Shift (first draft)

Draft written outside Kiro on Nov 20, 2026. After requirements and design are approved in Kiro, use Sync Files so Kiro rewrites this list in its own format. Kiro executes every task; no code is written outside Kiro.

- [ ] 1. Project scaffold and gate
  - Vite + TypeScript + Vitest + fast-check, Node server entry, `npm run gate` (typecheck, tests, build)
  - `config/demo-business.json` for Hollow Creek Plumbing and Air
  - _Requirements: 7.3_

- [ ] 2. Intake engine core (pure)
  - [ ] 2.1 Call state, phases and next-question logic
    - _Requirements: 2.1, 2.5, 2.6, 2.7_
  - [ ] 2.2 Validators for phone (10-digit US, read-back) and ZIP service area
    - _Requirements: 2.2, 2.3_
  - [ ] 2.3 Rules-only slot extractor, including several slots in one turn
    - _Requirements: 2.4_
  - [ ] 2.4 Emergency rules from config, urgency never downgraded by model
    - _Requirements: 3.1, 3.2, 3.3, 3.4_
  - [ ] 2.5 Reply checker and template fallbacks
    - _Requirements: 4.1, 4.2_
  - [ ] 2.6 Property-based tests for 2.1 to 2.5
    - _Requirements: 2.7, 3.2, 4.1_

- [ ] 3. Eval set and baseline
  - [ ] 3.1 30 scripted calls with expected slots and urgency in `evals/calls/`
  - [ ] 3.2 Eval runner that prints slot accuracy, urgency accuracy, latency
  - [ ] 3.3 Record rules-only baseline in `evals/DECISIONS.md`

- [ ] 4. Server and storage
  - [ ] 4.1 Call and turn API, input validation, 10 KB body limit
    - _Requirements: 7.4_
  - [ ] 4.2 Tape store, seed tapes, status updates
    - _Requirements: 5.3, 5.5_
  - [ ] 4.3 Per-visitor and daily model caps with silent rules-only fallback
    - _Requirements: 7.1, 7.2_

- [ ] 5. Caller page: the answering machine
  - [ ] 5.1 Machine graphic, reels, VU meter, LED, reduced motion
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5_
  - [ ] 5.2 Speech to text, speech synthesis, captions, typed fallback
    - _Requirements: 1.1, 1.3, 1.4_
  - [ ] 5.3 Open-hours message and emergency flicker
    - _Requirements: 1.2, 3.1_

- [ ] 6. Owner page: the morning tapes
  - [ ] 6.1 Grouped list, red LED count, tape detail, tap-to-call
    - _Requirements: 5.1, 5.2, 5.4_
  - [ ] 6.2 Mark called back
    - _Requirements: 5.3_

- [ ] 7. Hosted model adapter (only if the eval says it is worth it)
  - [ ] 7.1 Adapter behind IntakeModel with 4 s timeout and logging
    - _Requirements: 4.3, 4.4_
  - [ ] 7.2 Run eval, compare to baseline, record decision
    - _Requirements: 4.1_

- [ ] 8. End-to-end check and deploy prep
  - [ ] 8.1 Playwright typed call to finished tape
  - [ ] 8.2 Render config with `npm run gate` as the pre-deploy command (deploy needs owner OK)
