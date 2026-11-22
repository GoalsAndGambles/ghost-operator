# Design: Ghost Operator (first draft)

Draft written outside Kiro on Nov 22, 2026. Ask Kiro to revise it after requirements are approved.

## Overview
A carrier forwards unanswered calls to a Twilio number. A Node server handles the webhooks, gathers signals, asks a pure decision engine for a recommendation, holds the caller, and alerts the owner. The owner decides from a phone web page. A browser simulator drives the same engine for judges.

## Call flow

```
Caller dials owner's real number
  -> owner's phone stays silent (unknown caller) -> carrier no-answer forward (*61)
  -> Twilio number -> POST /voice/incoming
       1. verify signature, record From / ForwardedFrom / StirVerstat / CallToken
       2. allow list?  -> connect now (Dial owner with whisper)
          block list?  -> polite goodbye
       3. announce screening: "May I have your name, or your access code?" (Gather dtmf + speech)
          valid code -> connect now (log code name, never its value)
          no code / wrong code (max 3) -> screening interview
       4. interview from the question bank (max 6 questions, 90 s), while in parallel:
          Twilio Lookup, FTC complaints, area table, Scam Watch feed
       5. engine.decide(signals incl. pressure / evasive) -> recommendation + reasons
       6. Enqueue caller (hold music, press 1 voicemail, press 2 callback)
       7. alert owner (web push or email) with review link
  Owner taps:  Connect   -> REST: call owner, whisper, bridge
               Voicemail -> REST redirect to Record
               Callback  -> REST redirect to callback confirm
               Block     -> REST redirect to goodbye
  45 s timeout -> apply recommendation (connect becomes voicemail)
```

## Decoy and report flow

```
engine.decide(...) -> high-confidence scam?  (code rules only)
  decoy off -> block (polite goodbye) -> report draft
  decoy on  -> start recording, decoy loop:
                 caller speech (Gather) -> pick stall line by code
                 (owner clip if mimic on and consented, else plain voice)
                 generated lines, if any, must pass decoyCheck()
               stop at 10 min or daily cap -> polite end
            -> save recording + transcript -> report draft
Owner page: "Report ready, tap to file" -> copy draft + open reportfraud.ftc.gov or donotcall.gov
            -> owner marks filed (never automatic)
```

### Decoy pieces
- `config/stall-bank.json`: line ids, text, matching owner clip id, intent (stall, mishear, ask back, wander off).
- `decoyCheck(line): ok | reason` (pure): rejects realistic numbers (card, account, SSN, phone, ZIP), birth dates, street addresses, agreement or payment confirmations, more than 25 words, em dashes.
- `data/voice/<owner>/consent.json` + clips; created only through live recording in the owner page; one delete action removes all.

### Report pieces
- `buildReport(call): ReportDraft` (pure): number, local date and time with zone, caller ID rating, asked-for items, summary of at most 100 words from transcript text only.
- Deep links only. No form automation.

## Scam network (agents talking to each other)

```
Operator agent (each install)           Scam Exchange (shared)              Scam Watch (Kiro Crew)
  call ends: block/voicemail/decoy  --->  POST /exchange/signals (signed)
  call starts: lookup number  <--->       GET /exchange/numbers/:n (1 s)
                                          score: distinct installs, decay,
                                          anti-poisoning, counter-signals
                                          MCP server: lookup_number,       <--- reads via MCP + FTC API
                                          recent_signals, hotspots,        ---> publish_watchlist
                                          publish_watchlist                      family alerts (chat)
  owner page: hotspots, evidence packs <--- GET /exchange/hotspots, /evidence/:n
```

### Pieces
- `src/network/score.ts` (pure): `scoreNumber(signals, now): { flagged, installs, weight, categories }` with dedupe per install, half weight for young installs, 14 day half-life, 90 day drop, counter-signals.
- `src/network/hotspots.ts` (pure): aggregate signals into 7 and 28 day tables by area code, carrier, line type, caller ID failure rate, category and hour.
- `src/network/evidence.ts` (pure): evidence pack text from signals plus owner-filed reports.
- `src/network/signal.ts`: build and HMAC-sign signals; verify signature and reject replays (nonce plus timestamp window).
- `src/server/exchange.ts`: HTTP routes and JSON storage for the demo hub; `src/server/mcp.ts`: MCP server exposing the tools.
- Engine: `Signals.network?: { flagged: boolean; installs: number; categories: string[]; simulated?: boolean }`; new rules per Requirement 16, after the allow list and access code, before the default hold.

