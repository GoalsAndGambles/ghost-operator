# Kiroween 2026: ideas, research and grades

Updated Nov 22, 2026 (competitor review in `docs/REVIEW.md`). Recommendation: **Ghost Operator** (Resurrection) plus the **Scam Watch** Kiro Crew app (separate repo, Best Kiro Crew App bonus).

## 1. Everyday annoyances researched (Nov 21 to 22, 2026, one pass, not deep)

| Pain | Evidence | Can a contest app fix it by Dec 4? |
|---|---|---|
| Scam calls and texts | About 2.1 to 2.5B robocalls a month in the US ([PIRG 2026](https://pirg.org/edfund/resources/ringing-in-our-fears-2026/), [CBS](https://www.cbsnews.com/news/robocalls-on-the-rise-heres-why)). About 1 in 3 Americans get a scam call daily, 1 in 5 a scam text (Pew, via CBS). H1 2026 average loss $3,973 per phone scam, $1,960 per text scam (FTC, via [ConsumerAffairs](https://www.consumeraffairs.com/news/robocall-scams-are-costing-consumers-more-in-2026-report-finds-102026.html)). Only about 42 to 44% of carriers finished anti-robocall tech (PIRG). | Yes for calls (see Ghost Operator). Texts can be reviewed, not intercepted. |
| Card on file across every site | 60% forgot at least one recurring payment; about 3 months to cancel ([Chase survey](https://media.chase.com/news/survey-from-chase-reveals), sponsor has an interest). About 30% of card details change each year (Visa, via [Checkout.com](https://www.checkout.com/blog/credit-card-account-updater)). | Partly: list subscriptions from a bank CSV. Rocket Money and bank apps compete. |
| Pollen and allergies | 2026 single-site study: apps disagree with measured counts ([summary](https://ivancevichmd.blogspot.com/2026/02/evaluating-concordance-of-pollen.html)). About 85 certified US counting stations ([WXYZ](https://www.wxyz.com/lifestyle/health/breaking-down-the-blind-spots-of-pollen-counting-as-we-kick-off-allergy-season)). | Medium: US data is sparse or paid. |
| Navigation closures not updating | 2026 Waze forum threads; Google Maps routed drivers through lawns after a BC closure ([report](https://supercarblondie.com/tech/google-maps-mistake-warning-canada-waze/)). | Hard: the data belongs to Google and Waze. |

## 2. Is Ghost Operator possible?

| Piece | Possible? | Notes |
|---|---|---|
| Screen calls on a real AT&T number | Yes | Silence unknown callers, then carrier no-answer forwarding `*61*<number>#` (undo `#61#`) to Ghost Operator. Codes from a 2020 [Smith.ai guide](https://smith.ai/blog/using-conditional-call-forwarding-your-smithai-num) and the [GSM code table](https://www.Wikipedia.com/wiki/Call_forwarding); **not checked against an AT&T page**. Whether a silenced iPhone call follows the forward is **not tested**. |
| Contacts and texts untouched | Yes | Contacts ring normally; text routing is not changed. |
| Caller ID verification rating | Yes, when present | Twilio sends `StirVerstat` only if the call carries SHAKEN headers ([Twilio](https://www.twilio.com/docs/voice/trusted-calling-with-shakenstir)). **On AT&T forwarded calls it was blank in our real phone test (2026-12-03)**; `ForwardedFrom` is reported missing in some cases ([issue](https://www.github.com/twilio/twilio-node/issues/948)). |
| Carrier, line type, caller name | Yes / partly | Twilio Lookup v2, about $0.008 line type and about $0.01 caller name (US only), [pricing](https://www.twilio.com/en-us/lookup/pricing), [caller name](https://twilio.com/docs/lookup/v2-api/caller-name). Prices **not confirmed** for this account. |
| "What area" | Partly | Only where the number was issued, never where the caller is. |
| Complaint history | Yes, free | [FTC DNC Reported Calls API](https://catalog.data.gov/dataset/do-not-call-dnc-reported-calls-data-api): number, date, subject, robocall flag, consumer city and state. Unverified reports. No age field. |
| Who the number was sold to (person) | **No** | Carriers do not reveal subscribers without legal process. |
| Hold music, voicemail, callback | Yes / likely | Twilio [`<Enqueue>`](https://www.twilio.com/docs/voice/twiml/enqueue) with `waitUrl`. A keypress during hold is **not confirmed** in Twilio docs; spike first. |
| Access code fast lane ("name or code?") | Yes | Keypad or spoken code via Twilio Gather; hashed codes, 3 tries, revoke and expiry. |
| AI asks screening questions | Yes | Simple first: turn-by-turn speech gathers from a fixed question bank. Real-time voice AI (e.g. Twilio ConversationRelay, **not checked**) only if the eval says it is worth it. |
| Text screening without opening links | Yes, on the screening number | Carrier texts cannot be forwarded, so only texts sent to the Ghost Operator number are screened. Links are read as text, never opened. |
| Texting back unknown senders | Yes, after approval | Any SMS sent to a US phone needs an approved A2P 10DLC campaign (or toll-free verification). Built behind a flag; live only for screening-plan owners once approved. |
| Alert the owner | Yes | Web push or email. Not SMS: sending texts needs [A2P 10DLC](https://www.twilio.com/docs/messaging/compliance/a2p-10dlc/direct-sole-proprietor-registration-overview) registration. |
| Block 100% of scams | No | No screen can, without blocking real people. Promise instead: every contact rings, every unknown caller is screened, and we publish false blocks and misses. |

Other carrier paths: an Android screening app ([CallScreeningService](https://developer.android.com/develop/connectivity/telecom/dialer-app/screen-calls), with the STIR verdict on Android 11+ [here](https://developer.android.com/develop/connectivity/telecom/dialer-app/prevent-spoofing)) is a stretch goal; porting the number to Twilio or Google Voice gives full control, including texts, but is a product step after the contest.

Competition: Call.io (AI screening through conditional forwarding, the closest match, [App Store](https://apps.apple.com/us/app/-/id6754271278)); access codes on Panasonic, Bell, Telus and Xfinity call blockers; caretaker services such as teleCalm and Verizon's senior phone; Pixel Call Screen, Samsung S26, iPhone Screen Unknown Callers (iOS 26), Google Voice, Robokiller and YouMail ([Google](https://support.google.com/phoneapp/answer/9118387), [Fox](https://www.foxnews.com/tech/make-unknown-callers-explain-why-theyre-calling)). Our angle: works for any phone and carrier, lets the owner see the facts and decide while the caller waits, caretaker view, explained decisions, local scam trends from Scam Watch, open source.

## 3. Grades (out of 10; feasibility = ships in Kiro by Dec 4)

| Idea | Impact | Innovation | Design | Presentation | Kiro depth | Feasibility | Grade |
|---|---|---|---|---|---|---|---|
| **Ghost Operator + Scam Watch Crew app** | 9 | 7 | 7 | 9 | 9 | 6 | **A-** |
| Ghost Operator alone (lookup, hold, owner review) | 9 | 6 | 7 | 9 | 7 | 7 | B+ |
| Ghost Operator v1 (auto-screen only) | 9 | 4 | 7 | 8 | 7 | 7 | B |
| Graveyard Shift (business night receptionist, archived in docs/archive) | 8 | 4 | 7 | 8 | 7 | 8 | B- |
| Scam Seance (paste a text; now Ghost Operator's text review) | 8 | 3 | 6 | 7 | 7 | 9 | C |
| Ghost Charges (subscriptions from a bank CSV) | 7 | 4 | 8 | 7 | 7 | 8 | C+ |
| Ghost Page (Wayback site resurrection) | 6 | 7 | 7 | 6 | 7 | 6 | C+ |
| Hay Fever Haunt (pollen trigger diary) | 6 | 6 | 6 | 6 | 7 | 5 | C |
| Bones (WebXR Skeleton Crew) | 4 | 7 | 6 | 7 | 7 | 4 | C- |
| Navigation closure fixer | 7 | 5 | 5 | 5 | 7 | 2 | D |

Scores are judgment calls, not measurements. Innovation scores were lowered on Nov 22 after the competitor check in `docs/REVIEW.md`.

## 4. Recommendation
Ghost Operator in **Resurrection** (the switchboard operator who decided which calls to connect, rebuilt as an AI), with bonus entries: Best Startup Project (GG Software Labs), Best Kiro Crew App (Scam Watch, separate repo), Best Demo, Blog, Social Blitz. How Kiro is used: `docs/KIRO-STRATEGY.md`.

Biggest risks: the AT&T forwarding spike, Twilio costs on a public demo, and Kiro Crew running on a 7.9 GB PC.
