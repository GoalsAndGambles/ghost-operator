# Kiroween 2026: rules summary

Read on Nov 20, 2026 from the live pages:
- Official rules: https://kiroween.devpost.com/rules (last updated Nov 16, 2026)
- Overview: https://kiroween.devpost.com/
- Resources (credits): https://kiroween.devpost.com/resources
- Kiro docs: https://kiro.dev/docs/specs/best-practices/ , https://kiro.dev/docs/hooks/ , https://kiro.dev/docs/steering/ , https://kiro.dev/pricing/

If anything here conflicts with the official rules page, the rules page wins (rules section 11).

## Key dates (Tony is in Central time)

| What | Official time | Central time |
|---|---|---|
| Submission period opened | Oct 30, 2026, 9:00 am PT | 11:00 am CT |
| Kiro credit request deadline | Tue Dec 1, 2026, 12:00 pm PT | 2:00 pm CT |
| Submission deadline (no extensions, no late entries) | Fri Dec 4, 2026, 2:00 pm PT | 4:00 pm CT |
| Kiro credit codes must be redeemed by | Fri Dec 4, 2026 | |
| Redeemed credits expire | Dec 31, 2026, 11:59 pm PT | |
| Judging | Dec 16, 2026 to Jan 29, 2027 | |
| Winners announced | about Feb 3, 2027, 9:00 am PT | |

## Eligibility (rules section 3)
- Individuals at the age of majority, teams of up to 3, or organizations (an LLC that exists at entry is allowed). Goals and Gambles LLC can enter as an organization with Tony as Representative, or Tony can enter as an individual.
- Sponsor is AWS; administrator is Devpost.
- The project must not have been built with financial or preferential support from AWS or Devpost.

## New project only
- "Projects must be newly created by the Entrant after the start of the Hackathon Submission Period." Started before Oct 30, 2026 means not eligible.
- Frameworks, libraries and starter templates are fine, but any other pre-existing code or work must be disclosed.
- So: no code from Faro / coach-tabletop or other GGLLC repos. Write it fresh in Kiro. Disclose anything reused.

## Categories (pick one)
- **Resurrection**: bring a dead technology back to life with today's tech.
- **Frankenstein**: stitch incompatible technologies into one app.
- **Skeleton Crew**: a lean code template plus two distinct apps built on it (the repo must hold 2 separate app folders).
- **Costume Contest**: any app with a haunting, polished, spooky UI where the spooky design helps the function.

## Prizes ($100K+)
- Overall: $30,000 / $20,000 / $10,000.
- Category: $5,000 each (Resurrection, Frankenstein, Skeleton Crew, Costume Contest).
- Bonus: Best Startup Project $10,000 (founder confirms, gives LinkedIn and startup website); Best Ghost of Kiroween Past $2,000 (only if registered for Kiroween 2025); Best Kiro Crew App $1,000; Best Student Project $1,500 per category (students only, not us); Best Demo $1,000 (top Presentation score among the top 10% overall); Blog prize 2,000 Kiro credits (100 winners); Social Blitz 3 months Kiro Pro+ (5 winners).
- A project can win ONE overall prize OR ONE category prize, plus any number of bonus prizes.

## What to submit (rules section 4, Submission Requirements)
1. A working app built using Kiro (IDE, CLI, Web and/or Kiro Crew). **"Insufficient use of Kiro will result in disqualification at the Judges' sole discretion."**
2. URL to the working app. If judges need a login, put credentials and steps in the private Devpost field. The app must stay free to test, with no restriction, until judging ends (Jan 29, 2027).
3. Text description of features and functionality.
4. Demo video: under 3 minutes, shows the app running on its real device, public on YouTube, no third-party trademarks or copyrighted music without permission.
5. Public GitHub repo (not GitLab/Bitbucket) with all source, assets and instructions, plus an open source LICENSE file that GitHub detects (shows in the About section).
6. **The `/.kiro` directory at the repo root, showing specs, hooks and steering. Do NOT gitignore `.kiro` or any sub-folder; that "could disqualify your submission."**
7. Category and bonus categories named.
8. A write-up on how Kiro was used (see next section).
9. English.

## What "built with Kiro" means for judging

Stage 1 is pass/fail: the project must reasonably fit the theme and "reasonably applies the required tools" (Kiro).

Stage 2 scores five criteria, 20% each (10 points each):
- **Potential Impact**: real problem, real audience, would someone actually use it.
- **Technological Implementation**: "How thoroughly and skillfully does the project use Kiro? Was there a thoughtful strategy to AI development? Was a variety of Kiro tools used impactfully? Does the project show a deep understanding of Kiro features? Was there experimentation?"
- **Design**: a complete, coherent product, not a proof of concept.
- **Innovation/Idea**: novel; bonus for unusual tech or public resources (like datasets) combined in a new way.
- **Presentation**: the video shows it working end to end and says what problem, for whom, why it matters.

