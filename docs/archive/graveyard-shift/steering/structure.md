---
inclusion: always
---

# Structure

Draft layout. Kiro may refine it; keep this file in sync when it does.

```
.kiro/               specs, steering, hooks (never gitignored)
src/
  intake/            pure logic, no I/O: call state machine, slot extraction, validators, emergency rules, reply checker
  model/             IntakeModel interface, rules-only model, hosted model adapter
  server/            HTTP server, API routes, JSON storage, rate limits
  web/
    call/            caller page: answering machine UI, voice and text input
    tapes/           owner page: morning tapes dashboard
    shared/          theme tokens, sounds, small helpers
config/
  demo-business.json the fictional demo business (hours, services, ZIPs, emergency rules, safety lines)
data/                runtime JSON (seed files committed, live files ignored)
evals/
  calls/             scripted call transcripts with expected slots and urgency
  DECISIONS.md       benchmark numbers and model choices
tests/               unit, property and e2e tests
docs/                plan, rules, owner steps, shot list, Kiro log
```

Rules:
- `src/intake` must not import from `src/server`, `src/web` or any network code. It is the part property tests hammer.
- Every API route validates its input and returns short error messages; full errors go to the server log only.
