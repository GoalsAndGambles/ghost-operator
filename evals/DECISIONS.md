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
