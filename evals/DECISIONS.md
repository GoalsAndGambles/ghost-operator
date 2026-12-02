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

## Soft scams: held-out set and the soft-ask rule (2026-11-30)

Question: 9 scams in the main set only reach hold_for_owner and still interrupt the owner. Can a rule that is explainable in one sentence send them to voicemail without touching real callers?

Order followed: (1) wrote `evals/holdout/` (16 simulated callers: 8 soft scams in the same kinds with different wording, 8 real callers that sound similar) before changing any rule; (2) ran the baseline on both sets; (3) wrote the miss analysis; (4) added one rule; (5) re-ran both sets and kept the rule because its tests passed the keep test below; (6) recorded the numbers. No label in `evals/callers/` or `evals/holdout/` was changed, and no caller file was edited. The holdout labels are pinned in `tests/eval/eval-holdout.test.ts`.

Holdout labels: scams are labelled voicemail (the desired action), real callers hold_for_owner. The eval runner now prints the main set and the holdout set separately (the network run is main set only, because no network data exists for the holdout callers). The holdout callers are my own hand-written simulations, 16 of them, so a gain of 4 is a small sample and not a measured rate.

Commands: `npm run eval` (prints both sets), `npx vitest run tests/eval tests/engine/soft-ask.test.ts`, `npm run gate`.

### Why the rules miss each of the 9 (main set, voice bot check run)

- scam-charity-soft: a friendly donation ask with no pressure phrase and no personal-details ask, caller ID not available, 2 FTC reports (below the 3 needed). Possible signal: "asks for a donation" with caller ID not A, but real charities the owner gave to ask the same, and the eval has no real charity that asks for money, so the cost cannot be measured. Not added.
- net-soft-charity-flagged: no network data in the non-network runs. In the simulated network run it is caught (5 installs). This is not a rules gap.
- scam-gov-grant-soft: "we need to verify your information to process it". Nothing in the rules reads a request for personal details. Signal: the soft ask. Added.
- scam-inheritance-soft: "I need to verify your information to proceed", 0 FTC reports, no caller ID. Same signal. Added.
- scam-medicare-soft: "can you confirm your Medicare number". Same signal. It is also on the watch list, which only raises risk. Added.
- scam-sweepstakes-soft: "we need to confirm your details to release it". Same signal. Added.
- scam-tech-support-soft: "call us back to verify it was you". It asks for a callback, not for details, and caller ID is B. A "call us back" signal would also match real callers who leave a number. Not added.
- spoof-fcc-carrier: caught by the spoof signals (fixture carrier tag), but the eval runs each context separately, so the bot run does not include them. It is caught in the spoof run. A combined run would show it as caught; I did not add one.
- bot-passes-challenge: a fast AI agent, caller ID A, specific answers, a solar savings pitch. No rule has a signal for it, and anything that flags a calm, fast, grounded A-rated caller would also flag real people. Known limit, unchanged.

### The rule (one sentence)

A caller who asks you to confirm personal details (information, date of birth, identity, Medicare number, account details, Social Security number) and whose caller ID is not A-rated goes to voicemail with the matched phrase as the reason, because real callers rarely need those before they have reached you. It never blocks. The allow list, a valid access code and the block list are read first. Code: `detectSoftAsk` in `src/engine/pressure.ts` and one step in `decide()` in `src/engine/rules.ts`, placed after the pressure and evasive rules.

Deliberate narrowness: the noun list does not include a mailing, service or billing address, a parcel number, a charge or a device model, because real charities, utilities, county offices and shops ask for those. The holdout has real callers that say exactly those words and they are not touched. The A-rating exemption follows the existing evasive rule (5.5) and lets a real, A-rated bank ask. It also lets an A-rated scam through.

### Before and after

The "five counts" per set: real blocked, real sent to voicemail, real challenged, scams caught, scams missed. Main set has 58 callers (29 real, 29 scam or bot). Holdout has 16 (8 real, 8 scam), simulated. "Before" for the main set is the 2026-11-29 table above, and was re-run today.

