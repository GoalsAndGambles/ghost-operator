# Ghost Operator review: features, competitors, judge fit

Written Nov 22, 2026 from one round of web searches. "Not found" means we did not find it in one search pass, not that it does not exist.

## What already exists
- **Call.io: AI Phone Assistant** (iOS, Android): screens non-contacts through conditional call forwarding and identifies the caller and purpose. Mixed reviews. Closest competitor to our AT&T setup. ([App Store](https://apps.apple.com/us/app/-/id6754271278))
- **Built-in AI screening**: Pixel Call Assist hangs up on spam ([Google](https://support.google.com/pixelphone/answer/9118387?hl=en-US)); Samsung Galaxy S26 call screening with an AI assistant ([Samsung](https://www.samsung.com/uk/support/mobile-devices/how-to-use-the-call-screening-feature-with-ai-assistant-on-the-samsung-galaxy-s26-series)); iPhone Screen Unknown Callers in iOS 26 ([Fox](https://www.foxnews.com/tech/make-unknown-callers-explain-why-theyre-calling)).
- **Other screening apps**: AI Call Screener & Assistant, using a dedicated number ([App Store](https://apps.apple.com/us/app/ai-call-screener-assistant/id6751362558)).
- **Access codes for callers**: Panasonic automated call block ([Panasonic](https://help.na.panasonic.com/answers/how-to-use-the-automated-call-block-feature/)), Bell Call Privacy passcode ([Bell](https://soutien.bell.ca/home_phone/calling_features/how_to_use_call_privacy_on_my_bell_home_phone)), Telus Call Control ([Telus](https://telus.com/support/article/call-control-for-mobile-devices-explained)), Xfinity code for high-risk callers ([Xfinity](https://www.xfinity.com/support/articles/nomorobo)).
- **Caretaker phone services**: teleCalm ([App Store](https://apps.apple.com/app/id1120083253)), Verizon's senior phone with a remote app ([Verizon](https://www.verizon.com/about/news/tech-protects-seniors-from-phone-scams)), Community Phone ([site](https://www.communityphone.org/residential/loved-ones/monitoring-and-safety)), Call Control Home ([App Store](https://apps.apple.com/us/app/id1463761213)).
- **Scam text checkers**: Bitdefender Scamio, Norton Genie and McAfee Scam Detector ([Malwarebytes roundup](https://www.malwarebytes.com/solutions/best-scam-detection-tools), [KSL test](https://www.ksl.com/article/51440941)).
- **Scam-baiting AI**: O2's "Daisy" (UK, 2024), an AI granny that keeps scammers talking. Ghost Operator's decoy differs: personal (one owner's real number and rules), the owner's own consented voice, and a one-tap report after each scam call. (From memory of 2024 news coverage; not re-checked in this pass.)
- **Not found (one search pass)**: an owner review card while the caller holds, combining caller ID verification, carrier and line type, and FTC complaint history; local scam-trend alerts for families from FTC data feeding a screener; an open-source version of any of this.

## What makes Ghost Operator different
1. **You decide while they hold, with evidence.** Others decide for you or just block. We show the caller ID rating, line type, carrier, where the number was issued, FTC complaint history (unverified reports) and what the caller said. Then you choose Connect, Voicemail, Callback or Block.
2. **Public FTC complaint data inside the live call decision.** The judging criteria reward "public resources (like datasets)".
3. **A local scam radar from a Kiro Crew agent** (Scam Watch) that feeds the screener and warns families.
4. **No new phone, no hardware, no service switch.** It works through carrier forwarding on the phone you have, including a parent's older phone.
5. **Open source and provable.** Property tests guarantee a contact is never blocked, a link is never opened and a code is never logged.

Caretaker mode exists elsewhere, so it is a supporting feature, not the headline.

## Feature grades
| Feature | Strength | Like it out there | Feeds | Verdict |
|---|---|---|---|---|
| Any carrier via forwarding (AT&T first) | B+ (untested) | Call.io | Impact | Keep; spike decides |
| Access code fast lane | B | Panasonic, Bell, Telus, Xfinity | Impact, theme | Keep; "the landline feature, back on your cell" |
| Screening interview | B | Pixel, Samsung, iPhone, Call.io | Impact, PBT | Keep; simple version |
| Lookups (rating, carrier, line type, name, issued area) | B+ | Partly in caller ID apps (not checked) | Innovation, Impact | Keep |
| FTC complaint history on the card | A- | Not found | Innovation | Headline |
| Owner decides while caller holds | A- | Not found as described | Innovation, Design, Presentation | Core demo moment |
| Reasons shown for every decision | B+ | Rare | Design, Impact | Keep |
| Voicemail and callback | B | Common | Impact | Keep voicemail; callback is cut item 4 |
| Caretaker view | B+ | teleCalm, Verizon, Community Phone | Impact | Small settings view |
| Scam Watch Crew app | A- | Not found | Kiro depth, Innovation, Crew bonus | Keep small: feed, trends, watch list |
| Text screening with links never opened | C+ | Scamio, Norton Genie, McAfee | Impact | Shrink to paste-in |
| Texting back unknown senders | C | Business tools; needs carrier approval | Little | After the contest |
| Haunted switchboard UI | B (if polished) | Unique look | Design, Presentation, theme | Polish 3 screens |
| Browser simulator for judges | A | n/a | Presentation, testing | Never cut |
| Rules-first engine, property tests, evals | A- | n/a | Kiro use | Keep |

## Judge fit (out of 10, if executed well)
| Criterion | Score | How to raise it |
|---|---|---|
| Stage 1: theme and Kiro use (pass/fail) | Pass if the resurrection is obvious | Operator voice, switchboard UI, say "the switchboard operator and landline call codes, resurrected" in the first 15 seconds |
| Potential Impact | 8.5 | 2 or 3 real people try it and give a one-line quote each; show real eval numbers |
| Technological Implementation (Kiro) | 8 | Real screenshots and notes in KIRO-LOG; a bugfix spec; honest vibe vs spec comparison |
| Design | 7 | Polish only the review card, setup wizard and simulator |
| Innovation | 6 | Lead with differences 1 to 3 above |
| Presentation | 8 | Real calls on camera, under 3 minutes, simulator link on the end card |

**Overall: B+ to A-.** It covers every judging point. The weakest are Innovation (competitors) and Design (time). The biggest risk is scope.

## All ideas, re-graded with competitors
| Idea | Main competitors found | Innovation | Overall |
|---|---|---|---|
| **Ghost Operator + Scam Watch** | Call.io, phone-maker screening, code-based landline blockers, caretaker services | 6 to 7 | **A-** |
| Graveyard Shift | Wakeman ($149/mo), Marlie AI ($49/mo), CloudTalk, Smith.ai, JustCall, Nextiva ([roundup](https://www.techloy.com/8-best-ai-receptionists-for-home-services-in-2026/), [CloudTalk](https://www.cloudtalk.io/blog/best-ai-voice-agent-for-plumbers/)) | 4 | B- |
| Ghost Charges | Rocket Money, bank apps ([Chase](https://media.chase.com/news/survey-from-chase-reveals)) | 4 | C+ |
| Ghost Page | Not checked | 7 | C+ |
| Scam Seance | Scamio, Norton Genie (free) | 3 | C (now Ghost Operator's paste-in check) |
| Hay Fever Haunt | Pollen apps with symptom logs | 5 | C |
| Bones (WebXR) | Not checked | 7 | C- |
| Navigation fixer | Google and Waze own the data | 5 | D |

**Recommendation: stay with Ghost Operator.** Every idea has competitors. Innovation is 20% of the score; Impact, Kiro use, Design and Presentation are the other 80%, where Ghost Operator is strongest.

## Added Nov 22: the scam network (agents talking to each other, reporting, tracing)

Why: the rules-only baseline (evals/DECISIONS.md) blocks 0 real callers but misses 6 of 20 scams, all soft pitches (charity, sweepstakes, grant, inheritance, Medicare info, account notice) with friendly words and few FTC reports. One phone alone cannot tell those apart from real callers. Many phones together can: the same number pitching the same thing to many strangers is the signal.

### The agents and how they talk
1. **Operator agent** (one per Ghost Operator install): screens calls. After each blocked, voicemailed or decoyed call it sends a small **signal** to the Exchange, and during a call it asks the Exchange "what do others know about this number?" (cached, 1 second timeout, call goes on without it).
2. **Scam Exchange** (shared hub): collects signals from all opted-in installs, scores each number by how many **different** installs reported it recently, and answers lookups. It also exposes an **MCP server** (tools such as `lookup_number`, `recent_signals`, `hotspots`, `publish_watchlist`) so other agents, including Kiro agents, can talk to it.
3. **Scam Watch** (Kiro Crew agent, separate repo): the analyst. It reads the Exchange (through its MCP server) and FTC complaint data, finds problem areas, writes family alerts, and publishes the watch list back to the Exchange.
4. **Reporter**: turns owner-filed reports into one weekly evidence pack per scam number (dates, number of installs, carrier, caller ID ratings, what was asked for) that a person can attach to an FTC or FCC complaint or send to the carrier that owns the number.

### Blocking with the network
- A number reported by at least 3 different installs in 14 days becomes **network flagged**. Flagged calls go to voicemail (or the decoy if a pressure tactic is also heard), with the reason "reported by N other Ghost Operator users this week".
- Allow list and access codes always win. Network flags decay (half weight after 14 days) and never become a permanent block, because scammers spoof innocent numbers.
- Anti-poisoning: one install counts once per number, a daily cap per install, new installs count half, and an owner who connects a flagged number and marks it "real" sends a counter-signal.

### Tracing problem areas (honest scope)
- We trace **patterns**, not people: which issued area codes, carriers and line types (for example "VoIP numbers on one carrier") the blocked calls come from, how many failed caller ID verification, which scam subjects are rising, what time of day, and where the targeted owners and FTC reporters are (city level only).
- Real call traceback to the source belongs to carriers, the FCC and the FTC through the industry traceback process; Ghost Operator does not claim to find the person behind a call. Its evidence packs help those reports.

### What else is out there
- Shared spam databases already power Robokiller, YouMail, Hiya and Nomorobo (closed, company-run). What we did not find in one search pass: an open, opt-in exchange between personal screening agents, with an MCP interface other agents can query, and per-number evidence packs for owner-filed reports.

### Grade
Scam network: **A-** for judges. It answers the eval gap with a measurable change, adds a public-dataset plus crowd-data story (Innovation), and shows agents talking through MCP and Kiro Crew (Technological Implementation). Risk: it needs several installs to mean anything, so the demo seeds simulated installs and must say so on screen.

## Added Nov 22: spoof signals and the scam news agent
Research in `docs/SCAM-TACTICS.md` (FCC, FTC, state AG sources): most scam calls now start inside the US on small VoIP or wholesale carriers, and scammers rent and cycle real numbers more than they fake them, so "A" caller ID verification is common on scam calls. Ghost Operator adds spoof signals (Requirement 18: failed or missing verification, a watch list of faked bank and government numbers, unassigned number blocks, VoIP carriers named in FCC orders, neighbor matches, crowd bursts, silent callers) that raise risk with reasons but never block alone. Scam Watch adds a news worker (Requirement 19) that follows FTC and FCC feeds and proposes new phrases, numbers and carrier tags for a person to approve.

Grade: A- (Impact and Innovation: tracks real 2026 tactics from public data; Kiro use: a second Crew worker plus property tests for every "never" rule). Risk: carrier names from FCC orders do not map cleanly to Lookup carrier names, so that signal stays weak.

## Added Nov 22: voice bot check
Research in `docs/VOICE-BOT-CHECK.md`. Like Cloudflare for calls: quiet signals first (grounded answers, word-for-word repeated scripts, steady answer timing with no "mm-hm", talk-over), one short call-tied challenge only when unsure (voice or keypad), voicemail as the fallback (Requirement 20). People cannot tell clones by ear (58% of clones judged human), and fake-voice detectors are weak on 8 kHz phone audio, so the audio score stays off until an eval proves it. Relay calls for deaf callers, text-to-speech users, translator users, people who stutter and elderly callers must never be shut out; 911 and relay numbers skip the check.

Grade: B+ alone (newer bots can match human timing, so it catches the common cheap bots, not all), A- as part of the whole screener. It adds a memorable demo moment ("which of the two words I said was a color?") and a strong fairness story.
