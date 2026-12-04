# Live call tests

`scripts/live-calls.ts` places real phone calls into the live Ghost Operator number and checks what the live server did with them. Nobody holds a phone. It is Requirement 40 in the spec.

It plays a scripted caller. Twilio calls the Ghost Operator number from a number you choose (`LIVE_TEST_FROM`). The caller leg is inline TwiML: pauses, spoken lines and keypad tones, timed from the real prompts of the call flow. After each call the script reads the result from two places: the owner API (the decision log, the waiting list, the review card, the desk counts) and the Twilio call record (status and duration). It then prints one line per scenario.

```
[PASS] good-code: call completed, 41 s; the server recorded a connect by rules using the temporary code; owner leg: no-answer
[NOT VERIFIED] held-caller: call completed, 52 s; held as expected (seen on hold), but the server records no sent alert ...
```

PASS means the evidence was seen. FAIL means the evidence contradicts the expectation. NOT VERIFIED means the script could not see enough to say, and it never rounds that up to PASS.

## Read this first

- **The owner's real phone rings** in good-code and in the first call of one-time-code. The flow rings `OWNER_PHONE_NUMBER` from the Ghost Operator number for about 20 seconds. Tell the owner, and let it ring out or decline it. Nothing else touches the phone.
- **Alert emails or pushes are sent** for the held-caller call, and for scam-caller if the screener holds it. The owner will see them.
- **wrong-codes locks `LIVE_TEST_FROM` for 24 hours.** The flow locks a number after its third wrong code in 24 hours. While locked, even a right code from that number is refused. Use a number only for these tests, and run wrong-codes last (the script does this in `all`). To test codes again the same day, use a different `LIVE_TEST_FROM`.
- **Run `all` once an hour at most.** The flow sends a number that calls more than 10 times in an hour straight to voicemail. `all` places 6 calls.
- **Ten wrong codes in an hour from all callers pause code entry for everyone** (and send the owner a "Code entry paused" alert). `all` makes at most 3 wrong entries a run, and a locked number counts no more, so one number cannot trip it alone. Do not run wrong-codes from several numbers.

## Where to run it

The script needs to reach the live server and Twilio, and read five variables from the environment: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `OWNER_KEY`, `GHOST_OPERATOR_NUMBER`, `PUBLIC_BASE_URL`. It writes none of them anywhere and prints none of them.

**Render Shell.** Open the service in the Render dashboard, then the Shell tab. The five variables are already in the environment there. Render offers the Shell on paid web services only. `render.yaml` in this repo says `plan: free`, and Render's SSH and Shell page lists free web services as not supported. If the Shell tab is missing, use a local terminal instead.

**Local terminal.** From a checkout, set the variables in that terminal session only (do not put them in a file, and do not commit them), then run the same command. In PowerShell:

```
$env:TWILIO_ACCOUNT_SID = Read-Host "Account SID"
$env:TWILIO_AUTH_TOKEN  = Read-Host "Auth token"
$env:OWNER_KEY          = Read-Host "Owner key"
$env:GHOST_OPERATOR_NUMBER = "<the Ghost Operator number>"
$env:PUBLIC_BASE_URL    = "<https address of the live service>"
```

Close the terminal afterwards. The free plan sleeps when idle, so open `<PUBLIC_BASE_URL>/health` in a browser first and wait for it to answer.

## LIVE_TEST_FROM

The number the test calls come from. Set it in the same session: `LIVE_TEST_FROM=+1XXXXXXXXXX` (Render Shell: `export LIVE_TEST_FROM=...`; PowerShell: `$env:LIVE_TEST_FROM = "..."`).

- It must be a number on your Twilio account, or a verified caller ID. To verify one, use Twilio console, Phone Numbers, Verified Caller IDs. If Twilio refuses the number, the script stops and says so.
- It must not be the Ghost Operator number. A number cannot call itself, and the script refuses it.
- It should be on no list the flow checks, and should not be the owner's number. If it is the owner's number, shares the owner's area code and exchange, or is on the allow list or the block list, the script prints a warning with the last 4 digits and marks the scenarios that special handling would change as NOT VERIFIED. It does not place those calls.

## Steps

1. `npm run live-calls -- all --dry-run`. This prints the TwiML for each scenario (code digits are hidden) and the API calls it would make. It calls neither Twilio nor the owner API, and it works with no variables set, so it can be checked on any machine.
2. Tell the owner their phone will ring.
3. One scenario: `npm run live-calls -- good-code`. Or all of them: `npm run live-calls -- all`. Several by name: `npm run live-calls -- good-code scam-caller`. The scenarios run in this order, with a 20 second pause between calls: good-code, one-time-code, scam-caller, held-caller, wrong-codes.
4. Read the lines. The exit code is 0 when nothing failed (NOT VERIFIED is not a failure), 1 when a scenario failed, 2 for a setup problem (missing variable, Twilio refusing the number, owner API unreachable), and 130 if you pressed Ctrl+C.