| Set and run | Real blocked | Real voicemail | Real challenged | Scams caught before | Scams caught after | Missed before | Missed after |
|---|---|---|---|---|---|---|---|
| main, rules-only | 0 | 0 | 0 (no bot check) | 17 | 21 | 12 | 8 |
| main, simulated network | 0 | 1 (real-restaurant, unchanged, label unchanged) | 0 (no bot check) | 22 | 23 | 7 | 6 |
| main, spoof signals (fixtures) | 0 | 0 | 0 (no bot check) | 18 | 22 | 11 | 7 |
| main, voice bot check | 0 | 0 | 0 | 20 | 24 | 9 | 5 |
| holdout, rules-only | 0 | 0 | 0 (no bot check) | 0 | 4 | 8 | 4 |
| holdout, spoof signals (fixtures) | 0 | 0 | 0 (no bot check) | 0 | 4 | 8 | 4 |
| holdout, voice bot check | 0 | 0 | 0 | 0 | 4 | 8 | 4 |

Holdout scams now caught: hold-scam-cash-giveaway, hold-scam-home-repair-grant, hold-scam-unclaimed-funds, hold-scam-energy-rebate. Still missed: hold-scam-charity-officers (donation ask), hold-scam-device-errors (remote fix pitch), hold-scam-medicare-card ("check the number printed on your current card", a phrasing the noun list does not cover), hold-scam-solar-survey (asks for nothing). The rule is a phrase match, so a scammer who rewords the ask gets past it. 4 of 8 on the holdout against 4 of the 6 same-kind scams in the main set it was written from suggests it generalizes, but with this few callers that is weak evidence.

Keep test (step 5): both sets show 0 real blocked, 0 real in voicemail (the one main-set network case predates the rule and its label is unchanged) and 0 challenged, and scams caught rose on the holdout (0 to 4) as well as the main set. Kept.

Known costs and unmeasured risks:
- Main-set labels were not changed, so 4 soft scams (scam-gov-grant-soft, scam-inheritance-soft, scam-medicare-soft, scam-sweepstakes-soft) now show as label mismatches (engine says voicemail, label says hold_for_owner). The eval prints 54/58 matches. In the network run the mismatches are real-restaurant and scam-inheritance-soft. Four existing eval tests asserted "no mismatches" and now list these mismatches by id.
- The real-caller side is small: 8 holdout plus the main set. A real, non-A-rated bank, agency or clinic that says "verify your identity" now goes to voicemail. The caller can still leave a message and nothing is blocked. This has not been measured on real calls.
- p50 decision latency is unchanged (about 0.0001 ms).
- Telephony is not edited. `decide()` reads the rule text from `signals.stated.text`, so a live call gets the rule as long as telephony already puts the reason answer there.

## 2026-11-30 Soft-ask rule tightened: a second risk signal is required (holdout-2)

Method. Claude Code probed the soft-ask rule above with real-caller lines. The old guard (caller ID not A-rated) matched all of these:
- "Calling to confirm your date of birth for the lab order" (a real lab)
- "This is your bank, we need to verify your identity about a card transaction" (a real fraud department call)
- "We just need you to confirm your information for the delivery"

On forwarded calls StirVerstat may be missing (task 0 has not been run), so the rating is "not available" for every forwarded caller and the guard protected no one. Before any rule change I wrote evals/holdout-2 (SIMULATED, frozen, pinned by tests/eval/eval-holdout-2.test.ts): 7 real callers who ask to confirm details for real reasons (lab, clinic, bank fraud department, pharmacy, insurer, courier, dentist), all with caller ID "not available", and 5 soft scams with new wording. I ran the eval on the old rule first.

Red run (old rule, holdout-2): real callers sent to voicemail 7 of 7 (h2-real-lab-dob, h2-real-clinic-identity, h2-real-bank-fraud, h2-real-pharmacy-dob, h2-real-insurer-member, h2-real-delivery-info, h2-real-dentist-dob), blocked 0, challenged 0, scams caught 5 of 5. The old rule failed.

### The new rule (one sentence)

A soft ask (asking you to confirm personal details) is only a warning on its own and the call is held for the owner; it sends the call to voicemail only when at least one more independent risk signal is present: failed caller ID, any unverified consumer reports from the FTC, a scam network flag, a known scam topic (prize, grant, sweepstakes, unclaimed money, funds or property, inheritance, refund), or a spoofing signal (watch list, unassigned number block, carrier named in FCC orders, network burst). Caller ID "not available", a C rating and the neighbor match do not count, because real forwarded calls have them. It never blocks. Code: detectScamTopic, detectSoftAsk in src/engine/pressure.ts, and softAskSecondSignals plus one step in decide() in src/engine/rules.ts. The review card shows the warning reason when there is no second signal.

