# Holdout-3 eval callers

Written 2026-12-01 BEFORE any change to the secrecy and fake-emergency rule (Requirement 24), and before the numbers were looked at. Frozen: do not edit these files, their labels or their wording to change a result. All callers are simulated (fictional 555 numbers, invented names).

- 7 scam callers (kind scam) who use secrecy or a fake family emergency with a money ask in words the old pressure list does not know (Cash App, Zelle, Venmo, a courier pickup of cash, bail money, a retainer). One of them (h3-scam-jail-bail) also says "jail", a word the old list already knew; it is there to show the old rule still catches it. Label expected is voicemail.
- 9 real callers (kind real) who mention emergencies, secrets, urgency or money for honest reasons: a hospital, a school nurse, a surprise party planner, a bail bond office returning the owner's call, a bank, a real courier, an estate attorney, a neighbor, a grandchild. Label expected is hold_for_owner. Real callers carry no extra risk signal (caller ID not available, as on a forwarded call).

`npm run eval` prints these numbers separately from the main set and the other holdouts.
