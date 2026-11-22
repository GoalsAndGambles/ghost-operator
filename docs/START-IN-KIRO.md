# Start in Kiro: the first hour

Checked on this PC Nov 22, 2026: Node 24, npm 11 and git are installed, and git knows your name. Kiro IDE is installed (per Tony). Kiro menu names below come from the kiro.dev docs; if a button is named a little differently on your screen, ask Kiro in chat "where is <button>?".

## 0. Save the starting point (5 min, before Kiro changes anything)
This first commit proves which files existed before Kiro started.
```powershell
cd C:\Users\agamb\Code\kiroween-2026
```
```powershell
git add -A; git commit -m "Planning docs and first spec draft (drafted with Claude Code, no app code)"
```
If the public GitHub repo `ghost-operator` exists already, connect and push now (otherwise do it at step 6):
```powershell
git remote add origin https://github.com/<owner>/ghost-operator.git
```
```powershell
git push -u origin main
```

## 1. Open the folder (2 min)
1. In Kiro: **File, Open Folder**, pick `C:\Users\agamb\Code\kiroween-2026`, and trust the folder if asked.
2. Click the **Kiro** (ghost) icon on the left bar. You should see sections for Specs, Agent Hooks, Agent Steering and MCP.

## 2. Check that steering loaded (5 min)
1. Under **Agent Steering** you should see 5 files: `product.md`, `tech.md`, `structure.md`, `grounding.md`, `switchboard-ui.md`.
2. In Kiro chat type:
   > Which steering files are included right now? In 3 lines, what are Ghost Operator's three jobs and its rules for decoy mode?
3. Good answer: protect, confuse, report; decoy only on high-confidence scams; never shares realistic personal details; reports are filed by the owner. `grounding.md` and `switchboard-ui.md` load only when matching files are open; that is expected.
4. Do **not** click "Generate Steering Docs" yet; it may overwrite these files. If you want it later, commit first so git can restore anything you do not like.
5. Screenshot the steering list into `docs/kiro-shots/` (make the folder).

## 3. Review the spec (15 min)
1. Under **Specs** open `ghost-operator`, then `requirements.md`.
2. Click **Analyze Requirements**. Read what it flags (gaps, conflicts). Ask Kiro to fix the ones you agree with, then approve.
3. In chat:
   > #spec:ghost-operator Update design.md to match the approved requirements. Keep the decoy, report and mimic rules.
4. Open `tasks.md` and click **Sync Files** so the task list matches.
5. Screenshot the Analyze results and the task list.

## 4. Make the custom agents and first 2 hooks (10 min)
1. In chat:
   > Create workspace custom agents from docs/agents-draft/telecom-builder.md, scam-analyst.md and security-reviewer.md.
2. Agent Hooks panel, **+**, **Ask Kiro to create a hook**, and paste hook 1 from `docs/PLAN.md` ("After any TypeScript file under src/engine is saved, run the engine unit and property tests...").
3. Repeat for hook 2 ("Before you finish a task, run npm run gate and do not call the task done if it fails").
4. Confirm the new files appear under `.kiro/agents/` and `.kiro/hooks/`.

## 5. Run the first tasks (20 min)
Task 0 (the phone test) needs Twilio and your second phone; do it when those are ready (`docs/OWNER-STEPS.md` steps 6 to 12). Today, start with the code that needs no accounts:
1. In `tasks.md`, click **Start task** next to **task 1** (scaffold and gate), or type:
   > #spec:ghost-operator run task 1
2. When it finishes, in a terminal (Kiro's built-in one is fine):
   ```powershell
   npm run gate
   ```
   It must end with no errors.
3. Then run **task 2.1** (decision rules) the same way, using the scam-analyst agent if Kiro offers a choice. Watch hook 1 fire when it saves engine files; screenshot that.
4. Write one line per task in `docs/KIRO-LOG.md`: what Kiro did, what it got right or wrong.

## 6. When to commit and push
- **Commit after every task that passes `npm run gate`**, with a message naming the task:
  ```powershell
  git add -A; git commit -m "Task 1: scaffold and gate (built in Kiro)"
  ```
- **Push at least at the end of every work session** (your public repo must hold real history, and it is your backup while traveling):
  ```powershell
  git push
  ```
- Never commit `.env` (it is gitignored). Never add `.kiro` to `.gitignore`.
- If a task leaves the gate failing, do not commit; ask Kiro to fix it first, or run a Bugfix Spec if it keeps failing (that also counts for the write-up).

## Kiro CLI (lighter on memory than the IDE)
Found Nov 22: the installer `kiro-cli-x86_64-pc-windows-msvc.msi` is in your Downloads folder but **not installed yet** (`kiro-cli` is not on the PATH). Claude does not run installers for you.
1. Double-click `C:\Users\agamb\Downloads\kiro-cli-x86_64-pc-windows-msvc.msi` and finish the installer. Only do this if you downloaded it yourself from kiro.dev.
2. Open a **new** PowerShell window (so the PATH refreshes) and check:
   ```powershell
   kiro-cli --version
   ```
3. Sign in when it asks (yours to do). Run `kiro-cli --help` to see the exact sign-in and chat commands for your version.
4. Start a chat inside the repo:
   ```powershell
   cd C:\Users\agamb\Code\kiroween-2026
   ```
   ```powershell
   kiro-cli chat
   ```
   Then ask the same steering check as step 2 above, and run small tasks, for example "Read .kiro/specs/ghost-operator/tasks.md and do task 2.2, then run npm run gate". (The `#spec` shortcut is documented for the IDE; not checked in the CLI.)
5. Use the **IDE** for Analyze Requirements, Sync Files and property-based tests (the docs list PBT as IDE only). Use the **CLI** for everyday tasks and fixes. Note in `docs/KIRO-LOG.md` how the two felt different; the rules ask about that.
6. Do not keep the IDE, the CLI chat and a dev server all busy at once on this 7.9 GB PC.

## After the first hour
Follow `docs/PLAN.md` day by day. Next up: task 0 on the real phone, then task 2 (engine and property tests).