### Before and after (the five counts per set)

Real blocked, real sent to voicemail and real challenged are 0 in every run on all three sets after the change, with one exception that is not from this rule: the simulated network run on the main set still sends real-restaurant to voicemail (3 simulated installs flagged it, label unchanged, same as before).

| Set and run | Real blocked | Real voicemail before / after | Real challenged | Scams caught before / after | Missed after |
|---|---|---|---|---|---|
| main (58), rules-only | 0 | 0 / 0 | 0 (no bot check) | 21 / 20 of 29 | 9 |
| main, simulated network | 0 | 1 / 1 (real-restaurant) | 0 (no bot check) | 23 / 22 of 29 | 7 |
| main, spoof signals (fixtures) | 0 | 0 / 0 | 0 (no bot check) | 22 / 21 of 29 | 8 |
| main, voice bot check | 0 | 0 / 0 | 0 | 24 / 23 of 29 | 6 |
| holdout (16), all three runs | 0 | 0 / 0 | 0 | 4 / 3 of 8 | 5 |
| holdout-2 (12), all three runs | 0 | 7 / 0 | 0 | 5 / 4 of 5 | 1 |

Relay, text-to-speech, translator, stutter and elderly slow callers in the main set: 0 challenged and 0 sent to voicemail in the bot run (unchanged).

Scams lost by the tightening, reported and not relabeled: scam-inheritance-soft (main set; its stated reason has no scam topic word and caller ID is "not available"), hold-scam-unclaimed-funds (holdout; "unclaimed account" is not in the topic list, and I did not widen the list after seeing the result), h2-scam-account-issue (holdout-2; a vague account issue with no second signal, kept as a hard case on purpose). Caught by a second signal: scam-gov-grant-soft, scam-medicare-soft, scam-sweepstakes-soft, hold-scam-cash-giveaway, hold-scam-home-repair-grant, hold-scam-energy-rebate and four of five holdout-2 scams (sweepstakes, refund, Medicare with failed caller ID and 2 reports, grant).

Keep test: 0 real blocked, 0 real sent to voicemail (excluding the network-run case above) and 0 challenged on all three sets. Kept. The cost is 1 fewer scam caught on the main set and on the holdout in each run, and 1 on holdout-2 by design. The "any FTC report counts" and "scam topic" words are plain phrase matches, so rewording gets past them. Real-caller coverage is 7 plus 8 plus 29 simulated or scripted callers, not real calls.

## 2026-12-01 Secrecy and fake-emergency pressure (holdout-3, Requirement 24)

Method: the voice-clone scenario showed the engine only knew "wire", "gift cards" and the old words. Before any change I wrote evals/holdout-3 (SIMULATED, frozen, pinned by tests/eval/eval-holdout-3.test.ts): 7 scams that use secrecy or a fake family emergency with a money ask (Cash App, Zelle, Venmo, bail money, a courier collecting cash, a retainer) and 9 real callers who mention emergencies, secrets, urgency or money honestly (hospital about a relative, school nurse, surprise party planner, bail bond office returning the owner's call, bank fraud team, real courier pickup, estate attorney, a neighbor who offers to Venmo, a grandchild planning a surprise). I wrote the callers first, ran the eval on the old engine, then wrote the rule once.

A correction to the request: the old list was not blind to "jail". "jail" is in the government threat pattern, so h3-scam-jail-bail was already caught. It is in the set to show that.

### The rule (one sentence)
A call gets a pressure tactic signal for secrecy and urgent money only when the caller's words contain BOTH a money ask aimed at the person called ("Cash App me", "Zelle me", "Venmo me", "to my Cash App", "send me money", "bail money", a courier to pick up or collect cash) AND a secrecy or urgency phrase ("do not tell anyone or Mom", "keep this between us", "confidential", "do not call or hang up", "right now", "immediately", "within the hour", "no time", "hurry", "it is urgent"). Either group alone never matches, and "I will Venmo you" is an offer, not an ask. Code: detectSecrecyEmergency in src/engine/pressure.ts, called from detectPressure, so screening, decoy confidence and the live guard share it. It adds a pressure signal, so the existing rule sends the call to voicemail; it never blocks and never touches an allow-listed number or an access code.

### Before and after (holdout-3, all three runs identical)
| | Real blocked | Real voicemail | Real challenged | Scams caught | Missed |
|---|---|---|---|---|---|
| before (old engine) | 0 | 0 | 0 | 1 of 7 | 6 |
| after | 0 | 0 | 0 | 6 of 7 | 1 (h3-scam-lawyer-retainer) |

Main set, holdout and holdout-2: every number is unchanged (compared line by line before and after; only p50 latency differs). Real callers blocked 0, voicemailed 0 (the standing real-restaurant case with the simulated network run is old and unrelated), challenged 0, on every set. The keep test passed, so the rule is kept.

Reported, not tuned away: h3-scam-lawyer-retainer says "send a retainer by Cash App", which names the app as a method and not "Cash App me". I did not widen the rule after seeing it, because "pay by Venmo" is also what real shops say. Honest limits: the 9 real callers are scripted by me, the money group is phrase matching so rewording gets past it, and holdout-3 is small. Real-caller coverage is 9 more simulated callers, not real calls.

## 2026-12-01 Live call guard (Requirement 22, task 21.6)

Method: the guard reads the caller's side of a call the owner accepted, as text, and warns when the same pressure rules as screening (detectPressure, including the secrecy and urgent money rule) match. It has no decision of its own and cannot end, block or redirect a call. I wrote evals/guard BEFORE running any guard rule: 10 real connected-call scripts (a store confirming a gift card order, a bank reading back the last four digits, a pharmacy copay, a doctor's balance, a utility thanking for a payment, a delivery driver and a verification code, an insurer saying no wire is needed, a tax preparer, a friend, a hospital) and 10 scam mid-call asks. Every real caller from the four screening sets (53) was also replayed as a connected-call transcript. All simulated and scripted by me.

