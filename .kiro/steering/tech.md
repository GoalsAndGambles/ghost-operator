---
inclusion: always
---

# Tech

Draft steering written outside Kiro on Nov 22, 2026. Confirm in Kiro before the first task.

## Stack (light: the dev PC has 7.9 GB RAM)
- TypeScript, Node 20+, ESM.
- Server: one small Node HTTP server (Hono or `node:http`) for Twilio webhooks, the owner API and the built pages.
- Front end: Vite plus plain TypeScript and CSS. Pages: `owner.html` (live review card and decision log), `setup.html` (forwarding wizard), `simulator.html` (browser call simulator for judges).
- Storage: JSON files under `data/` for the contest build, plus seeded example calls.
- Tests: Vitest, fast-check (property tests), Playwright (one end-to-end run through the simulator).

## Telephony (Twilio Voice)
- Inbound webhook reads `From`, `To`, `ForwardedFrom` (may be missing), `StirVerstat` (present only with SHAKEN headers) and `CallToken`.
- Hold: TwiML `<Enqueue>` with a `waitUrl` that loops original or royalty-free music. Leaving the queue uses `<Leave>` or a REST redirect.
- Keypress during hold (`<Gather>` inside `waitUrl`) is NOT confirmed in Twilio's docs. The first task is a spike that proves it on a real call; the fallback is a short menu before hold.
- Connect: an outbound call to the owner from the Ghost Operator number with a whisper, then bridge. Pass the parent `CallToken` when forwarding to keep caller ID verification where possible.
- Access code: `<Gather input="dtmf speech">`; codes are stored hashed; compare in constant time; max 3 tries per call; rate-limit repeated tries from the same number across calls.
- Screening interview: start simple with turn-by-turn `<Gather input="speech">` and an approved question bank picked by code. A real-time voice AI option (for example Twilio ConversationRelay; check current Twilio docs) is added only if the eval shows it beats the simple version by 5 or more points at no more than 2x cost and latency.
- Owner alerts go by web push or email, never SMS.
- Recording notice: every call starts with "This call is screened by an automated assistant and may be recorded."
- Decoy mode: a loop of `<Play>` (owner's clips) or `<Say>` (plain voice) plus `<Gather input="speech">`, with lines picked by code from the stall bank. Hard stop at 10 minutes. Record only decoy calls (for the report). Voice clips are stored per owner and deletable.
- Voice cloning: not in the first build. If added later, it must use the owner's consent recording and a provider whose terms allow consented cloning, and pass the eval rule.
- Reports: build a report draft (text) and deep links to reportfraud.ftc.gov and donotcall.gov. No automated form submission, no scraping of those sites.
- SMS: receive texts on the screening number via the messaging webhook. Replies are sent only when `SMS_REPLIES_ENABLED=true` AND the owner's plan includes screening replies AND the number's A2P 10DLC or toll-free verification is approved. Sending any SMS to a US phone needs an approved campaign.
- Links in texts: never fetch, open, preview or unfurl a URL. Parse the domain from the text only. Any domain reputation check must be a lookup that does not visit the page.

## Lookups
- Twilio Lookup v2: `line_type_intelligence` and `caller_name` (US only). Cache results per number for 7 days.
- FTC Do Not Call Reported Calls API (`https://api.ftc.gov/v0/dnc-complaints`, free data.gov key). Cache, respect rate limits, label as unverified.
- Area: from the area code and exchange (number issued in), never as a live location.
- Watch list from the Scam Watch Crew app: a JSON feed the server pulls; treat it as one more signal, never as an automatic block on its own.

## Decision engine
- Pure module, no I/O: signals in, decision plus reasons out.
- Code rules decide. An AI model may summarize the caller's stated reason and classify intent, but its output is validated and it can never override an allow-list connect or a rule block.
- Simple first: measure the rules-only engine on the eval callers before adding any model. Add a model only if it beats rules-only by 5 or more points at no more than 2x cost and 2x latency. Record in `evals/DECISIONS.md`.

## Gates
- `npm run gate` = typecheck + unit and property tests + build; must exit 0 before any commit.
- No GitHub Actions. Gates run locally, through Kiro hooks and as the Render pre-deploy command.

## Secrets, cost and abuse
- Keys only in environment variables. Validate Twilio webhook signatures.
- Daily caps on minutes, lookups and model calls; when a cap is hit, fall back to rules-only and voicemail.
- No em dashes anywhere: code, comments, docs, UI copy, spoken lines.