### Network tests
- property: one install reporting a number many times never makes it flagged
- property: allow-listed or valid-code callers are never sent to voicemail by a network flag
- property: network flags alone never yield block
- property: signals never contain the owner's number or any transcript field
- property: scores only go down as time passes without new signals
- eval: rerun the 40 callers with a seeded, labeled simulated network and report false blocks and missed scams next to the rules-only baseline

## Spoof signals and the scam news agent

Background and sources: `docs/SCAM-TACTICS.md`.

### Spoof signals (pure)
- `src/engine/spoof.ts`: `spoofSignals(input): { risk: number; reasons: { text: string; source: string }[]; screenRequired: boolean }` from caller ID rating, spoof watch list, NANPA assignment, line type and carrier tags, neighbor match, network burst and silence.
- Inputs come from lookups (`src/lookup`): `config/spoof-watchlist.json` (owner-editable), a cached NANPA CO-code table, carrier tags from the news agent's approved list, burst counts from the Exchange.
- `decide()` takes the spoof result as one more input: it can raise risk, add reasons and force screening; it never produces block on its own and never overrides the allow list or a valid access code.

### Scam news agent (Scam Watch Crew worker)
```
cron -> fetch feeds (FTC RSS, FTC press RSS, FTC DNC API, FCC orders page, RMD CSV)
     -> normalize items {source, url, date, title, text}
     -> tag tactics (keyword rules first; a model may suggest tags, validated)
     -> RMD diff -> removed providers
     -> proposals {pressure phrases, watch-list numbers, carrier tags} -> review queue
     -> person approves -> published lists Ghost Operator reads
     -> weekly brief with source links
```

### Tests
- property: spoof signals alone never yield block
- property: an allow-listed or valid-code caller is never sent to screening or voicemail by spoof signals
- property: an A rating never lowers risk below neutral
- property: a watch-listed number never connects without screening
- unit: each signal's reason text includes its source
- news: feed parsers tested on saved sample files (no live network in tests); a failing feed does not stop the others; nothing reaches the published lists without an approval record
- eval: rerun the 40 callers with spoof signals and add a row to evals/DECISIONS.md (false blocks, real callers sent to voicemail, missed scams)

## Voice bot check

Background and sources: `docs/VOICE-BOT-CHECK.md`.

```
screening answers (Gather text + partial-result timestamps)
  -> botSignals(): grounded answers, repeated script hash, gap mean and spread, overlaps, talk-over
  -> botScore 0..100 with reasons
     low    -> continue normal screening
     middle -> one call-tied challenge (voice or keypad, under 10 s, repeat once)
     high   -> voicemail with reason (never block on this alone)
  exemptions first: 911, 911 centers, 711 and relay numbers, "this is a relay call"
```

### Pieces
- `src/engine/bot.ts` (pure): `botSignals(turns, context)`, `botScore(signals)`, `pickChallenge(callContext)`, `checkChallenge(answer, challenge)`; exemption list in `config/relay-exempt.json`.
- Timing comes from Twilio Gather partial-result timestamps first (coarse); Media Streams with a voice-activity detector is a later upgrade.
- Optional audio deepfake score (hosted API) stays off until the eval rule is met.

### Tests
- property: bot score alone never yields block
- property: exempt callers (911, relay) never get a challenge or a bot score
- property: slow, long-paused or disfluent but grounded answers never push a caller past the middle band without another signal
- property: every challenge accepts a keypad answer
- eval: add bot callers (scripted AI agent answers with steady gaps) AND people the check must not shut out (relay call, text-to-speech user, translator user, stutter, elderly slow speaker) to evals/callers; report bot calls caught, real people sent to voicemail and real people challenged

## Text flow (screening number only)

