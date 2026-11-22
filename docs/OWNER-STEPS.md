# Owner steps (Tony only)

Claude does not sign in, enter credentials, create accounts, change phone settings, push, upload or submit. These are yours.

## Today (Sun Nov 22)
1. **Devpost**: https://kiroween.devpost.com/ , "Join Hackathon". Make your Devpost profile name match your government ID exactly (the credit ID check compares them).
2. **Who enters**: you as an individual, or Goals and Gambles LLC with you as Representative.
3. **Kiro**: install the Kiro IDE from https://kiro.dev/ and sign in. Find your Kiro user ID.
4. **Credits, today**: Resources tab, Credit Request Form. Needs your Kiro user ID and an ID check (selfie plus government ID, run by Didit). Deadline Tue Dec 1, 2:00 pm CT; review takes up to 48 business hours and Thanksgiving is slow. Backup: Kiro Pro's first upgrade gives the rest of the month free plus 500 trial credits (card needed).
5. **GitHub**: create two **public** repos under the same account: `ghost-operator` and `scam-watch-crew` (the Crew bonus requires the same GitHub account). Do not add a README or license on GitHub. For each folder:
   ```powershell
   cd C:\Users\agamb\Code\kiroween-2026
   ```
   ```powershell
   git add -A; git commit -m "Planning docs and first spec draft (drafted with Claude Code, no app code)"
   ```
   ```powershell
   git remote add origin https://github.com/<owner>/ghost-operator.git
   ```
   ```powershell
   git push -u origin main
   ```
   Repeat in `C:\Users\agamb\Code\scam-watch-crew` with the `scam-watch-crew` repo. Check that each About box shows "MIT license".
6. **Twilio**: create or use the GGLLC Twilio account, buy one local voice number, and **set a spend limit or low balance**. Calls and receiving texts need no texting registration. **Texting back** (the screening plan) needs A2P 10DLC brand and campaign approval for Goals and Gambles LLC, or toll-free verification if you use a toll-free number. That is your call to start; approval may not arrive by Dec 4, so the contest demo shows replies in the simulator and the real reply switch stays off until approved. Put the Account SID, auth token and number in `kiroween-2026\.env` yourself (it is gitignored), never in chat.
7. **FTC data key**: get a free key at https://api.data.gov/signup/ and put it in `.env` as well (it also goes in `scam-watch-crew\.env`).
8. **Open `kiroween-2026` in Kiro** and follow `docs/PLAN.md`.

## Phone setup for the spike (Mon Nov 23, your AT&T phone)
9. Save the Twilio number as a contact named "Ghost Operator".
10. Turn on Silence Unknown Callers (iPhone: Settings, Apps, Phone) or Do Not Disturb with contacts allowed (Android).
11. Dial `*61*<Twilio number>#` and press call. Undo any time with `#61#`. If AT&T rejects the code, call AT&T support and ask for "conditional call forwarding on no answer". These codes have not been checked against an AT&T page.
12. Call yourself from a second phone that is NOT in your contacts and watch what reaches Twilio. Write the results in `docs/KIRO-LOG.md`.

Note: forwarding replaces AT&T voicemail for unanswered calls while it is on.

## During the build
13. Drive Kiro yourself; keep `docs/KIRO-LOG.md` with screenshots in `docs/kiro-shots/`.
14. Kiro Crew for Scam Watch: install the Crew desktop app, sign in, and watch memory use (see `scam-watch-crew/docs/PLAN.md`). Make a private Discord server or Telegram chat for the alert test.
15. **Render deploy**: create the web service, set env vars yourself, and approve each deploy. The demo must stay free and working until Jan 29, 2027, so keep the daily caps low.
16a. **Your voice (only if you want mimic mode)**: once Kiro builds task 13, record the consent statement yourself in the owner page, then record the short stall phrases (about 15 clips, under 5 seconds each). Only your own voice. You can delete them any time.
16b. **Decoy test calls**: only call your Ghost Operator number from phones you or a friend own, reading a scam script. Never call or provoke real scammers for the video.
16c. **Reports**: the app prepares the FTC or Do Not Call report and opens the official page; you review and submit it yourself. File only real scam calls, never test calls.
16d. **Recording notice**: every call says "may be recorded". This is a safeguard, not legal advice; if Ghost Operator becomes a paid product, have a lawyer review recording and decoy calls.

## Bonus prizes
16. **Startup ($10K)**: your LinkedIn URL and the startup website (ggsoftwarelabs.com, if that is the one to judge).
17. **Kiro Crew App ($1K)**: the `scam-watch-crew` public repo URL plus a short description of its features.
18. **Blog**: a public post on a third-party platform during the submission period, saying it was written as part of the Kiroween 2026 hackathon.
19. **Social Blitz**: a post that **starts** with `#KiroweenHackathon26`, then your favorite thing about Kiro, in your own words.

## Video
20. Record per `docs/SHOT-LIST.md`. Under 3 minutes, no copyrighted music or third-party logos, public on YouTube.

## Submit (target noon CT Fri Dec 4; hard deadline 4:00 pm CT)
21. Devpost form: category **Resurrection**; bonuses Startup, Kiro Crew App, Blog, Social Blitz; app URL (simulator link for judges), GitHub URL, YouTube URL; description; Kiro write-up (`docs/KIRO-STRATEGY.md` and `docs/KIRO-LOG.md`, including the Claude Code disclosure); testing notes (no login, simulator works anywhere, real calls US only).
22. Final checklist:
    - [ ] Both repos public, LICENSE detected, `/.kiro` with specs, steering, hooks and agents
    - [ ] `.gitignore` does not mention `.kiro`
    - [ ] Simulator works in a private window with no login
    - [ ] Video public, under 3:00, shows a real call working
    - [ ] Write-up states Claude Code drafted the planning docs and first spec, and Kiro wrote the app
    - [ ] Write-up names O2's Daisy (2024) as prior art and says what is different; never claims automatic FTC reporting
    - [ ] Credit code redeemed (by Dec 4)
    - [ ] Phone forwarding turned off afterwards if you want AT&T voicemail back (`#61#`)
