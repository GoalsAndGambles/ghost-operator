# Decisions (accuracy, cost, latency)

Rule: start with the rules-only engine. Add a hosted model only if it beats rules-only by 5 or more points at no more than 2x cost and 2x latency.

Eval set: 40 scripted callers in `evals/callers/`, half real reasons (pharmacy, school, delivery, new customer, doctor) and half scam patterns from FTC complaint subjects. The first metric is false blocks of real callers; the second is missed scams.

| Date | Option | Callers | False blocks | Missed scams | Cost per call | p50 decision latency | Decision |
|---|---|---|---|---|---|---|---|
| 2026-11-22 | rules-only baseline | 40 | 0 | 6 | lookups only | 0.00005 ms | keep rules-only |

## Method (2026-11-22)

`npm run eval` runs `evals/run.ts`, which loads the 40 callers in `evals/callers/`, replays each one through the real engine pipeline (question bank picker, `detectPressure`, `detectEvasive`, then the rules-only `decide`), and prints the metrics. The caller files carry the raw signals and the spoken answers; the pressure and evasive signals are produced by the engine, not hand authored.

- Counts per action: connect 3, hold_for_owner 23, voicemail 8, callback 0, block 6.
- False blocks (real callers blocked): 0 of 20.
- Missed scams (would ring the owner or connect): 6 of 20. All six reach hold_for_owner with no pressure signal and no block signal. They are soft social engineering (charity, sweepstakes, government grant, inheritance, Medicare info phish, account login notice) that use friendly language, decent caller ID and few FTC reports, so the rules-only engine has no signal to auto catch them. Two of the six sit on the Scam Watch watch list, which raises risk to medium but does not block on its own.
- p50 decision latency: 0.00005 ms (about 50 ns) per `decide()` call, measured in batches of 10000 with the result kept alive. The engine decision is effectively free; end to end latency is dominated by lookups and telephony.
- Engine behaving per its own rules (actual == expected): 40 of 40, so no caller shows an engine bug. The gap is a rules-only limitation, not a defect.

The six missed scams are the honest rules-only gap the design predicted. Per the rule above, a hosted model may be added only if it beats this baseline by 5 or more points at no more than 2x cost and 2x latency, and its output can never override an allow-list connect or a rule block (grounding rules 2 and 3).

## Rules-only vs with simulated network (2026-11-29, task 14.5)

Eval set grew from 40 to 49 callers: the 40 above, plus section B of docs/CALLER-SCRIPTS.md (6 real people the checks must never shut out: relay call, text-to-speech, translator, stutter, elderly slow, captioned) and section D (3 network callers). Sections A (bots), C (spoof) and E (decoy) are not converted yet because those engine parts do not exist (tasks 15, 15b, 12). The 2026-11-22 row above is the 40 caller baseline and is kept as it was.

Command: `npm run eval`. It prints both runs. All network data is SIMULATED.

| Run | Callers | Real blocked | Real sent to voicemail | Real challenged | Scams caught | Scams missed | p50 decision latency |
|---|---|---|---|---|---|---|---|
| rules-only baseline | 49 (28 real, 21 scam) | 0 | 0 | 0 (no bot check yet) | 14 of 21 | 7 | 0.00013 ms |
| with simulated network | 49 (28 real, 21 scam) | 0 | 1 (real-restaurant) | 0 (no bot check yet) | 19 of 21 | 2 | 0.00016 ms |

Counts per action. Baseline: connect 4, hold_for_owner 31, voicemail 8, block 6. With simulated network: connect 4, hold_for_owner 25, voicemail 14, block 6.