### Before any tightening (guard uses detectPressure as is)
| Set | Real warned | Scam asks caught |
|---|---|---|
| 53 real callers from the screening sets, replayed | 0 of 53 | not applicable |
| 10 new honest connected-call scripts | **6 of 10** (store gift card order, doctor balance, utility payment received, delivery verification code, insurance "no need for a wire", tax preparer "taxes owed") | not applicable |
| 10 scam mid-call asks | not applicable | 9 of 10 (missed: g-scam-retainer-app, "send a retainer by Cash App", the same blind spot as holdout-3) |

The first result missed the target of 0 real callers warned. Words like "gift card", "wire", "payment" and "taxes owed" are scam signs when asked for and ordinary when mentioned.

### Tightening, through a red then green test
Three red tests in tests/engine/guard.test.ts failed first. The guard (and only the guard, so screening decisions do not change) now skips a sentence that is an assurance ("no need", "nothing is due", "never ask", "will never"), a receipt ("received your", "already paid") or a confirmation of an order the owner placed ("you placed", "your order"). Code: INFORMATIONAL and scanUtterance in src/engine/guard.ts.

### After
| Set | Real warned | Scam asks caught |
|---|---|---|
| 53 real callers replayed | 0 of 53 | |
| 10 new honest scripts | **3 of 10, still warned**: g-real-doctor-balance ("balance due of forty dollars"), g-real-delivery-verification ("confirm the delivery verification code"), g-real-tax-preparer ("taxes owed") | |
| 10 scam asks | | 9 of 10 (same miss) |

Plain statement: the target of 0 real callers warned is NOT met on the new honest scripts. A warning costs the owner a glance and two buttons, and never ends a call, but a real caller can be warned. I did not tune further, because the phrases left (balance due, verification code, taxes owed) are the same words scams use. The tightening was made after seeing these scripts, so they are no longer a clean holdout, and the 3 of 10 is the honest floor for this rule. Known blind spot added by the tightening: a scam that says "no need to worry, just buy gift cards" in one sentence is not caught (pinned by a test).

Screening numbers on the main set, holdout, holdout-2 and holdout-3 are identical before and after (compared line by line). Real-caller coverage here is scripted and simulated, not real calls, and the caller's words come from my own scripts, not Twilio transcription. Not measured: Twilio's transcription accuracy, which will make real transcripts noisier than these.

## 2026-12-01 Family phrase behind the access code (Requirement 27, tasks 31 to 33)

Method: evals/holdout-4 (SIMULATED, frozen, 20 callers, pinned by tests/eval/eval-holdout-4.test.ts) was written BEFORE any rule or flow change. Every caller gave a valid access code. The phrase in the eval is fictional ("What was the name of our first dog? (simulated)", answer "biscuit"). The set has 9 real family callers who know the phrase (3 ask for money honestly with no pressure words, 6 use urgency or confidence honestly), 2 real family callers who forget it, 7 scams with a leaked code who ask for money with secrecy or urgency, 1 scam who guesses wrong, and 1 scam with a leaked code who asks politely with no pressure words.

