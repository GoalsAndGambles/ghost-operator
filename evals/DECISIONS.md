# Decisions (accuracy, cost, latency)

Rule: start with the rules-only engine. Add a hosted model only if it beats rules-only by 5 or more points at no more than 2x cost and 2x latency.

Eval set: 40 scripted callers in `evals/callers/`, half real reasons (pharmacy, school, delivery, new customer, doctor) and half scam patterns from FTC complaint subjects. The first metric is false blocks of real callers; the second is missed scams.

| Date | Option | Callers | False blocks | Missed scams | Cost per call | p50 decision latency | Decision |
|---|---|---|---|---|---|---|---|
| | rules-only baseline | 40 | | | lookups only | | |

No numbers yet. Nothing has been built or measured.
