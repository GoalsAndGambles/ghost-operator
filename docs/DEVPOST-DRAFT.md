# Devpost draft (updated Dec 1, 2026)

Drafted by Claude Code from the repo and `docs/KIRO-LOG.md`. Tony rewrites it in his own words before submitting, and updates it as the build moves. Only claim what is built and shown in the video. Items marked **[not built yet]** must be removed or finished before Dec 4.

## Project name
Ghost Operator

## Tagline
The switchboard operator, resurrected: an AI that screens the calls you don't want, on the phone you already have.

## Category
Resurrection. Bonus entries: Best Startup Project (GG Software Labs), Blog, Social Blitz. Not entering Best Kiro Crew App (Scam Watch is not built). Best Demo is automatic.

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
- **A plain summary after every call or text:** four short parts in large type: what we found, what we did, what you should do, what happens next. Every sentence is filled from engine facts and re-checked; no model writes it. **[built: task 20; tested in simulation; not yet tested on a real phone]**
- **Live call guard, opt-in:** after you take a call, the same rules keep reading the caller's side as text. If a friendly caller turns to gift cards or secrecy, you get a warning with the exact words, the reason, and two buttons: "End the call" and "I know this caller". It never hangs up by itself. In our scripted tests it caught 9 of 10 mid-call scam asks and warned 0 of 53 ordinary real callers, and, after tightening, 0 of 10 honest callers who talk about money (it warned 3 before). On a new test set written before the change and then frozen, it warned 0 of 13 honest money calls and caught 10 of 13 scam asks. **[built: tasks 21 and 58; tested in simulation; not yet tested on a real phone]**
- **Trusted contact, opt-in:** one person you choose gets a short email when the guard warns or a high-risk caller is blocked: the time, a masked number and one line of reason. They must confirm first and can stop at any time. **[built: task 22; tested in simulation; no real email sent yet]**
- **Secrecy and fake emergencies:** "keep this between us" or "right now" together with a money ask is now a scam sign (6 of 7 on a new test set, up from 1 of 7, with 0 real callers affected). **[built: task 19]**
- **Three chances, and bots cannot grind codes:** a number gets 3 wrong codes a day across all its calls, then that number is screened like anyone else for 24 hours. 10 wrong codes in an hour from any mix of numbers pauses code entry for everyone (1 hour, then 4, then 24) and alerts the owner. New codes are 6 digits. A bot with unlimited phone numbers gets about 10 guesses a day. **[built: Requirements 35 and 36; tested in simulation]**
- **Two views of the owner desk:** a simple view for the older owner (seven big tiles: Recent calls, Verified family, Blocked calls, Make a one-time code, Check a link, Practice spotting a scam, Get help; a light high-contrast theme, 20px text, one plain status line, and the switch to the full view kept inside Profile behind one "Switch now?" question so it is not tapped by accident) and a full view for the family helper (numbers for today, 7 or 30 days, a protection grade from settings only, a chart, where calls came from, and on and off switches). Both read the same stored numbers. **[built: Requirement 37; checked with axe-core at phone and desktop widths]**
- **One-time codes:** the owner makes a code for one person (the plumber, a new caregiver) that works once and expires in 1 hour, 24 hours or 7 days, with a ready-to-send share line. **[built; tested in simulation]**
- **"Who called" summary** at the top of each call card: number, the city and state the carrier reports, forwarded from, line type, FTC reports, verdict, code result and the name the caller gave. **[built; city and state seen on a real forwarded call]**
- **Family phrase, opt-in:** a second layer behind the access code. If a caller with a valid code asks for money with secrecy or urgency, the operator asks a question only family can answer. Wrong twice goes to voicemail, never a block, and the card offers "Revoke this code". On a new test set of callers with a leaked code it stopped 8 of 9 scams; 0 real family callers who knew the phrase were affected, and 2 who forgot it went to voicemail by design. **[built: tasks 31 to 43; tested in simulation; not yet tested on a real phone]**
- **The call-back rule:** whenever a known caller asks for money, the summary says one thing: "Hang up and call them on the number you already have." **[built]**
- **A 2 minute pitch page** (`/pitch.html`): 11 animated scenes that run the real engine, with numbers generated from the repo. **[built]**
- **A call screen made for seniors:** the ghost answers first, then hands the call to you with one plain verdict ("Looks real", "Not sure", "Likely a scam") and big full width buttons. A scam heard mid-call takes over the whole screen with the exact words and "End the call". Texts get one screen with the red flags and a link that is never tappable. Body text 20 px, headings 32 px, buttons 64 px, every state told in words and a shape, 7 to 1 contrast, a "Larger text" switch. It is a web page opened from the alert, not the phone's own call screen. **[built: tasks 44 to 51; tested in simulation and a desktop browser at phone sizes; not yet tested on a real phone]**
- **The link guard ("the ghost checks this link first"):** every link Ghost Operator shows or sends opens a check screen first, with the site name in large type, a plain verdict and the red flags. Nothing is opened or fetched. Approve a site once and its links go straight through; lookalikes, short links and known scam sites can never be approved. A web app cannot catch link taps in other apps, and the page says so. **[built: task 52; tested in simulation]**
- **Spot the scam practice:** 8 rounds of real or scam with the real engine's answer and red flags, and the honest note when the ghost misses one too. **[built]**
- **Check an email:** paste an email and get one plain verdict; its links go through the link guard. On a new test set of 14 real and 15 scam emails it caught 13 scams, missed 2, and flagged 2 real emails (a water bill and a receipt). **[built; not connected to a real inbox]**
- **A monthly family report and a "who they say they are" filter** on the owner desk, counted only from stored calls, texts and checks. **[built]**
- **Your own voice for the decoy, opt-in:** after a spoken consent, you record short phrases live on the owner page and the decoy plays them; delete everything with one button. **[built: task 13; not yet tested on a real phone]**