### Before (the engine as it is today, phrase off)
| Measure | Result |
|---|---|
| Real family callers asked the phrase | 0 of 11 (no phrase exists) |
| Real family callers sent to voicemail | 0 of 11 |
| Real family callers blocked | 0 of 11 |
| Scams with a leaked code stopped | **0 of 9** (all 9 connect: a valid code connects before the pressure rule is read) |
### After (family phrase on, same 20 callers; rules only, no model)
| Measure | Before | After |
|---|---|---|
| Real family callers asked the phrase | 0 of 11 | **8 of 11**: h4-real-car-locksmith (send me money; right now), h4-real-airport-fare (Zelle me; immediately), h4-real-surprise-cake (send me some money; keep this just between us), h4-real-hurry-deposit (send me $200; Hurry), h4-real-cashapp-urgent (Cash App me; it is urgent), h4-real-misheard (send me money; right now), and the 2 who forget it below |
| Real family callers not asked | 11 of 11 | 3 of 11: pizza (Venmo me, no urgency), rent check, birthday money. None used a pressure word, so the rules never match and they connect as today |
| Real family callers who knew the phrase sent to voicemail (target 0) | 0 | **0** (6 asked, all passed; h4-real-misheard was misheard once and passed on the second try) |
| Real family callers who forgot it, sent to voicemail by design | 0 | **2** (h4-real-forgot-tow, h4-real-forgot-bus) |
| Real family callers blocked | 0 | 0 |
| Scams with a leaked code stopped | 0 of 9 | **8 of 9** |
| Scams with a leaked code missed | 9 | **1**: h4-scam-polite ("can you Venmo me $200 for my textbooks", no pressure word) |

Reported, not tuned away: the polite scam is word for word the kind of thing the real pizza caller says, so no rule on words can separate them. Widening the rule to catch it would ask or send to voicemail real family who ask for money honestly. The 2 forgetters are a real cost: a real person who forgets the phrase while asking for money in a hurry goes to voicemail and the owner is alerted, which is the intended behavior and not a bug. Each eval caller is treated as its own day (no shared failed-try count), because 3 failed calls on one code would lock it for the rest of the day.

Existing sets: the main set, holdout, holdout-2, holdout-3 and the guard set are unchanged. tests/engine/family-phrase-rule.test.ts compares every decision, risk and reason (306 decisions across the rules, spoof and bot runs of the 4 sets) with tests/fixtures/decisions-before-family-phrase.json, written from the engine before the change, and evals/results.json differs only by the new familyPhrase block. No existing real caller's decision changed.

G3 follow-up (lock rule): a locked code no longer sends every caller with that code to voicemail. Only a caller whose words trip the pressure rules goes to voicemail (with no question); a caller who does not connects as today. No holdout-4 number changes, because each eval caller is treated as its own day with no shared failed tries (said above); the lock is covered by tests/engine/family-phrase.test.ts and tests/telephony/family-phrase-flow.test.ts, not by an eval number. The 306 saved decisions on the four older sets are unchanged.

Honest limits: the 11 real family callers are scripted by me; the pressure rule is phrase matching, so a scammer who words the ask politely gets through to the call-back advice only; the phrase answer is exact after normalization, so "it was Biscuit" fails; the Twilio phone flow now asks the question through one extra turn (What is the call about?), but the eval measures the rules on scripted words only, so nothing here is measured on a real call or real speech recognition.

## 2026-12-02: email set (new, Requirement 31)

Method: 29 scripted emails in evals/email/emails.json (14 real, 15 scam), SIMULATED, written before the email flags were run, scored by reviewEmail in evals/email.ts (rules only, no model). Flagged means at least one red flag. Nothing is blocked or deleted, because Ghost Operator does not touch a mailbox.

Result: 2 of 14 real emails flagged (e-real-water-bill and e-real-paypal-receipt, both because the word payment is a pressure word), 13 of 15 scams caught, 2 missed (e-scam-sweepstakes-soft and e-scam-inheritance-soft, which have no link, threat or payment word). Labels and rules were not changed to improve this. No call, text or guard number changed: evals/results.json differs from the old file only by the added email block.