```
Text to the Ghost Operator screening number -> POST /sms/incoming
  1. verify signature; store sender, body, time
  2. extract numbers and link DOMAINS from the body as plain text (never fetch a URL)
  3. allow list or access code in the text? -> trusted, notify owner
  4. lookups on the sender, red-flag rules on the body -> dashboard card
  5. reply ONLY IF SMS_REPLIES_ENABLED and plan allows and carrier verification approved:
     one screening question per sender per day; honor STOP forever
     otherwise: no SMS, card shows "replies pending carrier approval"
```
Texts to the owner's carrier number are never seen; the owner can paste one into the dashboard.

## Components and interfaces

### Access codes
`codes.json`: `{ id, name, hash, expiresAt?, revokedAt? }`. `checkCode(input, now)` compares hashes in constant time. Attempt counters per call and per number (24 h).

### Question bank
`config/questions.json`: ids, spoken text, which slot each fills (name, target, reason, source, callback), follow-ups. The engine picks the next unanswered slot; an optional model may only pick among bank ids and summarize, validated by code.

### Signals (engine input)
```ts
interface Signals {
  from: string;                       // E.164
  stir: 'A' | 'B' | 'C' | 'failed' | 'not_available';
  lineType?: 'mobile' | 'landline' | 'voip' | 'other';
  carrier?: string;
  callerName?: string;
  issuedIn?: string;                  // "Dallas, TX"
  ftc?: { count: number; subjects: string[]; first: string; last: string };
  watchList?: { reason: string; source: 'scam-watch' };
  listMatch?: 'allow' | 'block';
  stated?: { text: string; pressure: string[] };
}
```

### Engine (pure)
- `decide(signals, rules): { action: 'connect' | 'voicemail' | 'callback' | 'block' | 'hold_for_owner'; risk: 'low' | 'medium' | 'high'; reasons: string[] }`
- `detectPressure(text): string[]`
- `checkReview(text, signals): ok | reason` (no facts beyond signals, no "calling from", no em dash)

### Lookup layer
Each source returns within 3 s or is marked missing. Caches: Twilio 7 days, FTC 24 hours, Scam Watch feed refreshed hourly.

### Telephony layer
TwiML builders for say, gather, enqueue with waitUrl, leave, record, dial with whisper. A REST client for redirecting queued calls. Spike first: confirm Gather inside waitUrl and caller ID through AT&T forwarding.

### Owner layer
Signed, expiring review links (15 minutes). Web push (VAPID) with email fallback. Decision API: `POST /api/calls/:id/decision`.

### Storage
JSON files: `data/calls/<id>.json`, `data/lists.json`, `data/cache/`, seeds in `data/seed/`.

## Error handling
- Lookup failure: continue and mark the signal missing.
- Owner alert failure: the 45 s rule still applies.
- Twilio REST failure on Connect: send the caller to voicemail and tell the owner on the card.
- Caps reached: rules-only, no model calls, voicemail default.

## Testing strategy
- Unit: engine rules, pressure phrases, review checker, area table, TwiML builders.
- Property-based (generated through Kiro from the EARS requirements):
  - allow-listed numbers always connect, whatever the other signals
  - failed verification plus 3 or more complaints never yields connect
  - any pressure phrase never yields connect
  - a watch-list match alone never yields block
  - review text never contains a fact absent from the signals
  - a valid, unexpired, unrevoked code always connects unless the number is block-listed; any other input never counts as a valid code
  - after 3 wrong codes on a call, no input is accepted as a code on that call
  - no code value ever appears in transcripts, logs or the review card
  - with SMS_REPLIES_ENABLED false, no code path sends an SMS
  - no URL from a text or caller is ever passed to an HTTP client
  - decoy never starts unless the rules mark high-confidence scam; a model flag alone never starts it
  - no line spoken in decoy mode contains a realistic card, account, SSN, phone or ZIP number, birth date, address or agreement phrase
  - decoy calls never exceed 10 minutes
  - mimic clips are never played without a stored consent record
  - report drafts contain only facts from the transcript and lookups, and no code path submits a report
- Eval: 40 scripted callers in `evals/callers/` (half scam patterns from FTC subjects, half real reasons such as pharmacy, school, delivery, new customer). Measure false blocks and missed scams for rules-only first.
- End to end: Playwright through the simulator; one real call on Tony's AT&T phone for the video.

## Deployment
One Render web service, pre-deploy runs `npm run gate`. Env: Twilio SID and token, Twilio number, owner number, data.gov key, VAPID keys, caps. Owner approves every deploy.
