# Demo video shot list (target 2:40, hard limit under 3:00)

Updated Nov 30, 2026 from the Kiroween judges' tips (updates page, "How to make your project stand out"): show it working in the first 10 to 15 seconds, start logged in, no setup or sign-up, no live typing, cut every wait, one strong example per feature, jump cuts, on-screen text for points, show a spec, a hook or steering on screen, no music or trademarks without rights. Presentation is 20% of the score and Best Demo goes to the top Presentation score in the top 10% overall.

Every shot below maps to a judging criterion: **Impact** (real problem, real audience, would someone use it), **Tech** (Kiro use), **Design** (complete, polished product), **Innovation** (new idea), **Presentation** (end to end, clear pitch).

| # | Time | Shot | Voice-over idea (Tony's own words are better) | Criterion |
|---|---|---|---|---|
| 1 | 0:00 to 0:12 | Cold open, real call: a friend reading a scam script ("This is Medicare, I need your card number"). The operator answers, asks one question, the decoy stalls: "Hold on, let me find my glasses." On-screen: "Scammer, stuck on hold. Minute 4." | none, let the call play | Presentation, Innovation |
| 2 | 0:12 to 0:25 | Title card: GHOST OPERATOR, "the switchboard operator, resurrected". On-screen: "2+ billion robocalls a month. Average loss per phone scam victim: $3,973." | "Every unknown call is a gamble. It might be the pharmacy. It might be a scam. So we brought back the switchboard operator." | Impact |
| 3 | 0:25 to 0:55 | A real unknown caller: "Hi, it's Dr. Lee's office about your appointment." Phone gets the push alert; tap; review card with plain reasons; tap Connect; the whisper plays; they talk. | "A real person waits a few seconds while I see who it is. One tap and we're talking." | Impact, Design |
| 4 | 0:55 to 1:10 | Mom calls from a new number, says her access code, rings straight through. | "Family gets a code. A voice that only sounds like Mom does not." | Innovation, Impact |
| 5 | 1:10 to 1:30 | Back to the scam call from shot 1: review card shows failed caller ID, VoIP line, FTC complaints, pressure phrase. Tap "Copy and open" for the FTC report. | "Every block shows its reasons. The report is already written; I just file it." | Impact, Design |
| 6 | 1:30 to 1:45 | Owner page, Your voice tab: consent sentence, record one phrase, then the decoy plays it on a call. Show "Delete my voice and consent". | "It can stall them in my own voice, only after I record my consent, and I can delete it any time." | Innovation |
| 7 | 1:45 to 1:55 | Texts tab: a scam text, link shown as plain text, "link not opened", red flags. | "It reads links. It never opens them." | Impact |
| 8 | 1:55 to 2:30 | Kiro on screen, fast cuts with labels: the spec (requirements in EARS, task list ticked), steering files, a hook firing (gate on stop, text check on write), the three custom agents, the bugfix spec for the access code bug a property test caught, the MCP server in a client. | "Built in Kiro: one spec, steering, three custom agents with hooks, property tests that caught a real bug, and an MCP server for the scam network." | Tech |
| 9 | 2:30 to 2:40 | End card: app URL, GitHub URL, "Goals and Gambles LLC, Dallas". On-screen: "0 real callers blocked in our tests." | "Ghost Operator. Number, please?" | Presentation |

Cut first if long: shot 7, then shot 6's delete step.

Dropped: the Scam Watch Crew shot (the app is not built; never show what is not real).

Checklist before recording:
- [ ] Phone test passed on the real AT&T line (shots 1, 3, 4 and 6 must be real calls)
- [ ] Scam caller is a friend reading a script, never a real scammer
- [ ] No real person's number visible (blur if needed)
- [ ] No AT&T, Apple, Android, Discord or Twilio logos on screen; no music without a license
- [ ] Logged in before recording; no setup on camera
- [ ] Numbers on screen match `evals/DECISIONS.md` and the cited sources exactly
- [ ] Under 3:00, public on YouTube
