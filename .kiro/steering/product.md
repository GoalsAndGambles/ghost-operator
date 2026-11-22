---
inclusion: always
---

# Product: Ghost Operator

Draft steering written outside Kiro on Nov 22, 2026. Merge with Kiro's "Generate Steering Docs" and edit freely.

## One line
The switchboard operator, resurrected: an AI gatekeeper for your real phone number. It protects you from spam calls, wastes scammers' time in your own (opt-in) voice, and gets the scam reported. Unknown callers are screened, looked up and held while you decide. Contacts and texts are never touched.

## Three jobs
1. **Protect**: screen unknown callers (access code, interview, lookups, owner review) so spam never rings the phone.
2. **Confuse**: on high-confidence scam calls only, a decoy persona keeps the scammer talking to waste their time, so they have less time for real victims.
3. **Report**: after a scam call, prepare an FTC and Do Not Call report (number, time, summary) that the owner submits with one tap.

## How it reaches a real phone (any carrier, built and tested on AT&T)
1. The owner turns on Silence Unknown Callers (iPhone) or Do Not Disturb with contacts allowed (Android). Contacts ring normally.
2. The owner dials the carrier's no-answer forwarding code (`*61*<Ghost Operator number>#` on AT&T, undo `#61#`). Unanswered calls go to Ghost Operator instead of carrier voicemail.
3. Ghost Operator answers: "Thanks for calling. May I have your name, or your access code?"
   - **Correct access code**: the caller is connected right away (the fast lane for family, clients and anyone the owner gave a code).
   - **No code or a wrong code**: Ghost Operator asks a short set of screening questions (name, who they are trying to reach, what it is about, how they got the number, a callback number) while it looks up the number. Code rules score the answers and lookups. Then it holds the caller with music and sends the owner a review link.
4. The owner taps Connect (Ghost Operator calls the owner from its own number, saved in contacts, whispers a summary and bridges the call), Voicemail, Callback or Block. With no answer in 45 seconds, code rules decide.

## Users
- **Owner**: anyone tired of scam calls who still needs unknown real callers (doctors, delivery, customers) to reach them. Also a small business owner.
- **Caretaker**: an adult child who sets the rules for a parent's or grandparent's phone and sees what was blocked.
- **Caller**: a real person with a real reason. They must always have a way through: hold, voicemail or a callback request.
- **Judge**: no phone setup. Uses the browser simulator or calls the demo number.

## Promises (say them exactly this way)
- Every contact rings normally.
- Every unknown caller is screened before the phone rings.
- No screen stops 100% of scams; we measure and show how many scams got through and how many real callers were blocked.
- We never claim to know who owns a number beyond what the lookups return. Carriers do not reveal subscribers.

## Product rules
- Show the caller ID verification rating first. If the ID failed verification, the lookup may describe an innocent person's number; say so.
- Area wording is always "number issued in <city, state>", never "calling from".
- FTC complaint counts are labeled "unverified consumer reports".
- The AI review may only restate looked-up facts and the caller's own words.
- Hold is never longer than 45 seconds before the caller hears voicemail and callback options.
- Store transcripts and decisions. Store audio only for voicemails the caller chooses to leave, and for decoy calls (needed as report evidence). Announce to **every** caller, before any question: "This call is screened by an automated assistant and may be recorded." Saying it to everyone covers callers from two-party-consent states without guessing where they are.

## Mimic the user (opt-in)
- Off by default. The owner turns it on only after recording a consent statement in their own voice ("I, <name>, agree that Ghost Operator may use my recorded voice to answer calls for me"). The consent recording and date are stored.
- Only the owner's own voice, ever. Never anyone else's voice, never a famous voice, never a family member's voice, even if asked.
- Simple first: the owner records a set of short phrases ("Hello?", "Who is this?", "Hold on, let me find my glasses", "Sorry, say that again?"), and the decoy plays those clips. A synthetic clone of the owner's voice is a later option, added only if the eval shows it is worth the cost, and only with a provider whose terms allow it with the speaker's consent.
- The owner can delete their voice clips and consent at any time, and mimic mode turns off immediately.

