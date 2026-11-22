# Plan to Dec 4, 2026

Deadline: **Fri Dec 4, 2026, 4:00 pm Central** (2:00 pm PT). No extensions. Target: submit by **noon Central Dec 4**, with a full Devpost draft saved the night before.

Two repos:
- `kiroween-2026`: Ghost Operator, the main entry (Resurrection). Three jobs: **protect** (screen spam calls), **confuse** (decoy wastes high-confidence scammers' time, optionally in the owner's own consented voice), **report** (one-tap FTC and Do Not Call report drafts).
- `scam-watch-crew`: Scam Watch, the Kiro Crew app (Best Kiro Crew App bonus). Its own plan is in that folder.

## Honesty rule: Kiro does the build
- **Claude Code wrote only planning material**: rules summary, ideas and grades, Kiro strategy, this plan, owner steps, shot list, steering drafts, agent drafts and a first spec draft. It wrote **no application code** and should not write any in these repos.
- **All app code, tests, hooks, custom agents and spec revisions are made in Kiro**, driven by Tony.
- Claiming Kiro built code that Claude wrote would be dishonest and could get the entry disqualified ("Insufficient use of Kiro will result in disqualification").
- The write-up says: "The first steering notes, agent drafts and spec draft were drafted with Claude Code on Nov 20 and 22, then analyzed, revised and executed in Kiro. All application code was written in Kiro."
- Any other AI tool used on these repos gets a dated line in `docs/KIRO-LOG.md`.
- Start here: `docs/START-IN-KIRO.md` (the first hour in the Kiro IDE).

## Write-up notes
- Prior art: O2's "Daisy" (UK, 2024), an AI granny that wastes scammers' time. Different here: personal (guards one person's real number with their rules), the owner's own consented voice, and every scam call ends in a report the owner files with one tap.
- Never say it reports automatically: there is no public FTC filing API. Say "report ready, tap to file".

## Hook prompts to give Kiro (Agent Hooks panel, +, "Ask Kiro to create a hook")
1. "After any TypeScript file under src/engine is saved, run the engine unit and property tests and tell me what failed."
2. "Before you finish a task, run npm run gate and do not call the task done if it fails."
3. "After a file in src/web or src/owner is saved, check user-facing text for em dashes, 'calling from', or facts not backed by lookups, and fix them."
4. "Before a commit, run the security-reviewer agent on the diff."

## Day by day (Tony's travel assumed Nov 24 to 30; shift if dates change)

### Sun Nov 22 (today): accounts and the spike setup
- Owner steps 1 to 8 in `docs/OWNER-STEPS.md` (Devpost, Kiro, **credit request today**, GitHub repos, Twilio, data.gov key).
- Open `kiroween-2026` in Kiro. "Generate Steering Docs", merge with the drafts. Analyze and approve requirements.
- Create the 3 custom agents from `docs/agents-draft/`.

### Mon Nov 23: prove it on the real phone, then the engine
- Kiro task 0 (spike): AT&T forwarding, caller ID, StirVerstat, keypress during hold, all on Tony's phone with a second phone calling. **If forwarding fails, stop and rethink before building more.**
- Kiro tasks 1 and 2 (scaffold, engine, property tests). Hooks 1 and 2.
- Install Kiro Crew on the PC and check memory use (Scam Watch plan, step 1).

### Tue Nov 24 to Mon Nov 30: travel (light work only)
- Redeem credits when they arrive (by Dec 4).
- Optional on a laptop: Kiro tasks 3 and 4 (eval callers, lookups), Scam Watch feed worker.
- Tony drafts the blog and social posts in his own words.

### Tue Dec 1: telephony and owner page
- **Credit request deadline 2:00 pm CT** (should be done already).
- Kiro tasks 5 and 6 (webhooks, hold, connect, owner card). Hooks 3 and 4. Playwright MCP.
- Have 2 or 3 real people (family, GGSL contacts) call through it; ask each for a one-line quote and permission to use it.
- Scam Watch: trends and senior-risk workers, watch-list feed.

### Wed Dec 2: finish and record
- Kiro tasks 7 to 10 (setup wizard, text review, simulator, caps). Tasks 11 and 12 (report drafts, decoy mode with plain voice). One real bug through a Bugfix Spec.
- Task 13 (owner's voice clips) only if time allows; the decoy works with a plain voice.
- Polish pass on the 3 screens only. Feature freeze at 6 pm. Deploy (Tony's OK). Check the public URL and simulator in a private window.
- Record the video per `docs/SHOT-LIST.md`.

### Thu Dec 3: package
- Upload the video (public). Devpost description and Kiro write-up from `docs/KIRO-LOG.md` and `docs/KIRO-STRATEGY.md`.
- Push Scam Watch's public repo; write its Crew app description.
- Publish blog and social posts. Save the full Devpost draft.

### Fri Dec 4: submit
- Final checklist in `docs/OWNER-STEPS.md`. **Submit by noon CT.** Hard deadline 4:00 pm CT. Redeem any credit code today at the latest.

## Cut list if time runs short (cut from the top)
1. Hosted AI model (rules-only works).
2. Scam Watch alerts to chat (keep the feed, trends and watch list).
3. Text screening beyond the paste-in check (screening-number texts and replies are post-contest anyway).
4. Callback option (keep voicemail).
5. Mimic voice clips (keep decoy with a plain voice).
6. Hooks 3 and 4.
Keep: report drafts (small and high impact) and decoy mode on high-confidence scams.

Focus rules (from `docs/REVIEW.md`): polish only 3 screens (review card, setup wizard, simulator); lead the pitch with protect, confuse, report: "you decide while they hold", the decoy that wastes scammers' time in your voice, and one-tap reports, backed by FTC data and the Scam Watch radar.
Never cut: the spike, the honest Kiro write-up, the simulator for judges, the public URL, the video, LICENSE, `/.kiro`.

## Not verified yet
AT&T forwarding codes and silenced-call behavior; legal review of recording and decoy calls (the notice to every caller is our safeguard, not legal advice); caller ID and StirVerstat through forwarding; keypress during hold; Twilio prices; Kiro Crew on 7.9 GB RAM; whether GG Software Labs' site and Tony's LinkedIn meet the Startup prize review.