The write-up must show "next-level understanding of Kiro features". The rules list these prompts, so the write-up should answer each one we actually used:
- **Kiro IDE, CLI, Web, Crew**: which ones, and how they differed.
- **Custom agents**: did we create or use any, in which Kiro app, and what changed.
- **Agent hooks**: what workflows were automated and how that helped.
- **Spec-driven development**: how the spec was structured, how it helped, and how it compared to vibe coding.
- **Steering docs**: how steering improved Kiro's answers; which strategy mattered most.
- **MCP**: what MCP made possible.
- **Property-based testing (PBT)**: did PBT catch issues unit tests missed; which requirements had PBT.
- **Kiro powers**: which powers were used.

How these map to files in `/.kiro` (from kiro.dev docs, Nov 2026):
- **Specs**: `.kiro/specs/<feature>/requirements.md`, `design.md`, `tasks.md`. Requirements use EARS lines: `WHEN <condition> THE SYSTEM SHALL <behavior>`. Bugfix specs use `bugfix.md` and "SHALL CONTINUE TO" lines for behavior that must not change, and Kiro generates property-based tests for them. Specs can be Requirements-First or Design-First, standard or Quick Spec. "Analyze Requirements" checks for gaps. "Sync Files" in tasks.md updates tasks after edits. "Run all Tasks" runs independent tasks in parallel waves.
- **Steering**: `.kiro/steering/*.md`. YAML front matter must be the very first lines. Modes: `inclusion: always` (default), `inclusion: fileMatch` with `fileMatchPattern`, `inclusion: manual` (call with `#name`), `inclusion: auto` (needs `name` and `description`). Link files with `#[[file:path]]`. The IDE button "Generate Steering Docs" makes product.md, tech.md and structure.md.
- **Hooks**: `.kiro/hooks/<name>.json`, schema `{"version": "v1", "hooks": [{"name", "trigger", "matcher", "action": {"type": "command" | "agent", ...}}]}`. Triggers are PascalCase: SessionStart, Stop, UserPromptSubmit, PreTaskExec, PostTaskExec, PreToolUse, PostToolUse, PostFileCreate, PostFileSave, PostFileDelete. The documented way to make one is the IDE: Agent Hooks panel, +, "Ask Kiro to create a hook".
- **MCP**: `.kiro/settings/mcp.json` in the workspace.
- **Vibe coding**: a normal chat session. You can say "Generate spec" from a vibe session to turn it into a spec. The rules ask us to compare the two, so do some honest vibe work too and note how it compared.

## Kiro credits (Resources tab and rules section 4)
- 4,000 free credits, one time, per eligible person.
- Needs a Kiro account and the Kiro user ID (or AWS account ID).
- **An ID check is required to receive credits: a selfie and a photo of a government ID, run by Didit for Devpost. The Devpost profile name must match the ID exactly.** (Entering the hackathon itself has no ID check; the credits do.)
- Request by Tue Dec 1, 12:00 pm PT. Allow 48 business hours. Thanksgiving week will slow this down, so request as early as possible.
- Redeem by Fri Dec 4 by opening the credit URL while signed in to Kiro; look for "Kiroupon successfully redeemed!" Credits show in the usage dashboard at app.kiro.dev with a "kiroween" prefix.
- Fallback if credits are late: Kiro Free is 50 credits per month (too few for this build). The first upgrade to Pro ($20/month) gives the rest of the month free plus 500 trial credits; it needs a card.

## Bonus prize fine print
- **Startup ($10K)**: confirm you are the founder, give your LinkedIn and startup website. Good fit for GG Software Labs if the project is a real GGSL product.
- **Blog (credits)**: public post on a third-party blog platform, published during the submission period, must say it is written as part of the Kiroween 2026 hackathon.
- **Social Blitz**: post must START with `#KiroweenHackathon26`, share your favorite thing about Kiro and how it changed your approach. Judged partly on "original thoughts vs AI writing", so Tony should write it himself.

## Not verified
- The Kiroween 2025 gallery was not reviewed, so idea novelty versus last year is unchecked.
- The exact tasks.md checkbox format was not found in the docs; the draft in `.kiro/specs` uses the common Kiro style and should be refreshed with Sync Files inside Kiro.
- Kiro powers and Kiro Crew were not researched beyond the rules text.
- The Devpost submission form itself was not opened (it needs a signed-in account).
