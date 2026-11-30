# Devpost draft (updated Nov 29, 2026)

Drafted by Claude Code from the repo and `docs/KIRO-LOG.md`. Tony rewrites it in his own words before submitting, and updates it as the build moves. Only claim what is built and shown in the video. Items marked **[not built yet]** must be removed or finished before Dec 4.

## Project name
Ghost Operator

## Tagline
The switchboard operator, resurrected: an AI that screens the calls you don't want, on the phone you already have.

## Category
Resurrection. Bonus entries: Best Startup Project (GG Software Labs), Best Kiro Crew App (Scam Watch), Blog, Social Blitz. Best Demo is automatic.

## Inspiration
About 2 billion robocalls hit US phones every month, and people who lost money to a phone scam in early 2026 lost about $3,973 each ([PIRG](https://pirg.org/edfund/resources/ringing-in-our-fears-2026/), [ConsumerAffairs](https://www.consumeraffairs.com/news/robocall-scams-are-costing-consumers-more-in-2026-report-finds-102026.html)). You still can't ignore unknown numbers, because it might be the doctor, the school or a new customer. Switchboard operators used to decide which calls got through, and old landlines let family dial a code to ring through. We brought both back.

## What it does
Status as of Nov 29: built and tested in simulation; no real call made yet. Mark each line true only after the phone test and the video show it.
- **Your contacts ring like always.** Unknown callers are silenced on your phone, and your carrier forwards them to Ghost Operator. **[built: task 5; not yet tested on a real phone]**
- **"May I have your name, or your access code?"** Family and clients with a code ring straight through; everyone else answers a few short questions. **[built: tasks 2 and 5; not yet tested on a real phone]**
- **The rules decide, with reasons.** Allow list, block list, failed caller ID plus FTC complaints, pressure tactics (gift cards, wire transfers, one-time codes), dodging the questions, spoofing signals. Every decision shows plain-language reasons. **[built]**
- **You decide while they hold**, from a review card with the evidence; no answer in 45 seconds and clear rules decide. **[review card built; owner alerts are task 6.5, see docs/AUDIT-2026-11-29.md]**
- **Confuse and report:** a decoy keeps high-confidence scammers busy for up to 10 minutes, and a ready-to-file FTC report is one tap away (you submit it yourself). **[built; decoy not yet tested on a real phone]**
- **Texts:** links are read as text and never opened. **[built]**
- **Scam network:** installs share small signals through the Scam Exchange, which has an MCP server. **[built]**
- **Scam Watch (Kiro Crew):** **[not built: planning docs only]**
- **Your own voice for the decoy, opt-in:** after a spoken consent, you record short phrases live on the owner page and the decoy plays them; delete everything with one button. **[built: task 13; not yet tested on a real phone]**

## How we built it (the Kiro write-up so far)
- **Spec-driven development.** One feature spec (`.kiro/specs/ghost-operator`) with EARS requirements ("WHEN ... THE SYSTEM SHALL ..."), a design and a task list. Kiro implemented tasks one at a time, each ending with `npm run gate` (typecheck, tests, build). The first spec draft was written outside Kiro (disclosed below) and then executed in Kiro.
- **Kiro CLI, headless.** Tasks 1 to 3 ran through `kiro-cli chat --no-interactive`, one task per run, with the task prompt pointing at the spec and steering. Kiro installed dependencies, wrote code and tests, ran the gate itself, fixed failures and marked tasks done.
- **Steering.** Always-on files (product, tech, structure, testing) and file-matched files (grounding rules for the engine; the switchboard UI rules for web files). In a check run, Kiro correctly reported which files were loaded and restated the product rules.
- **Property-based tests.** Kiro wrote fast-check properties tied to requirements, for example "an allow-listed number always connects", "a pressure phrase never connects", "no access code value ever appears in logs or the review card".
- **Honest evals.** Kiro built 58 scripted callers and a scoring script. Today: 0 of 29 real callers blocked, sent to voicemail or challenged; 20 of 29 scams caught; the 9 missed are soft pitches, one bot that passes the keypad question and one spoofed carrier call, and they are held for the owner, not connected. Kiro reported these gaps instead of tuning rules to hide them.
- **Bugfix spec.** Claude Code re-ran a property test Kiro had passed and found it failed about 1 run in 2 (a text holding an access code twice kept the second copy). Kiro fixed it through a bugfix spec with a regression test that failed first; the property then passed 30 of 30 runs.
- **Not used yet** (fill in only if they happen): Kiro IDE spec tools (Analyze Requirements, Sync Files), agent hooks, custom agents and sub-agents, MCP, Kiro Crew, Kiro powers, vibe-mode comparison.

## Challenges
- Kiro's free plan ran out partway through task 14, so the build paused until we upgraded to Kiro Pro.
- Phone networks: forwarded calls may not carry caller ID verification; we test this on a real AT&T line first (`docs/PHONE-TEST.md`).
- Being fair: relay calls for deaf callers, text-to-speech users and people who stutter can look "bot-like", so the bot check never blocks on its own and those callers are part of the test set.

## What we learned
- Most scam calls now start inside the US on rented, cycled numbers, so a verified caller ID is not proof of safety (`docs/SCAM-TACTICS.md`).

## What's next
A real-phone test on the AT&T line and the Scam Watch Crew app.

## Built with
Kiro (CLI, spec, steering), TypeScript, Node.js, Vite, Vitest, fast-check. Twilio Voice and Lookup, FTC Do Not Call API, Playwright, the MCP TypeScript SDK. Render (planned deploy).

## Disclosure
Claude Code (Anthropic) drafted the planning docs, steering notes, the first spec draft and research notes, and relayed task prompts to the Kiro CLI, re-ran the tests and committed Kiro's work. All application code and tests were written by Kiro. Every non-Kiro contribution is listed in `docs/KIRO-LOG.md`.