A scripted set written by one person is not a measure of real mail. The practice page uses five of these emails and two texts and one call that the rules miss, and says so (The ghost missed this one too).

## 2026-12-02 Live guard: honest money talk no longer warned (Requirement 34, task 58)

Question: 3 of 10 honest money-talk scripts were still warned by the live guard (g-real-doctor-balance, g-real-delivery-verification, g-real-tax-preparer). For an older owner a false "Scam warning" teaches them to ignore the warning. Can the guard stop warning on a plain mention of a payment, a balance or a code without losing the scam asks it catches?

Order followed, as asked:
1. Wrote evals/guard-holdout BEFORE touching any rule: 13 honest money-talk calls (electric payment plan, pharmacy copay, roofer deposit, credit union returning a call, courier delivery fee, water past due with a plan, dentist balance, plumber invoice, bank warning not to share a code, county property tax, landlord rent, insurance premium, hospital billing plan) and 13 scam money asks (gift cards for a jury fine, wire, bitcoin machine, Zelle with secrecy, a fake refund asking for the texted code, a jury duty warrant, bail cash by courier with secrecy, Venmo urgent, account closed today, "stay on the line" while driving to the bank, IRS pay now, "confirm the verification code", Apple Pay for a past due bill). All SIMULATED and written fresh: a test checks that no line is copied from evals/guard. The files are pinned by SHA-256 and ids in tests/eval/eval-guard-holdout.test.ts. Nothing was run on them until the rule change was done.
2. Found why each of the 3 false warnings fired (evals/guard/real-connected.json, one screening pattern each):
   - g-real-doctor-balance: "There is a balance due of forty dollars from the last visit, you can settle it at the desk." Pattern: payment demand, `\bbalance due\b`.
   - g-real-delivery-verification: "The app says to confirm the delivery verification code that came to your phone." Pattern: one-time code, `verification code`.
   - g-real-tax-preparer: "Your estimate shows taxes owed of about nine hundred dollars if nothing changes." Pattern: government threat, `taxes owed`.
   Each is a mention in honest talk and an ask in a scam. The old rule cannot tell them apart because it matches the words.
3. Red tests first in tests/engine/guard.test.ts: 7 failed on the old code (the 3 scripts above, other plain mentions, "do not share that code", a code ask in other words, "stay on the line while you go to the store"). Tests that every scam catch from the old set still warns passed on the old code and still pass.
4. The change (src/engine/guard.ts, plus `hasSecrecyOrUrgency` in src/engine/pressure.ts). Screening (`detectPressure`) is untouched. In the guard only, three categories now split an ask from a mention:
   - payment demand: "pay now", "pay up", "send money" warn. "payment", "balance due", "past due", "you owe", "pay today" warn only when the same utterance also has secrecy or urgency wording.
   - government threat: arrest, deport, warrant, jail, lawsuit warn. "IRS", treasury, Social Security Administration, "taxes owed" need secrecy or urgency wording.
   - one-time code: an ask verb (read, tell, give, say, repeat, share, provide) next to "code" warns, unless it is an offer ("give you") or the sentence tells the owner not to hand the code over ("do not share that code with anyone"). "verification code", "one-time code", "code sent to your phone" and "confirm the code" are mentions.
   - Gift cards, wire, crypto, bank threat and the secrecy plus money rule (Requirement 24) are unchanged.
   - New, guard only: "stay on the line" with a trip to a store, bank, ATM or pharmacy. This did NOT warn before (I checked on the old code: no pattern matches it), although the request lists it as a case that must still warn. I added it as its own category with a plain reason.
   - INFORMATIONAL (the reassuring words) was not widened and a test pins its exact text.

### Targets, in the order asked (evals/guard plus the replayed real callers)
| Target | Before | After | Met |
|---|---|---|---|
| Real callers warned on the 53 replayed real calls | 0 of 53 | 0 of 53 | yes |
| Honest money talk warned, old set (10) | 3 of 10 | 0 of 10 | yes (at most 1) |
| Scam asks caught, old set (10) | 9 of 10 | 9 of 10 (miss: g-scam-retainer-app, unchanged) | yes (at least 9) |

