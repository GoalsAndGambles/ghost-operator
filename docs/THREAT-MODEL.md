# Threat model (STRIDE), Nov 30, 2026 (updated Dec 1, 2026 for the live call guard and trusted contact)

Written by Claude Code from the code and a standards review (`docs/SECURITY-REVIEW-2026-11-30.md`). File and line references are to commit `eaeb864` and may move.

## What we protect
- Real callers getting through (a false block costs the owner a doctor, a school or a customer).
- The owner's data: call log, transcripts, access codes, allow and block lists, voice consent and clips.
- The owner's money: Twilio minutes and lookups.
- Trust in the shared Scam Exchange.

## Entry points
| Entry point | Who can reach it | Main control |
|---|---|---|
| `/voice/*`, `/sms/*` webhooks | Anyone on the internet | Twilio signature, checked in constant time, fails closed |
| `/owner.html` and `/api/owner/*` | Anyone | Owner key; rate limit |
| Review links from alerts | Holder of the link | HMAC signed, 15 minute expiry, one decision per call |
| `/api/sim/*` judge simulator | Anyone | Rate limit, 16 KB body cap, fictional data, no owner store |
| `/exchange/*` and the MCP server | Installs, agents | HMAC signed signals, nonce replay check, publish key |
| Voice clip URLs | Twilio during a call | Signed, 10 minute expiry |
| The caller's own words | Any caller | Treated as data; rules decide; no model at runtime |
| `/voice/guard-transcript` (live call guard, off by default) | Anyone on the internet | Twilio signature plus an HMAC token tied to the call id; fails closed; caller track and final lines only; daily minute cap |
| `/api/owner/settings`, `/api/owner/guard/respond`, `/api/owner/trusted*` | Anyone | Owner key; rate limit; 16 KB body cap |
| `/api/review/guard` | Holder of the link | The same signed review link as other owner alerts |
| `/trusted/confirm`, `/trusted/stop` | Holder of the emailed link | HMAC signed, expire in 7 and 30 days, 30 requests a minute; a GET changes nothing, only the button press does |
| `/voice/purpose`, `/voice/phrase` (family phrase, only when the owner set one) | Anyone on the internet | Twilio signature; reachable only after a valid access code in the same call; errors end in voicemail |
| `/api/owner/family-phrase`, `/api/owner/family-phrase/remove` | Anyone | Owner key; rate limit; 16 KB body cap; the answer is returned once and never again |
| `/pitch.html` | Anyone | Static page; reads only the simulator API and a generated facts file |
| `/check.html?t=`, `/api/link/check?t=` (link guard) | Anyone with a guarded link | HMAC-signed token (domain tag `ghost-link.v1.`, constant-time compare, expiry); http and https only; 2000 character cap; a 303 only for a valid token on an approved site; bad tokens get an error page, never a redirect; nothing is fetched; rate limit |
| `/share` (Web Share Target) | Anyone | Signs a token that can never skip the check page, so it is not an open redirect; rate limit; 4000 character input cap |
| `/api/owner/link/approve`, `/api/owner/link/remove` | Anyone | Owner key; approval takes the signed token, never a bare domain; lookalikes, mixed alphabets, IP addresses, shorteners, known bad domains and links with a name or password can never be approved; 200 site cap |
| `/api/owner/email/review` | Anyone | Owner key; pasted text only, nothing stored, no mailbox touched |
| `/practice.html` | Anyone | Static page; plays simulator scenarios; nothing saved |
| `/api/demo/*` judge demo desk | Anyone | Per-visitor in-memory sandbox, capped and expiring; no owner store, no mail sender, no paid service |