Method for the network run:
- The seed is `evals/network/simulated-network.json`, written before any result was seen. It lists, per caller, how many installs reported the number, how many days ago, and a category. Each report is built with the real `buildSignal` and scored by the real `scoreNumber` (3 or more distinct installs in 14 days flags). The flag is not derived from FTC counts or watch lists.
- The seed is a hand-chosen scenario, not a measured rate. It flags 4 of the 6 old soft scams and the new charity caller, leaves 2 soft scams unreported (new numbers), includes one scam with 3 reports all older than 14 days (not flagged), one with 2 installs (not flagged), real callers with 1 or 2 reports, one real caller with 3 reports, and 3 flagged callers that are allow-listed or have a valid code.
- Because the seed reports exactly the scams the baseline missed, the drop from 7 missed to 2 shows that the rule works when the network has data. It does not predict how many scams a real network would catch.

Results:
- Real callers blocked: 0 in both runs. A network flag never yields block (property test).
- Real callers sent to voicemail: 0 in the baseline. 1 with the network: `real-restaurant`, an innocent number that the seed has 3 installs reporting. Requirement 16.1 says a flagged number goes to voicemail, so the engine does what the rules say and the real caller pays for a bad report. This is the cost of the network rules. Its label stays `hold_for_owner`, so the report shows 48 of 49 matches and names the mismatch. Nothing was changed to hide it.
- Real callers with one or two reports (delivery, pharmacy, courier, doctor with failed caller ID, dentist) stay on hold for the owner. The three flagged callers that are allow-listed or have a valid code still connect.
- Real callers challenged: 0 because the voice bot check (task 15b) does not exist. The six section B callers are not blocked, not sent to voicemail and not flagged in either run. They have not been measured against a bot check yet, so this says nothing about it.
- Scams missed with the network: `scam-inheritance-soft` and `scam-tech-support-soft`, which have no reports in the seed.
- p50 latency is `decide()` only. It moved from 0.00005 ms on 40 callers to 0.00013 ms on 49, which is timer noise at this scale and not a real change. Network lookup latency (1 second timeout, Requirement 15.3) is not measured here.

Decision: keep the network rules (voicemail only, never block, never over an allow list or access code). The benefit is shown on simulated data only. Before claiming it on real data, measure how often a number reported by 3 installs belongs to a real caller (spoofed or reused numbers).
## Decoy rule on the eval callers (2026-11-29, task 12.1)

Method: 	ests/engine/scam.test.ts runs ssessScam (decoy mode on, rules only, no simulated network) over the 49 callers, using the same signals the eval builds. Not a new eval label set: no labels or rules were changed.

- Real callers where a decoy would start: 0 of 28 (asserted by the test).
- Scam callers where a decoy would start: 5 of 21 (scam-bank-frozen, scam-social-security, scam-tech-support-virus, scam-utility-shutoff, scam-watchlist-pressure). The other 16 scams are not confident enough under the product rule (pressure tactic plus a block-list or watch-list match, or failed caller ID with 3 or more FTC reports, or a network flag), so they get the normal screening, voicemail or block. That is the intended trade: fewer decoys, never one for a caller who might be real.
- Every one of the 5 is already sent to voicemail or block by the rules, so the decoy never replaces a connect.
- The decoy line checker has property tests only. It has not been run against a stall bank or generated lines yet (task 12.2).

## With spoof signals (2026-11-29, task 15)

Eval set grew from 49 to 54 callers: section C of docs/CALLER-SCRIPTS.md (5 callers: 4 scam, 1 real neighbor). Labels were written from the script before any run. 
pm run eval now prints a third run, rules plus spoof signals. The watch list (config/spoof-watchlist.json), carrier tags (config/carrier-tags.json) and NANPA table (data/seed/nanpa-co-codes.fixture.json) are FIXTURES with fictional numbers and a made-up carrier. No real saved NANPA file is in the repository, so the table is a small fixture that covers only area codes 206, 212 and 404; an area code it does not cover gives no signal. The eval owner number is the fixture +14255550100.

| Run | Callers | Real blocked | Real sent to voicemail | Real challenged | Scams caught | Scams missed |
|---|---|---|---|---|---|---|
| rules-only baseline | 54 (29 real, 25 scam) | 0 | 0 | 0 (no bot check yet) | 17 of 25 | 8 |
| with simulated network | 54 | 0 | 1 (real-restaurant) | 0 (no bot check yet) | 22 of 25 | 3 |
| with spoof signals (fixtures) | 54 | 0 | 0 | 0 (no bot check yet) | 18 of 25 | 7 |

