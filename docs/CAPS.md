# Abuse and spend caps

Requirement 43. These limits keep one person, a robot or a burst of calls from running up the Twilio, Resend, lookup or Render bill, from flooding the owner with alerts, or from making the line useless for real callers. Each limit has a default in code, an optional variable, a plain counter on the owner desk and a test.

## Every cap

| What | Default | Variable | At the limit |
|---|---|---|---|
| Screened calls, whole line, an hour | 60 | CAP_LINE_CALLS_PER_HOUR | Busy line |
| Screened calls, whole line, a day | 300 | CAP_LINE_CALLS_PER_DAY | Busy line |
| Calls from one number, an hour | 10 | CAP_NUMBER_CALLS_PER_HOUR | Straight to voicemail |
| Calls from one number, a day | 20 | CAP_NUMBER_CALLS_PER_DAY | Busy line |
| Longest call | 300 seconds | CAP_CALL_SECONDS (30 to 3600) | Goodbye and hang up |
| Longest decoy call | 180 seconds | CAP_DECOY_SECONDS (30 to 3600) | Polite goodbye |
| Longest connected conversation with the owner | 14400 seconds (4 hours) | CAP_CONNECTED_SECONDS (30 to 14400) | Twilio ends the call |
| Alert emails an hour and a day | 20 and 100 | CAP_ALERT_EMAILS_PER_HOUR, CAP_ALERT_EMAILS_PER_DAY | Held, one summary an hour |
| Push alerts an hour and a day | 20 and 100 | CAP_ALERT_PUSH_PER_HOUR, CAP_ALERT_PUSH_PER_DAY | Held, one summary an hour |
| Number lookups a day | 200 | CAP_LOOKUPS_PER_DAY | Screened without lookups |
| Call minutes a day | 60 | CAP_MINUTES_PER_DAY | Unknown callers go to voicemail |
| Model calls a day | 100 | CAP_MODEL_CALLS_PER_DAY | Rules-only text |
| Live guard minutes a day | 30 | CAP_GUARD_MINUTES_PER_DAY | The guard stops |
| Texts from one sender, an hour | 20 | CAP_TEXTS_PER_NUMBER_PER_HOUR | Ignored |
| Owner text commands, an hour | 10 | (fixed) | Nothing done |
| Page requests a minute from one address (pages, /health, setup route, 404) | 1200 | CAP_PUBLIC_REQUESTS_PER_MINUTE | 429 |
| Spend alarm email | 1 a day | (fixed) | No second email |

A variable must be a whole number from 1 to 100000 (a length: 30 to 3600). Anything else is ignored and the default is used. Other routes keep their own per-address limits (30 to 600 a minute) and are not set by variable.

## The busy line

When the line is over its hour or day limit, or one number is over its day limit, the caller hears "Ghost Operator is busy. Please call back later." and the call ends. No question is asked, no lookup is made, nothing is recorded or stored and no alert is sent. Two kinds of caller still get through, because their numbers or codes were set by the owner: an allow-listed number connects as always, and a caller who types a valid access code on the keypad during the message connects (a spoken code is ignored on a busy line, to avoid paying for speech recognition). A block-listed number hears the usual goodbye. A caller who is not one of these hears the busy line and is not offered voicemail.

## Call length

Time Ghost Operator itself spends with the caller (screening, questions, hold and the voicemail recording) is limited to 300 seconds (CAP_CALL_SECONDS). The limit is set on the voicemail recording (cut to the time left, at least 10 seconds) and on the decoy (3 minutes, never past the call). Twilio has no total limit for the leg from the caller, so the screening and hold steps are ended by this server at the next Twilio callback (each prompt lasts about 10 seconds): the caller hears "Sorry, we have run out of time for this call. Goodbye."

Once the owner is connected, the conversation is not cut at 5 minutes. A family member who rings through can talk as long as they like. A separate cap, CAP_CONNECTED_SECONDS (default 14400, which is 4 hours and Twilio's maximum timeLimit; 30 to 14400 when set), is set on the Dial to the owner (timeLimit) and on the Connect call to the owner (TimeLimit), so only a line forgotten open is cut.

## Reading the counters

Open the owner desk. In the simple view choose Get help and read Safety limits. In the full view open Safety settings and read Safety limits. Each line says what was used and what is allowed, for example "Calls screened this hour: 12 of 60." A line starts with "Limit reached." when it is full. The counts start again when the server restarts (on the free Render plan that includes every wake-up after a sleep).

## The spend alarm

The caps count calls, texts and emails, not dollars. The spend alarm watches dollars and only warns.

1. Open a terminal on your own computer. Set the settings for this terminal only, without writing them into a file: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `PUBLIC_BASE_URL` (the public https address of the live service) and, if you want something other than 10 dollars a day, `USAGE_ALERT_DOLLARS`.
2. Run `npm run usage-trigger -- --dry-run` and read what it would send. Nothing is sent to Twilio.
3. Run `npm run usage-trigger` to create the trigger. Twilio will post to `PUBLIC_BASE_URL/twilio/usage-alert` when a day's total spend passes the value, once a day at most.
4. Run `npm run usage-trigger -- --list` to see the triggers on the account.
5. The server needs `TWILIO_AUTH_TOKEN`, `PUBLIC_BASE_URL`, `ALERT_EMAIL_TO`, `ALERT_EMAIL_API_KEY` and `ALERT_EMAIL_FROM` for the email to go. It checks Twilio's signature, then emails "Twilio spend passed $10 today. Open the Twilio console." once a day. This email does not depend on the Email alerts switch and is not counted in the 20 an hour.

The script never prints the account id or the token. To stop the alarm, delete the trigger in the Twilio console.

## What is not capped, and what was not tried

- Twilio bills a call or text that reaches Twilio before this server can refuse it. The busy line makes a refused call short, not free. A flood of many different numbers is limited only by the line cap and by the spend alarm.
- Twilio recordings are kept by Twilio. The retention job does not delete them and no cap limits them.
- The size of the owner data file, Render plan limits and overage, and Resend plan limits are not capped by this code.
- The counters are in memory. A restart resets every window, the held alert count and the once-a-day spend email.
- Not verified against live services: that Twilio honours `timeLimit` and `TimeLimit` on these calls as documented, that the usage trigger posts the field this server reads (`TriggerValue`), and what any of this costs. The tests use local stand-ins for Twilio and Resend.
