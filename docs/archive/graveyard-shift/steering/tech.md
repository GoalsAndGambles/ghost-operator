---
inclusion: always
---

# Tech

Draft steering written outside Kiro on Nov 20, 2026. Confirm or change these choices in Kiro before the first task runs.

## Stack (keep it light: the dev PC has 7.9 GB RAM)
- TypeScript everywhere, Node 20+, ESM.
- Front end: Vite plus plain TypeScript and CSS (no heavy UI framework). Two pages: `call.html` (caller) and `tapes.html` (owner).
- Server: one small Node HTTP server (Hono or plain `node:http`) that serves the built pages and a JSON API.
- Storage: JSON files under `data/` for the contest build, with seeded demo tapes so judges see a full dashboard on first visit.
- Voice: browser Web Speech API for speech to text and speech synthesis as the baseline. Any paid voice API is added only if a measured benchmark says it is worth it.
- LLM: behind one interface (`IntakeModel`). A rules-only mode must work with no API key. A hosted model is chosen by benchmark (see Evals). API keys live only in environment variables on the server.
- Tests: Vitest for unit tests, fast-check for property-based tests, Playwright for one end-to-end call.

## Gates
- `npm run gate` = typecheck + unit and property tests + build. It must exit 0 before any commit.
- No GitHub Actions. Checks run locally, through Kiro hooks and as the Render pre-deploy command.

## Evals (simple first)
- Before adding any model, measure the rules-only extractor on the scripted call set in `evals/calls/`.
- Add a model only if it beats rules-only by at least 5 points of slot accuracy at no more than 2x cost and 2x latency. Record numbers in `evals/DECISIONS.md`.

## Writing rules
- No em dashes anywhere: code, comments, docs, UI copy, generated speech.
- Plain words in UI copy. Short sentences.

## Secrets and cost
- Never write keys into code, tests, fixtures or logs.
- The public demo needs a per-visitor and per-day cap on model calls, and must fall back to rules-only mode when the cap is hit.
