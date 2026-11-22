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