## Threats and controls
| STRIDE | Threat | Control today | Gap |
|---|---|---|---|
| Spoofing | Forged Twilio webhook moves a call | Signature check on every voice and SMS route | None known |
| Spoofing | Caller fakes caller ID | Caller ID rating is one signal, never proof; spoofing signals | Forwarded calls may lack the rating (phone test) |
| Spoofing | Cloned voice of a family member | Access codes; screening applies to any voice without a code | None in code; depends on owners using codes |
| Tampering | Edited review link | HMAC and expiry | None known |
| Tampering | Poisoned Scam Exchange signals | Signed signals, 3 distinct installs to count, young installs weighted half, counter-signals | Install keys are shared secrets; a stolen key can sign as that install |
| Repudiation | Owner action not traceable | Decisions stored on the call | No audit log for list, code or voice changes |
| Information disclosure | Access code leaks into logs or texts | Codes hashed; redaction proven by property tests | Codes hashed with salted SHA-256, not scrypt |
| Information disclosure | Data kept forever | None yet | Retention and auto-delete (in progress) |
| Denial of service | Flooding uses up the shared rate limit behind a proxy | Rate limits exist | Limit keyed on the proxy address (in progress) |
| Denial of service | Running up Twilio cost | Daily minute and lookup caps | None known |
| Elevation of privilege | Stolen owner key | Single key in a header | No rotation, expiry or second factor |
| Elevation of privilege | Prompt injection from caller speech | No model reads caller words at runtime | Must be designed in before any model is added |
| Spoofing | Forged live guard transcript makes a false warning | Twilio signature and a per-call HMAC token; the guard can only warn | None known |
| Tampering | Live guard ends or blocks a real call | The guard has no call action; only the owner's tap ends a call (property tests) | None known |
| Information disclosure | Live guard transcript kept or shared | Text only, stored on the call, deleted under RETENTION_DAYS; never sent to the trusted contact | Twilio processes the audio to make the text; its handling is outside our control |
| Information disclosure | Trusted contact alert leaks call content | Fixed wording: time, masked number, one reason line; no transcript, code or owner number (property tests) | The contact's email provider can read the alert |
| Spoofing | Someone is signed up as a trusted contact without agreeing | Nothing but one confirmation email until they confirm; stop link in every alert | One unwanted confirmation email is possible |
| Denial of service | Alert flood to the trusted contact | 3 an hour and 10 a day | None known |
| Repudiation | Live guard warns a real caller | Warning shows the exact words and the reason; owner chooses "I know this caller" | 3 of 10 honest money-talk test scripts are still warned (evals/DECISIONS.md, 2026-12-01) |
| Elevation of privilege | Link secret leak | One secret signs review links, guard callback tokens and trusted contact links, each with its own domain tag | No rotation; a leak affects all three |
| Spoofing | Cloned voice with a leaked access code asks for money | Family phrase: asked only after a valid code plus a pressure tactic; wrong twice goes to voicemail; call-back advice on the card | Off until the owner sets a phrase; a polite money ask with no pressure words is not asked (1 of 9 leaked-code scams missed on holdout-4) |
| Information disclosure | Family phrase answer leaks | Stored only as a salted scrypt hash; shown once; property tests search every response, alert, log line, card and TwiML | Low-entropy secret: someone who steals the owner file can guess offline |
| Elevation of privilege | Guessing the family phrase | 2 tries a call, 5 failed tries per code per day, saved at once; exact match after normalization | A close family member or a public fact can answer it; owners should pick a private question |
| Denial of service | Burning the 5 tries to lock family out | A locked code only sends callers who use a pressure tactic to voicemail; other code holders connect; owner told once with "Revoke this code" | Family who honestly ask for money in a hurry on a locked code reach voicemail until the next day |
| Denial of service | Slow hash used to load the server | The check runs only after a valid code and a pressure match, at most 2 times a call | scrypt runs on the main thread (about 0.1 s a check) |
| Tampering | A scammer uses the check page to pass their own link along (open redirect) | Tokens are signed with the server secret; the share route signs tokens that always show the check page; a 303 happens only for an approved site | A scammer can still send someone to our check page for their link, where it is labelled |
| Spoofing | A lookalike site gets approved by a slip | Approval rules run on the server from the signed token; lookalikes and the other risky kinds can never be approved | A brand-new scam domain with no warning signs shows "Looks safe so far" and can be approved |
| Tampering | Strangers fill the owner's monthly link report | Only checks with the owner key or a token Ghost Operator itself issued (signed `r` field) are recorded; share tokens never record; capped at 500; never the address | An owner who opens a shared link without the key is not counted |
| Spoofing | Approving one site on a country ending approves them all (shop.example.co.za approved co.za) | About 54 two-part endings known; a bare ending can never be approved; old stored endings are ignored | Rarer endings not on the fixed list still read as their last two labels |
| Denial of service | The live guard warns on honest money talk, so the owner learns to ignore it | Plain mentions of a balance, payment, taxes or a code warn only with urgency or secrecy in the same line | Misses a bare "confirm the code we texted you" and a calm past-due ask; an ask and its secrecy in separate lines do not combine (3 of 13 missed on the frozen holdout) |
| Repudiation | The link guard misses taps outside Ghost Operator | Stated in the README and on the page | A web app cannot catch link taps in other apps; phone apps are future work |
| Elevation of privilege | Guessing an access code from many phone numbers | Each number gets 3 wrong entries in 24 hours across all its calls, saved in the owner file; 10 wrong entries across all callers in an hour pause code entry for 1 hour, then 4, then 24 (resets after 7 quiet days), so at most 30 checked guesses on day one and 10 a day after (measured); new codes are 6 digits | Against one 6-digit code about 0.003% on day one and 0.001% a day after; an old 4-digit code about 0.1% a day until the owner changes it (the desk says so); N live codes make the odds N times larger |
| Denial of service | A bot trips the pause on purpose to turn off the code fast lane | Code holders are screened like anyone else, never blocked; one owner alert per pause, saying how long | The pause can last up to 24 hours at a time while under attack |
| Repudiation | A one-time code is reused or shared on | Spent in the same step that accepts it (two calls at once cannot both use it, tested); a second use counts as a wrong entry; expiry of 1 hour, 24 hours or 7 days; the value is shown once and never stored or logged | A code spent by a call that then fails is not given back; no record of who made which code |
| Spoofing | A bot spoofs a family member's number and burns its 3 tries | Allow-listed numbers are checked before any code; a locked number is still screened, never blocked | That number loses the code fast lane for 24 hours |
| Spoofing | Caller text check (off until a sender number is registered) | A spoofed caller cannot receive the text; passing never skips screening on its own; "Confirmed numbers ring through" is off by default | Proves the caller can read texts to that number now, not who they are; a SIM swapper passes |
| Denial of service | Text pumping through the caller text check | 1 text per call, 3 per number and 50 per owner a day; none while paused or locked; no link or name in the text | A bot can still spend 50 texts a day; a spoofed number sends a text to a stranger |
| Elevation of privilege | Desk switches turn protection off | Owner key and rate limit; each switch has a plain line under it; the protection card lists what is missing; codes off never connects anyone | No record of who flipped a switch and no confirm step in the full view |
| Tampering | The protection grade gives false comfort | The grade counts six settings checks only, never calls, and says it is not a promise | A high grade does not mean no scam got through; scams stopped is shown apart |
| Information disclosure | Carrier city and state, site names and the owner name drawn into the page | All escaped (an owner name with a script tag is tested); city and state labelled as what Twilio reports | Carrier data can be wrong |
| Spoofing | Twilio's city and state are read as where the caller is | The card says "City and state Twilio reports for this number" | The carrier record can be wrong or belong to a spoofed number |
| Information disclosure | Owner text alert travels in plain text through the carrier | Off by default; needs OWNER_SMS_ALERTS, a sender number used for nothing else and carrier approval; never the code value or the caller's words; at most 1 a call and 30 a day | The only exception to "owner alerts never by SMS"; OWNER_SMS_FROM is checked only against the Ghost Operator and owner numbers |

