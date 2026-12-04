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

## Audit wrapper (Requirement 25)

- `scripts/audit-logic.mjs` (pure, no I/O): `classifyAudit({ exitCode, stdout, stderr })` returns `clean`, `vulnerable` or `network_error`. Network error means the output names ECONNRESET, ETIMEDOUT, ENOTFOUND, EAI_AGAIN, ECONNREFUSED, "audit endpoint returned an error", or "network" with a non-zero exit and no advisory table. A high or critical advisory is `vulnerable` and wins over any network text. `decideNext(kinds, maxTries)` returns `pass`, `fail_vulnerable`, `retry` or `fail_network`.
- `scripts/audit.mjs` runs `npm audit --omit=dev --audit-level=high` through `child_process.spawnSync`, feeds the result to the logic, waits 2 s then 5 s between tries, and exits 0 only on `clean`. `package.json` `audit` calls the script. The final message on a dead network says the audit did NOT run and the gate failed on purpose.

## Secrecy and fake-emergency pressure (Requirement 24)

- Where: `src/engine/pressure.ts`. New `detectSecrecyEmergency(text): string[]` returns matched phrases only when BOTH a money-ask group (cash app, venmo, zelle, send money, bail, courier pickup, "someone will pick up", "cash") AND a secrecy or urgency group (do not tell anyone, keep this between us, do not call, right now, I am in jail, in an accident) match. `detectPressure` appends its phrases, so screening, the live guard, decoy confidence and every existing caller of `detectPressure` get it with no other change. Its category is `secrecy and urgent money`.
- Why two signals: any one group alone matches real callers (a hospital says "emergency", a party planner says "keep it a secret", a bail bond office says "bail", a bank says "payment").
- Process: holdout-3 is written and measured first; the rule is added only if every set keeps 0 real callers blocked, voicemailed or challenged. Else it is left out and reported.

## Plain call summary (Requirement 21)

```ts
interface SummarySentence { id: string; text: string; facts: readonly SummaryFact[] }
type SummaryFact =
  | { k: 'issuedIn' | 'carrier' | 'lineType' | 'callerName' | 'stir'; v: string }
  | { k: 'ftc'; count: number; first: string; last: string }
  | { k: 'pressure' | 'said'; v: string }
  | { k: 'decision'; v: string };            // one fixed approved phrase
interface PlainSummary {
  readonly subject: 'call' | 'text';
  readonly simulated: boolean;
  readonly found: readonly SummarySentence[];
  readonly did: readonly SummarySentence[];
  readonly should: readonly SummarySentence[];   // at most one action
  readonly next: readonly SummarySentence[];
}
```
- Where: `src/owner/summary.ts` (pure, bundle-safe: type-only engine imports plus `engine/review.ts`). `buildCallSummary(call, ctx)` and `buildTextSummary(text)`. `ctx` is `{ sharingOn, blockedForOwner, reportFiled, guardRequested }`.
- Grounding: each sentence is made from a fixed template plus typed facts. `checkSummary(summary, signals, said)` rebuilds a review block from the facts and runs `checkReview` on it, then checks each sentence: no dash, no "calling from" or "the caller is in", no URL, every number appears in a fact, every quoted phrase is a substring of the caller's own words, no access code value. A failing sentence is dropped, and if "What we found" would be empty the card says "We could not read the facts for this call." No model runs.
- Hooks: `CallRecord` already holds signals, decision, transcript, decoy, voicemail, liveNote; the guard record (below) is read for "the guard was not running". The review card (`owner/card.ts`) gains `summary`; the decision log entry gains a one-line `headline`. `SimCallResult` gains `plainSummary`; the simulator page renders it above the step list. The demo desk card route returns it through the same `buildReviewCard`.
- Failure: if `buildCallSummary` throws or every sentence fails, the card falls back to the existing reasons list and the page hides the summary block. Nothing else breaks.
- Privacy: only the caller's own quoted phrases (at most 2, 60 characters each) and lookup facts. No access code, no audio link, no owner number.
- UI: `src/web/shared/summary.ts` renders four headings with 20 px text and 48 px spacing, in the simulator, the owner card and the demo desk.

## Live call guard (Requirement 22)

