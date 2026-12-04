# Devpost submission text (as submitted, Dec 4, 2026)

The public project story on Devpost. Kept here so the claims can be checked against the code.

## Call it: +1 469-807-8709
It is a real, live Ghost Operator line. Play a scammer ("This is Medicare, your benefits are suspended") or a real caller ("Hi, it's Dr. Lee's office") and hear how it handles you. You will not reach a person: the owner gets an alert and decides, and if nobody decides you go to voicemail. No phone handy? Open the owner desk with demo data at https://ghost-operator-rk7r.onrender.com/owner.html?demo=1 or play scam calls in the simulator at https://ghost-operator-rk7r.onrender.com/simulator.html

## Try every feature yourself (no login)
| Feature | How to see it |
|---|---|
| A real line that screens for you | Call **+1 469-807-8709** |
| Scams never ring your phone | https://ghost-operator-rk7r.onrender.com/simulator.html, tap **Hard scam** |
| You decide while a real caller holds | https://ghost-operator-rk7r.onrender.com/owner.html?demo=1, Recent calls, **Try a made-up call** |
| Voice clones with a leaked code stopped | Simulator, tap **Leaked code** |
| Live call guard | Simulator, tap **Friendly at first** |
| Link guard | Simulator, tap **Tap a lookalike link** |
| One-time access codes | Desk demo, **Make a one-time code** |
| Built for a grandparent | Open the desk demo on your phone |
| Practice spotting scams | https://ghost-operator-rk7r.onrender.com/practice.html |