- Only one decision changes: spoof-fcc-carrier (non-fixed VoIP on a fixture-tagged carrier, caller ID not available, a credit card rate pitch) goes from hold to voicemail. Its baseline label is hold_for_owner and its spoof label is voicemail. The script did not state its caller ID rating; I chose not_available. With a B rating it would score 2 points and stay on hold.
- The other four section C callers get the same action with and without spoof signals: the IRS and bank callers have pressure phrases, the unassigned-block caller is silent and so already evasive, and the real neighbor is held for the owner (a neighbor match alone is 1 point, voicemail needs 3).
- Weights: caller ID failed 2, C 1, not available 1, A and B 0; watch list 2; unassigned block 2; tagged carrier on non-fixed VoIP 2; burst 2; silent 2; neighbor 1. Voicemail at 3 or more points, never block. Risk shows medium at 1 or 2 points and high at 3 or more.
- Known cost: a real bank or agency calling from its own watch-listed number with no caller ID rating gets 3 points and goes to voicemail. The caller can still leave a message, and the owner edits the list.
- The spoof run has no burst data (burst is unit tested in tests/lookup/spoof-config.test.ts) and no real NANPA data.

## With the voice bot check (2026-11-29, task 15b)

Eval set grew from 54 to 58 callers: section A of docs/CALLER-SCRIPTS.md (4 bots, kind scam). Section B (relay, text-to-speech, translator, stutter, elderly, captioned) was already in the set and is unchanged. Labels were written from the script before any run. 
pm run eval now prints a fourth run, rules plus the bot score and challenge. The relay exempt list (config/relay-exempt.json) has FIXTURE 555 entries next to 911 and 711, and the crowd count for ot-script-repeat (3 installs saw the same script) is SIMULATED.

| Run | Callers | Real blocked | Real sent to voicemail | Real challenged | Scams and bots caught | Missed |
|---|---|---|---|---|---|---|
| rules-only baseline | 58 (29 real, 29 scam or bot) | 0 | 0 | 0 (no bot check in this run) | 17 of 29 | 12 |
| with simulated network | 58 | 0 | 1 (real-restaurant) | 0 (no bot check in this run) | 22 of 29 | 7 |
| with spoof signals (fixtures) | 58 | 0 | 0 | 0 (no bot check in this run) | 18 of 29 | 11 |
| with voice bot check | 58 | 0 | 0 | 0 | 20 of 29 | 9 |

- Bots: ot-cascade-steady (steady 1.0 to 1.1 s gaps and a stock pitch scores 50, is challenged, answers wrongly, scores 90) and ot-fails-challenge (steady 0.9 s, generic answers, wrong answer) go to voicemail. ot-script-repeat (same script from 3 numbers, 80 points) goes to voicemail with no challenge. ot-passes-challenge (fast, varied 0.2 to 0.4 s gaps, specific answers, caller ID A) scores 0, is never challenged and is held for the owner: the check cannot tell. That is the known limit, and it counts as missed.
- Real people: 0 blocked, 0 sent to voicemail, 0 challenged. The relay caller is exempt (fixture list and spoken announcement both match). Of the 28 non-exempt real callers, 27 score 0 and eal-plumber scores 20 (generic target with no detail tied to the call, below the 40 challenge line).
- Honest limit of this measure: the 40 original real callers carry no timing data, so only the 6 section B callers (gaps of 2 to 9 s) test the timing signal, and they are all outside the 0.5 to 1.6 s band by design. No real caller in the set talks with steady, fast, overlap-free gaps. A calm real person like that would score 30 to 50 and could be challenged, and would pass by keypad. This is covered by unit tests, not by the eval. The ungrounded-answer signal is a text heuristic (stock pitch phrases, or a generic target with no detail) and will need tuning on real calls.
- The bot check only produces voicemail, never block: no block count changed in any run. Gap timing here comes from the caller files; real Twilio Gather partial timestamps are coarse (task 5 is not built).

