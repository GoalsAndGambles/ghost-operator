---
inclusion: always
---

# Product: Graveyard Shift

Draft steering written outside Kiro on Nov 20, 2026. Regenerate or merge with Kiro's "Generate Steering Docs" and edit freely.

## One line
The answering machine, resurrected: an AI night receptionist that answers after-hours calls for local service businesses and leaves the owner a clean stack of "tapes" by morning.

## Users
- **Caller**: a homeowner with a problem at night (leak, no heat, breaker tripping). Stressed, on a phone, maybe not great with tech. Needs to be heard fast and told what happens next.
- **Owner**: a small plumbing, HVAC or electrical business owner in DFW. Reads the morning tapes on a phone between jobs. Wants to know who to call back first.
- **On-call tech**: gets paged only for true emergencies.
- **Judge**: opens the public URL with no account and must see the whole story in under 3 minutes.

## Contest frame
Kiroween 2026, Resurrection category (dead tech: the home answering machine and voicemail tree). Also entering Best Startup Project as a GG Software Labs product. The UI should feel like a haunted 1980s answering machine at midnight, but every spooky element must help the function (reels spin = listening, red light = new tapes, flicker = emergency).

## Product rules
- One question at a time. Never more than about 25 spoken words per turn.
- Always collect: caller name, callback number, service address or ZIP, problem description. Optional: best callback time.
- Emergency decisions are made by code rules from the business config, never by the AI alone.
- Never quote prices, never promise an arrival time, never give repair instructions beyond the safety lines in the business config (for example "If you smell gas, leave the house and call 911 or the gas company").
- Every caller ends with a clear next step said out loud.
- Typing must always work as well as voice (accessibility, and browsers without speech recognition).
- Demo business is fictional: "Hollow Creek Plumbing and Air", Cedar Hill TX area. No real business names, logos or phone numbers.

## Out of scope for the contest build
Real phone numbers, SMS, Twilio, payments, multi-tenant signup, calendars. Mention them as next steps only.