The full tour with why each one matters: [docs/JUDGES.md](https://github.com/GoalsAndGambles/ghost-operator/blob/main/docs/JUDGES.md)

## Inspiration
About 2 billion robocalls hit US phones every month, and people who lost money to a phone scam in early 2026 lost about $3,973 each ([PIRG](https://pirg.org/edfund/resources/ringing-in-our-fears-2026/), [ConsumerAffairs](https://www.consumeraffairs.com/news/robocall-scams-are-costing-consumers-more-in-2026-report-finds-102026.html)). You still can't ignore unknown numbers, because it might be the doctor, the school or a new customer. Switchboard operators used to decide which calls got through, and party lines let family dial a code to ring through. Ghost Operator resurrects both, on the phone and number you already have.

## What it does
- **Your contacts ring like always.** Unknown callers are forwarded by your carrier to Ghost Operator.
- **"Number, please?"** Family and clients with an access code ring straight through. Everyone else answers a few short questions: who they are and why they are calling.
- **The rules decide, with reasons.** Allow and block lists, failed caller ID plus FTC complaints, pressure tactics (gift cards, wire transfers, one-time codes, "keep this between us"), dodging the questions, spoofing signals. Every decision shows plain reasons, and every sentence the owner sees is built from engine facts and re-checked. No model writes it.
- **You decide while they hold.** A real-sounding caller is put on hold and you get an alert email with five plain cards: what happened, what we found, where the number is listed, what you can do, and how to know the alert is really from us. Do nothing and they go to voicemail. You can also text BLOCK, ALLOW, VOICEMAIL, CONNECT or CODE with the 5 letter reference back to the line (built and tested with signed requests; not yet tried from a real phone).
- **Scammers get stalled and reported.** A high-confidence scam never rings your phone. The decoy keeps it busy for a capped time, and a ready-to-file FTC report is one tap away (you submit it yourself).
- **Codes bots cannot grind.** 3 wrong codes lock that number for a day, 10 wrong codes across all numbers in an hour pause code entry for everyone, and one-time codes (for the plumber or a new caregiver) work once and expire.
- **Built for a grandparent.** Every page is light, with large sans text (18 to 20 px), big tiles and buttons, and the answer first: the verdict word, one reason and the next step fit on the first phone screen. Phone numbers read (404) 555-0155 and times read "Today 3:24 AM". axe-core finds no violations on the desk and landing pages at 375 and 1280 px on the new look.
- **Also:** text and email checks (links are read as text and never opened), a link guard, spot-the-scam practice, a live call guard (opt-in), a trusted contact (opt-in), the owner's own recorded voice for the decoy (opt-in, with spoken consent), and a shared scam network with an MCP server.
- **Safe to call.** 60 screened calls an hour line wide, 10 an hour and 20 a day per number, capped call and decoy lengths, capped alerts, and a spend alarm. Unsigned webhook requests get a 403.

## Tested on the real phone line
On Dec 2, 2026 a forwarded call on a real AT&T line reached the Twilio number (caller number, city and state arrived; no caller ID rating). On Dec 3, 2026 `npm run live-calls` had Twilio place scripted test calls into +1 469-807-8709 (no person held a phone): a good access code rang straight through, a one-time code worked once and was refused the second time, a scam caller was rated likely scam and never connected, a held caller produced a delivered alert email, and 3 wrong codes were counted toward the 24 hour lock. **Not yet tested on a real call:** the decoy, push alerts, owner text commands from a real phone, and the global code pause.

## How we built it with Kiro
Every feature started as a requirement in the Kiro spec and every claim below has a file behind it in the repo.

- **Spec-driven development.** One feature spec (`.kiro/specs/ghost-operator`): 46 requirements with acceptance criteria in EARS form ("WHEN ... THE SYSTEM SHALL ..."), a design, and 384 tasks and subtasks done (1 open: the real-phone spike for two settings). Two bugfix specs (`bugfix-code-redaction`, `bugfix-partial-order`) each started with a test that failed on the bug. Compared with vibe coding, the spec kept a headless agent on one task for long runs without drifting, and every task ended on the same gate.
- **Kiro CLI, headless.** Every task ran through `kiro-cli chat --no-interactive`, one task or one bugfix per run, with the prompt pointing at the spec and steering. Kiro wrote the code and the tests first, ran the gate itself and fixed its own failures. 65 sessions are logged in `docs/KIRO-LOG.md`.
- **Custom agents.** Three agents in `.kiro/agents`, each with its own prompt and write permissions: **telecom-builder** (telephony and tests only), **scam-analyst** (engine, evals and tests only) and **security-reviewer** (read-only). The reviewer caught a late speech result that could skew the next answer on a live call; telecom-builder fixed it through the `bugfix-partial-order` spec.
- **Agent hooks.** Four hooks in `.kiro/hooks`: engine tests on save, a wording check on save (no em dashes, never "calling from"), the full gate before a task is done, and a security review before commit. The agent configs also run a text check on every write and the gate when an agent stops, so an agent cannot finish on a failing gate.
- **Steering.** Six steering files: always-on product, tech, structure and testing rules, plus file-matched grounding rules for the engine and switchboard UI rules for web files. What mattered most: rules written as hard limits with the reason ("never block on the bot score alone, because relay callers and people who stutter can sound bot-like"). When the owner said the dark theme was hard for seniors to read, we rewrote the UI steering to the owner's light design and Kiro rebuilt every page in two runs, with tests that fail on any dark page or serif font.
- **Property-based testing.** fast-check properties tied to requirements: an allow-listed number always connects, a pressure phrase never connects, an access code never appears in anything stored. A property that had passed failed when re-run; its counterexample (a code appearing twice in one text) became the first bugfix spec.
- **MCP.** Kiro built an MCP server for the Scam Exchange (`lookup_number`, `recent_signals`, `hotspots`, `publish_watchlist`). We also connected Figma's MCP server and installed the Figma power; file creation failed on our plan, so it produced no design output, and we say so.
- **Honest evals.** Scripted callers plus holdout sets written before any rule change. 0 real callers blocked on every set (with the simulated scam network on, 1 real caller is sent to voicemail). When a soft-scam rule sent real labs and banks to voicemail, the holdout showed it and the rule was tightened.
- **The gate.** 2,310 tests (unit, property, telephony with signed simulated Twilio requests), 232 end-to-end tests, a secret scan and a dependency audit.

## Challenges
- Phone networks: forwarded calls arrive with the city and state but no caller ID verification rating, so the card says "Caller ID check: Not checked" and never claims a pass.
- Being fair: relay calls for deaf callers, text-to-speech users and people who stutter can look "bot-like", so the bot check never blocks on its own and those callers are in the test set.
- Text alerts to the owner need carrier registration (A2P 10DLC), so Ghost sends alerts by email and push and accepts the owner's text commands in.

## What we learned
Most scam calls now start inside the US on rented, cycled numbers, so a verified caller ID is not proof of safety. A spec with hard limits and reasons beats clever prompts.

## What's next
Test the decoy on a real call, register for owner text alerts, and Scam Watch: an agent that reads FTC and FCC scam alerts and proposes new rules for the owner to approve.

## Disclosure
Claude Code (Anthropic) drafted the planning docs, steering notes, the first spec draft and research notes, relayed task prompts to the Kiro CLI, re-ran the tests and committed Kiro's work (so commits carry a Claude Code co-author line), and made non-code edits: image assets, docs, README and steering. All application code and tests were written by Kiro. Every non-Kiro contribution is listed in `docs/KIRO-LOG.md`. The prior art we know of (O2's Daisy decoy) is disclosed in the repo.