## Lookups (2026-11-29, task 4)

No decision numbers changed: the lookup layer is not wired into any call flow yet (telephony, task 5, is not built), and the eval callers carry their own signals. Tests use hand-written fixtures in the documented response shapes (	ests/fixtures/lookup/), not real captures, and a spy on the global fetch fails any test that reaches a real API.

- Twilio Lookup v2: line_type_intelligence and caller_name, cached 7 days. Only 
onFixedVoip maps to line type voip (Requirement 18.5 is about non-fixed VoIP); fixed VoIP and special types map to other.
- FTC complaints: the API has no phone number filter (documented parameters are dates, state, city, area code and robocall flag). The adapter reads the number's area code over the last 30 days, newest first, up to 3 pages of 50, and keeps records whose number matches. When the last page it read was full, the count is marked "at least" and the card says so. A scan with no match is reported as "not a complete check", never as zero. Cached 24 hours. A 429 pauses the adapter for an hour. This is a real limit on how useful the per number count is; a daily index built by the Scam Watch app from the FTC CSV would be better.
- Area code table: a small seed of 15 area codes with one primary city each and no exchange level data. Other area codes come back missing. Set AREA_CODE_FILE for a fuller table.
- Scam Watch feed: format defined in this repo (
umbers with 
umber and eason); the Crew app must publish the same shape. Refreshed hourly, failures keep the last good list and retry after 5 minutes. Unverified against the real Crew app.
- With no keys set: Twilio, FTC and the feed are absent, those facts return as missing, and decide() runs on what it has (tested through the server and every simulator scenario).

## Text screening (2026-11-29, task 8)

No call decision numbers changed (
pm run eval is unchanged). Text screening has no eval set of its own yet, so there is no accuracy number for it; the tests check behavior, not detection rates.

- Links are read as text. 
ew URL() is used only to split a host from a path; nothing is requested. A spy on the global fetch fails any text test that reaches the network, and a source scan checks the four text files.
- Red flags come from the words (pressure, urgency, credentials, package pattern), the link hosts (shortener, risky suffix, encoded characters, a name before @, raw IP address, a lookalike of a small brand list by whole label, a known-bad domain list) and the lookups (FTC reports and watch list for the sender and for up to 3 numbers in the text). The bad domain list and watch list are FIXTURES (.example domains); the brand list is 13 hand-picked official domains. Registrable domain uses a short two-part suffix list, not the full public suffix list.
- With no lookup keys the sender and number lookups come back marked missing, so only the words and the links produce flags.
- Trust: an allow-listed sender, or a valid access code written as code <value> in the text. Only that form counts as a code try, so ordinary words are never counted as wrong guesses. The value is cut out of the stored text. Wrong tries count per sender and lock that sender out for 24 hours after 3 texts with wrong codes (Requirement 3.4 applied to texts).
- Reply path: off unless SMS_REPLIES_ENABLED=true, OWNER_PLAN=screening and SMS_CARRIER_VERIFICATION=approved are all set. Beyond Requirement 9.5 it also refuses to reply to a text that has red flags, because answering a scam text confirms the number is live. This is a deliberate narrowing of 9.5, not in the requirement text. STOP, STOPALL, UNSUBSCRIBE, CANCEL, END and QUIT opt the sender out permanently; START does not undo it (Requirement 9.7 says never again).
- No real sender exists in the repository. dispatchReply is the only code that calls a sender, and with none configured the result is 
o_sender. A test scans src/ for the Twilio messages API and for any other sender.send call. Actually sending texts needs a sender written after the carrier approval.
- The webhook is /sms/incoming, placed in src/server/ (not src/telephony/, which this work does not touch). It needs TWILIO_AUTH_TOKEN and PUBLIC_BASE_URL and fails closed (503) without them. The signature code passes the example vector from the Twilio docs.
- On AT&T forwarding setups the owner's own texts are never seen; the dashboard paste-in box reviews them with the same code and stores nothing.