## Abuse and spend (Requirement 43, Dec 7, 2026)

The line is public for contest judges, so the question is what one person, one robot or one burst can spend or break. Each cap has a default in code, an optional variable, a counter on the owner desk (Get help, Safety limits) and a test. The full list, with how to read the counters, is in docs/CAPS.md.

| Cap | Default | Variable | What happens at the cap |
|---|---|---|---|
| Screened calls, whole line | 60 an hour, 300 a day | CAP_LINE_CALLS_PER_HOUR, CAP_LINE_CALLS_PER_DAY | The busy line: one Say and a hang up, no speech, lookup, hold, recording, stored call or alert. Allow list and a valid code typed on the keypad still connect |
| Calls from one number | 10 an hour, 20 a day | CAP_NUMBER_CALLS_PER_HOUR, CAP_NUMBER_CALLS_PER_DAY | Hour: straight to voicemail. Day: the busy line |
| Call length | 300 seconds with Ghost Operator (screening, hold, voicemail), decoy 180, connected conversation 14400 | CAP_CALL_SECONDS, CAP_DECOY_SECONDS, CAP_CONNECTED_SECONDS | Shorter voicemail, goodbye and hang up at the next callback; Dial timeLimit and Connect TimeLimit carry the connected cap |
| Speech turns | 6 questions, one retry each | (not set by variable) | The interview ends and the call goes to the rules |
| Alerts to the owner | 20 emails and 20 pushes an hour, 100 each a day | CAP_ALERT_EMAILS_PER_HOUR, CAP_ALERT_EMAILS_PER_DAY, CAP_ALERT_PUSH_PER_HOUR, CAP_ALERT_PUSH_PER_DAY | Held back, one summary an hour. Every email through the alert channel counts, including the trusted contact and text command results |
| Lookups | 200 a day, cached 24 hours or longer | CAP_LOOKUPS_PER_DAY | Callers are screened without lookups |
| Call minutes, model calls, guard minutes | 60, 100, 30 a day | CAP_MINUTES_PER_DAY, CAP_MODEL_CALLS_PER_DAY, CAP_GUARD_MINUTES_PER_DAY | Voicemail instead of hold, rules only, guard stops (kept) |
| Texts from one sender | 20 an hour | CAP_TEXTS_PER_NUMBER_PER_HOUR | Empty answer, no lookup, no stored text, no alert |
| Text commands from the owner | 10 an hour | (kept) | Nothing done, one notice an hour |
| Pages, /health, setup route, 404 | 1200 a minute for each address | CAP_PUBLIC_REQUESTS_PER_MINUTE | 429 |
| Other routes | 30 to 600 a minute for each address (kept) | (not set by variable) | 429 |
| Spend alarm | 1 email a day | USAGE_ALERT_DOLLARS (script) | Twilio calls POST /twilio/usage-alert, signed; the owner is emailed once a day |