## Confuse scammers (decoy mode)
- Only on high-confidence scam calls: a block-list or watch-list match plus a pressure tactic, or failed caller ID plus 3 or more FTC complaints plus a pressure tactic, or other rules the eval proves. Uncertain callers always get the screening interview, then voicemail or a connect. Never decoy a caller who might be real.
- The decoy never commits to anything (no payments, no agreements, no "yes" to confirmations), and never shares real or realistic personal details as the owner: no real or plausible card numbers, account numbers, SSNs, addresses, birthdays or one-time codes. It stalls, asks questions back, mishears, and "goes to find" things.
- Hard limits: at most 10 minutes per call, and a daily minutes cap. The owner can turn decoy mode off.
- Prior art: O2's "Daisy" (UK, 2024), an AI granny that wastes scammers' time. Ours is different: it is personal (protects one person's real number, with their rules), can use the owner's own voice, and ends in a report the owner files.

## Report scammers
- After a decoy or a blocked scam call, prepare a report draft: the scam number, date and time with time zone, the caller ID rating, a short summary from the transcript, and what was asked for.
- The owner submits it with one tap: the app copies the summary and opens the official FTC report page (reportfraud.ftc.gov) or the Do Not Call complaint page (donotcall.gov). There is no public FTC API for filing reports, so **never say it reports automatically**. Say "report ready, tap to file".
- For scam texts, suggest forwarding to 7726 (carrier spam reporting).
- Access codes: each code belongs to one person or group, can be revoked, and can expire. Three wrong tries means no more code attempts on that call (the caller still gets screened, never just dropped).
- Questions come from an approved question bank. The assistant may choose which question to ask next and summarize answers, but it never asks for passwords, card numbers, SSNs or one-time codes, and never makes promises for the owner.
- Texts: carrier text routing cannot be forwarded, so text screening only works on the Ghost Operator **screening number** (people text that number instead of the owner's carrier number, like a Google Voice number). On AT&T-forwarding setups the owner's texts stay normal and a suspicious text can be pasted into the dashboard for review.
- **The assistant never opens links.** Links in texts are only read as text: the domain is extracted and checked against lists and lookups. Nothing is fetched or clicked, because opening a scam link can confirm the number is live or load harmful pages.
- **Texting back** only happens for owners on the screening plan, and only after the Twilio number passes A2P 10DLC or toll-free verification. Until then, `SMS_REPLIES_ENABLED` is false and the dashboard shows "replies pending carrier approval".

## Scam network (agents talking to each other)
- Each install's Operator agent shares small signals with the Scam Exchange and asks it about callers. Scam Watch (Kiro Crew) analyzes the Exchange and FTC data through the Exchange's MCP server and publishes the watch list and alerts.
- Opt-in. A signal holds only: the caller's number, category, decision, caller ID rating, issued area code, carrier, line type, an hour time bucket and a pseudonymous install id. Never the owner's number, transcripts, recordings or voice.
- Network flagged = reported by 3 or more different installs in 14 days. It sends calls to voicemail (or the decoy with a pressure tactic), never a permanent block, and never overrides the allow list or an access code.
- Trace patterns, not people: area codes, carriers, line types, caller ID failure rates, scam subjects, times, and city-level target areas. Say plainly that real traceback is done by carriers, the FCC and the FTC.
- Demo data from simulated installs is always labeled "simulated".

## Voice bot check
- Like Cloudflare for calls: quiet signals first (grounded answers, repeated scripts, answer timing, talk-over), one short call-tied challenge only when unsure, voicemail as the fallback. Never a silent drop, never a block on bot score alone.
- Never shut out real people who talk differently: relay calls for deaf callers (711), text-to-speech users, translator users, people who stutter, elderly or slow speakers. 911 and relay numbers skip the check.
- Show the owner a score with reasons, never "this is definitely a bot". Never tell the caller they are a bot.

## Contest frame
Kiroween 2026, Resurrection category: the human switchboard operator ("Number, please?") who decided which calls to connect. The UI is a haunted 1940s switchboard. Companion: the Scam Watch Kiro Crew app (separate repo) feeds local scam trends and watch-list numbers.

## Out of scope for the contest build
Porting numbers, live SMS replies (built behind the flag, demoed in the simulator until carrier approval), native mobile apps, payments, multi-tenant signup.
