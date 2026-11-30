# Ghost Operator

**The switchboard operator, resurrected.** An AI gatekeeper for your real phone number, built with Kiro for Kiroween 2026 (Resurrection category). Three jobs: **protect** you from spam calls, **confuse** scammers by wasting their time, and **report** them.

Status: tasks 1 to 3, 6, 9, 10 and 14 built in Kiro (telephony, lookups and the rest are not built yet); see `docs/STATUS.md` for where we left off.

Try the judge simulator locally (no phone, no keys, no environment variables): `npm install`, `npm run build`, `npm run dev:server`, then open http://localhost:3000/simulator.html. The app is to be built in Kiro (IDE and CLI) from `.kiro/specs/ghost-operator/`. Start with `docs/START-IN-KIRO.md`.

## The problem
About 2.1 to 2.5 billion robocalls hit US phones every month, and people who lost money to a phone scam in early 2026 lost about $3,973 on average ([PIRG](https://pirg.org/edfund/resources/ringing-in-our-fears-2026/), [ConsumerAffairs](https://www.consumeraffairs.com/news/robocall-scams-are-costing-consumers-more-in-2026-report-finds-102026.html)). Carrier filters catch some. People still can't ignore unknown numbers, because the doctor, the school or a new customer might be calling.

## What it does
1. **Your contacts ring as normal.** Unknown callers are silenced on your phone, and your carrier forwards those unanswered calls to Ghost Operator (on AT&T: `*61*<Ghost Operator number>#`, undo with `#61#`).
2. **"May I have your name, or your access code?"** Family and clients with a code ring straight through. Everyone else answers a few screening questions (who, what about, how they got the number) while the operator checks the line: caller ID verification rating, carrier and line type, caller name, where the number was issued, and FTC complaint history.
3. **You decide while they hold.** The caller hears hold music. You get a link to a review card: **Connect**, **Voicemail**, **Callback** or **Block**. If you don't answer in 45 seconds, clear rules decide. The caller can always leave a voicemail or ask for a callback.
4. **Texts.** Your carrier texts stay normal. Texts sent to the Ghost Operator screening number are checked for red flags, and **links are never opened**, only read. Texting back unknown senders is a screening-plan feature that turns on only after carrier texting approval.

5. **Confuse scammers.** On high-confidence scam calls only, a decoy keeps the scammer talking for up to 10 minutes: it stalls, mishears and "goes to find its glasses", but never agrees to anything or shares real or realistic personal details. Uncertain callers never get the decoy; they get the screening questions, then voicemail or a connect.
6. **In your own voice, if you choose.** Opt-in only, after you record a spoken consent: the decoy can play short phrases you recorded yourself. Never anyone else's voice. Delete them any time.
7. **Report them.** After a scam call, Ghost Operator prepares an FTC or Do Not Call report (number, time, summary). You tap once to copy it and open the official page, then submit it yourself. It never files reports automatically; there is no public FTC filing API.

Every caller hears "This call is screened by an automated assistant and may be recorded." It never claims to know who owns a number beyond what the lookups return, and it shows the reason for every block.

Prior art: O2's "Daisy" (UK, 2024) wasted scammers' time with an AI granny. Ghost Operator is personal (it guards one person's real number with their rules), can use the owner's own consented voice, and ends every scam call with a report ready to file.

## Companion: Scam Watch (Kiro Crew app, separate repo)
A Kiro Crew agent that reads FTC complaint data every day. It spots local scam surges, flags scam types aimed at older adults (inferred from the scam subject, since the data has no ages), sends families a weekly brief, and feeds a watch list to Ghost Operator.

## Repo layout (planned)
```
.kiro/steering/   product, tech, structure, grounding, switchboard UI
.kiro/specs/      ghost-operator spec (requirements, design, tasks)
.kiro/hooks/      created inside Kiro
.kiro/agents/     created inside Kiro (drafts in docs/agents-draft/)
docs/             rules, ideas and grades, Kiro strategy, plan, owner steps, shot list, Kiro log
docs/archive/     the earlier Graveyard Shift idea, kept for reference
evals/            accuracy, cost and latency decisions
```

## How this repo was started (disclosure)
On Nov 20 and 22, 2026, Claude Code (a different AI coding tool) drafted the planning documents, the first steering notes and a first spec draft. It wrote no application code. All app code, tests, hooks, agents and spec revisions are to be produced in Kiro, and the Kiro write-up will say so plainly.

## License
MIT, see `LICENSE`.