| STRIDE | Threat | Control | Still not capped |
|---|---|---|---|
| Denial of service | A burst of calls fills the line and the bill | Line and number caps, busy line, call length, no lookup for a refused call | Twilio bills a call that reaches it before this server answers. A refused call still costs its first seconds. Only the spend alarm and the Twilio console can stop a flood of different numbers |
| Denial of service | One number redials all day | 10 an hour then voicemail, 20 a day then busy | A flood of many different numbers uses the line cap (60 an hour) and nothing else |
| Denial of service | Real callers shut out by the line cap | Allow list and keypad access codes still connect; the cap is a plain number the owner can raise | During a flood a real caller who knows no code hears the busy line, and is not offered voicemail |
| Denial of service | A call kept open to spend minutes | 5 minute limit on the time we spend with a caller, 3 minute decoy, 45 second hold, 2 minute voicemail | The screening and hold legs end at the next callback (a prompt of about 10 seconds), not by a Twilio timer. A bridged call is not cut at 5 minutes: it has its own 4 hour cap (CAP_CONNECTED_SECONDS), so a real conversation runs as long as it needs and only a line forgotten open is cut |
| Denial of service | Alert flood fills the owner's inbox or burns Resend | Hourly and daily caps, one summary an hour | Summary emails are extra: at most 24 emails and 24 pushes a day. Push that is held can still fall through to email, which has its own cap, so up to 40 alerts an hour can reach the owner. The trusted contact has its own 3 an hour and 10 a day |
| Denial of service | Lookups bought by an attacker | 200 a day, cache, no lookup for a refused call | The 200 can be used up by an attacker, after which callers are screened without lookups |
| Denial of service | Text flood | 20 an hour for each sender, lookups capped | Twilio bills each text it receives. Many senders each send 20 an hour. Stored texts are kept by RETENTION_DAYS only |
| Denial of service | Unsigned requests flooding webhooks | Signature check, per-address limits (voice 600, texts 120, spend alarm 30 a minute) | Requests still use the server's CPU and Render bandwidth |
| Repudiation | The spend alarm is forged | Same signature check as every webhook; the value shown is only a plain number | The once-a-day count is in memory, so a restart can allow one more email that day |
| Information disclosure | The usage script leaks a secret | Reads only from the environment, prints the account id and token never, shows a status number on error | The owner's own terminal and shell history are theirs |

Not capped anywhere in the code: Twilio recordings kept by Twilio, the size of the owner data file, Render plan limits and overage, Resend plan limits, and what Twilio bills per call or text (the counters show calls and texts, not dollars). The Twilio Usage Trigger is the only control on dollars, and it only warns.

## Out of scope today
Carrier and Twilio internals, the owner's own phone, physical access, and Render platform security.