## How we built it (the Kiro write-up)
Each line answers one of the contest's Kiro questions. Every claim has a commit, a file and a check behind it (`docs/KIRO-LOG.md`).

- **Kiro CLI, headless (IDE, CLI, Web, Crew).** Every task ran through `kiro-cli chat --no-interactive`, one task or one bugfix per run, with the prompt pointing at the spec and steering. Kiro wrote the code and tests, ran the gate itself and fixed its own failures. When a run stopped halfway, `kiro-cli chat --resume` finished it. Kiro IDE: [fill in only if Tony uses it for the hooks]. Kiro Crew: not used.
- **Spec-driven development.** One feature spec (`.kiro/specs/ghost-operator`): 20 requirements in EARS form ("WHEN ... THE SYSTEM SHALL ..."), a design and 17 tasks, all done except the real-phone test. Bugfix specs (`bugfix-code-redaction`, `bugfix-partial-order`, plus the soft-ask fix recorded in `evals/DECISIONS.md`) each started with a test that failed on the bug. Compared with vibe coding: the spec kept a headless agent on one task for long runs without drifting, and every task ended on the same gate. The first spec draft was written outside Kiro (disclosed below) and then executed in Kiro.
- **Custom agents.** Three agents in `.kiro/agents`, each with its own prompt, resources and write permissions. **telecom-builder** may write only telephony and tests; it wired the voice bot check into live calls. **scam-analyst** may write only the engine, evals and tests; it worked on the scams we missed. **security-reviewer** is read-only with exact shell commands. The reviewer found three real issues in telecom-builder's work, including late Twilio timing data that could push a real caller toward the bot challenge; telecom-builder fixed it through a bugfix spec.
- **Agent hooks.** In the agent configs: a text check on every file write (no em dashes, never "calling from"), the gate on stop (an agent cannot finish on a failing gate), engine tests after engine writes, and the git diff handed to the reviewer at start. Four IDE hooks in `.kiro/hooks`; the commit review hook now filters to real commits through a small script, after we saw it fire on every shell call.
- **Steering.** Always-on files (product, tech, structure, testing) and file-matched ones (grounding rules for the engine, switchboard UI rules for web files). What mattered most: rules written as hard limits with the reason ("never block on the bot score alone, because relay callers and people who stutter can sound bot-like").
- **Property-based testing.** fast-check properties tied to requirements: an allow-listed number always connects, a pressure phrase never connects, an access code never appears in anything stored. A property Kiro had passed failed about 1 run in 2 when re-run; its counterexample (a code appearing twice in one text) led to the first bugfix spec.
- **MCP.** Kiro built an MCP server for the Scam Exchange (`lookup_number`, `recent_signals`, `hotspots`, `publish_watchlist`). The workspace also connects Figma's MCP server (`.kiro/settings/mcp.json`). We tried to use it to capture the home page and the simulator page into a Figma file for design review. The server connected and answered, but file creation failed on our Starter plan with a View seat, so no page reached Figma. We did not fake it.
- **Kiro powers.** The Figma power is installed (`kiro-cli powers install figma`). It is installed and its tools load, but in this build it was only used to check the account and to try creating a file. That try failed (see MCP above), so the power produced no design output.
- **Honest evals.** 58 scripted callers plus two holdout sets written before any rule change. Today: 0 real callers blocked, sent to voicemail or challenged on every set (one known simulated-network case aside); scams caught 23 of 29 on the main set with the bot check, 3 of 8 and 4 of 5 on the holdouts. When the first soft-scam rule sent real labs and banks to voicemail, the second holdout showed it (7 of 7) and the rule was tightened to 0.

