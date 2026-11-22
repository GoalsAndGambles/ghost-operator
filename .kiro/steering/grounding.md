---
inclusion: fileMatch
fileMatchPattern: ["src/engine/**", "src/lookup/**", "src/owner/**", "src/decoy/**", "src/report/**", "src/network/**", "evals/**"]
---

# Grounding rules

1. Code decides; the model only summarizes. Model output is parsed into a typed object and validated. On any failure, use the rules-only text.
2. An allow-listed number or contact always connects or rings. No signal and no model output can block it.
3. A rule block (for example failed caller ID plus 3 or more FTC complaints, or a watch-list match plus a payment request) can never be turned into an automatic connect by the model.
4. The review card may only state facts returned by the lookups or said by the caller. It never names a person or company that is not in the caller name lookup. It never says "calling from"; it says "number issued in".
5. Every FTC number shown is labeled "unverified consumer reports", with the count and date range.
6. Log, for every decision, the signals in, the model input and raw output (no keys), and the final reasons, so a wrong decision can be traced to bad data or a bad rule.
7. Never open, fetch, preview or unfurl a link from a caller or a text. Treat URLs as plain text.
8. The interview never asks for passwords, card or bank numbers, SSNs or one-time codes, and an access code is never read back aloud or shown in logs.
9. Decoy mode starts only when code rules mark a call as a high-confidence scam. The model can never start decoy mode on its own.
10. Decoy lines come from an approved stall bank plus the owner's recorded clips. Any generated decoy line passes a checker that rejects digits that look like card, account, SSN, ZIP or phone numbers, dates of birth, street addresses, agreement words ("yes, I agree", "go ahead and charge"), and anything over 25 words.
11. Never use any voice other than the owner's consented recordings, or a plain synthetic voice.
12. Report drafts state only what is in the transcript and lookups, and always say the owner files the report.
13. Every bug fix gets a test that fails on the original bug.
