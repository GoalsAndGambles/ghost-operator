# Threat model (STRIDE), Nov 30, 2026

Written by Claude Code from the code and a standards review (`docs/SECURITY-REVIEW-2026-11-30.md`). File and line references are to commit `eaeb864` and may move.

## What we protect
- Real callers getting through (a false block costs the owner a doctor, a school or a customer).
- The owner's data: call log, transcripts, access codes, allow and block lists, voice consent and clips.
- The owner's money: Twilio minutes and lookups.
- Trust in the shared Scam Exchange.

## Entry points
| Entry point | Who can reach it | Main control |
|---|---|---|
| `/voice/*`, `/sms/*` webhooks | Anyone on the internet | Twilio signature, checked in constant time, fails closed |
| `/owner.html` and `/api/owner/*` | Anyone | Owner key; rate limit |
| Review links from alerts | Holder of the link | HMAC signed, 15 minute expiry, one decision per call |
| `/api/sim/*` judge simulator | Anyone | Rate limit, 16 KB body cap, fictional data, no owner store |
| `/exchange/*` and the MCP server | Installs, agents | HMAC signed signals, nonce replay check, publish key |
| Voice clip URLs | Twilio during a call | Signed, 10 minute expiry |
| The caller's own words | Any caller | Treated as data; rules decide; no model at runtime |

## Threats and controls
| STRIDE | Threat | Control today | Gap |
|---|---|---|---|
| Spoofing | Forged Twilio webhook moves a call | Signature check on every voice and SMS route | None known |
| Spoofing | Caller fakes caller ID | Caller ID rating is one signal, never proof; spoofing signals | Forwarded calls may lack the rating (phone test) |
| Spoofing | Cloned voice of a family member | Access codes; screening applies to any voice without a code | None in code; depends on owners using codes |
| Tampering | Edited review link | HMAC and expiry | None known |
| Tampering | Poisoned Scam Exchange signals | Signed signals, 3 distinct installs to count, young installs weighted half, counter-signals | Install keys are shared secrets; a stolen key can sign as that install |
| Repudiation | Owner action not traceable | Decisions stored on the call | No audit log for list, code or voice changes |
| Information disclosure | Access code leaks into logs or texts | Codes hashed; redaction proven by property tests | Codes hashed with salted SHA-256, not scrypt |
| Information disclosure | Data kept forever | None yet | Retention and auto-delete (in progress) |
| Denial of service | Flooding uses up the shared rate limit behind a proxy | Rate limits exist | Limit keyed on the proxy address (in progress) |
| Denial of service | Running up Twilio cost | Daily minute and lookup caps | None known |
| Elevation of privilege | Stolen owner key | Single key in a header | No rotation, expiry or second factor |
| Elevation of privilege | Prompt injection from caller speech | No model reads caller words at runtime | Must be designed in before any model is added |

## Out of scope today
Carrier and Twilio internals, the owner's own phone, physical access, and Render platform security.
