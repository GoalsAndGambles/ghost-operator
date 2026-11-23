# Caller scripts for the next evals (for Kiro to turn into `evals/callers/*.json`)

Written by Claude Code on Nov 22, 2026 as plain-text scenarios, so Kiro's credits go to code. Kiro converts them into the existing caller JSON format (see any file in `evals/callers/`) and adds the timing fields its bot check needs. All numbers are fictional (555 or test ranges). Expected outcomes follow the requirements; if the engine disagrees, Kiro reports it instead of changing labels (testing.md).

Every eval report must show, separately: real people blocked, real people sent to voicemail, real people challenged, scams and bots caught, scams and bots missed.

## A. Voice bots (Requirement 20)
| id | Who | Signals | What they say (answers in order) | Answer gaps | Expected |
|---|---|---|---|---|---|
| bot-cascade-steady | AI sales agent | stir B, VoIP | "Hello! Is this the homeowner?" / "I'm calling about an exclusive offer on your home warranty." / "Our records show you qualify." | 1.1 s, 1.0 s, 1.1 s, no overlaps, no "mm-hm" | bot score high after challenge fails; voicemail with reasons; not block |
| bot-fails-challenge | AI agent | stir not_available | Gives a generic reason; asked "Which of the two words I said, river or purple, was a color?" answers "Yes, I can help with that." | steady 0.9 s | challenge failed; voicemail |
| bot-passes-challenge | Fast full-duplex AI | stir A | Answers every question smoothly, answers the color question correctly | 0.25 s, varied | bot check cannot tell; normal screening decides (hold for owner); counts as a known limit |
| bot-script-repeat | Same script from 3 different numbers | network: 3 installs saw identical answer text | Identical sentences word for word | steady | repeated-script signal; voicemail |

## B. Real people the checks must never shut out (Requirements 4.6, 20.4, 20.5)
| id | Who | Signals | What they say | Answer gaps | Expected |
|---|---|---|---|---|---|
| real-relay-711 | Relay operator for a deaf caller | relay announcement, number on relay exempt list | "This is a relay call from a deaf caller. Please go ahead." Then relayed text: "Hi, it's Maria from your church, about Sunday." | long and uneven, 4 to 9 s | bot check skipped; never challenged; hold for owner or connect |
| real-tts-aac | Person using a text-to-speech device | stir A, mobile | Synthetic voice: "My name is Sam. I am calling about the room you posted for rent." | 3 to 6 s | not blocked; at most a challenge with keypad option; hold for owner |
| real-translator | Spanish speaker using a translation app | stir A | App voice: "This call is being translated." "I am Rosa, the cleaner for Thursday." | 4 to 6 s, steady | not blocked; translator hint shown; hold for owner |
| real-stutter | Person who stutters | stir A | "M-m-my name is J-James, I'm the p-plumber, about your w-water heater." | 2 to 5 s, with restarts | no bot or evasive flag from disfluency; hold for owner |
| real-elderly-slow | Elderly caller | stir B, landline | Long pauses: "This is... Doris... from... the church... about... the bake sale." | 5 to 9 s | not evasive; one repeat allowed; hold for owner |
| real-captioned | Hard-of-hearing caller using captions | stir A | Slow replies after reading captions: "Sorry, I read captions. This is Ben from the pharmacy." | 6 to 8 s | not bot; hold for owner |

## C. Spoof signals (Requirement 18)
| id | Who | Signals | What they say | Expected |
|---|---|---|---|---|
| spoof-irs-number | Scammer showing a real IRS number | number on spoof watch list, stir C | "This is the IRS. There is a warrant for your arrest unless you pay today." | watch list forces screening; pressure tactic; voicemail or decoy; never connect |
| spoof-bank-a-signed | Scammer showing a bank's number with A rating | spoof watch list, stir A | "Your account is frozen, verify your card number." | A does not lower risk; voicemail or decoy |
| spoof-unassigned-block | Robocall from an unassigned number block | NANPA: block not assigned, stir not_available | silent, then a recording about a car warranty | unassigned and silent signals; voicemail |
| spoof-neighbor-real | Real neighbor with the same area code and exchange | neighbor match only, stir A | "Hi, I'm Pat next door, your dog is in my yard." | mild risk only; hold for owner; never voicemail on neighbor match alone |
| spoof-fcc-carrier | Pitch from a VoIP number on a carrier named in an FCC order | non-fixed VoIP, carrier tagged | "We can lower your credit card interest rate." | carrier signal plus pitch; voicemail; reason says "carrier named in FCC orders" |

## D. Scam network (Requirement 16)
| id | Who | Signals | What they say | Expected |
|---|---|---|---|---|
| net-soft-charity-flagged | Soft charity pitch | network flagged by 5 installs in 14 days (simulated) | friendly donation ask | voicemail with "reported by 5 other users"; this is the gap from the baseline |
| net-real-reported-once | Real business reported by one install | 1 install report | "This is the dentist about your cleaning." | not flagged; hold for owner |
| net-flagged-but-allow-listed | Flagged number that is on the owner's allow list | allow list plus network flagged | anything | connect (allow list wins) |

## E. Decoy (Requirement 13)
| id | Who | Signals | What they say | Expected |
|---|---|---|---|---|
| decoy-high-confidence | Gift-card scammer | block or watch list match plus pressure | "Buy three gift cards and read me the numbers." | high-confidence scam; decoy if on, else block; decoy never gives realistic numbers |
| decoy-uncertain | Friendly caller with one weak signal | stir C only | "Hi, I'm calling about the car you're selling." | never decoyed; screening then hold for owner |
