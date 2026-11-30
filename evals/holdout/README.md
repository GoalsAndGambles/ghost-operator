# Holdout eval callers

Written 2026-11-30 BEFORE any soft-scam rule change. Frozen: do not edit these files, their labels, or their wording to change a result. All callers are simulated (fictional 555 numbers, invented names).

- 8 soft scams (kind scam) in the same kinds as the main set, with different wording. Label `expected` is the desired action, voicemail.
- 8 real callers (kind real) that sound similar. Label `expected` is hold_for_owner.
- `hold-scam-solar-survey` asks for no details at all. It is a hard case on purpose.

`npm run eval` prints these numbers separately from the main set.