Ctrl+C is safe: the script ends the call and revokes the temporary codes before it exits.

## Cost

Each call runs about a minute on two legs, the one the script places and the one into the Ghost Operator number. That is a few cents of Twilio voice time per call. Spoken lines use a Polly voice, which can add a small per-character charge. `all` places 6 calls, so it is well under a dollar. Check Twilio's current voice price list for your number type, because rates differ. Time on hold, in voicemail, or in a decoy call (only if DECOY_MODE is on and a call qualifies) on the Ghost Operator side is billed the same way.

## What each scenario proves, and what it cannot

| Scenario | What the script does | PASS means | What it cannot show |
| --- | --- | --- | --- |
| good-code | Makes a temporary code through the owner API (1 hour), calls, types it, then revokes it. | The decision log has a new connect from `LIVE_TEST_FROM` recorded by rules, with the temporary code's name. The Twilio record shows the owner leg's status when it could be read. | That the owner's phone rang audibly, or that a person was connected. The leg status (for example no-answer) is the evidence. |
| one-time-code | Makes a one-time code, calls and types it, then calls again with it. | First call connects and the code shows as used. Second call does not connect and the server counted one wrong entry. | If the number is already locked or code entry is paused, the second call is refused without a count, and the line says NOT VERIFIED. |
| scam-caller | Says a scripted pitch ("This is Medicare. Your benefits are suspended. I need your card number and a gift card payment today.") with no code. | The screener rated it high risk (likely scam) and the call was not connected. The line says how it was handled: held, blocked, or voicemail. | That the rules would catch a different pitch. It is one scripted call from a number with no scam history. A caller with no history can be rated lower, and then the line says FAIL. |
| held-caller | Says a polite pitch ("Hi, this is Dr. Lee's office about your appointment on Friday") with no code. | It is never PASS on its own. The line is NOT VERIFIED when the call was held as expected, because the owner API records no sent alert. It is FAIL if the rules decided at once without holding. | That an email arrived. The server swallows alert results and shows none. Push goes first when set up, so email may not be sent at all. Check the inbox and the push. |
| wrong-codes | Types three wrong codes in one call from `LIVE_TEST_FROM`. | The desk counted the expected wrong entries (3, or fewer if this run already made some). The line says the number is locked for 24 hours and reports whether a code entry pause started. | The per-number lock itself. The owner API does not show it, so the script reports the flow's rule, not an observation. It does not assume a codes paused alert: it reports the pauses the desk counted. |

Things no scenario can show: carrier forwarding from a real phone, a push notification on a device, an email landing in an inbox, and the owner's phone ringing. Those still need the owner.

If the owner has set a family phrase, a code call answers the "What is the call about?" question with a plain sentence. It never says the phrase. If the flow still asks the phrase, the call goes to voicemail and good-code reports FAIL with that cause.

## What it changes, and what it keeps

- It changes no owner setting. It only makes temporary codes (`POST /api/owner/codes/temporary`) and revokes them (`POST /api/owner/codes/revoke`). There is no delete route: a revoked code stays in the list as "revoked" with its `live-test-xxxxxx` name and no value. A code that could not be revoked is reported by name, and expires within 1 hour anyway.
- The one-time and good-code values are sent to Twilio inside the call's TwiML, so Twilio's own call log can hold them. They are dead within seconds of the call ending (revoked), and no longer than an hour at worst.
- It prints no secret, no code, no token and no phone number except the last 4 digits. All printed text and all error text pass through one redactor. It writes no file.
- It never uses a real phone number in its tests, samples or this page. Tests use 555 numbers.

## If a scenario fails

- good-code FAIL with "recorded voicemail" or "no call recorded": the number may be locked from an earlier wrong-codes run (24 hours), code entry may be paused, a family phrase may have been asked, or the call limit of 10 an hour was passed. The line lists the possible causes.
- scam-caller FAIL "rated medium": the pitch alone did not reach high risk from a number with no history. That is a finding about the rules, not about the script. Do not change the rules to make it pass.
- Twilio refuses the number: verify it under Phone Numbers, Verified Caller IDs, then run again.
- "Could not read the owner API": check `OWNER_KEY` and `PUBLIC_BASE_URL`, and that the service is awake.
