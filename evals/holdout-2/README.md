# Holdout-2 eval callers

Written 2026-11-30 BEFORE any change to the soft-ask rule, after Claude Code probed that rule with real-caller lines. Frozen: do not edit these files, their labels or their wording to change a result. All callers are simulated (fictional 555 numbers, invented names).

- 7 real callers (kind real) who ask to confirm details for real reasons. Every one has caller ID "not available", as on a forwarded call. Label expected is hold_for_owner.
- 5 soft scams (kind scam) with new wording. Label expected is voicemail. h2-scam-account-issue has no second risk signal on purpose, so a rule that needs two signals will miss it. That is reported, not relabeled.


pm run eval prints these numbers separately from the main set and holdout.