```ts
interface GuardLine { at: number; text: string }            // caller track only, 300 chars
interface GuardHit  { id: string; at: number; category: string; phrases: string[]; said: string; why: string;
                      response?: { kind: 'end' | 'known'; at: number } }
interface GuardRecord {
  status: 'running' | 'not_running' | 'finished';
  notRunningWhy?: 'owner_setting_off' | 'env_off' | 'cap_reached' | 'timeout' | 'error' | 'no_callback';
  startedAt?: number; lines: GuardLine[]; hits: GuardHit[]; muted?: boolean;
}
```
- Settings: `OwnerState.settings.liveGuard: boolean` (default false). Effective only if `process.env.LIVE_GUARD === 'true'`. The server computes `guardActive(settings, env)` once per accept.
- Pure module `src/engine/guard.ts`: `scanUtterance(text): GuardFinding | null` uses `detectPressure` (which includes Requirement 24) and returns `{ category, phrases, why }` from a fixed table of plain reasons. `src/owner/guard.ts` (pure): `startGuard`, `addGuardLine` (caps 200 lines, 300 chars, returns a new record and any new hit; one hit per category per call so the owner is not flooded), `respondToHit`, `finishGuard`, `markNotRunning`. Nothing in these functions can return a call action: their types have no "end" or "block" output, only data.
- Telephony: when the owner presses 1 (`ownerAccept`), if the guard is active and `caps.tryConsume('guardMinutes', 1)` passes, the TwiML is `<Start><Transcription statusCallbackUrl=".../voice/guard-transcript?callId=...&t=<hmac>" track="outbound_track" partialResults="false" name="guard-<callId>"/></Start>` followed by the existing `<Dial><Queue>` (or empty for direct mode). On the owner's leg, `outbound_track` is the audio Twilio sends to the owner, which is the caller's voice. The callback ignores any event whose `Track` is not `outbound_track`. This track mapping is from the Twilio docs and MUST be proved on a real call before it is trusted (listed in "not verified").
- New voice route `guard-transcript` (added to `VOICE_ROUTES`, so it sits behind the existing signature check, rate limit and 16 KB form cap, and fails closed with 403). The handler reads `TranscriptionEvent` (`transcription-started`, `transcription-content`, `transcription-stopped`, `transcription-error`), `Track`, `TranscriptionData` (JSON, parsed in a try block, only `transcript` as a string is used, capped at 300 characters) and `Final`. Only `Final=true` content is scanned. It returns an empty `<Response/>`. The `t` query value is an HMAC of the call id so a callback for another call id is refused.
- Minutes: a guard session reserves 1 minute from `guardMinutes` (default 30 per day, `CAP_GUARD_MINUTES_PER_DAY`) at start and one more every 60 seconds of callback activity. When the cap is hit, the record is marked `not_running` with `cap_reached`; the call is untouched. If no `transcription-started` arrives within 10 seconds of the accept, a timer marks `timeout`.
- Warning: on a new hit the server (1) saves the call record, (2) sends a push alert through the existing alerter with a title "Possible scam on your call" and a body with no words from the caller, and the review link, (3) the owner page, which already polls every 3 seconds, shows a warning banner from `dashboardView.guardWarnings` with the quoted words, the reason and two buttons. The decision buttons call `POST /api/owner/guard/respond { id, hitId, kind }` (owner key, rate limited, 16 KB cap). The review link route gets the same response route, `POST /api/review/guard`.
- "End the call": the server asks `TwilioRest.endCall(callSid)` for the caller's call, owner initiated. If REST is missing or fails, the response says "Hang up on your phone. We could not end it for you." The guard itself never calls `endCall`. A property test searches the guard modules for that call path.
- "I know this caller": sets `muted: true` for the call and records the response. It does not touch lists or the decision.
- Failure and fallback: bad signature, bad token, wrong track, malformed JSON, cap, timeout or Twilio error all leave the call running. The record gets `not_running` and a reason, and the summary says "The live call guard was not running on this call (reason)".
- Privacy: transcript text only, never audio. The lines live inside the call record, so `pruneOwnerState` removes them with the call under `RETENTION_DAYS`. A test proves it. The caller heard the recording notice at the start of the call.
- Simulator: `src/server/sim-scenarios.ts` gets a scenario `friendly-then-gift-cards` with `connected: true` and a list of `liveLines` ("Hi, this is Dan from the bank branch, how are you today", "I need you to go to the store and buy gift cards", "Do not tell anyone, keep this between us"). `runSimCall` plays the screening, connects, then feeds each line through the same `scanUtterance`/`addGuardLine`. The page shows a transcript timeline, the warning at the line that triggered it, the two buttons (simulated: End the call shows "In a real call this ends the call. Nothing was placed here." and I know this caller dismisses), then the plain summary. Labeled "Simulated".
- Eval: `evals/run.ts` gets a third report, "live guard": every `evals/callers/real-*` script is replayed as connected-call lines (the caller's answers, in order), plus the new `evals/guard/` set: at least 6 real connected-call scripts with honest money, card or code mentions (written BEFORE any rule tuning) and scam mid-call asks. Reports real callers warned (target 0) and scam mid-call asks caught. Numbers go in `evals/DECISIONS.md`. Real callers warned are listed by id, and fixes go through a red then green test.
- Future work (NOT built): audio cues such as keyboard noise, call-center echo and synthetic-voice scores. They may be built only after an eval shows they catch 5 or more points more scams than the rules with no extra real callers flagged, at no more than 2x cost.

## Trusted contact (Requirement 23)

```ts
interface TrustedContact {
  id: string;                 // random, part of every signed link
  name: string;               // 1 to 60 characters
  email: string;              // validated, lowercased, no display names
  status: 'pending' | 'confirmed';
  addedAt: number; confirmedAt?: number;
  confirmSentAt?: number; confirmSendError?: 'email_not_configured' | 'send_failed';
  alertTimes: number[];       // for the hour and day limits, pruned
}
```
- State: `OwnerState.trusted?: TrustedContact`. Pure module `src/owner/trusted.ts`: `addTrusted`, `removeTrusted`, `confirmTrusted(state, token)`, `maskNumber`, `buildConfirmEmail`, `buildTrustedAlert`, `canAlert` (confirmed, under 3 per hour and 10 per day), `signTrustedToken(kind, contactId, secret, now, ttl)` and `verifyTrustedToken`. The token is `<payload>.<hmac>` with the domain tag `ghost-trusted.v1.`, kind `confirm` (7 days) or `stop` (30 days), and the contact id. Removing the contact makes every link fail because the id no longer matches.
- Email: `src/server/alert-providers.ts` gets `createMailSender(env)` that uses `ALERT_EMAIL_API_KEY` and `ALERT_EMAIL_FROM` and sends to any one address. It is the same Resend channel; with the key or from-address missing it returns undefined and the setting says "Email is not set up, so nothing can be sent to your trusted contact." The confirmation and alert texts are built by pure functions with a type that has no transcript or access code field.
- Alert content: time (UTC with zone), masked number (`+1 *** *** **00`), one reason line from a fixed table keyed by category ("A caller on a call the owner accepted asked for gift cards.", "A call using a pressure tactic was blocked."), a signed stop link. No transcript, no caller words, no access code, no owner number.
- Triggers: `onGuardHit(call, hit)` and `onHighRiskBlock(call)` in the server wiring. Block means a recorded decision `block` with recommendation risk `high`. Both only call `notifyTrusted`, which checks `canAlert`, sends, and records the time. A send failure is swallowed and never affects the call.
- Routes: `GET /api/owner/trusted` (in state), `POST /api/owner/trusted` (add), `POST /api/owner/trusted/remove`; public: `GET /trusted/confirm?t=` returns a small HTML page with a Confirm button (no state change on GET, so mail scanners cannot confirm by prefetching), `POST /trusted/confirm` confirms, `GET /trusted/stop?t=` and `POST /trusted/stop` likewise. All rate limited, form bodies capped at 16 KB, tokens HMAC checked and expiring.
- Demo desk: `/api/demo/owner/trusted` add and remove work in the sandbox, and a sandbox-only `POST /api/demo/owner/trusted/confirm` marks it confirmed so a judge can see the state change. The demo desk is given no mail sender, so no email can be sent. A property test runs every demo trusted action with a recording mail sender wired nowhere and asserts zero sends.
- Privacy: email stored in the owner JSON file only, deleted with Remove.

## Pitch demo page (Requirement 26)

A page at `/pitch.html` that plays the product as a self-running pitch. Presentation only: it never decides anything. It asks the real simulator API and draws what the real engine returns.

**Files**
- `pitch.html` (Vite input) loads `src/web/pitch/main.ts`, which imports `pitch.css` (a file in our own bundle, so the Content Security Policy stays as it is).
- `src/web/pitch/scenes.ts` (pure): the 11 scene definitions (id, title, criteria, duration in ms, whether it shows a simulated call, which simulator scenario it plays), `TOTAL_MS`, `MAX_TOTAL_MS = 170000`.
- `src/web/pitch/player.ts` (pure): the state machine `{ index, elapsedMs, playing, reduced }` with `start`, `togglePlay`, `next`, `back`, `jump`, `restart`, `tick(dt)`. Index -1 is the poster. With `reduced` true, `tick` never changes anything and `start` leaves the player paused on scene 1.
- `src/web/pitch/render.ts` (pure HTML): one function per scene. Scenes 3 to 7 take the simulator API result and call the simulator's own `renderVerdict`, `renderStep`, `renderDecoyNote`, `renderReportPanel`, `renderGuardTimeline`, `renderSummary`, `renderTextResult` and `renderReviewCard`. Scenes 1, 8, 9, 10 and 11 take the facts file.
- `src/web/pitch/main.ts`: wiring only (DOM, timers, fetch, keyboard, one aria-live line).
- `src/web/pitch/facts.json`: written by `scripts/pitch-facts.mjs`; the page imports it, so it is bundled and needs no extra request.

**Scenes** (time in seconds, about 145 in all): 1 The problem (12), 2 The idea (9), 3 A real caller gets through (14), 4 A scam call (17), 5 Cloned family voice and a leaked code (19, three columns: no code, valid code, leaked code with the family phrase), 6 Friendly, then gift cards (18), 7 A scam text (10), 8 The owner desk (11), 9 Honest numbers (13), 10 Built with Kiro (14), 11 Not done yet and what is next (13). Each scene shows its judging criteria as a small tag.

**Time and cues.** One timer ticks every 250 ms while playing and calls `tick`. A scene has cues (`at` ms, an action such as "show the verdict", "owner taps Connect", "plug the cord"). The main loop runs each cue once when the scene's elapsed time passes it, so Pause also pauses cues. Content that a cue reveals is already in the page (so nothing shifts) and only fades in. With reduced motion every cue is applied at once when the scene opens and nothing ticks. Entering a scene resets its elapsed time and its cues.

**Truth rules in code**
- Data for scenes 3 to 7 comes from `GET /api/sim/scenarios` (the scripted inputs) and `POST /api/sim/call` or `/api/sim/text` with those inputs. The pitch code holds only scenario ids, never inputs, decisions, reasons or lines. Results are cached for the page session, one request per scenario, so one play-through is 8 requests (1 list, 6 calls, 1 text) against the limit of 30 a minute. The scene fetches its own data on entry and the next scene's data one scene ahead.
- On any failure (network, non-200, `ok: false`, bad shape) the scene shows "The simulator did not answer, so this scene cannot be shown." and a link to `/simulator.html`. No fallback text.
- Scene 3 applies the owner's tap with the real `applyDecision` from `src/owner/calls.ts` and draws the cord with `cordSvg`. Scene 6 connects through the same guard-button wiring the simulator uses.
- `scripts/pitch-facts-logic.mjs` (pure, no dependencies) builds the facts object from file contents: requirement count and one EARS criterion, tasks done and total, steering files and one rule, IDE hooks and agent hooks and one hook, custom agents, MCP tool names from `src/server/mcp.ts`, `fc.assert` count and test file count, the bugfix spec that a property test caught, README items marked "not yet tested on a real phone", the README "What's next" paragraph, the problem numbers (each captured from README or `docs/SCAM-TACTICS.md` with its source name, and omitted if not found), and the eval numbers from `evals/results.json`. `scripts/pitch-facts.mjs` reads the files and writes `src/web/pitch/facts.json`. The test count of the whole suite is left out because it can only be had by running the suite.
- `evals/results.json` is written by `npm run eval` from the same `evaluate` and `evaluateGuard` functions that print the report (no timing field, so it is stable). `tests/eval/results-fresh.test.ts` recomputes it and fails if the file differs. `tests/scripts/pitch-facts-fresh.test.ts` rebuilds the facts from the repo and fails if `facts.json` differs. Both run inside `npm run gate`.

**The one future idea.** Scene 11 lists, under what is next, "Idea, not built: ..." (the constant `IDEA_NOT_BUILT` in `render.ts`) about neighborhood safety networks and cloud hosting. It is a text-only list item with the words "not built" and a statement that the app uses no such data today. Tests pin the exact sentence, that it is the only place those two company names appear, and that it has no link, image or partnership word. Scene 11 got 3 more seconds to read it, and the end card appears later (8 s).

**Motion.** Lamps warm up and blink at most twice a second, the patch cord draws with a stroke animation, the ghost floats (existing `bob`). Cues fade content in (opacity only). Under `prefers-reduced-motion: reduce` all `animation` and `transition` are off and nothing auto-advances. The poster has no animation.

**Accessibility.** One h1 (in the header). Each scene is a `section` with `role="region"` and `aria-labelledby` its title. A visually hidden `aria-live="polite"` element receives "Scene N of 11: title" only when the scene changes. Controls are buttons of at least 44 by 44 px; the scene list is a row of numbered buttons with the scene name as the accessible name and `aria-current`. Keyboard: Space toggles play unless a button, link or field has focus; left and right arrows go back and forward. `window.onerror` and `unhandledrejection` show a plain message and the simulator link.

**Simulator wording fixes found while building it** (display only, no engine decision changes). `verdictFor` shows "Connected" with a "live guard warning" lamp text when the recorded decision is an owner connect and the guard has hits. `assessScam` says "No pressure tactic was heard during screening", and the simulator adds a sentence when the guard warned later. `renderWhere` in `owner/summary.ts` uses a phrase per line type ("a landline", "a mobile line", "an internet phone line", "another kind of phone line").

**Tests.** Unit and property tests for scenes, player, render and facts; a freshness test for facts and eval results; Playwright for the poster, Play, every scene, Next and Back, keyboard, reduced motion, the word "Simulated", the configured total time, console errors, and the page states in `e2e/states.ts` (contrast and target size). Pitch specs and the pitch states use their own local servers so the simulator rate limit is never shared.

## Family phrase behind the access code (Requirement 27)

**What today's engine does with a valid code and a pressure tactic.** `decide` returns `connect` as soon as `signals.accessCode.valid` is true (rule 5.9), before the pressure rule (5.4) is read. So a caller with a valid code who then asks for money, gift cards or secrecy connects, with risk low and one reason: "An access code (name) was given, so it connects right away." On the real phone path the code prompt connects the caller before any screening words exist, so only the live guard (if on) can notice the ask later. `tests/engine/family-phrase-today.test.ts` pins this.

**Idea.** The code stays the first layer. A second layer, one family question, is asked only when a caller has a valid code AND the same pressure rules used in screening match the caller's words. Everything else is unchanged.

**Files**
- `src/engine/family-phrase.ts` (pure, `node:crypto` only): `normalizeAnswer`, `createFamilyPhrase`, `checkFamilyAnswer`, `phraseTrigger`, `runFamilyPhrase`, the limits (`MAX_TRIES_PER_CALL = 2`, `MAX_FAILED_PER_CODE_PER_DAY = 5`) and `FAMILY_PHRASE_REASON`.
- `src/engine/types.ts`: `Signals.familyPhrase?: { outcome: 'passed' | 'failed' | 'no_answer' | 'locked' }` and an optional `id` on `AccessCodeGiven` so the card can offer "Revoke this code".
- `src/engine/rules.ts`: in the valid-code branch only.
- `src/owner/family-phrase.ts` (pure): `setFamilyPhrase`, `removeFamilyPhrase`, `recordPhraseFailures`, `failedToday`, `familyPhraseView`; `OwnerState.familyPhrase?`.
- `src/server/owner-dashboard.ts`: `POST /api/owner/family-phrase` and `POST /api/owner/family-phrase/remove`; the demo desk lists both in `POST_ROUTES`.
- `src/server/simulator.ts` and `sim-scenarios.ts`: the scenario and the "real grandson" button input.
- Owner page and demo desk: `src/web/owner/render-phrase.ts` (setting), a "Revoke this code" button on the card.

**Normalization.** `normalizeAnswer` does NFKC, lower case, drops every character that is not a letter, a digit or a space (so "O'Brien" and "OBrien" are the same, and "Mary-Ann" becomes "maryann"), collapses runs of spaces and trims. An answer must be 3 to 80 characters after normalization. Nothing else is accepted as a match: no partial, fuzzy, phonetic or contains matching, because each of those lets a guess through ("was it Biscuit or Max?" must not pass).

**Storage.** `{ question, salt, hash, setAt, failures }` in `OwnerState.familyPhrase`. `hash = scrypt(normalized, salt, 32 bytes)` (N 16384, r 8, p 1) as hex, salt 16 random bytes. The comparison hashes the candidate with the stored salt and compares the two buffers with `timingSafeEqual`. The answer exists in memory only while it is being set or checked. It is never written to a log, an alert, a summary, a card, a transcript line or an API response. The one exception is the response that sets it, which returns the normalized answer once so the owner can see what will be compared; `GET /api/owner/state` returns only `{ set, question, setAt }`. The question is rejected if its normalized text contains the normalized answer. Removing the phrase deletes the record and the failure counts.

**Speech recognition makes mistakes.** The spoken answer comes from speech recognition, which can mishear a name, split a word or add filler ("it was Biscuit"). The design does not try to repair that. A misheard answer is a wrong try. A silent line, a failed transcription or an empty result is "no answer". Both end in voicemail, never in a block, and the owner can read the card and call the person back on a number they already have. To keep honest callers working, the setting page tells the owner to pick a short answer of one to three plain words and the question is spoken as "Please say just the answer, in a few words." Known cost: a family member who answers in a sentence fails.

**When the question is asked (`phraseTrigger`).** All of: a phrase is set; `signals.accessCode.valid`; the caller is not otherwise blocked by the block list (a block listed number never reaches the code branch); `detectPressure(callerWords).length > 0`. A caller with no valid code never reaches this code, so the question can never be probed. An allow listed number is not asked. A valid-code caller whose words do not match is not asked.

**Run (`runFamilyPhrase`).** Input: the phrase record, the code id, the caller's words, the answers the caller gives (one per try, an empty string for no answer), the code's failure times and now. Steps:
1. If the code already has 5 failed tries in the last 24 hours AND the caller's words match the pressure rules, the outcome is `locked` (no question, voicemail, no more guesses). A caller whose words do not match is not touched, locked code or not, so a locked code never locks real family out. The owner is told once, when the fifth failed try is made, that the code may have leaked, and the card offers Revoke this code.
2. If the trigger does not match the outcome is `none` and nothing changes.
3. Otherwise take up to 2 answers. A correct one gives `passed`. Two wrong ones give `failed`. No usable answer gives `no_answer`. Each wrong or empty try adds one failure time for the code (so one failed call adds 2, three failed calls in a day reach the limit of 5 by the third).
Result: `{ asked, outcome, tries, failureTimes }`. The caller of this function (simulator, later the phone flow) stores `failureTimes`.

**Decision rule.** In `decide`, valid-code branch only: `familyPhrase` absent or `passed` gives `connect` as today, `failed`, `no_answer` or `locked` gives `voicemail` with risk `high` and the reason "Gave a valid code and asked for money, but did not know the family phrase" (for `locked`: "This access code has used its 5 failed family phrase tries today, so callers who use it go to voicemail until tomorrow."). With `passed` and a pressure match, a reason is added that says the caller asked for money and the owner should hang up and call them on the number they already have. The block list and the allow list are read before the code branch, so they keep winning. No path produces `block`. The code is never revoked by the engine; `signals.accessCode.id` lets the card offer the existing "revoke code" route as one tap.

**Call-back wording (criterion 10).** `FIXED.callback_number = "Hang up and call them on the number you already have."` In `buildCallSummary`, when the call has a valid code or an allow list match AND (a pressure match or a live guard hit), "What you should do" is that sentence, ahead of the other choices. In `addGuardLine` a new optional argument `known` (true for a valid code or an allow list call) appends the same sentence to the hit's `why`. Callers who are not known keep today's wording.

**Simulator.** `SimCallInput` gets `callerWords` (what a code holder says), and `phraseAnswers` (one per try). The phrase for the simulator is fixed and fictional: question "What was the name of our first dog, in this demo?" answer "biscuit (demo)". It is public, like the demo code. The scenario "Cloned voice with a leaked code" has a valid demo code, words asking for money with secrecy, and two wrong answers, so the result is voicemail with the reason. The button "See the real grandson answer it" posts the same input with the right answer and shows the connected result with the call-back advice. Both runs use the real engine. Text only, no audio.

**Rate limit state.** Per-call tries live in the run. Per-code failures live in `OwnerState.familyPhrase.failures[codeId]` (times, pruned to 24 hours).

**Eval.** `evals/holdout-4` (simulated, frozen, pinned by `tests/eval/eval-holdout-4.test.ts`) is written before any rule change. `evaluateFamilyPhrase` in `evals/run.ts` runs each caller with the phrase off (today) and on. It reports real callers asked (and the matched pressure phrases), real callers to voicemail split into "knew the phrase" and "forgot it", and scams with a leaked code stopped. The phrase-off run of every existing set must equal the pre-change decisions in `tests/fixtures/decisions-before-family-phrase.json`.

**Phone flow (Requirement 27.16, 27.17).** `src/telephony/flow.ts` gets two routes, `purpose` and `phrase`, and the session phases of the same names. `validCode` reads the owner's record: with no phrase it is the old code, unchanged (a test pins the TwiML). With a phrase it says "Thanks. What is the call about?" in a speech gather. `purpose` reads the words with `phraseGate` (pure, no try taken): `none` connects as for any valid code, `locked` goes to voicemail with the locked reason, `ask` asks the family question. `phrase` takes one answer per turn and calls `runFamilyPhrase` with all answers so far and the code's failed tries from when the question began, so each webhook recomputes the same result. `canTryAgain` says whether a second try is allowed. Every wrong or silent try is written to the store at once (so hanging up between tries gives no free guesses). Passed: connect, with the call-back advice from the engine and the summary. Failed or no answer: `sendToVoicemail` with the plain reason and an alert (`buildPhraseAlert`, kind `phrase`) through the existing alerter, with the "may have leaked" line when this call used the fifth try. Any exception in either route goes to `phraseUnavailable`: voicemail, the note "Could not check the family phrase, so the call went to voicemail.", an alert, never a block and never a connect. A call that never gave a valid code is never in the `purpose` or `phrase` phase, so a webhook for those routes on such a call is answered with voicemail and reveals nothing. The caller's words are stored with any spoken code removed; the answer is never stored. Each step calls `consumeMinutes`, so the daily minutes cap counts it. Known limit: this is the only extra question a family member with a code hears, and only when the owner turned the phrase on.

**Tests.** Unit and fast-check property tests for normalization, the hash and compare, the trigger, the limits, the decision rule, the summary and guard wording; route tests for the owner key, rate limit, body cap and sanitization; "never leaks" property tests over every API response, alert, summary and card; simulator and demo desk tests; Playwright at 1280 and 375.

## Call screen (Requirement 28)

**Honest limit.** The call screen is a web page. The owner opens it from the alert (the signed review link) or from the home screen icon after adding the page to the home screen (`public/manifest.webmanifest` already allows that). It cannot replace, cover or answer for the phone's own incoming call screen. The phone rings, or forwards the call, exactly as before. The page never says "incoming call" about the phone, and its words talk about "the ghost" and "your turn".

**Idea.** One view, five stages, one thing on screen at a time. The ghost answers first, then hands the call to the owner. The view is a pure function of data that already exists: the `ReviewCard` (which holds the plain summary, the guard record, the lamp, the suggestion and the outcome) plus the transcript lines shown so far. No new decision text is made. Words that are not data (button names, status lines) live in `src/web/shared/labels.ts`, so a test can check them all.

**Files**
- `src/owner/call-stage.ts` (pure, type-only imports): `callStage(view)`, `pendingWarning(view)`, `choiceOrder(risk, action)`, `needsConfirm(choice)`, `isConnectedNow(call, now)`, `CONNECTED_WINDOW_MS`.
- `src/web/shared/labels.ts`: `plainVerdict(risk)`, `plainStatus(state)`, `plainTimeout(action, seconds)`, `plainChoice(action)`, `plainGuardLine(guard)`, `plainTextVerdict(suspicious)`, `plainLamp(lamp)`, and `ENGINE_TERMS` used by the test that scans the output.
- `src/web/call/render.ts` (pure HTML, every value escaped): `renderCallScreen(view)`, `renderTextScreen(view)`.
- `src/web/call/mount.ts` (DOM): `mountCallScreen(host, source)`. Owns re-render without losing focus, the countdown text, the alertdialog focus trap, vibration, the "Larger text" switch and the one-step Block confirmation.
- `src/web/call/play.ts`: plays a simulated scenario through the mount (shared by the simulator and the demo desk) with the same `/api/sim/*` routes the simulator already uses.
- `src/web/shared/call.css`: the call screen styles only, so the existing theme file is not touched except for shared variables.
- `src/owner/card.ts`: three added fields, `decision?` (action and source of the recorded decision), `connectedNow` and `timeoutAction`. `src/server/owner-dashboard.ts`: `connected` in the owner state.

**Stage function.** `callStage(view)` returns the first match:
1. `warning`: there is an unanswered live guard hit not yet answered on this page, or the card carries `revokeCode` (a valid code failed the family phrase) and the owner has not answered it on this page.
2. `ghost`: the screening lines are still arriving (`view.screening`).
3. `after`: the owner tapped "The call is over", or the call is decided and not connected.
4. `your_turn`: the call is on hold with no decision.
5. `talking`: the call is decided "connect" and still connected (`isConnectedNow`).
6. otherwise `after`.
A text uses one screen, `text`. The warning wins because a hidden warning is the one failure that hurts the owner.

**High-risk block alert.** The brief says the takeover also covers "a high-risk block alert". A call the rules blocked or sent to voicemail never reached the owner and cannot be ended, so a full-screen takeover for it would only cry wolf. Decision: that case shows "Likely a scam" and the plain summary at the "after the call" stage, and the takeover is kept for the two cases where the owner can still act or must know now: a live guard hit and a family phrase failure. Not a takeover: a call on hold with risk high (stage 2 says "Likely a scam" and puts "Send to voicemail" or "Block this number" first).

**Verdict words.** `plainVerdict(card.suggestion.risk)`: low "Looks real", medium "Not sure", high "Likely a scam". The words come from the recorded risk, so the screen can never show a verdict the engine did not give. The one sentence of why is the first sentence of `card.summary.found` (already grounded and checked by the summary module); when there is none it says "We could not read any facts for this call."

**Choice order.** `choiceOrder(risk, action)` puts the likely choice first: low gives Answer, Voicemail, Block; medium gives Voicemail, Answer, Block; high gives Voicemail, Block, Answer (Block first only when the engine's own suggestion is block). Always three unique choices. The first is drawn as the main button; the others are plainer.

**The timer.** `plainTimeout(card.timeoutAction, secondsLeft)`: "If you do nothing, the call goes to voicemail in 30 seconds." `card.timeoutAction` is `timeoutAction(recommendation.action)` from `src/owner/calls.ts`, the same function the 45 second rule uses, so a recommended block says "the caller is blocked" and a connect says "voicemail". The mount re-writes only the seconds text each second between polls (no live region; the stage change is announced by a polite status line).

**Where each place gets its data**
- Owner page, waiting or connected: `mountWaiting` polls `/api/owner/state` (new `connected` list next to `waiting` and `guardWarnings`), picks the call (a warning first, then a waiting call, then a connected one), loads `/api/owner/card` and draws the call screen. The old banner and review card are not removed: they sit in the "See the details" part, so existing behavior and tests keep working. Real calls are stored when they reach the hold queue, so on the owner page the first stage the owner sees is "Your turn"; the ghost stage (lines arriving) is shown by the simulator and the demo desk, which have the whole transcript. This is a known limit of the stored data, not a hidden one.
- Review link: `loadReview` builds the same view from `/api/review/card` and polls while the call is waiting or connected.
- Simulator: after `/api/sim/call` the page plays the steps as large lines (stage 1), then shows the stage that matches the result. A simulated hold becomes stage 2 with working buttons (the decision is made in the page only, as today). A connect becomes stage 3, and guard hits are revealed after a short pause (a hit is data in the result; the pause only paces the story). A phone-width page (or a short landscape one) shows the call screen instead of the detailed panels; a "Phone view" and "Detailed view" toggle switches on wide screens. The detailed view is unchanged.
- Demo desk: a "See an incoming call" button (and "See an incoming text") plays a simulated scenario through the same player, labeled simulated.
- Pitch page: see the task 49 note.

**Guard hits in the simulator.** `runSimCall` returns the whole guard record at once. The call screen reveals the unanswered hits after `SIM_WARNING_DELAY_MS` while it shows "You are talking", which is how it happens on a call. The owner's answer is recorded with the same `respondToHit` the simulator already uses.

**Warning takeover.** `role="alertdialog"` with `aria-modal="true"`, `aria-labelledby` the heading and `aria-describedby` the words heard. On open the previously focused element is remembered, the rest of the page gets `inert`, and focus goes to the dialog heading (`tabindex="-1"`) so a screen reader reads the heading first. Tab and Shift+Tab wrap between the two or three buttons. A keydown handler swallows Escape. The dialog closes only when the owner chooses a button; then focus returns to the remembered element or the call screen heading. It never calls a route by itself: "End the call" asks the existing route (`/api/review/guard` or `/api/owner/guard/respond`) and the server asks Twilio, as today.

**Vibration.** `navigator.vibrate([200, 100, 200])` once per new warning, only when `navigator.vibrate` exists, only after a `pointerdown` or `keydown` on the page (browsers ignore it before that; the code does not try), and never when `prefers-reduced-motion: reduce` is set. No sound, no flashing; the lamp uses the existing slow blink rules and none at all under reduced motion.

**Senior friendly numbers.** Body text 1.25rem (20 px), headings for the verdict and warning 2rem (32 px) and up, buttons `min-height: 4rem` (64 px) full width with a 1rem (16 px) gap. Sizes are in `rem`, so the browser's own text size and 200 percent zoom scale them. The "Larger text" switch (Normal, Large, Largest) sets a class on the call screen that multiplies the root size of the screen (1, 1.2, 1.4) and is stored in `localStorage` under `ghost-call-text-size`; it is never needed for the minimums. Layout: one column; at 812 by 375 the buttons stay full width inside a scrolling stage with the warning heading and its buttons never hidden (the takeover scrolls inside itself, with the buttons placed after the words and focus moved to the heading). At 200 percent zoom the page is about 187 px wide in CSS pixels at 375, so every rule uses wrapping, `overflow-wrap: anywhere` and no fixed widths.

**Meaning without color.** Each state has an icon shape (an inline SVG or a plain character set by the code, `aria-hidden`) and words: ghost answering (a ghost and "The ghost is answering"), your turn (a hand with "Your turn"), talking (a phone with "You are talking"), warning (a triangle with "Scam warning"), done (a check with "The call is over"). The verdict has a shape too: a check for "Looks real", a question mark for "Not sure", a triangle for "Likely a scam".

**Contrast.** Palette on the call screen: text `#f4efdc` on `#0b120d` (about 16:1). Main button: text `#ffffff` on `#14452c` (about 11:1). Block and End buttons: `#ffffff` on `#7a0f0f` (about 11:1). Warning takeover: `#ffffff` on `#2b0606` (about 18:1), warning heading `#ffd9d0` on the same. The softer brass (`#d1a94e` on `#0b120d`, about 8.6:1) is used for secondary lines. The e2e contrast walk measures every visible text on every stage against 4.5:1, and the call screen's own spec measures the warning against 7:1. Where a pair stays under 7:1 the test reports it and the pair is listed in the README; none is expected.

**Presentation only.** Engine, evals, telephony, alerts and API fields are unchanged. Added fields: `ReviewCard.decision`, `ReviewCard.connectedNow`, `ReviewCard.timeoutAction`, and `connected` in the owner state. Existing tests that pin the exact card or state shape are updated in the same task and named in the log.

**Plain words test.** `tests/web/call-words.test.ts` renders every stage and the text screen for all ten simulator scenarios and the demo seed calls, strips tags, and fails on `ENGINE_TERMS` (`hold_for_owner`, `hold for owner`, `risk high`, `risk low`, `risk medium`, any snake_case word, `StirVerstat`, `SHAKEN`, `attestation`, `voip`, `enqueue`, `webhook`). It also pins that a rendered link never appears: no `<a`, no `href`, no `http` from the text.

**Known limits, stated here so they are not found later.** It is not the phone's call screen. Real calls start at "Your turn" on the owner page (the record is made when the caller reaches the hold queue). "Connected" for a real call is a window (`CONNECTED_WINDOW_MS`, 30 minutes) after the owner's Connect that ends early when the guard finishes, because the app does not receive a hang-up for the owner's leg; "The call is over" ends it by hand. Vibration needs a browser that has it (most Android browsers; iPhone browsers do not). Not tried on a real phone or a screen reader.

## Link guard (Requirement 29)

**Honest limit.** A web app cannot catch every link tap on a phone. It guards the links Ghost Operator itself shows or sends (texts, emails, alerts, summaries, review cards) and any link the owner shares to it or pastes in. Catching taps in every app needs a phone app, a browser extension or a DNS filter. That is future work, and nothing on the page or in the README implies it works today.

**Token.** `src/owner/link-check.ts`: `signLinkToken(url, expiresAt, secret, auto)` returns `base64url(JSON {u, e, a}) + '.' + hmac`. The HMAC is SHA-256 over `ghost-link.v1.` plus the payload, so a review, guard or trusted token can never stand in for it. `verifyLinkToken` checks the shape, recomputes the HMAC, compares in constant time, then checks the expiry and that the URL is http or https and at most 2000 characters. Any failure gives a reason and nothing else; the route answers with a plain error page and no `Location`. The flag `a` says whether an approved site may skip the page: links Ghost Operator itself makes carry `a = 1`; links made by the public share route carry `a = 0`, so `/share` is never an open redirect to approved sites.

**Assessment.** `assessLink(url, options)` is pure and string only. It parses with `new URL` (which never connects), then runs `analyzeLinks` and `reviewText` on the URL for the flags. The verdict is "Likely a scam" for a lookalike, a known bad domain, a link with credentials or an encoded name that mixes scripts; "Not sure" for any other flag (shortener, risky suffix, raw IP, encoded name, no dot); "Looks safe so far" with no flags. The decoded name comes from `domainToUnicode`, a string function. `canApprove` is false for every flag above, for a name with no dot and for shared hosting suffixes (github.io, blogspot.com and the like); `whyNot` says so in plain words. No DNS, no fetch, no redirect following.

**Approved sites.** `src/owner/approved-sites.ts` (pure, bundle safe): `approveSite`, `removeApproved`, `isApproved`, kept in `OwnerState.approvedSites` (registrable domain and date, at most 200). `approveSite` refuses when `canApprove` is false, so a crafted request cannot approve a lookalike. Link checks are also recorded in `OwnerState.linkChecks` (domain, verdict, flag kinds, time, at most 500) for the monthly report.

**Routes** (`src/server/link-routes.ts`).
- `GET /check.html?t=`: verify the token. Bad token: a plain 400 page, no redirect. Valid, `a = 1`, approvable and approved: `303` to the original URL. Otherwise the built check page. Rate limited.
- `GET /api/link/check?t=`: the same token check, JSON for the page (domain parts, verdict, flags, why not approvable, whether the page may offer approval). Records the check once per minute per domain. Rate limited.
- `GET /share?title&text&url`: the Web Share Target receiver. It reads the first http or https link from the three fields, signs a token with `a = 0` and answers `303` to `/check.html?t=`. No link: a plain page. Rate limited.
- `POST /api/owner/link/approve`, `/api/owner/link/remove`, `/api/owner/link/guard` (paste in): the owner key and the dashboard limiter, like every owner route. Approve takes the token, not a bare domain.
- The demo desk has the same three on `/api/demo/owner/...` with the sandbox store. A demo page uses `/check.html?t=...&demo=<session id>`; the server reads the sandbox approvals for that session. The straight through scenario points at `demo-clinic.example` (a reserved name that never resolves), not at a same origin page: a same origin name such as localhost has no registrable domain and an IP address can never be approved, so the e2e test answers every request to that name itself. Demo and simulator tokens use a separate process secret (`src/server/demo-links.ts`).

**Check page.** `check.html`, `src/web/check/render.ts` (pure) and `main.ts`. It reuses the call screen CSS: 20 px body, 32 px headings, 64 px full width buttons, a shape beside every verdict word, warning text 7 to 1. The domain is large: the registrable domain in bold and the rest smaller. The buttons call `location.assign` only for an `http` or `https` URL that the server returned for a token it verified. Nothing is an anchor to the raw URL. The owner key (sessionStorage, the same key the owner page keeps) is used for "Approve this site from now on"; with no key the page says to sign in on the owner page first.

**Where guarded links appear.** The call screen text view takes an optional `links` list and then shows "Links in this text" as guarded anchors (domain only). Without `links` it is unchanged. The owner page Texts tab, the paste in results, the simulator text results and the email result carry `guardedLinks`. Alerts hold only the owner's own review link, and the plain summary names a domain as text, never an address. Neither was changed.

**Manifest.** `share_target`: `action "/share"`, `method "GET"`, params `title`, `text`, `url`. Tested as a manifest entry and as a route. The real Android share sheet is not verified.

**Not logged.** No route writes a URL to a log line, an error page or a header. A test captures console output and the responses of the failure cases.

**Pitch page.** Left as it is. The link guard is not in a pitch scene: the scenes are pinned by the 2:50 cap and the 8 request budget, and a scene would need new pitch layout checks, which is not cheap.

## Spot the scam practice (Requirement 30)

`src/server/practice.ts` builds the pool from `SIM_SCENARIOS` and a few new items. Each item has `label: 'real' | 'scam'`: for scenarios this is a `label` field on the scenario (added in this change and tested for every scenario), and for emails it is the eval label of the email in `evals/email`. Nothing is a hard coded verdict. `GET /api/practice/items` runs the real engine on every item (`runSimCall`, `reviewText`, `reviewEmail`) and returns the item, the plain verdict, the red flags in plain words and an `engineMissed` flag, and stores nothing. The engine "flags" an item when the call risk is high, the call was blocked or the live guard or family phrase warned, or when the text or email has a red flag. A test fails when `(label === 'scam') !== flagged` and the item has no `missNote`; an item with the note shows "The ghost missed this one too". The client picks 8 (balanced real and scam when the pool allows), asks "Real" or "Scam", then shows the result, one sentence of advice by kind and label, and finally "You spotted N of 8". No timers, no sound, no storage. The page reuses `call.css`.

## Check an email (Requirement 31)

`src/engine/email.ts` (pure): `reviewEmail({from, subject, body, headers})` parses the sender line (`Name <address>` or a bare address), reads `From:` and `Reply-To:` out of pasted headers only, runs `reviewText` on the subject and body, and adds email flags: `display-brand` (the display name holds a brand from DEFAULT_BRANDS and the address domain is not one of that brand's), `reply-to` (only with headers), `verify-account` is already `credentials` in `reviewText`, `gift-wire` (gift card or wire ask, from the existing pressure categories) and `attachment` (an attachment word such as `invoice.zip` or an html attachment). It returns the `SmsReview` shape plus the sender facts. Engine decisions for calls and texts are untouched. `POST /api/owner/email/review` (owner key; demo sandbox the same) returns the review and the guarded links. The result is drawn with the call screen text view in an "An email arrived" form with "Delete it" (advice only) and "It is fine". `evals/email/*.json` hold 12 or more real and 12 or more scam emails; `evals/run.ts` reports the numbers and `evals/results.ts` stores them in a new `email` block, so the existing blocks do not move. Forwarding to a real inbox is future work.

## Monthly family report (Requirement 32)

`src/owner/month-report.ts` (pure): `buildMonthReport(state, now)` counts, for the last 30 days, calls answered (stored calls), scams stopped (calls whose recorded decision was block, or whose recorded risk was high and that did not connect), warnings during calls (guard hits), links checked and approved (from `linkChecks` and `approvedSites`) and the top three red flags (texts, link checks and guard categories, counted by kind). Each line is a template over counted numbers; a zero says "none this month". The owner page shows it as a tab with a print stylesheet; the demo desk shows it from the seeded data (labeled simulated).

## Who they say they are (Requirement 33)

`src/owner/claims.ts` (pure): `claimOf(call)` returns Family, Bank, Delivery, Government or Unknown using only words the engine already detects: the valid access code, the pressure categories ("government threat", "bank threat"), the brand names in `DEFAULT_BRANDS` and the kin words of the secrecy phrase. It is a label for the log; it feeds no decision. `LogEntry` gets `claim` and `warning` (an unanswered guard warning). The log shows plain filter buttons with counts; a decided call with an unanswered warning is always shown.

## Live guard: honest money talk (Requirement 34)

**Why.** On the first guard eval (evals/DECISIONS.md, 2026-12-01) 3 of 10 honest money-talk scripts were still warned. Each one fires one screening pattern in `PRESSURE_PATTERNS` that is a mention in honest talk and an ask in a scam: "balance due" (payment demand), "verification code" (one-time code), "taxes owed" (government threat).

**Change (guard only).** `src/engine/guard.ts` stops using every screening pattern as it is. For three categories it splits the pattern into an ask and a mention:
- payment demand: always warns on `pay now`, `pay up`, `send money`. `payment`, `you owe`, `balance due`, `past due`, `make a payment`, `pay today` are mentions.
- government threat: always warns on arrest, deport, warrant, jail, lawsuit, "you will be arrested or sued". `IRS`, treasury, Social Security Administration, `taxes owed`, `owe tax` are mentions.
- one-time code: always warns on an ask verb aimed at the caller (read, tell, give, say, repeat, share, provide, followed within the sentence by code or OTP), when the verb is not negated ("do not share the code") and not an offer ("give you"). A bare "verification code", "one-time code", "OTP" or "code sent to your phone" is a mention. "Confirm the code" is a mention too: it is the delivery driver's honest wording, and the cost is stated in DECISIONS.
A mention warns only when the same utterance also has secrecy or urgency wording (`hasSecrecyOrUrgency`, exported from `pressure.ts` over the same regexes Requirement 24 uses). Gift cards, wire, crypto, bank threat and the secrecy-plus-money rule are unchanged. One guard-only rule is added: "stay on the line" with a trip to a store, bank, ATM or pharmacy (either order), category `stay on the line`, with a plain reason in `GUARD_WHY`. It did not warn before; the owner listed it as a must-warn.

`screening` (`detectPressure`) is untouched, so no screening decision moves. The guard finding set becomes a subset of screening's, plus the one new rule. `INFORMATIONAL` is not changed.

**Eval.** `evals/guard-holdout/{real,scam}.json` written and hashed BEFORE the change and not run until it is done. `evaluateGuardHoldout` in `evals/run.ts` and a `guardHoldout` block in `evals/results.json` (new block, existing blocks unchanged). `tests/eval/eval-guard-holdout.test.ts` pins ids, kinds and the SHA-256 of each file.

## Link guard follow-ups (Requirement 29.16 to 29.19)

- Token: `signLinkToken(url, exp, secret, auto, record = false)` adds `r` (0 or 1) to the signed payload. `verifyLinkToken` returns `record`; a payload with no `r` verifies with `record: false`. `guardedLinksIn` (links Ghost Operator shows) signs with `record = true`; the share route signs with `record = false`.
- Route: `LinkRouteOptions.ownerKey`. `/api/link/check` calls `recordLinkCheck` only when `v.record` or the `x-owner-key` header matches. The JSON answer is the same either way.
- Registrable domain: `TWO_PART_SUFFIXES` in `src/engine/sms-flags.ts` grows to a fixed list of about 40 common endings. `isPublicEnding(domain)` is exported. `assessLink` sets `canApprove = false` with a plain reason when the registrable domain is a public ending; `approveSite` refuses it again; `isApproved` ignores a stored entry that is a public ending.

## Threat-model changes to hand to Claude Code
New routes: `/voice/guard-transcript` (Twilio signed), `/api/owner/guard/respond`, `/api/review/guard`, `/api/owner/trusted*`, `/trusted/confirm`, `/trusted/stop`, `/api/demo/owner/trusted*`. New data: guard transcript lines in the call record, trusted contact email. New outbound: Twilio real-time transcription (off by default), email to a third party after confirmation. New secret use: the link HMAC secret signs trusted tokens.
GuardMail features (Requirements 29 to 33): new public routes `GET /check.html` (token gate: bad token is a plain 400 page, an approved site with an auto token is a 303 whose `Location` is the verified address), `GET /api/link/check` (JSON, writes a link check record of domain, verdict and kinds, never the address), `GET /share` (Web Share Target, public, mints a token with `a = 0` that never skips the page), `GET /api/practice/items` (public, read only, no storage). New owner routes behind the owner key and the dashboard limiter: `/api/owner/link/approve`, `/api/owner/link/remove`, `/api/owner/link/guard`, `/api/owner/email/review`; the same four exist on `/api/demo/owner/...` in the sandbox. New data in the owner file: `approvedSites` and `linkChecks`. New secret use: the link token HMAC reuses `OWNER_LINK_SECRET` with its own domain tag `ghost-link.v1.`; demo and simulator tokens use a separate per process secret. Threats to review: open redirect through the 303 (only a verified token, `a = 1`, an approvable and approved domain, and a `new URL` normalized `Location`), approving a lookalike by a crafted request (`approveSite` re-checks `canApprove` on the server), a shared hosting suffix approved by mistake (small deny list, not the full public suffix list), the share route as a token oracle (rate limited, `a = 0`), SSRF (none: no server side request, DNS lookup or shortener expansion is made for a link), a URL in a log or error page (none by test), the demo session id in the `demo=` query parameter of a check page address (sandbox only, `Referrer-Policy: no-referrer`), the public check route writing to the real store (deduplicated once a minute per domain and verdict, capped at 500, rate limited), `new URL` and `domainToUnicode` on hostile input (string work only, URL capped at 2000 characters), the pasted email route (text only, 5000 character cap, nothing stored). The simulator text result now carries guarded links, and the call screen text view can show a guarded link anchor (a same origin path), so the old rule "no anchor on the text screen" is now "no anchor to a raw address".

Family phrase (Requirement 27): new routes /api/owner/family-phrase and /api/owner/family-phrase/remove (owner key, dashboard limiter, 16 KB cap, also in the demo desk sandbox). New data: a scrypt hash, salt, question and failure times in the owner file. New secret handling: the answer is a low-entropy secret held only as a salted slow hash, shown once in the response that sets it, never logged. New attack surface: guessing the answer (2 tries per call, 5 failed tries per code per day, then voicemail) and locking out family by burning the 5 tries (accepted, the owner is told and can revoke the code). Pitch page: no new route; the scene 9 table gets a focusable wrapper.

Live guard narrowing and link follow-ups (Requirements 34 and 29.16 to 29.19, 2026-12-02), for Claude Code to put in docs/THREAT-MODEL.md (not edited by Kiro):
- Row "Repudiation: Live guard warns a real caller": the gap text "3 of 10 honest money-talk test scripts are still warned" is out of date. Now 0 of 10 on the old set, 0 of 13 on the frozen holdout (evals/guard-holdout), 0 of 53 replayed real calls. New residual gap, the other side of the same trade: a bare "confirm the verification code" or a past due bill with no secrecy or urgency word is no longer warned, so the guard misses some real scams (3 of 13 on the holdout, one of them for a per-utterance reason). The guard still only warns and cannot end or block a call.
- Row "Tampering: Strangers fill the owner's monthly link report": the gap "Anyone can mint a share token and add link check records to the owner's report; not fixed yet" is fixed. `/api/link/check` now writes a record only when the request carries the owner key or the signed token has `r = 1` (links Ghost Operator itself showed or sent). `/share` tokens carry `r = 0` and `a = 0`. Residual: a token with `r = 1` is valid for 7 days and anyone who is shown one (for example a text screenshot of a guarded link) can load it, so a holder can still add records for a link Ghost Operator showed, deduplicated once a minute per site and capped at 500. A token made before this change has no `r` and does not record.
- Row "Spoofing: A lookalike site gets approved by a slip": add the whole-ending case. `registrableDomain` read shop.example.co.za as co.za, so one approval covered every .co.za site. Fixed with a longer fixed list of two-part endings, `isPublicEnding`, a second refusal in `approveSite` and `assessLink`, and `isApproved` ignoring a stored ending. Residual: the list is about 50 endings, not the public suffix list, so a rare ending that is not on it still reads as its last two labels. Shared hosting domains remain a separate small deny list.
- New data and routes: none. The signed link token payload gains a field `r` (0 or 1); the HMAC and the domain tag are unchanged.

## Access codes, one-time codes and the caller summary (Requirement 35)

**Findings from reading the code (2026-12-02).**
- Per-number wrong-code state (`numberStates` in `src/telephony/flow.ts`) is an in-memory `Map`. It does NOT survive a restart. Only the text path saves its per-number state (`textState.codeAttempts` in the owner file). The new global state is saved in the owner file; the per-number call state is left as it is and listed as not done.
- Evaluated guesses per number per day today: 3 on the first wrong-code call, 3 on the second, and 1 on the third (the third call's first wrong entry sets the 24 hour lock), so 7, not 9. 10,000 four digit codes need about 1,430 numbers.
- Texts to the screening number also take a code (`src/owner/texts.ts`), so the global limit must cover them too.
- Steering lines read for alerts: `tech.md` "Owner alerts go by web push or email, never SMS." Nothing in `.kiro/steering` says what a push or an email body may carry. The repo's own rule is in `src/owner/alerts.ts` ("Push shows on a lock screen, so it never uses them") and the README ("The push message never carries a number or words; the email carries the caller number, the recommendation and the signed link, and never an access code"). I keep both. The steering does not allow summary details in email, so the new summary is NOT added to the email. C4 (SMS) is an explicit owner request that conflicts with the `tech.md` line above; it is built off by default and `tech.md` is left for the owner to change.

**Pure engine, `src/engine/code-guard.ts`.** Constants `GLOBAL_WRONG_CODE_LIMIT = 10`, `GLOBAL_WRONG_CODE_WINDOW_MS`, `GLOBAL_CODE_PAUSE_MS`. State `CodeGuardState { wrongTimes: number[]; pausedUntil?: number }`. `codeEntryPaused(state, now)`. `recordWrongEntry(state, now)` returns the next state and `justTripped` (true only on the entry that starts a pause; a paused state returns unchanged). Tripping clears `wrongTimes` so the pause ends with an empty window.

**Where it runs.** `OwnerState.codeGuard?: CodeGuardState` (saved by the JSON store, so it survives a restart). In `flow.ts` `code()`: if input looks like a code and the guard is paused, no check is made; the call goes to the screening interview with no lead line (a spoken name still becomes the first answer, a spoken code never does) and the session records `codeResult = 'paused'`. Otherwise `checkCode` runs as before; an evaluated wrong entry (the call state's wrong count went up) is recorded globally; the entry that trips the limit sends one alert through the existing alerter (`buildCodesPausedAlert`, kind `codes`, link to `/owner.html`, no number, name or code). `texts.ts` does the same for a code in a text.

**Code length.** `CodeRecord` gains `length?`, `oneTime?`, `temporary?`, `usedAt?`. The desk note shows while a live non-temporary code has `length !== 6` (old records have none). `addAccessCode(..., format)` takes `'legacy'` (default, 4 to 12 letters or digits, used by fixtures and the demo seed) or `'new'` (exactly 6 digits); the owner API passes `'new'`. The gather keeps `finishOnKey="#"`, `timeout=6`, no `numDigits`.

**One-time codes.** `makeOneTimeCode` in `src/owner/lists.ts` uses `node:crypto` `randomInt`, retries on a clash with a live code, and returns the new state, the public record and the value once. Route `POST /api/owner/codes/temporary` (owner key, same limiter and 16 KB cap as the other dashboard routes). `isCodeUsable` returns false for a code with `oneTime` and `usedAt`, so a second use falls into the wrong-code path and counts. The flow marks it spent in `validCode` (synchronously, before any await, so two calls cannot both use it); a text marks it spent too. A spent code stays spent if the call later fails (accepted, the owner makes another). `publicCode` adds `temporary`, `oneTime`, `used` and status `used`, never a hash or value. `OwnerDeps.ghostNumber` fills the share line.

**Caller summary, `src/owner/caller-summary.ts` (pure).** `buildCallerSummary(call)` returns `{ heading, rows[], lines[] }` from the call record. `CallInfo` gains `fromCity?`, `fromState?`, `codeResult?`, `saidName?`; `parseInbound` reads `FromCity` and `FromState` (cleaned, 60 characters); `FromZip` is not kept, because the summary does not need it. A spoken access code is removed from `saidName`. `ReviewCard.callerSummary` is rendered first in `renderReviewCard`. No change to `alerts.ts` push or email text.

**Owner text, `src/owner/owner-sms.ts`.** `ownerSmsConfigFromEnv`, `decideOwnerSms` (pure), `dispatchOwnerSms`. The recipient is always `OWNER_PHONE_NUMBER`; the sender must differ from the voice, screening and owner numbers; the day and per-call counts live in `OwnerState.ownerSms`. The body is built from the summary plus one guarded link (`guardedLinksIn`). No real sender exists in the repo, as for text replies.

**Tests (all written first, seen failing).** `tests/engine/code-guard.test.ts` (including a fast-check property that evaluated guesses in any 24 hours never exceed 240 and a pause never ends early), `tests/telephony/code-global-limit.test.ts` (signed webhook harness: 10 numbers trip the pause, a correct code during the pause is still screened, the pause ends, restart through a file store, one alert, per-call and per-number unchanged, 4 and 6 digit codes, gather has no `numDigits`), `tests/owner/one-time-code.test.ts`, `tests/server/one-time-code-route.test.ts`, `tests/owner/caller-summary.test.ts`, `tests/owner/owner-sms.test.ts`.

**Threat-model changes for Claude Code** are listed at the end of this file under "Access codes, one-time codes, caller summary (2026-12-02)".

Access codes, one-time codes, caller summary (Requirement 35, 2026-12-02), for Claude Code to put in docs/THREAT-MODEL.md (not edited by Kiro):
- New route: `POST /api/owner/codes/temporary` (owner key, dashboard limiter, 16 KB cap; also `/api/demo/owner/codes/temporary` in the demo sandbox, memory only). New alert kind `codes` (push and email, no number, name or code in it). New outbound, off by default: an owner text from `OWNER_SMS_FROM` (needs `OWNER_SMS_ALERTS=true`, `SMS_CARRIER_VERIFICATION=approved` and a sender; none is built in). New env names: `OWNER_SMS_ALERTS`, `OWNER_SMS_FROM`.
- New data in the owner file: `codeGuard` (wrong entry times and `pausedUntil`), `ownerSms` (day, count, call ids), on a code `length`, `temporary`, `oneTime`, `usedAt`, on a call `fromCity`, `fromState`, `codeResult`, `saidName`. `FromZip` is received and dropped.
- Row "Elevation of privilege: Guessing an access code": before, each number got 7 checked guesses a day and nothing limited many numbers (about 1,430 numbers cover 10,000 four digit codes). Now 10 wrong entries across all callers in a rolling hour pause code entry for 1 hour, so at most 240 checked guesses in 24 hours however many numbers the bot has (measured). Against one 6 digit code that is 0.024 percent a day (about 11 years to expect a hit); against an old 4 digit code 2.4 percent a day (about 42 days). With N live codes the odds are N times larger. Residual: owners with an old 4 digit code stay weak until they change it; the desk says so.
- New row "Denial of service: A bot trips the pause to turn off the fast lane": 10 wrong entries an hour keep code entry paused for good. Effect: code holders are screened like anyone else (voicemail or connect after review), never blocked; the owner is alerted once for each pause. Accepted trade: guessing is capped, the fast lane is not guaranteed while under attack. One-time codes are paused too.
- Row "Information disclosure: Access code leaks into logs or texts": add that a one-time code value exists in one place, the response to the request that makes it (and the owner's clipboard and whatever channel they use to send it); it is not stored, not returned again, not logged (tested), and a caller who says it in a spoken sentence has it removed from `saidName`. While paused, anything typed or said at the code prompt is dropped, not kept as a name.
- New row "Repudiation: One-time code reused": spent in the same synchronous step that accepts it (two calls at once cannot both use it, tested); a second use is a wrong entry and counts. Gap: a code spent by a call that then fails is not given back; no audit log of who made which code.
- Gap, existing and unchanged: the per-number wrong-code state for calls (`numberStates` in `src/telephony/flow.ts`) is held in memory, so a restart resets it. The global pause is saved in the owner file and survives a restart. Texts keep their per-number state in the owner file.
- New row "Spoofing: Twilio city and state read as a location": `FromCity` and `FromState` are what the carrier database holds for the number and can be wrong or spoofed; the card says "City and state Twilio reports for this number" and never "calling from".
- New row "Information disclosure: Owner text alert": a text travels through the carrier in plain text and carries the number, city and state, caller ID line, verdict and code result (never the code value or the caller's words), plus one guarded link to the owner page. Off by default; it is the one exception to the tech steering rule "Owner alerts go by web push or email, never SMS". At most 1 text a call and 30 a day. Only the sender and number checks in code stop the text from going out from a number used for calls: `OWNER_SMS_FROM` is compared with `GHOST_OPERATOR_NUMBER` and `OWNER_PHONE_NUMBER` only, so the owner must not point it at any other number they use.


## Three chances, longer pauses and the caller text check (Requirement 36)

**Findings (2026-12-02).** `numberStates` in `flow.ts` is an in-memory `Map` keyed by number, and `NumberAttemptState.wrongCallTimestamps` counts calls with a wrong entry (first wrong of a call), so one number got 3 + 3 + 1 = 7 guesses. The texts path saves the same shape in `textState.codeAttempts`.

**D1, `src/engine/codes.ts`.** `NumberAttemptState` becomes `{ wrongTimes: number[]; lockedUntil?: number }`. Every checked wrong entry adds its time. `checkCode` prunes times older than 24 hours, returns `number_locked` (without checking the value) while `lockedUntil` is in the future or 3 recent wrong times exist, and sets `lockedUntil = now + 24h` on the third wrong entry. An older saved state with `wrongCallTimestamps` is read as empty (the old field only counted calls, so it cannot be converted). The call limit (3 on one call) is unchanged. `OwnerState.codeNumbers?: Record<number, NumberAttemptState>` is saved through the owner store after each checked entry, pruned of entries with no recent wrong time and no live lock, and capped at 5000 numbers. `flow.ts` reads and writes it instead of the Map.

**D2, `src/engine/code-guard.ts`.** `GLOBAL_CODE_PAUSE_STEPS_MS = [1h, 4h, 24h]`, `GLOBAL_CODE_PAUSE_RESET_MS = 7 days`. State gains `strikes` and `lastTripAt`. On a trip: if `lastTripAt` is 7 days or more ago, `strikes` restarts at 0; `strikes += 1`; the pause is `STEPS[min(strikes, 3) - 1]`. `recordWrongEntry` returns `pauseMs` with `justTripped`. `GLOBAL_CODE_PAUSE_MS` stays as the first step. `buildCodesPausedAlert` takes `pauseMs` and says "for 1 hour", "for 4 hours" or "for 24 hours".

**Worst case a bot with unlimited numbers.** Before: 240 checked guesses a day (10 an hour). After: the first day allows 30 (10 at hour 0, 10 at hour 1 after a 1 hour pause, 10 at hour 5 after a 4 hour pause), then the 24 hour pause holds: 10 guesses every 24 hours from then on (the test measures 7 days). Against one 6 digit code that is about 0.001 percent a day; against an old 4 digit code 0.1 percent a day at steady state, 0.3 percent on day one. Per number: 3 a day, down from 7.

**D3, `src/owner/caller-text-check.ts`.** `callerTextConfigFromEnv(env)` (`CALLER_TEXT_CHECK`, `CALLER_TEXT_FROM`, `SMS_CARRIER_VERIFICATION`, `GHOST_OPERATOR_NUMBER`, `OWNER_PHONE_NUMBER`, `SCREENING_NUMBER`), `decideCallerText` (pure: reasons `disabled`, `no_sender_number`, `not_approved`, `bad_sender`, `sender_shared`, `no_sender`, `call_limit`, `number_limit`, `owner_limit`), `makeTextCode` (random 6 digits from `randomInt`, salted hash record with a 10 minute expiry, value returned once), `markRegistered`. The body is fixed text plus the code, no link. State in the owner file: `OwnerState.callerCheck?: { day, ownerCount, perNumber, registered[] }`. The pending code record (hash, salt, expiry) lives in the call session only, in memory, for the one call.

Flow: in `code()`, where a spoken name with no code goes to the interview, a new phase `textcode` is entered when the check is possible and not yet tried on this call. The caller hears "I have sent a text with a 6 digit code to the phone number you are using for this call. Please type it now, then press pound. Or press pound to skip." A route `textcode` takes the digits and calls `checkCode` with the pending record as the only code, so wrong entries, the 3 per call limit, the 3 per number limit and the cross-number pause all apply the same way. Right: the number is marked registered and the interview goes on with the name the caller said. Wrong, silent or skipped: the interview goes on with no extra words about codes. A locked number or a paused guard never gets a text. A caller who already has a confirmed number is not texted again. Call records get `telephony.numberConfirmed`; the summary row `confirmed` reads "Number confirmed by text". `getSettings` gains `confirmedRingThrough` (default false); in `incoming()` a confirmed number with that setting on, caller ID not failed and no block list match is connected as a rules decision. No sender is built; `server/index.ts` passes only the config.

**Tests (written first, seen failing).** `tests/engine/codes.test.ts` and `code-guard.test.ts` (new per number rule, steps, reset, worst case), `tests/telephony/code-per-number.test.ts` (2 + 1 locks, lock survives restart, correct on try 1 and 2), `tests/telephony/code-pause-steps.test.ts` (each step, reset, one alert saying how long), `tests/owner/caller-text-check.test.ts` and `tests/telephony/caller-text-check.test.ts` (each missing setting sends nothing, wrong text code counts, value never stored or logged, 10 minute expiry, limits, no link, confirmed shown, ring through setting).

**Threat model notes for Claude Code** are at the end of this file under "Part D threat notes (2026-12-02)".


Part D threat notes (Requirement 36, 2026-12-02), for Claude Code to put in docs/THREAT-MODEL.md (not edited by Kiro):
- Row "Elevation of privilege: Guessing an access code", changed numbers. One number: 3 checked guesses a day (was 7). A bot with unlimited numbers: the cross-number pause is now 1 hour, 4 hours, 24 hours, then 24 hours, and resets after 7 quiet days, so the first 24 hours allow 30 checked guesses and each later day 10 (measured in `tests/telephony/code-per-number.test.ts` and `tests/engine/code-number-limit.test.ts`; before: 240 a day). Against one 6 digit code that is about 0.003 percent on day one and 0.001 percent a day after; against an old 4 digit code 0.3 percent on day one and 0.1 percent a day after (about 3 years to expect a hit). With N live codes the odds are N times larger. Residual: the trade is a longer fast-lane outage under attack (up to 24 hours at a time, one alert each).
- Row "Denial of service: A bot trips the pause to turn off the fast lane": the pause is now up to 24 hours, not 1. Code holders are still screened like anyone else; the owner is alerted once for each pause, saying how long. A real person who is locked out by 3 wrong tries (a number locked 24 hours) is screened normally, never told.
- Row "Spoofing: Locking out a real caller by wrong tries from a spoofed number": a bot can spoof a family member's number and burn its 3 tries, which locks that number out of the fast lane for 24 hours (the call is still screened). New, accepted; allow-listed numbers are not affected (the allow list is checked before any code).
- Previously listed gap, now closed: the per-number state for calls is saved in the owner file (`codeNumbers`: number, wrong times, lock time; no code value), so a restart no longer resets it. Calls and texts keep separate per-number counts (texts use `textState.codeAttempts`). Old saved text state with the field `wrongCallTimestamps` is read as empty. `codeNumbers` is capped at 5000 numbers and pruned of entries with no recent wrong time and no live lock.
- New outbound, off by default: a text to the number a call came from, from `CALLER_TEXT_FROM`, only when `CALLER_TEXT_CHECK=true`, `SMS_CARRIER_VERIFICATION=approved`, the sender number is not the Ghost Operator, owner or owner-alert number, and a sender exists (none is built in). New env names: `CALLER_TEXT_CHECK`, `CALLER_TEXT_FROM`. New route: `/voice/textcode` (Twilio signed, same as the other voice routes). New data in the owner file: `callerCheck` (day, owner count, per number counts, `registered` numbers with a time), `settings.confirmedRingThrough`, `telephony.numberConfirmed` on a call. A second exception to the tech steering line "Owner alerts go by web push or email, never SMS" does not arise (this text goes to a caller, not the owner), but it is a new outbound SMS use that `tech.md` does not list; the owner must approve it before it is turned on.
- New row "Spoofing: Caller text check": a text proves the caller can read texts sent to that number now. It does not prove who they are. A spoofed caller cannot receive the text, so it fails; but a SIM swapper or a person with the real phone passes. Passing never skips screening on its own.
- New row "Elevation of privilege: Confirmed number rings through": with `confirmedRingThrough` on, a later call from a confirmed number rings through with no questions. A call whose caller ID failed verification is still screened, and the block list still blocks. Residual: most forwarded calls carry no STIR/SHAKEN rating, so a spoofer who sends the confirmed number as caller ID passes as that number. Off by default; the settings text must say so.
- New row "Denial of service / cost: Text pumping": a bot makes many calls from many numbers and says a name, so the system texts each of them. Limits: 1 per call, 3 per number a day, 50 a day for the owner, none while the pause is on or the number is locked, and calls are limited to 10 an hour per number. Residual: 50 texts a day can still be spent by a bot (cost, and the owner's sender looks like spam). Texting a spoofed number sends a text to a stranger; the text says to ignore it, carries no link and no name.
- New row "Information disclosure: Text code": the 6 digit value exists in the text, in memory for the length of the sending function, and nowhere else. The call session keeps only a salted hash and the expiry (10 minutes). The value is not in the owner file, TwiML, transcript or logs (tested). A caller who says the digits aloud instead of typing them is not read (the prompt only takes keypad digits).


## Two owner desk views (Requirement 37)

**Findings (2026-12-02).** `src/web/owner/dashboard.ts` draws one tab bar of 11 buttons and one body. `const TABS` there is read by `scripts/pitch-facts-logic.mjs` for the pitch page, so the tab list stays in that file with one `label:` for each tab. Settings today: only `liveGuard` (`src/owner/settings.ts`), set through `/api/owner/settings`. Counts exist only as the monthly report (30 days) and the decision log. Wrong code entries and pauses are not stored (the guard state is cleared when a pause starts). No owner name is sent to the page (OWNER_NAME is read by the server only). axe-core is not a dependency of this repository; the e2e checks here test the same rules by hand (headings, labels, scroll, focus, contrast, target size), and axe was run once from outside the repository (see the KIRO log).

**Settings, `src/owner/settings.ts`.** `OwnerSettings` gains booleans `codesOn`, `familyPhraseOn`, `linkAutoOpen`, `pushAlerts`, `emailAlerts`, `ownerSmsAlerts`, `callerTextCheck` (all default `true`, so nothing changes for an owner who never opens them; the two text switches still need their environment settings), `confirmedRingThrough` (default `false`, from Requirement 36) and `deskView` (`'simple' | 'full'`, default `'simple'`). `applySetting(state, key, value)` accepts only these keys with a value of the right type. `/api/owner/settings` takes exactly one key and value and answers with the full dashboard view. The same route works in the demo sandbox.

**What each switch does.** `codesOn` false: `flow.ts` `code()` and `texts.ts` skip every code check and count (an input is treated as no code), the prompt asks for a name only, and an allow listed number still connects. `familyPhraseOn` false: `validCode` does not ask the family question (the saved phrase stays). `linkAutoOpen` false: `link-routes.ts` sends an approved site to the check page like any other. `pushAlerts` and `emailAlerts`: `src/server/index.ts` wraps each provider so `send` throws while its switch is off, and the alerter falls through as it already does. `ownerSmsAlerts` and `callerTextCheck`: checked next to the environment settings in the owner text hook and `offerTextCheck`. Availability of the two text switches and of push and email comes from the server (`OwnerDeps.alertChannels`, the two text configs), never from the browser.

**Counting, `src/owner/desk-stats.ts` (pure, bundle safe).** `buildDesk(state, now, tzOffsetMinutes, channels)` returns for each period (`today`, `d7`, `d30`) the eight tiles, a per day chart (outcome per call: rang through, voicemail, blocked, other), and the city and state counts, plus the protection level and the simple status line. Day boundaries use the owner's offset (`x-tz-offset` header, minutes east of UTC, clamped to plus or minus 14 hours, default 0). The scam definition is `isScamStopped` exported from `month-report.ts`, so the 30 day tiles and the monthly report cannot differ (tested). `OwnerState.codeEvents` (`wrong: number[]`, `pauses: {at, pauseMs}[]`, each capped, 90 days kept) is written where a wrong entry or a pause start is recorded (`flow.ts` and `texts.ts`, through one pure helper). The protection letter counts six checks of settings and codes: A is 6, B 5, C 4, D 3, E 2, F 0 or 1. The link guard check is true while auto-open is off (every link goes to the check page), which is stricter than the plain "guard is on".

**Dashboard view.** `dashboardView` adds `desk`, `settingsPanel` (each switch with `on`, `available` and a reason), `linksReviewed` (domain, verdict, approved, time; newest 20), `ownerName` (OWNER_NAME) and `settings.deskView`. The demo seed gets city and state on its calls and a few code events, marked demo data.

**Pages.** `src/web/owner/dashboard.ts` keeps the data, the tabs and every existing wire up. A new `view` value chooses the frame: `render-simple.ts` (greeting, status, six tiles, bottom bar, text size, feature pages in a light frame with a Back to home button) or `render-full.ts` (left menu or top menu, Overview, period tabs, tiles, protection card, chart, where from, panels). `render-switches.ts` draws the Settings switches at the top of the existing Safety settings tab. `src/web/shared/icons.ts` holds the inline SVG icons. `src/web/owner/desk.css` holds both themes: `.desk-simple` is light with 20 px text; `.desk-full` reuses the switchboard colors. `view-pref.ts` reads and writes `localStorage` (`ghost-desk-view`, `ghost-desk-size`, `ghost-desk-tab`), and falls back to memory when storage is blocked. The simple tiles open the existing tab bodies (log, lists plus codes, one-time code, links plus email, trusted contact), so the existing feature code and element ids are reused.

**Tests (written first, seen failing).** `tests/owner/desk-stats.test.ts` (counts per period, empty states, status lines, protection letter and that call counts never change it, scam count equals the monthly report), `tests/owner/settings-switches.test.ts` and `tests/telephony/codes-off.test.ts` (codes ignored while off, in calls and texts), `tests/server/settings-route.test.ts` (each switch saves, bad key and bad type refused, owner key required, demo sandbox), `tests/server/alert-switches.test.ts`, `tests/web/desk-render.test.ts` (both views read the same dashboard data and show the same numbers; no em dash, never "calling from"; switches are labelled checkboxes; the chart has its table), and e2e `e2e/desk-views.spec.ts` at 375 and 1280.

**Threat model changes for Claude Code** are listed at the end of this file under "Part U threat notes (2026-12-02)".


Part U threat notes (Requirement 37, 2026-12-02), for Claude Code to put in docs/THREAT-MODEL.md (not edited by Kiro):
- Changed route: `POST /api/owner/settings` (also `/api/demo/owner/settings` in the sandbox) now takes exactly one key and value from a fixed list: `liveGuard`, `confirmedRingThrough`, `codesOn`, `familyPhraseOn`, `linkAutoOpen`, `pushAlerts`, `emailAlerts`, `ownerSmsAlerts`, `callerTextCheck`, and `deskView` (`simple` or `full`). Unknown keys, two keys, and the wrong type are a 400. Owner key and the dashboard limiter as before. New request header on owner and demo reads and writes: `x-tz-offset` (minutes east of UTC, clamped to plus or minus 840, used only to find the owner's day for the desk numbers).
- New data in the owner file: `settings` (the keys above), `codeEvents` (times of wrong code entries and pauses, 90 days, capped at 2000 and 200; no number, no code), `codeNumbers` and `callerCheck` (from Part D). New in the page's `localStorage` on the device: `ghost-desk-view`, `ghost-desk-size`, `ghost-desk-tab` (a word each, nothing private). New fields in the `/api/owner/state` answer: `desk` (counts and the grade), `settingsPanel`, `allSettings`, `ownerName` (OWNER_NAME, a first name), `linksReviewed` (site name, verdict, approved or not, time; never the address). No new public route, no new outbound call, no new dependency, CSP unchanged (the chart is inline SVG, bars use a numeric inline width).
- New row "Elevation of privilege: Switches turn protection off": anyone with the owner key can already do everything the owner can; the switches add one-tap ways to weaken screening (`codesOn` false makes everyone screened, which is the safe direction for a stranger and the slow direction for family; `linkAutoOpen` true skips the check page for approved sites; `confirmedRingThrough` true rings a confirmed number through, and a faked number can use it when no caller ID rating comes; `pushAlerts` and `emailAlerts` false can leave the owner unaware of a caller on hold, so the 45 second rule decides). Mitigations: each switch is one named setting with a plain line under it, the protection card says which checks are missing, and codes off never connects anyone. Not mitigated: no audit trail of who flipped a switch, and no confirmation step.
- New row "Tampering: Protection grade gives false comfort": the grade counts six settings checks (6 digit codes, family phrase, alerts, link check on every link, allow list, no old short codes), never calls, and the card says it is not a promise that no scam gets through. A high grade does not measure how many scams got through; the desk shows that separately as scams stopped.
- New row "Information disclosure / injection: Twilio city and state, link sites and the owner name are drawn into the page": all go through `escapeHtml`; the city and state are untrusted carrier data and are labelled "City and state Twilio reports for each number", never as a location of a person. Tested: an owner name with a script tag is escaped.
- New row "Denial of service: Desk numbers cost": `/api/owner/state` now counts calls and texts three times (today, 7 days, 30 days). Calls are removed by the retention job and the owner file is capped, so the cost stays small; the limiter is 60 a minute per client. Not measured under a large file.
- Existing row "Elevation of privilege: Guessing an access code" is unchanged by Part U. With `codesOn` false the code prompt is not shown and no code is checked or counted.
- Demo sandbox: the switches and the view work in memory for the visitor, `alertChannels` are shown as available and the ownerName is "Alex (demo)"; nothing is sent. The sandbox seed now has fictional city and state values, two fictional texts, and fictional code events, all in memory.


## Owner desk polish (Requirement 38)

**Findings (2026-12-02).** `render-simple.ts` has six tiles, a "Show the full view" link in every frame, a bottom bar Home, Calls, Codes, Help, and the size control on the home. The demo notice and the "See an incoming call" panel sit in `main.ts` above the dashboard, so they push the simple home down. `render-full.ts` shows UTC times and lists the newest 20 link checks whatever the period, while the Links checked tile counts the owner's day, so the two can disagree. `icons.ts` draws outline icons with no badge.

**Icons, `src/web/shared/icons.ts`.** `badge(name)` returns a rounded square (`span.badge.badge-<name>`) holding a white filled or stroked SVG symbol, `aria-hidden`. Tints are CSS custom properties chosen so white reaches 4.5:1 (blue `#1d4ed8`, teal `#0f766e`, slate `#475569`, gold `#92600a`, green `#15803d`, purple `#6d28d9`, coral `#b4402f`; checked by an e2e contrast test and a unit test on the table). `ghost(size)` returns the mascot SVG (white body, navy and brass headset). Nothing is an image file.

**Simple view.** `SimplePage` becomes `home | calls | family | blocked | otc | check | help | profile`. `simpleTiles` returns seven tiles; Get help carries `wide: true` (grid-column span 2). `renderBlocked(data)` (in `render-simple.ts`) lists `data.block` with Unblock buttons (`data-list="block" data-remove`, the existing route `/api/owner/lists` with `op: remove`) and the calls with action block from `data.log`, deduplicated by number. `renderFamily(data)` has the allow list (add and remove, a hidden `#list-which` of `allow`) and the standing, non one-time codes with Revoke and the create form. `renderProfile(data, opts)` has the name, the size control, the demo buttons (demo only) and "For your family helper", with an inline confirm (`role="alertdialog"` is avoided; it is a labelled group that takes focus) shown only after the first press. The frame no longer has a view link. The status banner (`.banner`) holds the ghost and the status line. `statusLine` stays in `desk-stats.ts`; when there are no codes and no lists the banner adds one plain sentence from `data` ("Add a family number or a code so the ghost knows who to ring through.").

**Full view.** `renderFullFrame(menu, body, simpleControl)` draws a left column with the brand and ghost, the Dashboard nav (still 12 buttons), the family helper note and a "Simple view" button outside the nav. The period switch is at the top right of the content. The tiles get an icon badge and the thin bar for every tile. The activity chart draws one line per outcome with dots (inline SVG, text table kept). The Verdicts ring is an SVG donut with a table. `PeriodView.verdicts` is `{ safe, unsure, scam }`, counted in the same loop as `callsScreened`. `PeriodView.links` lists the link checks in the period (newest 20) and `PeriodView.linksTotal` the count; `tiles.linksChecked === linksTotal`. `DeskView.tzOffsetMinutes` is the clamped offset the server used; `whenLocal(ms, offset)` formats owner time and replaces the UTC formatter on the desk.

**Demo.** `main.ts` draws one `.demo-line` above the dashboard. The incoming call buttons are drawn by `renderIncoming()` inside the Recent calls page, the Profile page and the full view Decision log; `mountIncoming` listens on the host by event delegation, and the phone region `#desk-phone` stays outside the redrawn area.

**Pages.** `src/web/shared/theme.css` holds the light tokens and the badge colors; `index.html`, the simulator, practice, check and call screen pages link it. No behavior change there.

**Compact desk (Requirement 38.12 to 38.20, 2026-12-03).** Findings: at 390 by 844 the simple home put 2 of 7 tiles on the first screen (header card, greeting card, banner, a help line under every tile, and in the real desk four other panels above the desk); the full Overview was 4400 px tall at 1440 wide. Simple home: `renderSimpleHome` draws `.topbar` (small ghost, `h1` Ghost Operator, `h2.hello`), the banner (`.status-big` line, `.status-rest` line, small ghost), and tiles whose face is the badge and the title; the help line stays inside the tile as `span.tile-help` with `aria-hidden` and an id, and the tile has `aria-describedby`, so the name is the title and the description is the help. CSS hides `.tile-help` visually at 600 px and below. `dashboard.ts` adds `is-simple-home` on `#owner-app` only on the simple home; CSS then hides the masthead (the top bar has the `h1`), makes the page a flex column and orders: demo line, caller waiting and review link, the desk, then the other panels. `waiting.ts` sets `data-active` on its panel when it has something to show, so an idle panel takes no space. The demo notice becomes a chip. Full Overview: `renderOverview` has the compact protection card with a "See what to raise" link, the 4 by 2 tiles, chart and Verdicts side by side, then `renderWhere(p, { limit: 3 })` and `renderRecent(data)` (3 rows, one line each) with "See all" links (`data-goto-tab`). New pure renderers: `renderChecklist` (Safety settings, passed to `renderSettings`), `renderLinksReviewed` (Links tab), `renderNotes` and `renderReports` (This month), and the full `renderWhere` (This month). `dashboard.ts` opens a tab through one `openTab` function used by the menu and by `data-goto-tab`.

**Tests (written first, seen failing).** `tests/web/desk-polish.test.ts` (seven tiles in order and each target, no view link on home, bar items, profile confirm text, blocked page lists the block list and Unblock markup, badge contrast table, mascot aria-hidden, verdict counts, no em dash and no "calling from"), `tests/owner/desk-verdicts.test.ts` (verdicts add up to calls screened; tile and panel agree for each period and offset), `tests/server/blocked-unblock.test.ts` (Unblock through the owner key; refused without it), and `e2e/desk-views.spec.ts` rewritten for the new flow with an axe-core run from outside the repository (no new dependency).


## Owner alerts, formatted (Requirement 39)

**Findings (2026-12-03).** `buildEmailText` printed `alert.detail.recommendation` (the engine action and risk) and the long `#review=` link. `Alert.detail` held only a string for the number and one for the recommendation, so there was nothing to say the place, caller ID result or what the caller said. The held, guard and family phrase links were 200 characters. No alert had html.

**Data.** `Alert.detail` is replaced by `Alert.facts` (`AlertFacts`): number, name, city, state, callerId (`passed | failed | not_checked`), ftcCount, reason, accessCode (`given | none`, never a value), risk, tactic. `alertFactsFromCall(call)` in `src/owner/alert-facts.ts` builds it from the stored call record. `Alert` also carries `pauseLength` (codes), `why` and `codeMayHaveLeaked` (phrase). Push `title` and `body` are built from the section 3 table in `alerts.ts`, so the push factory is unchanged.

**Rendering, `src/owner/alert-email.ts` (pure).** `renderAlertEmail(alert, layout)` returns `{ subject, preheader, html, text }`. `layout` is `{ baseUrl, supportEmail?, supportPhone? }`. The same content model (title, tag, rows, advice, button, notes) feeds both parts, so the two stay in the same order. `escapeHtml` runs on every value, and the html has inline styles only in one 600 px table. Colors (all at least 4.5:1, checked by a test that computes the ratio): body text #1f2933 on #ffffff; green tag #14532d on #dcfce7, amber #78350f on #fef3c7, red #7f1d1d on #fee2e2; button #ffffff on #1d4ed8; footer #4b5563 on #f3f4f6. `formatUsNumber` writes (404) 555-0142 for +1 and ten digits, else the number as given. The logo is `<baseUrl>/icons/ghost-mascot-96.png` (the headset ghost, built from the ghost() SVG by `npm run mascot-png`, 96 by 96, transparent) at 48 by 48 with the alt text.

**Short links, `src/owner/short-links.ts`.** `OwnerState.shortLinks` is a list of `{ code, callId, expiresAt }`. `makeShortLink(state, callId, expiresAt, now, random)` drops expired entries, keeps at most 200, and returns the new state and the code (retries on a clash); `random` defaults to `randomInt` over the 55 character alphabet `ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789` (8 characters, about 8.4e13 codes). `resolveShortLink(state, code, now)` gives the call id and expiry or undefined. **Persistence:** the owner file already keeps the calls and the file is read at start, so codes are stored there and survive a restart. If OWNER_LINK_SECRET is unset the secret is random for each start and the signed links die at a restart anyway; the redirect signs a fresh token, so a code still resolves but the page then asks for the owner key as it always did. `src/server/short-link-routes.ts` handles GET /r/<code> before static files: rate limit, resolve, `signReviewToken(callId, secret, now, expiresAt - now)`, 302 to the relative `/owner.html#review=<token>`, or the same 404 page. The flow gets a `ShortLinker` (`shorten(callId, expiresAt) => code`) in its deps; the builders take it as an optional `shortLinks` parameter and fall back to the long link when it is absent.

**Support lines.** `supportFromEnv(env)` reads ALERT_SUPPORT_EMAIL and ALERT_SUPPORT_PHONE with `envValue` and the email factory passes them to `renderAlertEmail`. The mail sender used for the trusted contact is not changed. In the html footer the email is a mailto: link and the phone a tel: link (digits and a leading + in the href); `plainEmail` and `plainPhone` in alert-email.ts accept only a single plain address and a plain phone, and a value that fails leaves its part out. The text part stays plain.

**Owner text.** `buildOwnerSmsBody` becomes the section 4 template with the short link; it is still off and has no sender.

**Simple cards (follow-up 2026-12-04).** The html is a header and five rounded white cards (What happened, What we found, Where the number is listed, What you can do, How to know this is really us) on the #f3f4f6 page; the text part has the same headed sections. The model gained place (city and/or state, from the facts) and checks (the held caller's three check lines). Rows are ordered number, what they said, place, name, caller ID, FTC, access code, screener. The map card is built from place alone: https://www.google.com/maps/search/?api=1&query= plus each of city and state through encodeURIComponent, joined by a comma, then HTML-escaped in the href; the number and name never reach it. There is no map image and no map API key because email clients block scripts and most embeds; a static map image from a keyed service (for example a static maps API) could be added later as an <img> in the same card. The email carries no link that acts: the held caller has one button to the short link, the map link and, for codes paused, the owner desk, because scanners open links on their own. Body text is 18 px or more, card headings 24 px, footer 14 px grey.

**Tests (written first, seen failing).** tests/owner/alert-email.test.ts, short-links.test.ts, alert-copy.test.ts (push lengths, text length), tests/server/short-link-routes.test.ts, alert-support.test.ts, plus the existing alert tests updated from `detail` to `facts`.

## Design: Live call test script (Requirement 40)

`scripts/live-calls.ts` is an operator tool, not part of the server. It imports only pure helpers from `src` (the TwiML escaper, the flow's spoken prompts and the interview slot order, `normalizeNumber`, `estimatePromptSeconds`) so the timing follows the flow. It has four layers, each testable alone.

1. TwiML builder. A call is a list of steps (pause, say, digits). The builder escapes every spoken line with the flow's own `escapeXml`, accepts only `0-9 # * w` in `digits`, and can render a masked view in which code digits show as a placeholder. The masked view is what `--dry-run` and any printed output use.
2. Scripts. Each scenario builds its steps from the flow: the recording notice and the name or code prompt, then for an interview the questions in `SLOT_PRIORITY` order with a gap sized from the question text in `config/questions.json`. Answers are open loop (Twilio cannot read the prompt), so the gaps are generous and the answers are never vague, which would trigger a follow-up question and shift the timing.
3. Observation. The script reads the owner API with the `x-owner-key` header: `GET /api/owner/state` (decision log, waiting list, codes, settings, desk counts) and `GET /api/owner/card?id=` for a call that is still on hold. It finds its own call as the new entry from the From number after a snapshot taken before dialing. It reads the Twilio call resource for status and duration. The server records no alert and no per-number lock in a place the API shows, so those two are reported as not observed.
4. Classifier. A pure function turns the observation into PASS, FAIL or NOT VERIFIED. Anything not seen is NOT VERIFIED.

Temporary codes are made with `POST /api/owner/codes/temporary` (1 hour expiry) and removed with `POST /api/owner/codes/revoke`; there is no delete route, and the revoked record keeps only a name. Cleanup runs in `finally` and on SIGINT. A preflight reads settings and lists first and skips, without calling, any scenario the From number's special handling would change. All printing goes through one redactor that removes the environment secrets, known code values and phone numbers (last 4 kept).

**Tests (written first, seen failing).** tests/scripts/live-calls.test.ts, with a local `fetch` stub that plays Twilio and the owner API.

## Design: Owner text commands (Requirement 41)

Inbound only. Nothing is sent by text. The pieces, from the data outward:

1. `src/owner/command-refs.ts` (pure). `CommandRefRecord { ref, callId, expiresAt }` kept in `OwnerState.commandRefs` (newest 200, expired ones dropped on write). `makeCommandRef` returns the live reference of a call when it has one (so the email, push and text template agree) and otherwise draws 5 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789` with `randomInt`. `resolveCommandRef` upper-cases, removes spaces, checks the shape, then compares with every live record using `timingSafeEqual`, so a wrong guess takes the same path as a near miss. `ShortLinker` gains an optional `reference(callId, expiresAt)`; `createShortLinker` implements it with the same store, so the alert builders get a reference from the same object that makes the short link and the expiry is the link's expiry.
2. `src/owner/text-commands.ts` (pure). `parseCommand(body)` returns `none` (not a command word, nothing happens and nothing is counted), `help`, `invalid` (a command word with a bad shape, counted, does nothing) or a typed command. `applyCommand(state, cmd, now, tools)` returns the new state, a plain `Outcome` (`done` or `nothing` with words) and the effect for the live call (`decide { callId, action }`) or the code email (`code { value, expiresIn, once }`). BLOCK and ALLOW use `addToList`; a waiting caller is decided with `decideCall(..., 'owner', { viaText })`. CONNECT and VOICEMAIL require a call that is waiting (`status on_hold`, no decision). CODE uses `makeOneTimeCode` named "Text code". The call record gets `viaText` on its decision or a `textActions` entry, and `decisionLog` turns either into `byText`. No function here reads a family phrase.
3. `src/owner/command-runner.ts`. The side effects, with injected parts: the store, `now`, the live flow's `onDecision`, an `OwnerMailer` (`send(subject, text)`, built from the existing mail sender and ALERT_EMAIL_TO, off when the Email alerts switch is off), the rate limiter (10 an hour) and a seen set of MessageSids. Order: dedupe, parse, count, resolve, apply, store, act on the live call, then email. For CODE the mail channel is checked before the code is made, and the code is revoked when the send fails. The mail text for CODE is the only place the value goes. The outbound text is `decideCommandReply`, which needs the same four conditions as every reply (SMS_REPLIES_ENABLED, plan, carrier approval, a sender) and a body with no code and no reference; with none of them true it returns not sent.
4. `src/server/sms-route.ts`. After the signature check, a From equal to the normalized OWNER_PHONE_NUMBER goes to the runner and the route answers an empty TwiML document. Any other From takes the existing path unchanged. With no owner number configured the branch never matches.
5. Alerts. `buildAlert` and `buildGuardAlert` ask the linker for a reference and set `Alert.ref` and `Alert.textTo` (the Ghost Operator number). The email model adds the lines "Reference: {REF}" and "Or text BLOCK {REF} to {GHOST NUMBER}" to the notes of the held and guard cards (no new card); push adds "Ref {REF}."; `buildHeldOwnerText` adds the reference and drops the voicemail tail first when it runs past 160 characters. The dashboard's `waiting` list carries `ref` for the owner key only, which the live script reads.
6. Decision log. `RecordedDecision.viaText` and `CallRecord.textActions` are optional, so old files read as before. `LogEntry.byText` is a short phrase (for example "Blocked by text"); the full log and the simple blocked list print it.
7. Help. `src/owner/command-help.ts` holds the plain words once; the simple Get help page prints them under "Text commands".

Security reading. The From of a text can be faked, so it is only a gate to reach the reference check, never proof. What a command needs is a live reference, which is seen only in the alert the owner got and dies in 15 minutes. The reference alphabet is 31 characters over 5 places (about 28 million), the owner is limited to 10 commands an hour counted before the reference is checked, and CODE needs a reference as well, so a faked number with no reference makes nothing. The code value goes to the owner's email only.

**Tests (written first, seen failing).** tests/owner/command-refs.test.ts, tests/owner/text-commands.test.ts (properties: no input without a live reference changes state; a code value is never in a state, log or outcome text; the alphabet has no look-alikes), tests/server/sms-commands.test.ts (route: owner number plus valid reference acts, other number, missing, expired or wrong reference does nothing, rate limit, no sender called, no code in any output), plus alert, email and log tests.

## Design: Signed scenarios in the live call script (Requirement 42)

`scripts/live-calls.ts` gains a second kind of scenario that never places a Twilio call. A `signedPost(path, fields)` helper builds the URL from PUBLIC_BASE_URL, signs it with `computeTwilioSignature` (imported from `src/server`, pure) and posts the form with `x-twilio-signature`. A voice step posts to `/voice/<route>?callId=...`; the signed URL includes the query exactly as the TwiML gave it. Signed callers are `+1NNN55501XX` with a random area code and a random 2 digit tail, picked per run.

- text-scam: one signed text, then `GET /api/owner/state` and look for the stored text by sender. Classifier: stored and suspicious is PASS, stored and not suspicious is FAIL, not stored is FAIL.
- text-command: signed voice steps to a held call (incoming, name, the four answers, callback digits), poll `waiting` for its `ref`, then three signed texts as in 42.3, reading the state between them. The classifier sees four observations (the waiting card and block list before; after the wrong reference; after the other number; after the owner text).
- calls-per-hour: 11 `incoming` posts; the 11th also answers the code prompt with a spoken name so the flow records its voicemail. Classifier looks at the log entry for that number: action voicemail by rules with the flow's "more than 10 times in an hour" note. The 10 earlier calls leave no log entry.
- global-pause: 10 numbers, each `incoming` then a `code` post with a random 6 digit wrong code. Classifier compares the desk's wrong entry count and pause count before and after. The pause length is the flow's step for the number of pauses in the last 7 days (1 hour, 4 hours, 24 hours), printed as expected, not observed. No early end exists in the flow.

`parseArgs` gains `--include-global-pause`; `all` is the eight in order with wrong-codes last, and global-pause is added after them only with the flag. Naming global-pause without the flag is a usage error. The only owner data changed is the 555 number text-command blocks, which the script removes with `POST /api/owner/lists`.

**Tests (written first, seen failing).** tests/scripts/live-calls.test.ts: the signature equals computeTwilioSignature and the server's own check accepts it; the classifiers for each new scenario; argument parsing for the flag; the dry run lists the new scenarios; no secret, code, reference or full number in any printed line.

## Design: Abuse and spend caps (Requirement 43)

**C1. Inventory.** Every place that costs money or sends something, what capped it before, and the gap. "Billed" means billed by the provider; prices are not stated because they were not checked in this session.

| Place | Capped before | Gap |
|---|---|---|
| Twilio inbound call minutes | `minutes` daily cap (60), counted from the time between webhooks and the dial duration; a spent cap sends unknown callers to voicemail | No cap on how many calls arrive, no total length per call, no per-number daily limit; a refused call still costs what Twilio bills for it |
| Twilio speech recognition (every `Gather input="speech"`: code prompt, interview, family question, voice check, decoy) | 6 questions or 90 seconds, one retry after silence, decoy listens 8 seconds a turn and ends after 3 silent turns | Nothing limited how many calls reach a gather |
| Twilio text to speech (`Say`) | Only what the flow says; no separate cap | Same as minutes |
| Twilio hold (Enqueue) | 45 second rule, with a clock check in every hold loop | None beyond the minutes gap |
| Twilio decoy minutes | 10 minute hard stop, the minutes cap, 3 silent turns | 10 minutes is long for a public number: now 3 |
| Twilio recording (decoy by REST, voicemail by Record) | Voicemail 120 seconds; decoy only when code rules start it | Recordings stay on Twilio (the retention job does not delete them); no storage cap |
| Twilio Lookup v2 (line type, caller name) | `lookups` daily cap (200, one for each adapter call), cache 7 days, failures not cached | Lookups started for every call before the code prompt, so a caller with a valid code paid for lookups they did not need |
| Twilio real-time transcription (live guard) | `guardMinutes` daily cap (30), off unless LIVE_GUARD=true and the owner turns it on | None |
| Twilio outbound dial to the owner (Connect, REST) | Rings 20 seconds; one decision for each held call (first wins) | No TimeLimit on the call, so a bridged call had no length limit |
| Twilio inbound texts | Per-IP 120 a minute; at most 3 numbers looked up in a text; lookup cap | Nothing per sender |
| Twilio outbound texts | None are sent: no sender exists in this build | None |
| Resend email: owner alerts (held caller, guard, family phrase, codes paused, trusted sender text) | Per-IP limits do not apply; no cap | Unlimited: a burst of held callers or a code guessing run could send one email each |
| Resend email: trusted contact alerts | 3 an hour, 10 a day (`canAlert`) | None |
| Resend email: text command results | 10 commands an hour; "too many" notice once an hour | None |
| Resend email: trusted contact confirm email | Owner key and 60 a minute on the owner route | Owner-only; not capped further |
| Web push | Up to 10 saved browsers for each alert | No cap on alerts |
| FTC complaints API | Cache 24 hours; shares the lookup cap | None |
| Scam Watch feed | Refetched only when stale | Not under the lookup cap; one URL, not per call |
| Link checks (`/api/link/check`, `/share`, check page) | Pure string work, nothing fetched; per-IP 60 a minute | None |
| Short links (`/r/<code>`) | Per-IP 30 a minute; newest 200 kept | None |
| Judge demo sandbox | 200 sandboxes, lifetime, 60 list entries, 12 codes, 120 requests a minute for each IP; no store, lookups, Twilio client or key | None |
| Simulator and practice routes | Per-IP 30 a minute; no outside calls | None |
| Scam Exchange | Per-IP 120 reads and 60 writes a minute; a daily signal limit for each install | None |
| `/health`, built pages and files, setup wizard route, 404 | None | Unlimited requests; Render bandwidth |
| Render (free plan) | Free instance, no disk | Plan limits are set by Render, not by this app |

**C2. The new caps.** Pure parts first, then the wiring.

1. `src/server/meter.ts` (pure): `createMeter({ limit, windowMs, maxKeys })` returns a counter with `take(key, now)`, `would(key, now)`, `used(key, now)`, `peak(now)`, `refused(now)`, `limit` and `resetsAt(now)`. Windows are aligned to the clock (the hour, the UTC day), so a counter can be shown as "used of limit, resets at". A meter with the same `take` shape also works as a `RateLimiter`.
2. `src/server/abuse-limits.ts` (pure): `AbuseLimits`, `DEFAULT_ABUSE_LIMITS` and `abuseLimitsFromEnv(env)` (a whole number from 1 to 100000, else the default; for the two lengths, 30 to 3600), and `createSafetyMeters(limits)` that builds the line, number, alert, text and public meters. `safetyView(meters, caps, limits, now)` returns the plain rows the desk shows.
3. Line and number caps (`src/telephony/flow.ts`): after the block and allow list checks and before lookups start, `incoming` checks the number's day meter, then the line's hour and day meters (one take on each only when both fit). A call past any of them gets the busy line: `Gather input="dtmf"` wrapping the one `Say`, then `Hangup`, and the session is marked busy. In `code`, a busy session accepts only keypad digits: a valid code goes on as always, anything else ends with the same busy line. `startInterview` and `codePromptVerbs` end a busy session, so no question and no speech gather can follow. Lookups start only after these checks (the session is created with an empty lookup and `s.lookup` is set after the checks), which also stops lookups for refused calls. The existing per-hour number limit keeps its meaning (voicemail), now read from the same meter.
4. Length (`flow.ts`, `rest.ts`): `callMaxMs` and `decoyMaxMs` come from the limits. `Dial` and the Connect REST call get the separate connected cap (`CAP_CONNECTED_SECONDS`, default 14400, Twilio's maximum `timeLimit`), not the time left in the call limit, so a real conversation with the owner is cut only if a line is forgotten open. The call limit (`CAP_CALL_SECONDS`) covers only the time Ghost Operator spends with the caller. The voicemail `Record maxLength` is cut to the time left (at least 10 seconds), and `DECOY_MAX_MS` becomes 3 minutes with the soft stop 20 seconds earlier and never after the call limit. Every callback of a call that has passed its limit (code, purpose, phrase, textcode, answer, challenge, hold-wait, hold-key, route, callback-confirm) answers "Sorry, we have run out of time for this call. Goodbye." and hangs up, except a bridged caller. Twilio has no total duration limit for the inbound leg, so no separate timer is added for it: the longest wait between callbacks is a prompt of about 10 seconds, and the decoy already has its REST timer.
5. Alert budget (`src/owner/alert-budget.ts`, pure, and the wrapper in `src/server/alert-providers.ts`): each channel (email, push) has an hour meter and a day meter. The wrapper around each provider asks the budget before sending. Past a cap it throws a "capped" error, which the alerter treats like a failed provider, and the budget counts the alert as held. When the first alert is held, one timer an hour later sends one summary through the same provider (not counted). The mail sender used for the trusted contact and the owner's command results shares the email budget and refuses past the cap, so every Resend email goes through one count. The spend alarm uses the raw sender.
6. Texts (`src/server/sms-route.ts`): one meter keyed by sender, 20 an hour, checked after the signature and the owner command branch, before the lookup. A refused text gets the empty TwiML.
7. Public routes (`src/server/index.ts`): one `publicLimiter` (1200 a minute, key by client address) on /health, the static files, the setup route and the 404 answers.
8. Lookups: tests pin the existing behaviour (cache at least 24 hours, a cached number does not use the cap, 200 a day, reset the next UTC day). No code change expected.

**C3. Spend alarm.** `src/server/usage-alert-route.ts` handles `POST /twilio/usage-alert`: method check, per-IP limiter (30 a minute), off (503) without the token and base URL, form body, signature over the base URL plus the path, then a once-a-day check by UTC day (kept in memory). The email goes through the raw mail sender to ALERT_EMAIL_TO. With no mail channel nothing is sent and the day is not used up. The value is TriggerValue when it matches `^\d{1,7}(\.\d{1,4})?$`, written with a dollar sign. `scripts/usage-trigger.ts` is an operator tool like live-calls: a pure builder for the request (Twilio `UsageTriggers.json`, form fields UsageCategory, Recurring, TriggerBy, TriggerValue, CallbackUrl, CallbackMethod, FriendlyName), a redactor for output, `--dry-run`, `--list`, and a `fetch` call that is injectable for tests. It checks USAGE_ALERT_DOLLARS and PUBLIC_BASE_URL (https) before any call.

**C4. Desk and docs.** `dashboardView` gets `safety` (rows with id, words, used, limit, resets) from an optional `OwnerDeps.safety()` function; the simple Get help page and the full settings view render "Safety limits" from it. The demo desk passes none and shows nothing. docs/CAPS.md, the threat model section, `.env.example` and `render.yaml` are updated.

**Tests (written first, seen failing).** tests/server/meter.test.ts, abuse-limits.test.ts, tests/telephony/line-caps.test.ts (line hour and day, busy line, valid code connects at the cap, allow list, number day, call length, silent caller bounded, decoy 3 minutes), tests/owner/alert-budget.test.ts and tests/server/alert-budget-wiring.test.ts, tests/server/usage-alert-route.test.ts, tests/scripts/usage-trigger.test.ts, tests/server/sms-sender-cap.test.ts, tests/server/public-limit.test.ts, tests/lookup/lookup-cap.test.ts, and the desk render test.

## Design: Record a live test call (Requirement 44)

`parseArgs` reads `--record` and returns `record: true` only when it is set (the key is absent otherwise, so earlier results keep their shape). `runLive` args gain an optional `record`. A pure, exported `checkRecordDir(dir, repoRoot)` resolves the path and returns the absolute folder or a plain refusal; it refuses an empty value and any path equal to or under the repository root (`path.relative` does not start with `..`, case rules of the platform). The repository root is the parent of `scripts/`.

In `placeCall`, when recording is on, the Calls.json form gains `Record=true` and `RecordingChannels=dual`. The recording is collected in the `finally` after the call is ended (skipped when the run was interrupted): poll `GET /Calls/<sid>/Recordings.json` every 3 seconds, for up to 3 minutes, until a recording has status `completed`; read its `duration`; `GET /Recordings/<recording sid>.mp3` with the same basic auth; write `{scenario}-{UTC day}.mp3` (suffix `-2`, `-3` when the name exists) under LIVE_RECORD_DIR; print the path and seconds; then `DELETE /Recordings/<recording sid>.json`. The recording SID is pushed into the redactor's secret list the moment it is seen. A failure at any step prints a plain line without the SID and leaves the verdict alone; the delete is attempted only after the file is written. The scenario name reaches `placeCall` through the plan.

**Tests (written first, seen failing).** tests/scripts/live-calls-record.test.ts, with the existing local stub extended for recordings: no Record parameters without the flag, both set with it; a path inside the repository refused before any request; the mp3 saved with the right name, bytes and a numbered name when it exists; the recording deleted after the download and not deleted when the download fails; the account SID, token and recording SID in no printed line; dry run prints the parameters and sends nothing; `--record` with a signed scenario records nothing.

## Design: One light, senior-first look (Requirement 45)

Presentation only. `switchboard.css` `:root` tokens become the light ones (the values `body.theme-light` had), the body font becomes the system sans stack, and every hard coded dark color in the shared, call, check, practice, pitch, desk and month styles moves to the light palette. `theme.css` keeps the badge tints and the home extras. The simulator draws each scenario as a two column tile (badge, short title cut at the first parenthesis, a Call or Text chip); the full title stays the button's name and the caption is its `aria-describedby` text and a hint line under the selected tile. The detailed result is a panel with the lamp, the verdict word, the guide line, one line of why and one primary button, followed by one closed `<details id="see-details">` that holds the transcript, guard timeline, owner card, decoy and report. The phone view's After the call stage shows the verdict, one line of why and the buttons first, with the plain summary inside See the details. Recent calls rows come from a pure `renderLog` that builds a relative time (`relativeWhen`, Today / Yesterday / weekday and date) and a one line why, and the row is the Open card button.

**Tests (written first, seen failing).** e2e/senior-light.spec.ts at 390 x 844 (backgrounds, no serif, verdict in view, page heights, chips, 18 px text), unit tests for `relativeWhen` and the log rows, and the axe contrast and target size walks over every page.

**Second pass (2026-12-04).** `src/web/shared/phone.ts` is the pure number formatter (`formatPhone`, `phoneHtml`). Numbers are formatted for reading only: the call screen and the simulator result call it directly, and `src/web/shared/phone-display.ts` is a small DOM pass (text nodes only, never attributes, inputs or textareas) that formats any raw +1 number left in the text of the simulator, desk and pitch pages, so stored data, links and API calls keep the E.164 form. The call screen heading is the verdict (icon from `verdictShape`, word from `plainVerdict`), then the why line from `card.suggestion.reasons[0]` (the engine's first plain reason, falling back to the old found line), the caller, a one line "Simulated" chip, the actions, and the lamp and timer below them. The simulator detailed result uses the same order. Recent calls rows drop the 90 character cut, clamp at 2 lines in CSS, and the Report chip sits inside the row. The demo banner is one bar, "Try a made-up call" is a full width button that toggles the two demo buttons, and the privacy page gets a short version card and closed sections. No engine, telephony, TwiML, API or alert email file changes.
