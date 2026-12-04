# Ghost Operator: a judge's tour

Every feature below can be seen in under a minute. No login, no key. Live site: https://ghost-operator-rk7r.onrender.com

| What is new | Why it matters | How to see it |
|---|---|---|
| **A real phone line that screens for you** | Unknown callers are answered by the ghost, not by you. Your contacts still ring like always. | Call **+1 469-807-8709**. Say you are from Medicare, or that you are Dr. Lee's office. |
| **Access codes, like the old party line** | Family and the plumber ring straight through. Bots cannot grind codes: 3 wrong tries lock a number for a day, 10 across all numbers pause code entry for everyone. | Desk demo: https://ghost-operator-rk7r.onrender.com/owner.html?demo=1 then "Make a one-time code". Simulator tiles: "Valid access code" and "Caller without a code". |
| **Scams never ring your phone, and get stalled** | A high-confidence scam is ended politely or kept busy by the decoy, and the FTC report is written for you. Every decision shows its reasons. | https://ghost-operator-rk7r.onrender.com/simulator.html then tap the "Hard scam" tile. |
| **You decide while a real caller holds** | A clinic or a new customer waits on hold. You get a plain alert and decide. Do nothing and they go to voicemail. | Desk demo, then Recent calls, "Try a made-up call", "See an incoming call". Sample alert email: `docs/alert-samples/held-caller.html`. |
| **Voice clones with a leaked code are still stopped** | A caller with a valid code who asks for money in secret gets a family question only real family can answer. | Simulator tile: "Leaked code". |
| **Live call guard** | After you take a call, the same rules keep listening. A friendly caller who turns to gift cards triggers a full screen warning with the exact words. | Simulator tile: "Friendly at first". |
| **The link guard** | Links in texts are read, never opened. Lookalikes and short links can never be approved. | Simulator tile: "Tap a lookalike link". |
| **Built for a grandparent** | Light, large type, big tiles, one verdict word, the answer on the first screen. | Desk demo on a phone, or any page at phone width. |
| **Practice spotting scams** | 8 rounds of real or scam, with the engine's answer and the honest note when it misses. | https://ghost-operator-rk7r.onrender.com/practice.html |
| **Text the line to act** | Reply BLOCK, ALLOW, VOICEMAIL, CONNECT or CODE with the alert's 5 letter reference. A text command needs the alert's 5 letter reference and must come from the owner's number. | Requirement 41 in `.kiro/specs/ghost-operator/requirements.md`; tests in `tests/server`. |
| **Safe to call, safe to run** | Caps on calls per hour and per number, call and decoy length, alerts, and a spend alarm. Unsigned webhooks get a 403. | `docs/CAPS.md` |
| **A shared scam network with an MCP server** | Installs share small signals; any MCP client (Kiro included) can query them. | `EXCHANGE_URL=http://localhost:3000 npm run mcp` (README, "Scam Exchange"). |
| **The 2 minute pitch, run by the real engine** | A self-playing tour whose numbers are built from the repo. | https://ghost-operator-rk7r.onrender.com/pitch.html |

## How Kiro built it
- Spec: `.kiro/specs/ghost-operator` (requirements in EARS, design, tasks) and two bugfix specs.
- Hooks: `.kiro/hooks`. Steering: `.kiro/steering`. Custom agents: `.kiro/agents`.
- Every run: `docs/KIRO-LOG.md`.

## Run it yourself
Node 20 or newer: `npm install`, `npm run build`, `npm run dev:server`, open http://localhost:3000. `npm run gate` runs the full test suite.
