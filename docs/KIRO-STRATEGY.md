# How we use Kiro (and how it maps to judging)

Technological Implementation is 20% of the score: "How thoroughly and skillfully does the project use Kiro? ... Was a variety of Kiro tools used impactfully? ... Was there experimentation?" ([rules](https://kiroween.devpost.com/rules)). Only claim what Tony actually did; log it in `docs/KIRO-LOG.md`.

## Two roles for Kiro
1. **Kiro builds the app** (IDE, and optionally CLI or Web). These are coding agents. They do not answer phone calls; the live call decision runs in our own fast code.
2. **Kiro Crew runs an agent that keeps working**: the Scam Watch Crew app (separate repo `scam-watch-crew`). Kiro Crew is an open-source agent runtime that "runs locally or remotely on your hardware" with cron jobs, webhooks, chat channels and installable Apps ([Crew docs](https://kiro.dev/docs/crew/), [apps](https://kiro.dev/docs/crew/apps/)).

## A. Building Ghost Operator in Kiro

| Kiro feature | Our use | Write-up question it answers |
|---|---|---|
| Feature spec | `.kiro/specs/ghost-operator`: Analyze Requirements, approve, Sync Files, Run all Tasks | Spec-driven development |
| Bugfix spec | One real bug from testing, with "SHALL CONTINUE TO" lines | Spec-driven development, PBT |
| Property-based tests | Kiro extracts properties from EARS requirements (IDE only) ([docs](https://kiro.dev/docs/specs/correctness/)): allow list always connects; failed ID plus complaints never connects; pressure phrases never connect | PBT |
| Steering | always: product, tech, structure. fileMatch: grounding (engine, lookup), switchboard-ui (web) | Steering docs |
| Hooks | 4 hooks made with "Ask Kiro to create a hook" (prompts in `docs/PLAN.md`) | Agent hooks |
| Custom agents and sub-agents | `telecom-builder`, `scam-analyst`, `security-reviewer` (drafts in `docs/agents-draft/`); the main agent hands off to them as sub-agents, which run in parallel in isolated context ([docs](https://kiro.dev/docs/custom-agents/subagents/)) | Custom agents |
| MCP | Playwright MCP so Kiro can drive the simulator and owner page | MCP |
| Vibe vs spec | UI polish in vibe sessions, engine via spec; compare honestly | Spec vs vibe |
| Powers | Try one only if it helps (curated list includes Netlify, Postman, Stripe, Supabase; no Twilio power found) ([docs](https://kiro.dev/docs/powers/)) | Kiro powers |
| CLI headless (optional) | `kiro-cli chat --no-interactive` for a scripted job; needs a Pro or higher API key ([docs](https://kiro.dev/docs/cli/headless/)) | IDE vs CLI |

## B. Scam Watch on Kiro Crew

One Crew bot: a conductor and 4 workers that share the bot's memory and workspace ([how bots work](https://kiro.dev/docs/crew/bots/how-bots-work/)):
1. **Feed** (cron, daily): new FTC DNC complaints for Texas from the free [FTC API](https://catalog.data.gov/dataset/do-not-call-dnc-reported-calls-data-api).
2. **Local trends**: numbers and subjects surging this week by city.
3. **Senior risk**: surges in subjects that usually target older adults (Medicare, Social Security impostor, grandparent emergency, tech support). FTC data has no age field, so this is labeled "likely targets seniors (inferred from subject)".
4. **Alerts**: a weekly plain-language brief to Discord, Telegram or WhatsApp ([interfaces](https://kiro.dev/docs/crew/interfaces/)), plus a watch-list JSON that Ghost Operator reads.
- Ghost Operator can call the Crew webhook (Feature Preview, `POST /api/hooks/agent`, up to 6 at once) after a blocked call to request a deeper write-up ([cron and webhooks](https://kiro.dev/docs/crew/features/cron/)).

**How the agents talk (added Nov 22):** each Ghost Operator install's Operator agent shares opt-in signals with the Scam Exchange; the Exchange exposes an MCP server; Scam Watch (Kiro Crew) connects to that MCP server, analyzes problem areas and publishes the watch list back. Kiro IDE and CLI can also add the same MCP server, so Kiro itself can query live scam data while building (a strong answer to the MCP write-up question). Spec: Requirements 15 to 17, tasks 14 and 15.

**Agents that pull scam news (added Nov 22):** Scam Watch gets a fifth worker that follows FTC alerts, FTC complaint data, FCC enforcement orders and the FCC's removed-carrier list, then proposes new scam phrases, watch-list numbers and carrier tags for a person to approve. Ghost Operator reads only approved lists. This shows Crew cron jobs, multi-worker memory and a human-in-the-loop review queue (Requirement 19; sources in docs/SCAM-TACTICS.md).

**Can Kiro agents talk to each other?** Separate Crew bots cannot: "Bots are independent", each with its own memory. Inside one bot, workers share memory and report to the conductor. Sharing between many users' Ghost Operators goes through our server (opt-in; only the scam caller's number, category and area code).

## Known limits (not verified yet)
- Kiro Crew RAM on the 7.9 GB PC: the remote-host guide asks about 10 GB minimum ([running 24/7](https://kiro.dev/docs/crew/running-24-7/)); desktop app needs are not stated. Fallbacks: Kiro Cloud (EC2 in Tony's AWS account) or a CLI headless scheduled job.
- Crew cron only fires while the Gateway runs, so the PC or a server must stay on.
- Crew uses Kiro plan credits (an example run showed about 2 credits) ([Crew](https://kiro.dev/crew/)).
- Best Kiro Crew App: separate public GitHub repo, same GitHub account as the main entry, newly created, plus a write-up ([rules](https://kiroween.devpost.com/rules)).
