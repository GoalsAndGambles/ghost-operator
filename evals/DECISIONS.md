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
