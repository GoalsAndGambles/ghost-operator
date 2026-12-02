# Ghost Operator

**The switchboard operator, resurrected.** An AI gatekeeper for your real phone number, built with Kiro for Kiroween 2026 (Resurrection category). Three jobs: **protect** you from spam calls, **confuse** scammers by wasting their time, and **report** them.

## Try it in 2 minutes
Needs Node 20 or newer. No keys, accounts or phone.

```
npm install
npm run build
npm run dev:server
```

Then open http://localhost:3000. Press "Watch the 2 minute pitch" (or open http://localhost:3000/pitch.html) for a self-playing tour of about 2 minutes 20 seconds: the problem, the idea, real simulator calls and texts, the honest eval numbers, and how Kiro built it. Nothing plays until you press Play; with reduced motion on, scenes change only when you press Next. Every call in it is simulated and is drawn from the real simulator API. Or play a scam call from the home page, or try the owner desk with demo data (fictional numbers, nothing is saved, no key needed) at http://localhost:3000/owner.html?demo=1.

The full `npm run gate` also runs a secret scan and a dependency audit, so it needs [gitleaks](https://github.com/gitleaks/gitleaks) installed and network access (for `npm audit`). You do not need either to try the app.

## Status
Built and tested: the decision engine (rules, reasons, grounding check), lookups (each off unless its key is set), access codes and the screening question bank, the owner page (review card, decision log, allow and block lists, access codes, report drafts, scam network hotspots and evidence packs), the setup wizard, text screening (links are read as text and never opened), the judge simulator, safety caps, report drafts, spoofing signals, the voice bot check, the scam network (signals, scoring, hotspots), the Scam Exchange routes and its MCP server. See `docs/STATUS.md` and `docs/KIRO-LOG.md` for the history.

**Telephony and live decoy: built, not yet tested on a real phone.** The Twilio voice webhooks (`/voice/*`), the screening interview, the hold queue, Connect with a whisper, voicemail, callback, the 45 second rule and the decoy over live calls are built and tested with signed simulated Twilio requests. No real call has been made. Task 0 (the real-phone spike) has not been run, so two settings still depend on it: `HOLD_KEYPRESS` (whether a key press inside the hold queue works; default `during`, use `before` if it does not) and whether `StirVerstat` and `ForwardedFrom` arrive on forwarded calls (when `StirVerstat` is missing the caller ID rating is "not available", never passed or failed).

**Mimic the owner's voice (task 13): built, not yet tested on a real phone.** It is off until the owner opens the owner page, goes to the Your voice tab, records a spoken consent statement, and then records each decoy phrase live with the microphone (no file upload, no cloning, no outside voice service). Clips are saved as 16 kHz mono WAV under `VOICE_DATA_DIR` (default `data/voice`, ignored by git). Saving a consent starts a voice session (a random id stored with it). Every clip is saved with that session id and only after you play it back and tap "Yes, that is my voice"; the server keeps the confirmation time with the clip. Recording a new consent deletes every clip from the old session. The decoy plays a clip only on a high-confidence scam call, only with `MIMIC_MODE=on`, a saved consent, a clip that belongs to that consent's session and was confirmed, and a recorded clip for that line. **This checks consent and your own confirmation. It is not speaker verification, and it does not prove who is speaking.** A consent saved before voice sessions existed is not honored: record it again. Anything else is read in the plain voice. "Delete my voice and consent" removes everything at once and turns mimic off. **On a host with no persistent disk (such as Render's free plan) the clips and consent are lost on every restart,** and the owner records them again. Nothing has been played to a real caller yet.

**Plain call summary: tested in simulation; not yet tested on a real phone.** After every call or text, one card in large type with four parts: What we found, What we did, What you should do (usually nothing, or one clear action) and What happens next. Every sentence is built from the engine's own output and the caller's own words, checked by the grounding check, and dropped if it fails. No model runs. It shows in the simulator, on the owner review card, in the decision log (one line) and in the demo desk.

**Live call guard: tested in simulation; not yet tested on a real phone.** Off by default. It runs only when the owner turns it on (Safety settings) AND the server has `LIVE_GUARD=true`. After the owner accepts a call, Twilio real-time transcription of the caller's side (`<Start><Transcription>`, signed callback, text only, no audio) is read by the same pressure rules as screening. On a scam sign the owner gets a push alert and a warning on the owner page with what was said, why it is a scam sign, and two buttons: End the call and I know this caller. The guard never hangs up or blocks by itself. Daily cap: `CAP_GUARD_MINUTES_PER_DAY` (default 30). On a timeout, cap or transcription error the call carries on and the summary says the guard was not running. The guard eval still warns 3 of 10 honest scripted real callers (see `evals/DECISIONS.md`). Twilio's track labels on the owner's leg are taken from the docs and are not yet proven on a real call. Try it in the simulator: "Friendly at first, then asks for gift cards".

**Trusted contact: tested in simulation; not yet tested on a real phone.** The owner can add one person (name and email) in Safety settings. They get a confirmation email first and nothing else until they confirm through a signed link that expires in 7 days. After that they get a short alert when the live guard warns or a high-risk caller is blocked: the time, a masked number and one line of reason, never what was said and never an access code. Every alert has a stop link. The owner can remove them at once. It uses the alert email channel (`ALERT_EMAIL_API_KEY` and `ALERT_EMAIL_FROM`); without it the setting says so and nothing is sent. In the demo desk the setting works in the sandbox and no email is ever sent.

**Family phrase behind the access code: tested in simulation; not yet tested on a real phone.** An access code can leak, and a code proves the caller has the code, not who they are. The owner can set one family question and answer (Safety settings, off by default). The question is asked only when a caller gives a valid access code AND also asks for money or uses a pressure tactic (the same rules as screening). A family member who does not ask for money is never asked, and a caller without a code is screened as always and is never asked. Two wrong or empty answers send the call to voicemail with the reason, alert the owner, and offer "Revoke this code" as one tap; the code is never revoked for the owner and nobody is blocked. Answers must match exactly after lower case, trimmed spaces and no punctuation, so speech recognition mistakes cost a try (no fuzzy matching). The answer is stored only as a salted scrypt hash and shown once, when set. After 5 failed tries on a code in a day the owner is told once that the code may have leaked, and a caller with that code who asks for money goes to voicemail without a question (a caller who does not ask for money still connects, so real family is not locked out). Whenever a caller with a valid code or on the allow list uses a pressure tactic, the summary and the live guard say: "Hang up and call them on the number you already have." On the phone, only when the family phrase is on, a caller with a valid code is first asked one short question ("Thanks. What is the call about?") so the same pressure rules can read the words; with no phrase set the call flow is unchanged. Try it in the simulator ("Cloned voice with a leaked code") and the demo desk. **Not done:** nothing here has been tried on a real phone or with real speech recognition.

**Call screen: tested in simulation and in a browser; not yet tested on a real phone or with a screen reader.** **Honest limit: this is a web page the owner opens from the call alert (or from the home screen icon, after adding the page to the home screen). It cannot replace, cover or answer for the phone's own incoming call screen,** and the phone rings or forwards calls exactly as before. The page shows one thing at a time, ghost first and then you: "The ghost is answering" (the questions and the caller's answers as large lines, only "Send to voicemail"), "Your turn" (one verdict in plain words, "Looks real", "Not sure" or "Likely a scam", taken from the engine's recorded risk, one sentence of why from the plain summary, then "Answer the call", "Send to voicemail" and "Block this number" with the likely choice first, and the timer in words from the real 45 second rule), "You are talking" (whether the live call guard is listening, in plain words), a full screen "Scam warning" for a live guard hit or a failed family phrase (the exact words heard, why, "End the call" largest and "I know this caller"; an alert dialog that takes and keeps focus and does not close on Escape; it never ends or blocks a call by itself), and the plain summary with "Done". Texts get one screen: "A text arrived", the verdict, "We did not open the link", the red flags, "Block this sender" and "It is fine"; links are never shown as links. Block asks once; nothing else does, and "End the call" never adds a step. The full review card is always one tap away under "See the details". Where it is: the owner page whenever a call is waiting or connected, the page a review link opens, the simulator (the main view at phone widths, "Phone view" and "Detailed view" on wide screens) and the demo desk ("See an incoming call" and "See an incoming text", simulated). Sizes, measured by `e2e/call-screen.spec.ts` at 375 by 812, 812 by 375 and 1280 by 720: body text 20 px or more, verdict and warning headings 32 px or more, buttons 64 px or more tall, full width, 16 px or more apart, no sideways scroll, every button reachable at 200 percent text zoom. A "Larger text" switch (Normal, Large, Largest) is remembered in the browser and is not needed for those sizes. Every state has words and a shape, never color alone. Contrast on the call screen: text `#f4efdc` on `#0b120d` 16.5:1, white on the main button `#14452c` 11.0:1, white on Block and End `#7a0f0f` 11.0:1, the warning white on `#2b0606` 18.6:1 and its heading `#ffd9d0` 14.2:1, secondary brass `#d1a94e` 8.6:1; no pair on the call screen is under 7:1. The Simulated banner inside it uses the site theme (checked at 4.5:1). Warnings vibrate where the browser allows it (most Android browsers, not iPhone browsers), only after you have touched the page and never with reduced motion on; no sound, no flashing. **Known limits:** on the owner page a real call starts at "Your turn", because a call is stored when the caller reaches hold, so the ghost stage is seen in the simulator and the demo desk; the app gets no hang-up for your side of a connected call, so "You are talking" lasts until the live guard finishes, 30 minutes pass, or you tap "The call is over".

**Link guard ("The ghost is checking this link first"): tested in simulation and in a browser; not yet tested on a real phone.** **Honest limit: a web app cannot catch every link tap on a phone.** It guards the links Ghost Operator itself shows or sends (texts and emails it reviews, the owner page, summaries, review cards) and any link the owner shares to it or pastes in. Catching a tap in another app would need a phone app, a browser extension or a DNS filter. Those are future work and are not built. Every link Ghost Operator renders is a same-origin page `/check.html?t=<token>`; the token is an HMAC (its own domain tag) over the address and an expiry, so a changed or expired token gives a plain error page and never a redirect. The page shows the domain large, the verdict in words ("Looks safe so far", "Not sure", "Likely a scam") from the same link and text readers the text check uses, the red flags, and "We did not open this link." Nothing is fetched, previewed, unfurled or looked up: no request to the address, no DNS lookup, no short link expansion. For a likely scam the big button is "Do not open" and "I still want to open it" asks once more. For the rest, "Open the link" or "Approve this site from now on". An approved site (by its registrable domain, listed with a count and Remove on the owner page's Links tab) skips the page with a plain 303, only after the token checks out. A lookalike, an alphabet mix, a raw IP address, a short link, a known bad domain, a link with a name or password in it, a name with no dot and a shared hosting domain can never be approved, and the page says why. A link that came in through the public share route never skips the page. On Android the manifest has a Web Share Target (`/share`), so a link can be shared to Ghost Operator from any app: the manifest entry and the route are tested, **the real Android share sheet is not verified**. The owner page and the demo desk have a "Check a link" box. In the demo desk and the simulator, approved sites live in the demo sandbox only, and the straight through scenario points at the reserved name `demo-clinic.example`.

**Spot the scam practice: tested in simulation and in a browser.** `/practice.html` plays 8 rounds of made-up calls, texts and emails, one at a time. You answer Real or Scam, then see the real engine's verdict, the red flags in plain words and one sentence of what to do, and at the end a plain score. No timers, no sound, nothing saved here or on the server. The answer key is the scenario's eval label. A test fails when a label and the engine disagree without a note, and an item with the note says "The ghost missed this one too" (three items in the pool are scams the rules miss: a charity pitch call, a friendly rewards text and a prize email).

**Check an email: tested in simulation and in a browser; no real inbox.** Paste the sender line, the subject, the message and, if you have them, the headers. It reuses the text check (links, pressure, "verify your account") and adds email only signs: a sender name that names a brand while the address does not match, a sender address that copies a brand, a different reply-to (only from pasted headers), gift card or wire asks, and risky attachment names. The result is the call screen's one screen view, "An email arrived", with "Delete it" (advice only, Ghost Operator does not read or touch your mailbox) and "It is fine". Every link in it is a guarded link. `evals/email` holds 15 scam and 14 real emails written for this (simulated), and `npm run eval` reports them: 2 of 14 real emails flagged, 13 of 15 scams caught, 2 missed. **Forwarding to a real inbox (for example Amazon SES inbound) is future work and is not built.**

**This month, and who they say they are: tested in simulation and in a browser.** The owner page's This month tab counts, from stored calls, texts and link checks only, the calls the ghost answered, scams stopped, warnings during calls, links checked and sites approved, with one plain sentence each (a zero says so) and the top three red flags. It has a print layout, and the demo desk shows a simulated version from its seeded data. The decision log has plain filter buttons with counts (All, Family, Bank, Delivery, Government, Unknown). The label comes only from words the engine already detects, changes no decision, and never hides a call with a warning that is still waiting.

**Not built yet:**
- Task 0 (the real-phone spike) has not been run.

**Future work for the link guard and the email check:** catching a link tap in every app (it needs a phone app, a browser extension or a DNS filter), and forwarding email to a real inbox (for example Amazon SES inbound). Neither is built, and the Android share sheet is not verified.

**Phone variables** (all optional, set in the host's dashboard, never in a file): `TWILIO_AUTH_TOKEN` and `PUBLIC_BASE_URL` turn the voice webhooks on (Twilio calls `PUBLIC_BASE_URL/voice/incoming`); `GHOST_OPERATOR_NUMBER` and `OWNER_PHONE_NUMBER` (E.164, for example +14045550111) let Connect call you; `TWILIO_ACCOUNT_SID` lets the server move live calls and place the Connect call; `HOLD_KEYPRESS` is `during` or `before`; `DECOY_MODE=on` turns decoy mode on; `MIMIC_MODE=on` lets the decoy play your recorded clips (needs a consent recording); `VOICE_DATA_DIR` is where they are kept; `HOLD_MUSIC_URL` is an optional https audio link for hold. Caps: `CAP_MINUTES_PER_DAY`, `CAP_LOOKUPS_PER_DAY`. **Call alerts** (built and tested against local test servers only, **not yet tested on a real phone**): without them a waiting caller falls to the 45 second rule unless the owner page is open. Push needs `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:` or `https:` value). Make the keys with `npx web-push generate-vapid-keys` and set them in the host's dashboard, never in a file. Then open the owner page, enter the owner key and tap Turn on call alerts. The email fallback needs `ALERT_EMAIL_TO`, `ALERT_EMAIL_API_KEY` and `ALERT_EMAIL_FROM` (a Resend key and a sender on a domain verified in Resend). The push message never carries a number or words; the email carries the caller number, the recommendation and the signed link, and never an access code.

**Hosting and data settings.** `TRUST_PROXY=on` (set in render.yaml) makes rate limits use the last `X-Forwarded-For` entry, the one the host proxy adds; it is off by default and the header is never read when off. `RETENTION_DAYS` (default 30) is how long stored calls, transcripts, decisions and texts are kept: the server deletes older ones at start and once a day. It never deletes the allow and block lists, access codes or voice consent. **Twilio-side recordings (voicemail and decoy call audio held by Twilio) are not deleted by the app yet.** The owner removes them in the Twilio console. Every response carries security headers, and `npm run audit` (part of `npm run gate`) fails on a high severity advisory in production dependencies, so the gate needs network access. The plain privacy page is `/privacy.html`.
## Run it
Needs Node 20 or newer. No keys, accounts or environment variables are needed for the simulator.

```
npm install              install dependencies
npm run gate             secret scan (needs gitleaks), typecheck, dependency audit (needs network), unit and property tests, and build; must exit 0 before a commit
npm run eval             score the scripted callers, print the numbers (see evals/DECISIONS.md) and write evals/results.json for the pitch page
npm run pitch-facts      rebuild src/web/pitch/facts.json from the repo (the gate fails when it is stale; run npm run eval first if the eval numbers changed)
npm run build            build the pages into dist/
npm run dev:server       start the server on http://localhost:3000 (set PORT to change it); needs npm run build first
npm run e2e              build, start two local servers and run the browser tests (needs Google Chrome installed)
```

**Pitch page:** /pitch.html. Eleven scenes, one for each part of the story, each tagged with the judging criterion it speaks to. Scenes 3 to 7 call the simulator API and draw the real engine output with the simulator's own render functions; scenes 9 and 10 read numbers that scripts/pitch-facts.mjs builds from the repo and evals/results.json, so nothing is typed in by hand. No sound, no video, no outside fonts or scripts. Keys: Space plays or pauses, left and right arrows go back and forward. Not tested on a real phone, because it shows no real call.

**Judge simulator:** run `npm run build` then `npm run dev:server`, and open http://localhost:3000/simulator.html. Pick a caller (or type one), or paste a text. Eight scenarios: valid access code, three wrong codes, real-sounding clinic, soft scam, hard scam, cloned family voice (no code), a scam text and a lookalike delivery text. The cloned family voice is typed text standing in for a cloned voice (no audio, no model): the caller has no access code and asks for wire or gift cards, so it does not connect, and a button plays the valid-code caller beside it. Everything is simulated: fictional numbers, fixture lookups, no phone and no paid service. Other pages: `/setup.html` (forwarding wizard, shows codes only when `GHOST_OPERATOR_NUMBER` is set), `/owner.html` (owner desk, opens with `OWNER_KEY`) and `/owner.html?demo=1` (the same desk with fictional demo data: no key, no calls, no lookups, never the real owner data; each browser tab gets a temporary in-memory sandbox on the server, capped at 200 visitors, rate limited, dropped after 30 minutes without use; recording your voice is off in the demo).

`npm run e2e` drives the simulator (every scenario, both texts), the setup page and the owner Scam network tab in the installed Google Chrome. It does not download a browser, and it is not part of `npm run gate`, because the Render build has no browser. `npm start` is what Render runs. `render.yaml` describes one free web service; nothing is deployed until the owner approves it. See `.env.example` for every variable name.
## The problem
About 2.1 to 2.5 billion robocalls hit US phones every month, and people who lost money to a phone scam in early 2026 lost about $3,973 on average ([PIRG](https://pirg.org/edfund/resources/ringing-in-our-fears-2026/), [ConsumerAffairs](https://www.consumeraffairs.com/news/robocall-scams-are-costing-consumers-more-in-2026-report-finds-102026.html)). Carrier filters catch some. People still can't ignore unknown numbers, because the doctor, the school or a new customer might be calling.

## What it does
1. **Your contacts ring as normal.** Unknown callers are silenced on your phone, and your carrier forwards those unanswered calls to Ghost Operator (on AT&T: `*61*<Ghost Operator number>#`, undo with `#61#`).
2. **"May I have your name, or your access code?"** Family and clients with a code ring straight through. Everyone else answers a few screening questions (who, what about, how they got the number) while the operator checks the line: caller ID verification rating, carrier and line type, caller name, where the number was issued, and FTC complaint history.
3. **You decide while they hold.** The caller hears hold music (if `HOLD_MUSIC_URL` is set; otherwise a spoken line). You get a link to a review card: **Connect**, **Voicemail**, **Callback** or **Block**. If you don't answer in 45 seconds, clear rules decide. The caller can always leave a voicemail or ask for a callback.
4. **Texts.** Your carrier texts stay normal. Texts sent to the Ghost Operator screening number are checked for red flags, and **links are never opened**, only read. Texting back unknown senders is a screening-plan feature that turns on only after carrier texting approval.

5. **Confuse scammers.** On high-confidence scam calls only, a decoy keeps the scammer talking for up to 10 minutes: it stalls, mishears and "goes to find its glasses", but never agrees to anything or shares real or realistic personal details. Uncertain callers never get the decoy; they get the screening questions, then voicemail or a connect.
6. **In your own voice, if you choose (built, not yet tested on a real phone).** Opt-in only, after you record a spoken consent: you record short phrases live in the owner page, and the decoy plays those clips on scam calls only. Never anyone else's voice. Without consent, clips or `MIMIC_MODE=on`, it uses a plain synthetic voice.
7. **Report them.** After a scam call, Ghost Operator prepares an FTC or Do Not Call report (number, time, summary). You tap once to copy it and open the official page, then submit it yourself. It never files reports automatically; there is no public FTC filing API.

Every caller hears "This call is screened by an automated assistant and may be recorded." It never claims to know who owns a number beyond what the lookups return, and it shows the reason for every block.

Prior art: O2's "Daisy" (UK, 2024) wasted scammers' time with an AI granny. Ghost Operator is personal (it guards one person's real number with their rules), can use the owner's own consented voice, and ends every scam call with a report ready to file.

## What's next
Scam Watch: an agent that reads FTC and FCC scam alerts and proposes rules the owner approves; not built yet.

## Scam Exchange MCP server
The Exchange (where installs share signals) has an MCP server so an agent can read it. It talks to a running Ghost Operator server over HTTP.

Run it (the Ghost Operator server must be running, `npm run dev:server`, which serves simulated demo data when no data file is set):

```
EXCHANGE_URL=http://localhost:3000 npm run mcp
```

On PowerShell: `$env:EXCHANGE_URL="http://localhost:3000"; npm run mcp`. It speaks MCP over stdio. To connect it from an MCP client, add it to the client's MCP config (for Kiro, `.kiro/settings/mcp.json`):

```json
{
  "mcpServers": {
    "ghost-exchange": {
      "command": "npx",
      "args": ["tsx", "src/server/mcp-main.ts"],
      "env": { "EXCHANGE_URL": "http://localhost:3000" }
    }
  }
}
```

Tools: `lookup_number`, `recent_signals` and `hotspots` are read-only and return only the number, category and area code (plus counts). `publish_watchlist` replaces the watch list and works only when the server has `EXCHANGE_PUBLISH_KEY` set and the MCP process is given the same key in `EXCHANGE_PUBLISH_KEY`. Keep that key out of shared configs. Reports are unverified, and demo data is labeled "simulated".
## Kiro agents and hooks

Everything lives in `.kiro/` (agents, hooks, steering, specs). Run an agent with `kiro-cli chat --agent <name>`. Check a config with `kiro-cli agent validate --path .kiro/agents/<name>.json`.

| Agent | Job | Writes to | Hooks (CLI) |
| --- | --- | --- | --- |
| `telecom-builder` | Twilio webhooks, TwiML, hold, connect, lookups | `src/telephony`, `src/lookup`, `config`, `tests` | `check-text` after each write; `gate-on-stop` runs `npm run gate` when the agent stops |
| `scam-analyst` | Engine rules, pressure phrases, eval callers | `src/engine`, `evals`, `config`, `tests` | `check-text` after each write; `engine-tests-on-write` runs the engine tests after a write under `src/engine`; `gate-on-stop` |
| `security-reviewer` | Read-only review of the diff | nothing (write denied) | `diff-on-spawn` puts `git status` and `git diff HEAD` in context at session start; `check-text` |

Hook scripts (plain Node, work in cmd and PowerShell) are in `scripts/hooks/`: `check-text.mjs` (em dashes anywhere, "calling from" in `src/web` and `src/owner`; tested in `tests/hooks`), `run-gate.mjs`, `run-engine-tests.mjs`, `git-context.mjs`.

Kiro IDE agent hooks in `.kiro/hooks/`, one per hook prompt in `docs/PLAN.md`: `engine-tests-on-save` (save under `src/engine`), `gate-before-done` (agent stops), `text-check-on-save` (save under `src/web` or `src/owner`), `review-before-commit` (before a shell `git commit`, run `security-reviewer`). They are prompts for the IDE agent.
## Repo layout
```
.kiro/steering/   product, tech, structure, grounding, switchboard UI
.kiro/specs/      ghost-operator spec (requirements, design, tasks)
.kiro/agents/     agent configs (empty for now; drafts in docs/agents-draft/)
src/              engine, lookup, owner, report, network, decoy (stall bank and line checker), server, web pages (including the pitch page in src/web/pitch)
tests/            unit and property tests (Vitest, fast-check)
e2e/              browser tests (Playwright, run with npm run e2e)
evals/            scripted callers, accuracy and cost decisions
config/, data/    question bank and lists, seed data
docs/             rules, ideas and grades, Kiro strategy, plan, owner steps, shot list, Kiro log
docs/archive/     the earlier Graveyard Shift idea, kept for reference
render.yaml       Render Blueprint for one free web service (not deployed)
```
## How this repo was started (disclosure)
On Nov 20 and 22, 2026, Claude Code (a different AI coding tool) drafted the planning documents, the first steering notes and a first spec draft. It wrote no application code. All app code, tests and spec revisions were produced in Kiro; docs/KIRO-LOG.md records each session.

## License
MIT, see `LICENSE`.