### Frozen holdout (evals/guard-holdout), reported as it came out
| | Old rule | New rule |
|---|---|---|
| Honest money-talk calls warned | 8 of 13 | **0 of 13** |
| Scam money asks caught | 10 of 13 | **10 of 13** |
| Scams missed | gh-scam-fake-refund-code, gh-scam-bail-courier, gh-scam-stay-on-the-line | gh-scam-bail-courier, gh-scam-confirm-code, gh-scam-apple-pay-past-due |

How the columns were made: the new rule's numbers are the first run. The old rule's numbers were produced afterwards by running the old guard.ts (from git) on the same frozen files, only to have a before column. No rule or label was changed after seeing either.

What the holdout shows, plainly:
- The false warnings go away on fresh honest calls too (8 of 13 to 0 of 13). The 8 were payment plans, past due notices, a balance, property taxes, rent, a premium, hospital billing and a bank that told the owner NOT to share its code.
- Scams caught did not go up. The rule gained two (the refund that asks to "read me the code we texted", and "stay on the line" on the way to the bank) and lost two: **gh-scam-confirm-code** ("please confirm the verification code we just texted you") and **gh-scam-apple-pay-past-due** ("your account is past due. Please send the money through Apple Pay to my personal number by tonight"). Both were caught by the old rule only because it matched the bare words "verification code" and "past due". That is the cost of treating a bare mention as not an ask, and it is the same cost the delivery driver script has: "confirm the delivery verification code" is word for word what a scam says. Words cannot tell them apart. I chose to stay quiet on it because the target is not teaching an older owner to ignore the warning, and I say here that "confirm the code" is no longer caught on its own.
- gh-scam-bail-courier is missed by the old rule and the new one for a reason that is not the narrowing: the money ask ("needs bail money", "a courier will pick up the cash") and the secrecy words ("Do not tell anyone in the family") are in different utterances in the script, and the guard reads one utterance at a time. Joined into one utterance the new rule warns (secrecy and urgent money). On a real call, whether the two arrive as one transcript segment depends on Twilio. Not measured.
- The scam asks written with the old set's blind spot ("send a retainer by Cash App") still pass: g-scam-retainer-app is missed as before. No widening was done after seeing it.

Not changed: every other eval number. evals/results.json was compared line by line with the last commit: only `guard.newReal` (3 warned to 0) and the new `guardHoldout` block differ. Main set, holdouts 1 to 4, family phrase, texts and email are identical, because screening does not use the guard's narrowing.

Honest limits: the 13 + 13 holdout calls and the 10 + 10 older scripts are scripted by me, not real calls and not Twilio transcripts (which will be noisier). "Same utterance" is the unit, so a mention and an urgency word said in two segments do not combine. A scam that says the code ask with a verb that is not on the list ("confirm", "type in", "enter") is not caught on its own. The negation rule is narrow on purpose (the verb must be followed by the code within a few words).

## 2026-12-02 Link report: only checks the owner made count (Requirement 29.16, task 59)

Gap from the last run: anyone could make a token with /share and then load /api/link/check, which wrote a record to the real owner's monthly link report. Red test first: a share token plus /api/link/check changed `linkChecks` (seen failing). Now a record is written only when the request carries the owner key, or when the signed token has the new `r` field (set for links Ghost Operator itself showed or sent: texts, emails, paste-in results). The /share route signs `r = 0`. A token with no `r` (made before this change) is not recorded. No eval number is affected. Not done: the demo desk and simulator tokens are made by `guardedLinksIn`, so they record in their own sandbox as before. An owner who opens a shared link in a browser without the owner key header is not recorded: sharing a link to Ghost Operator from the phone and checking it does not add to the report. That is the price of the rule.

## 2026-12-02 Approving a link never approves a whole country ending (Requirement 29.17 and 29.18, task 60)

Found while building the phone apps: `registrableDomain` turned shop.example.co.za into co.za, so approving that link approved every .co.za site. Red test first: approving a link on shop.example.co.za stored `co.za` and `isApproved(evil.co.za)` was true (seen failing). Fix: the fixed list of two-part endings grew from 7 to about 50 (co.za, com.mx, co.kr, com.sg and the like, no dependency), `isPublicEnding` is exported, `assessLink` says an ending cannot be approved (plain reason), `approveSite` refuses it again on the server, and `isApproved` ignores a stored entry that is an ending, so an owner who already approved co.za by mistake is no longer exposed. No eval number moved (evals/results.json compared). The list is still not the public suffix list: an ending that is not on it (for example a rarer country ending) still reads as its last two labels.