### Every feature, traced to Kiro
Each feature started as a requirement in the Kiro spec (`.kiro/specs/ghost-operator/requirements.md`), was split into tasks (`tasks.md`: 256 done, 1 open, the real-phone spike), and was built by a Kiro CLI run that wrote the tests first. Every run is a dated line in `docs/KIRO-LOG.md`. The steering files and hooks applied to every run.

| Feature | Spec requirement | Main test folders (written by Kiro) |
|---|---|---|
| Forwarded calls, number lookups, access code fast lane | 1, 2, 3 | `tests/telephony`, `tests/lookup`, `tests/engine` |
| Screening interview and the rules that decide, with reasons | 4, 5, 24, 25 | `tests/engine`, `evals` |
| Hold, owner review, voicemail, callback | 6, 7 | `tests/telephony`, `tests/owner` |
| Setup wizard | 8 | `tests/web`, `e2e` |
| Text screening | 9 | `tests/owner`, `tests/server` |
| Judge simulator and pitch page | 10, 26 | `tests/server`, `e2e` |
| Safety, privacy and cost limits | 11 | across all folders, plus property tests |
| Owner's own voice (opt-in) and the decoy | 12, 13 | `tests/decoy` |
| Report scammers | 14 | `tests/report` |
| Scam Exchange, network-aware decisions, problem areas | 15, 16, 17 | `tests/network` (and its MCP server) |
| Spoofing signals, voice bot check | 18, 20 | `tests/engine`, `tests/telephony` |
| Scam news agent | 19 | `tests/network` |
| Plain call summary, live call guard, trusted contact | 21, 22, 23, 34 | `tests/engine`, `evals/guard`, `evals/guard-holdout` |
| Family phrase behind the code | 27 | `tests/owner`, `evals` |
| Senior call screen | 28 | `tests/web`, `e2e` |
| Link guard, practice, check an email, monthly report, who they say they are | 29 to 33 | `tests/server`, `tests/owner`, `evals/email`, `e2e` |
| Codes bots cannot guess, one-time codes, caller summary | 35 | `tests/telephony`, `tests/engine`, `tests/owner` |
| Three chances per number, longer pauses, caller text check (off) | 36 | `tests/telephony`, `tests/engine` |
| Simple and full owner desk views, and one look across the app | 37, 38 | `tests/web`, `tests/owner`, `e2e/desk-views.spec.ts` |

## Our own check against the five judging criteria (not for Devpost)
| Criterion | Evidence | Still missing |
|---|---|---|
| Potential Impact | Sourced problem numbers; same phone, same number; 0 real callers blocked on 3 caller sets; report one tap from filing | One real call on video |
| Technological Implementation | Spec, steering, 3 custom agents with hooks that found and fixed real bugs, bugfix specs, PBT, an MCP server, a Kiro power | IDE hooks proven in the IDE; Figma actually used |
| Design | Story home page, verdict-first simulator, ghost guide lines, 404, reduced motion, works at 375 px | Contrast measured with a tool; the app icon in place |
| Innovation | Access codes against voice clones, consented own-voice decoy, shared scam network with an MCP server; prior art (O2 Daisy) disclosed | Show the own-voice decoy on a real call |
| Presentation | Shot list built from the judges' tips (`docs/SHOT-LIST.md`) | The video |

## Challenges
- Kiro's free plan ran out partway through task 14, so the build paused until we upgraded to Kiro Pro.
- Phone networks: on a real AT&T line, a forwarded call reached Ghost Operator, was screened, put on hold and the owner got the email alert (tested 2026-12-03). Twilio passed the city and state the carrier lists, but no caller ID verification rating, so on forwarded calls the card says "Caller ID check: Not checked" and never claims a pass.
- Being fair: relay calls for deaf callers, text-to-speech users and people who stutter can look "bot-like", so the bot check never blocks on its own and those callers are part of the test set.

## What we learned
- Most scam calls now start inside the US on rented, cycled numbers, so a verified caller ID is not proof of safety (`docs/SCAM-TACTICS.md`).

## What's next
A real-phone test on the AT&T line, then Scam Watch: an agent that reads FTC and FCC scam alerts and proposes new rules for the owner to approve.

## Built with
Kiro (CLI, specs, bugfix specs, steering, custom agents, hooks, MCP, Figma power), TypeScript, Node.js, Vite, Vitest, fast-check. Twilio Voice and Lookup, FTC Do Not Call API, Playwright, the MCP TypeScript SDK. Render (planned deploy).

## Disclosure
Claude Code (Anthropic) drafted the planning docs, steering notes, the first spec draft and research notes, and relayed task prompts to the Kiro CLI, re-ran the tests and committed Kiro's work. All application code and tests were written by Kiro. Every non-Kiro contribution is listed in `docs/KIRO-LOG.md`.
