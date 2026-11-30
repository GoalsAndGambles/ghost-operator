---
inclusion: always
---

# Structure

Draft layout. Keep this in sync if Kiro changes it.

```
.kiro/               specs, steering, hooks, agents (never gitignored)
src/
  engine/            pure decision engine: signals, rules, reasons, review text checker
  lookup/            Twilio Lookup, FTC complaints, area code table, Scam Watch feed, cache
  telephony/         Twilio webhooks, TwiML builders, hold queue, connect and whisper, voicemail
  owner/             review links, web push or email alerts, decision API
  decoy/             stall bank, decoy line checker (pure), owner voice clips and consent records
  network/           scam network: signals, scoring, hotspots, evidence packs (pure)
  report/            report draft builder (pure) and deep links to FTC and Do Not Call pages
  server/            HTTP server, signature checks, rate limits, caps, JSON storage
  web/
    owner/           live review card, decision log, allow and block lists
    setup/           forwarding wizard with codes and undo codes
    simulator/       browser call simulator for judges
    shared/          switchboard theme, sounds
config/              approved question bank, spoof watch list, carrier tags, relay exempt list, bad domains (fixtures marked)
data/                runtime JSON (seed files committed, live files ignored)
evals/
  callers/           scripted callers with expected decisions
  DECISIONS.md       benchmark numbers and model choices
tests/               unit, property and e2e tests
docs/                plan, rules, strategy, owner steps, shot list, Kiro log
```

Rules:
- `src/engine` imports nothing from telephony, server, web or network code. Property tests target it.
- `src/telephony` never decides; it asks the engine.
