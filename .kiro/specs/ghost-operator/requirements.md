# Requirements: Ghost Operator (first draft)

Draft written outside Kiro on Nov 22, 2026. In Kiro: open this spec, run "Analyze Requirements", fix what it finds, approve, then let Kiro regenerate design.md and tasks.md (Sync Files).

## Introduction
Ghost Operator screens unknown calls for a person's real phone number, keeps high-confidence scammers busy with a decoy (optionally in the owner's own consented voice), and prepares FTC reports the owner files with one tap. The carrier forwards unanswered calls to a Ghost Operator number. The system looks up the caller, asks why they are calling, holds them, and lets the owner decide from a review link. Contacts ring the owner's phone directly and never reach Ghost Operator. Texts are not intercepted.

## Glossary
- **Owner**: the person whose phone is protected.
- **Signals**: caller ID verification rating (StirVerstat), line type, carrier, caller name, issued area, FTC complaint count, Scam Watch watch-list match, allow and block list match, caller's stated reason.
- **Decision**: connect, voicemail, callback request or block, with reasons.
- **Review card**: the owner's page for one call.

## Requirement 1: Accept forwarded calls
**User story:** As an owner, I want unanswered calls on my real number to reach Ghost Operator, so that unknown callers are screened before they reach me.

Acceptance criteria
1. WHEN a call arrives at the Ghost Operator number THE SYSTEM SHALL verify the Twilio request signature and reject unsigned requests.
2. WHEN a call arrives THE SYSTEM SHALL record From, To, ForwardedFrom (if present), StirVerstat (if present) and the time.
3. WHEN StirVerstat is missing THE SYSTEM SHALL record the rating as "not available" and SHALL NOT treat that alone as a failure.
4. WHEN a call arrives THE SYSTEM SHALL say "This call is screened by an automated assistant and may be recorded" to every caller before asking any question, so callers from two-party-consent states are notified.

## Requirement 2: Look up the number
**User story:** As an owner, I want facts about the number, so that I can judge a caller I do not know.

Acceptance criteria
1. WHEN a call arrives THE SYSTEM SHALL fetch line type, carrier and caller name for the number, using a cached result if one is less than 7 days old.
2. WHEN a call arrives THE SYSTEM SHALL fetch the FTC complaint count, subjects and date range for the number, using a cache less than 24 hours old.
3. WHEN a lookup fails or times out after 3 seconds THE SYSTEM SHALL continue with the signals it has and mark the missing ones.
4. THE SYSTEM SHALL describe area only as "number issued in <city, state>" from the area code and exchange.
5. WHEN caller ID verification failed THE SYSTEM SHALL show a warning that the number may be faked and its lookups may describe someone else.

## Requirement 3: Access code fast lane
**User story:** As an owner, I want people I trust to skip screening with a code, so that family and clients reach me instantly.

Acceptance criteria
1. WHEN a call is answered THE SYSTEM SHALL say "Thanks for calling. May I have your name, or your access code?" and accept a code by keypad or speech.
2. WHEN the caller gives a valid, unexpired, unrevoked code THE SYSTEM SHALL connect the call without further screening and log which code was used.
3. WHEN the caller gives a wrong code 3 times on one call THE SYSTEM SHALL stop accepting codes for that call and continue with the screening interview.
4. WHEN one number gives wrong codes on 3 separate calls within 24 hours THE SYSTEM SHALL stop accepting codes from that number for 24 hours.
5. THE SYSTEM SHALL store codes hashed and SHALL NOT speak, display or log a code's value.
6. WHEN the owner creates a code THE SYSTEM SHALL let them name it, set an optional expiry and revoke it later.

## Requirement 4: Screening interview
**User story:** As a caller without a code, I want to explain who I am, so that I can still get through.

Acceptance criteria
1. WHEN no valid code is given THE SYSTEM SHALL ask questions from the approved question bank: name, who they want to reach, what the call is about, how they got the number, and a callback number.
2. WHEN an answer is vague or missing THE SYSTEM SHALL ask at most 2 follow-up questions from the bank, and SHALL end the interview after 6 questions or 90 seconds.
3. WHEN the caller says nothing for 6 seconds THE SYSTEM SHALL ask once more and then move on.
4. WHEN the caller's words include a payment demand, gift cards, wire transfer, crypto, a request for a one-time code, or a government or bank threat THE SYSTEM SHALL add a "pressure tactic" signal with the matched phrase.
5. WHEN the caller avoids saying who they are or why after the follow-ups THE SYSTEM SHALL add an "evasive" signal.
6. THE SYSTEM SHALL NOT ask for passwords, card or bank numbers, SSNs or one-time codes, and SHALL NOT make promises on the owner's behalf.
7. THE SYSTEM SHALL record every question and answer in the transcript.

## Requirement 5: Decide with code rules
**User story:** As an owner, I want clear rules, so that real callers get through and scammers do not.

Acceptance criteria
1. WHEN the number is on the allow list THE SYSTEM SHALL connect the call without holding.
2. WHEN the number is on the block list THE SYSTEM SHALL end the call politely and log it.
3. WHEN caller ID verification failed AND the number has 3 or more FTC complaints THE SYSTEM SHALL recommend block.
4. WHEN a pressure tactic signal is present THE SYSTEM SHALL recommend block or voicemail and SHALL NOT recommend connect.
5. WHEN an evasive signal is present and caller ID verification is not A THE SYSTEM SHALL recommend voicemail.
6. WHEN the number matches the Scam Watch watch list THE SYSTEM SHALL add that as a reason and raise the risk level, and SHALL NOT block on that signal alone.
7. THE SYSTEM SHALL attach a plain-language reason to every recommendation.
8. WHEN a model summary or classification is used THE SYSTEM SHALL NOT let it override rules 5.1 to 5.5.
9. WHEN a valid access code was given THE SYSTEM SHALL connect, as in Requirement 3.2, and no other rule SHALL block it except the block list.

## Requirement 6: Hold and owner review
**User story:** As an owner, I want to see the facts while the caller waits, so that I decide in seconds.

Acceptance criteria
1. WHEN the recommendation is not an immediate connect or block THE SYSTEM SHALL place the caller on hold with music and send the owner a review link by web push or email.
2. WHEN the owner opens the link THE SYSTEM SHALL show the review card with every signal, the transcript, the recommendation with reasons, and Connect, Voicemail, Callback and Block buttons.
3. WHEN the owner taps Connect THE SYSTEM SHALL call the owner from the Ghost Operator number, play a one-sentence whisper summary, and bridge the caller when the owner presses 1.
4. WHEN the owner taps Voicemail, Callback or Block THE SYSTEM SHALL move the caller to that path within 2 seconds.
5. WHEN the owner has not decided after 45 seconds THE SYSTEM SHALL apply the recommendation, except that connect becomes voicemail.
6. WHILE on hold THE SYSTEM SHALL offer the caller: press 1 to leave a voicemail, press 2 to request a callback.

## Requirement 7: Voicemail and callback
**User story:** As a caller, I want a way to leave a message, so that I am never just dropped.

Acceptance criteria
1. WHEN a caller chooses voicemail THE SYSTEM SHALL record up to 2 minutes and attach it to the review card.
2. WHEN a caller requests a callback THE SYSTEM SHALL confirm the callback number by reading it back and add it to the owner's callback list.
3. WHEN a call ends THE SYSTEM SHALL keep the review card with its final decision in the decision log.

## Requirement 8: Setup wizard
**User story:** As an owner, I want step by step setup, so that I can turn this on and off safely.

Acceptance criteria
1. THE SYSTEM SHALL show the carrier forwarding code and the undo code for the owner's carrier, starting with AT&T.
2. THE SYSTEM SHALL tell the owner to save the Ghost Operator number as a contact so Connect calls ring through.
3. THE SYSTEM SHALL offer a test call button that confirms forwarding works.

## Requirement 9: Text screening
**User story:** As an owner, I want suspicious texts checked without anyone opening their links, so that I never get tricked by a text.

Scope note (Nov 22 review): free tools such as Scamio and Norton Genie already check texts, so for the contest build only 9.2 and 9.3 (paste-in review, never open links) are required. Items 9.1 and 9.4 to 9.7 are post-contest unless time allows.

Acceptance criteria
1. WHEN a text arrives on the screening number THE SYSTEM SHALL extract phone numbers and link domains from the text, run the number lookups, and list red flags with reasons on the dashboard.
2. THE SYSTEM SHALL NOT open, fetch, preview or unfurl any link in a text.
3. WHEN the owner pastes a text from their carrier number into the dashboard THE SYSTEM SHALL review it the same way.
4. WHEN a text sender is on the allow list or uses a valid access code in the text THE SYSTEM SHALL mark it as trusted and notify the owner.
5. WHEN SMS_REPLIES_ENABLED is true AND the owner's plan includes screening replies AND the number's carrier verification is approved THE SYSTEM SHALL reply to an unknown sender with a short screening question, at most once per sender per day.
6. WHEN any of the conditions in 9.5 is not met THE SYSTEM SHALL NOT send any SMS and SHALL show "replies pending carrier approval" on the dashboard.
7. WHEN a sender replies STOP THE SYSTEM SHALL never text that sender again.

## Requirement 10: Judge simulator
**User story:** As a judge, I want to try it with no phone setup, so that I can see it work.

Acceptance criteria
1. WHEN a judge opens the simulator THE SYSTEM SHALL let them pick or type a caller number and a spoken reason, and play the full flow in the browser.
2. THE SYSTEM SHALL label simulated calls as simulated and keep them apart from real calls.

## Requirement 11: Safety, privacy and cost
**User story:** As the owner paying for the service, I want limits, so that a public demo cannot run up a bill or leak data.

Acceptance criteria
1. THE SYSTEM SHALL cap minutes, lookups and model calls per day using environment variables, and fall back to rules-only voicemail when a cap is hit.
2. THE SYSTEM SHALL store audio only for voicemails the caller chose to leave and for decoy calls (report evidence).
3. WHEN community sharing is turned on THE SYSTEM SHALL share only the blocked caller's number, category and area code with Scam Watch, never the owner's number or any transcript.
4. THE SYSTEM SHALL never send API keys to the browser.

## Requirement 12: Mimic the owner's voice (opt-in)
**User story:** As an owner, I want the decoy to sound like me, so that scammers believe they reached me, without anyone else's voice ever being used.

Acceptance criteria
1. THE SYSTEM SHALL keep mimic mode off until the owner records a spoken consent statement, and SHALL store the consent recording with its date.
2. WHEN mimic mode is on THE SYSTEM SHALL play only clips the owner recorded, or a plain synthetic voice.
3. THE SYSTEM SHALL NOT accept voice clips uploaded from files; clips are recorded live in the owner page after consent.
4. WHEN the owner deletes their consent or clips THE SYSTEM SHALL turn mimic mode off and delete the clips within 1 minute.
5. THE SYSTEM SHALL NOT use any other person's voice.

## Requirement 13: Confuse scammers (decoy mode)
**User story:** As an owner, I want high-confidence scam calls kept busy, so that scammers waste time they would spend on real victims.

Acceptance criteria
1. WHEN code rules mark a call as a high-confidence scam AND decoy mode is on THE SYSTEM SHALL start the decoy instead of blocking.
2. WHEN a call is not a high-confidence scam THE SYSTEM SHALL NOT start the decoy, and SHALL use the screening interview, then voicemail or connect.
3. THE SYSTEM SHALL NOT let model output start decoy mode.
4. WHILE in decoy mode THE SYSTEM SHALL speak only lines from the stall bank, the owner's clips, or generated lines that pass the decoy line checker.
5. THE SYSTEM SHALL reject any decoy line that contains a realistic card, account, SSN, phone or ZIP number, a date of birth, a street address, an agreement or payment confirmation, or more than 25 words.
6. WHEN a decoy call reaches 10 minutes, or the daily decoy minutes cap is reached, THE SYSTEM SHALL end the call politely.
7. WHEN a decoy call ends THE SYSTEM SHALL save the recording, transcript and duration, and create a report draft.

## Requirement 14: Report scammers
**User story:** As an owner, I want a ready-made report, so that filing with the FTC takes one tap.

Acceptance criteria
1. WHEN a call ends as blocked or decoyed THE SYSTEM SHALL create a report draft with the scam number, date and time with time zone, caller ID rating, what the caller asked for, and a summary of at most 100 words taken from the transcript.
2. WHEN the owner taps "File report" THE SYSTEM SHALL copy the draft text and open the official FTC report page or the Do Not Call complaint page in a new tab.
3. THE SYSTEM SHALL NOT submit reports automatically and SHALL NOT say a report was filed unless the owner marks it filed.
4. WHEN the owner marks a report as filed THE SYSTEM SHALL record the date and, if community sharing is on, share the number and category with Scam Watch.

## Requirement 15: Scam Exchange (agents sharing signals)
**User story:** As an owner, I want my Ghost Operator to learn from other users' blocked calls, so that soft scams no single phone can spot are still caught.

Acceptance criteria
1. WHEN community sharing is on AND a call ends as block, voicemail or decoy THE SYSTEM SHALL send a signal with only: caller number, category, decision, caller ID rating, issued area code, carrier, line type, hour time bucket and a pseudonymous install id.
2. THE SYSTEM SHALL NOT include the owner's number, transcripts, recordings or voice in any signal.
3. WHEN a call arrives THE SYSTEM SHALL ask the Exchange about the caller number with a 1 second timeout, and SHALL continue without network data on timeout or error.
4. THE SYSTEM SHALL count at most one signal per install per number, cap signals per install per day, and weight installs younger than 7 days at half.
5. WHEN a number has signals from 3 or more different installs in the last 14 days THE SYSTEM SHALL mark it network flagged, with the install count and top categories.
6. THE SYSTEM SHALL halve a signal's weight after 14 days and drop it after 90 days.
7. WHEN an owner connects a network-flagged caller and marks the call real THE SYSTEM SHALL send a counter-signal that lowers the number's score.
8. THE SYSTEM SHALL sign each signal with the install's key and reject unsigned or replayed signals.

## Requirement 16: Network-aware decisions
**User story:** As an owner, I want network flags used carefully, so that spoofed innocent numbers are not punished forever.

Acceptance criteria
1. WHEN a caller is network flagged AND not allow-listed AND gave no valid access code THE SYSTEM SHALL recommend voicemail with the reason "reported by N other Ghost Operator users in the last 14 days".
2. WHEN a caller is network flagged AND a pressure tactic is present AND decoy mode is on THE SYSTEM SHALL treat the call as a high-confidence scam.
3. THE SYSTEM SHALL NOT block a number on network flags alone.
4. THE SYSTEM SHALL label any demo network data "simulated".

## Requirement 17: Trace problem areas and build evidence
**User story:** As an owner or caretaker, I want to see where scam calls come from and what they ask for, so that I can warn people and support official reports.

Acceptance criteria
1. THE SYSTEM SHALL show hotspots for the last 7 and 28 days by issued area code, carrier, line type, caller ID failure rate, scam category and hour of day.
2. THE SYSTEM SHALL show target areas only at city level or coarser.
3. THE SYSTEM SHALL describe locations as "numbers issued in" and SHALL state that tracing a call to its source is done by carriers, the FCC and the FTC.
4. WHEN a number has 2 or more owner-filed reports THE SYSTEM SHALL build an evidence pack (dates, install count, carrier, caller ID ratings, categories, what was asked for) that the owner can copy for an FTC or FCC complaint or for the carrier that owns the number.
5. THE SYSTEM SHALL expose read-only MCP tools for lookup_number, recent_signals and hotspots, and a publish_watchlist tool limited to the Scam Watch agent's key.

## Requirement 18: Spoofing and number-cycling signals
**User story:** As an owner, I want the screener to recognize how scammers actually place calls today, so that rented, cycled and faked numbers get extra scrutiny. (Background: docs/SCAM-TACTICS.md.)

Every signal below adds risk with a plain-language reason. None blocks a call on its own. The allow list and a valid access code always win.

Acceptance criteria
1. WHEN caller ID verification failed, is missing, or is C THE SYSTEM SHALL raise risk and add the reason.
2. WHEN caller ID verification is A THE SYSTEM SHALL NOT lower risk below neutral because of it.
3. WHEN the caller number is on the spoof watch list (owner-editable bank, IRS, SSA, police, 911 and toll-free numbers) THE SYSTEM SHALL send the call to screening and SHALL NOT let it ring through without screening.
4. WHEN the caller number's area code and exchange are not assigned in the NANPA CO-code data THE SYSTEM SHALL raise risk with the reason "number block not assigned".
5. WHEN the line type is non-fixed VoIP AND the carrier is named in an FCC order or was removed from the Robocall Mitigation Database THE SYSTEM SHALL raise risk with the reason "carrier named in FCC orders".
6. WHEN the caller number has the same area code and exchange as the owner's number THE SYSTEM SHALL add a mild "neighbor match" risk.
7. WHEN the scam network shows a burst (many installs reporting one number, one area code and exchange, or one carrier within 24 hours) THE SYSTEM SHALL raise risk with the burst size.
8. WHEN the caller says nothing through the screening questions THE SYSTEM SHALL add a "silent caller" risk.
9. THE SYSTEM SHALL show every spoof signal on the review card with its source.

## Requirement 19: Scam news agent
**User story:** As an owner and caretaker, I want the system to keep up with new scam tactics, so that protection improves as scammers change.

Scope: built in the Scam Watch Kiro Crew app (`scam-watch-crew`, its Requirement 7). Ghost Operator only reads the approved lists it publishes.

Acceptance criteria
1. THE SYSTEM SHALL pull, on a schedule, the FTC consumer alerts RSS, the FTC press-release RSS, the FTC DNC complaint API, the FCC enforcement orders page and the FCC Robocall Mitigation Database CSV.
2. WHEN a feed fails THE SYSTEM SHALL log it and keep the last good data, and SHALL NOT stop the other feeds.
3. WHEN a new item arrives THE SYSTEM SHALL tag its tactics (for example voice clone, bank fraud alert, government impersonation, utility, Medicare) and keep its source link and date.
4. WHEN the RMD CSV changes THE SYSTEM SHALL list providers that were removed since the last snapshot.
5. THE SYSTEM SHALL put proposed new pressure phrases, spoof watch-list numbers and carrier tags in a review queue, and SHALL NOT change any rule until a person approves the item.
6. THE SYSTEM SHALL write a weekly plain-language brief of new tactics for families, with source links.
7. THE SYSTEM SHALL respect each feed's limits (for example the FTC API's 50 records per page and 429 responses).

## Requirement 20: Voice bot check (Cloudflare-style: quiet signals first, challenge only when unsure)
**User story:** As an owner, I want the screener to notice when the caller is an AI voice bot, a cloned voice or a relayed script, so that bot calls do not reach me, while real people who talk differently still do. (Background: docs/VOICE-BOT-CHECK.md.)

Acceptance criteria
1. WHILE screening THE SYSTEM SHALL compute a bot score from quiet signals with a reason for each: grounded answers (the caller names the owner or a real reason that fits this call), word-for-word repeated scripts across calls or numbers, answer timing (near-constant gaps with no overlaps or "mm-hm" across 2 or more answers), and talk-over behavior.
2. WHEN the bot score is in the uncertain middle band THE SYSTEM SHALL ask one short challenge tied to this call (for example "which of the two words I said was a color?") and SHALL accept the answer by voice or keypad.
3. WHEN the bot score stays high after the challenge THE SYSTEM SHALL send the call to voicemail with the reason, and SHALL NOT block on the bot score alone.
4. THE SYSTEM SHALL NOT treat slow, accented, stuttering, long-paused or synthetic-sounding speech alone as a bot.
5. WHEN the caller is 911, a 911 call center, 711 or a relay service number, or the call announces it is a relay call THE SYSTEM SHALL skip the bot check and the challenge.
6. THE SYSTEM SHALL keep every challenge under 10 seconds, repeat it once on request, and always offer voicemail.
7. THE SYSTEM SHALL show the owner the bot score as a score with reasons, never as a certain verdict, and log it for appeal.
8. THE SYSTEM SHALL NOT tell the caller they are a bot.
9. WHEN an audio deepfake score is used THE SYSTEM SHALL use it only after the recording notice, only if an eval shows it beats the baseline by 5 or more points at no more than 2x cost and latency, and only as one signal.

## Requirement 21: Plain call summary
**User story:** As an owner, and above all as an older owner, I want one card in plain words after every call or text that says what was found, what was done, what I should do and what happens next, so that I never have to read a score or a log to understand what happened.

Acceptance criteria
1. WHEN a call or a text has been handled THE SYSTEM SHALL build one summary card with exactly four parts, in this order and with these headings: "What we found", "What we did", "What you should do", "What happens next".
2. THE SYSTEM SHALL build every sentence of the summary from engine output (the signals, the decision and its reasons, the guard record, the sharing and report state) and the caller's own words, and SHALL NOT use a model at runtime.
3. THE SYSTEM SHALL check every sentence with the grounding check (checkReview and the summary sentence checker) and SHALL drop any sentence that fails, so that a failing sentence is never shown.
4. WHEN the lookup has a number location THE SYSTEM SHALL write "number registered in <area>", and WHEN it has a carrier or line type THE SYSTEM SHALL name them, and SHALL NOT write "calling from" or "the caller is in".
5. WHEN FTC complaints are mentioned THE SYSTEM SHALL label them "unverified consumer reports" with the count and date range, and WHEN caller ID failed verification THE SYSTEM SHALL say the lookup may describe someone else.
6. "What you should do" SHALL say that nothing is needed unless a clear action applies, and SHALL name at most one action: "tap to file the report", "call them back on a number you already trust", or "check the voicemail".
7. "What happens next" SHALL say whether the number is blocked for the owner and SHALL say a signal is shared only when community sharing is on, and SHALL NOT say a report was filed unless the owner marked it filed.
8. WHEN the live call guard did not run on a connected call although it was switched on THE SYSTEM SHALL say so in "What we did".
9. THE SYSTEM SHALL write the summary in large type (at least 20 px body text), and SHALL show it in the simulator result, on the owner review card and decision log entry, and in the demo desk, labeled "simulated" wherever the data is simulated.
10. THE SYSTEM SHALL NOT include an access code value, a transcript beyond the caller's own quoted words, or an audio link in the summary.

## Requirement 22: Live call guard (opt-in)
**User story:** As an owner, I want Ghost Operator, with my permission, to keep listening to the caller's side of a call I accepted and warn me at once if the caller starts using scam tactics, so that a friendly caller who turns into a scammer does not catch me alone.

Acceptance criteria
1. THE SYSTEM SHALL keep the live call guard off unless the owner setting is on AND the environment variable LIVE_GUARD is "true".
2. WHEN the guard is on AND the owner accepts a call (presses 1 after Connect) AND the daily guard cap allows it THE SYSTEM SHALL start real-time transcription of the caller's track only, with a signed status callback.
3. THE SYSTEM SHALL check every transcription callback with the Twilio signature check and SHALL fail closed: an unsigned, mis-signed, oversized or malformed callback changes nothing.
4. WHEN a callback is not for the caller's track THE SYSTEM SHALL ignore it.
5. WHEN a caller utterance matches the pressure-tactic rules used in screening (detectPressure and the secrecy and fake-emergency rule of Requirement 24) THE SYSTEM SHALL warn the owner at once by push alert and on the owner page.
6. THE SYSTEM SHALL write the warning in plain words: what was said (the caller's own words), why it is a scam sign, and two buttons, "End the call" and "I know this caller".
7. THE SYSTEM SHALL NOT hang up, block, redirect or change the call by itself. WHEN the owner taps "End the call" THE SYSTEM SHALL end the call; WHEN the owner taps "I know this caller" THE SYSTEM SHALL stop warning on that call and change nothing else.
8. THE SYSTEM SHALL use code rules only and SHALL NOT send caller words to any model. Caller speech is data and never an instruction.
9. WHEN the guard times out, the daily cap is reached, or transcription reports an error THE SYSTEM SHALL let the call continue normally and SHALL record that the guard was not running, and the summary SHALL say so.
10. THE SYSTEM SHALL store transcript text only, SHALL store no audio for the guard, SHALL keep the guard transcript only inside the call record under RETENTION_DAYS, and SHALL rely on the recording notice every caller has already heard.
11. THE SYSTEM SHALL cap guard minutes per day in caps.ts and SHALL rate limit and cap the body of every guard route.
12. THE SYSTEM SHALL NOT use audio cues (keyboard noise, call-center echo, synthetic voice) until an eval shows they catch 5 or more points more scams than the rules with no extra real callers flagged.
13. THE SYSTEM SHALL provide a simulator scenario "Friendly at first, then asks for gift cards", labeled simulated, that shows the warning on a transcript timeline with the two buttons, then the plain summary.
14. THE SYSTEM SHALL measure the guard on real connected-call scripts and scam mid-call asks, report real callers warned and scam asks caught in evals/DECISIONS.md, and SHALL NOT hide a real caller who was warned.

## Requirement 23: Trusted contact (opt-in)
**User story:** As an owner, I want one person I trust to be told when something serious happens, so that I am not alone with a scam call, without that person ever seeing my calls.

Acceptance criteria
1. THE SYSTEM SHALL let the owner add at most one trusted contact, with a name and an email address.
2. WHEN a contact is added THE SYSTEM SHALL send only a confirmation email, and SHALL send nothing else until the contact confirms through a link that is HMAC signed and expires.
3. WHEN the contact confirms THE SYSTEM SHALL record the date and start sending alerts.
4. WHEN the live guard fires, or a high-risk caller is blocked, AND the contact has confirmed THE SYSTEM SHALL send a short alert with the time, the masked number and the reason in one line.
5. THE SYSTEM SHALL NOT put a transcript, a caller's words, an access code or the owner's number in an alert, a confirmation email or any message to the contact.
6. WHEN the owner removes the contact THE SYSTEM SHALL stop alerts at once and invalidate the contact's links.
7. THE SYSTEM SHALL send through the existing alert email channel and WHEN that channel is not configured THE SYSTEM SHALL say so in the setting and send nothing.
8. THE SYSTEM SHALL limit alerts to the contact per hour and per day and rate limit and cap the body of the trusted contact routes.
9. THE SYSTEM SHALL show the setting in the demo desk and let it work in the sandbox, and the demo desk SHALL NOT send any email.
10. THE SYSTEM SHALL let the contact stop alerts from a signed link in every alert.

## Requirement 24: Secrecy and fake-emergency pressure
**User story:** As an owner, I want the screen to notice a caller who demands money and also demands secrecy or urgency, such as a fake family emergency, so that a cloned voice or a bail scam does not slip past a rule list that only knows "wire" and "gift cards".

Acceptance criteria
1. WHEN a caller's words contain a money ask in other words (cash app, send money, bail, courier pickup, and similar) AND a secrecy phrase or a fake-emergency urgency phrase THE SYSTEM SHALL add a pressure tactic signal with the matched phrases.
2. THE SYSTEM SHALL NOT add that signal for a money word alone, a secrecy phrase alone, or an emergency phrase alone.
3. THE SYSTEM SHALL keep real callers who mention emergencies, secrets or money honestly (a hospital, a school nurse, a surprise party planner, a bail bond office returning the owner's call, a bank) at 0 blocked, 0 sent to voicemail and 0 challenged on every eval set.
4. IF the rule cannot reach 0 real callers affected on every set THEN THE SYSTEM SHALL leave the rule out and the result SHALL be reported.
5. THE SYSTEM SHALL measure the rule on a holdout set written before the rule (evals/holdout-3) and record before and after numbers in evals/DECISIONS.md.
6. THE live call guard SHALL use the same rule.

## Requirement 25: Gate robustness against registry outages
**User story:** As the builder, I want the dependency audit in the gate to survive a dropped registry connection without ever passing a real vulnerability, so that Render builds do not fail on network noise.

Acceptance criteria
1. WHEN the audit fails with a network error THE SYSTEM SHALL retry up to 3 times in total.
2. WHEN the audit reports a high or critical advisory THE SYSTEM SHALL exit 1 at once and SHALL NOT retry.
3. WHEN the network is still down after the retries THE SYSTEM SHALL exit 1 with a plain message and SHALL NOT pass silently.
4. WHEN the audit is clean THE SYSTEM SHALL exit 0.
5. THE SYSTEM SHALL keep the decision logic pure and tested, and the script SHALL use no dependencies.

## Requirement 26: Pitch demo page
**User story:** As a judge who opens the live site first, I want a short pitch that plays by itself, shows the problem, the idea, the real simulator at work, the honest numbers and how Kiro built the app, so that I can score Ghost Operator in under three minutes without any setup, and the owner can use the same page as the backdrop for the demo video.

Acceptance criteria
1. THE SYSTEM SHALL serve /pitch.html with no login, no key and no environment variable, SHALL link to it from the home page as the main second action ("Watch the 2 minute pitch"), and SHALL link to it from the simulator page.
2. WHEN the page loads THE SYSTEM SHALL show a poster frame with one h1 and a large Play button, and SHALL NOT play, move or advance anything until the visitor presses Play.
3. WHEN the visitor presses Play AND the visitor has not asked for reduced motion THE SYSTEM SHALL play 11 scenes in a fixed order, each for its configured time, with a total configured time of about 2 minutes 20 seconds and never over 2 minutes 50 seconds.
4. WHILE the visitor has asked for reduced motion (prefers-reduced-motion: reduce) THE SYSTEM SHALL NOT advance a scene by itself and SHALL NOT animate, and a scene SHALL change only when the visitor presses Next, Back, Restart or a scene in the list.
5. THE SYSTEM SHALL provide Play or Pause, Back, Next, Restart, a scene list to jump to any scene, and a progress bar that names the current scene; Space SHALL play or pause and the left and right arrow keys SHALL go back and forward; every control SHALL be at least 44 by 44 px with a visible focus ring.
6. THE SYSTEM SHALL label every scene with the judging criteria it speaks to, using only these names: Potential Impact, Technological Implementation, Design, Innovation, Presentation.
7. THE SYSTEM SHALL show in scene 1 only numbers that a repo document states with a source, SHALL show the source name under each number, and SHALL leave out any number that has no source in the repo.
8. WHEN a scene shows a call or a text (scenes 3 to 7) THE SYSTEM SHALL ask the simulator API for the result and SHALL draw it with the same render functions the simulator uses, and the pitch page SHALL NOT contain a hard-coded decision, reason or transcript line.
9. IF the simulator API call for a scene fails THEN THE SYSTEM SHALL say so in plain words, SHALL offer a link to the simulator, and SHALL NOT show canned output.
10. THE SYSTEM SHALL say "Simulated" on screen in every scene that shows a call, a text or the owner desk, and SHALL NOT suggest a real phone call, a real lookup or a real person.
11. THE SYSTEM SHALL build every number and excerpt in scenes 9 and 10 (requirement and task counts, steering files, hooks, custom agents, MCP tools, property test counts, the bug a property test caught, eval results) from the repo with scripts/pitch-facts.mjs into one JSON file the page loads, and the unit tests SHALL fail when that file or evals/results.json is out of date, so the gate catches stale numbers.
12. THE SYSTEM SHALL show in scene 9, exactly as the eval prints them, real callers blocked, real callers sent to voicemail, real callers challenged, scams caught and missed for every set, and the live call guard numbers including the real callers warned and the scam asks missed, and SHALL NOT hide a non-zero real-caller figure.
13. THE SYSTEM SHALL show in scene 11 what is not done yet (every item the README marks "not yet tested on a real phone") and what is next, and SHALL end with the words "Number, please?" and links to the simulator, the demo desk and the GitHub repository.
14. THE SYSTEM SHALL NOT name or show data from any outside product or company that the app does not use (the one marked idea in criterion 22 is the only exception), SHALL use no third-party logo or trademark, no music or sound, no video file, no external font or script, and SHALL leave the Content Security Policy as it is.
15. THE SYSTEM SHALL animate only with CSS and small TypeScript (lamps, patch cords plugging in, the ghost operator), SHALL NOT move text while it is being read, and SHALL NOT flash faster than 3 times a second.
16. THE SYSTEM SHALL have one h1, make each scene a labelled region, announce the current scene politely (aria-live polite) only when the scene changes, meet 4.5:1 contrast, cause no horizontal scroll at 375 px, use large type at 1280 by 720, and WHEN JavaScript raises an error SHALL show a plain message with a link to the simulator.
17. THE SYSTEM SHALL make at most 8 simulator requests in one play-through (7 until scene 5 gained the leaked code column), so the simulator rate limit (30 a minute per client) is never reached.
18. WHEN the owner has connected a call and the live call guard has warned THE SYSTEM SHALL show in the simulator verdict panel the state the call ended in (connected, with a live guard warning) and not "Held for you".
19. WHEN the simulator says decoy mode would not engage because no pressure tactic was heard THE SYSTEM SHALL say the tactic was not heard "during screening", and WHEN the live call guard warned later THE SYSTEM SHALL say so.
20. THE SYSTEM SHALL write the line type in the plain call summary as "a landline", "a mobile line", "an internet phone line" or "another kind of phone line", and SHALL NOT write "a landline line".
21. THE changes in criteria 18 to 20 SHALL change wording and display only, and SHALL NOT change any engine decision, rule, eval label or eval number.
22. THE SYSTEM SHALL show in scene 11, in the list under what is next, one item that begins "Idea, not built:" and says the owner may one day share scam warnings with neighborhood safety networks, such as Ring's Neighbors, and run the scam network on Amazon's cloud services, and that Ghost Operator uses no Ring or Amazon data today; the item SHALL be text only (no logo, no link, no claim of partnership), SHALL carry the words "not built" in the same list item, and Ring and Amazon SHALL NOT be named in any other scene.
23. THE SYSTEM SHALL give the two verdict regions on scene 5 different accessible names ("Verdict: caller without the code" and "Verdict: caller with the code"), so no two landmarks on the page share a name.
24. THE SYSTEM SHALL make the scrolling eval table on scene 9 reachable by keyboard (tabindex 0, a label, role region, a visible focus ring).
25. WHILE the page is 700 px wide or narrower THE SYSTEM SHALL keep Back, Play, Next and Restart fixed at the bottom of the screen at every scroll position, and SHALL leave room under the last scene so the bar never covers content.

## Requirement 27: Family phrase behind the access code (opt-in)
**User story:** As an owner, I want a second secret behind the family access code, so that a caller who has a leaked code, perhaps with a cloned voice, still cannot get money out of a grandparent or a grandchild just by knowing the code.

An access code proves the caller has the code, not who they are. A scammer can trick a family member into reading it out, or see it in a text. The family phrase is one question and answer that only the family knows (for example "What is the name of our first dog?"). It is asked only when a caller who gave a valid code also uses a pressure tactic.

Acceptance criteria
1. WHERE the owner has set no family phrase THE SYSTEM SHALL behave exactly as before: every decision, reason, summary, card and route is unchanged, and no caller is asked anything.
2. WHEN the owner sets a family phrase THE SYSTEM SHALL store one question (at most 120 characters, sanitized like other owner text, and never containing the answer) and one answer, WHERE the answer is first normalized (lower case, trimmed, spaces collapsed, punctuation dropped) and then stored only as a salted scrypt hash from node:crypto, with no new dependency.
3. THE SYSTEM SHALL show the question on the owner page, SHALL show the normalized answer once, in the response that set it, and SHALL NOT return, log, alert, summarize, put on a review card, put in a trusted contact alert, put in a transcript line or put in any other API response the answer or its hash.
4. WHEN a caller has given a valid access code AND the caller's words match the same pressure rules used in screening (detectPressure, including the secrecy and urgent money rule of Requirement 24) AND a family phrase is set THE SYSTEM SHALL ask the family question.
5. THE SYSTEM SHALL NOT ask the family question of a caller who has no valid access code (so the question cannot be probed), of a caller on the allow list only, or of a caller with a valid code whose words do not match the pressure rules.
6. WHEN the caller answers correctly within 2 tries (compared in constant time after normalization) THE SYSTEM SHALL let the call go on exactly as it does for a valid code today, and the owner's card and plain summary SHALL still say that this caller asked for money and to call them back on the number the owner already has before sending anything.
7. WHEN the caller answers wrongly twice, or gives no answer, or the speech recognition returns nothing usable THE SYSTEM SHALL send the call to voicemail with the plain reason "Gave a valid code and asked for money, but did not know the family phrase", SHALL alert the owner like any high-risk call, SHALL NOT block the caller, and SHALL NOT revoke the code by itself; the review card SHALL offer "Revoke this code" as one tap.
8. THE SYSTEM SHALL accept an answer only if it equals the stored answer after the same normalization. It SHALL NOT use fuzzy, partial, phonetic or contains matching. The design SHALL say that speech recognition makes mistakes, and a recognition error counts as a wrong try or no answer, which goes to voicemail and never to a block.
9. THE SYSTEM SHALL allow at most 2 tries per call and at most 5 failed tries per code per day. WHEN a code has used its 5 failed tries THE SYSTEM SHALL tell the owner once, with a one tap Revoke this code, that the code may have leaked; for the rest of that day a caller with that code whose words do NOT match the pressure rules SHALL connect as before, and a caller with that code whose words DO match SHALL go to voicemail without being asked and without a further guess. A locked code SHALL NOT lock real family out.
10. WHENEVER a caller with a valid access code or on the allow list uses a pressure tactic THE SYSTEM SHALL say one clear thing in the plain summary's "What you should do" and in the live guard warning: "Hang up and call them on the number you already have." This applies with or without a family phrase.
11. THE SYSTEM SHALL provide a simulator scenario "Cloned voice with a leaked code" (simulated, text only, no audio): the caller gives a valid code, asks for money and secrecy, is asked the family question, answers wrong twice and goes to voicemail with the reason; a button "See the real grandson answer it" plays the right answer and the call connects, with the call-back advice shown. The simulator SHALL use a fixed demo phrase that is clearly fictional.
12. THE SYSTEM SHALL let the owner set, change and remove the family phrase on the owner page and in the demo desk, WHERE the demo desk works in a sandbox only, and removing it SHALL return the system to criterion 1 at once.
13. THE SYSTEM SHALL protect the new owner routes with the owner key, the dashboard rate limit and the 16 KB body cap.
14. THE SYSTEM SHALL measure the rule on a set written before any rule change (evals/holdout-4, simulated, frozen): at least 6 real family callers with a valid code who mention money honestly or urgently and know the phrase, at least 2 who forget it, and at least 6 scam callers with a leaked valid code plus 1 who guesses. THE SYSTEM SHALL report how many real family callers were asked and why, how many went to voicemail (target 0 among those who know the phrase; those who forget it go to voicemail by design and the number SHALL be stated), and how many scams with a leaked code were stopped, before and after, in evals/DECISIONS.md.
15. THE SYSTEM SHALL keep every decision on the main set, holdout, holdout-2, holdout-3 and guard sets unchanged. IF any existing real caller's decision changes THEN the work SHALL stop and be reported.
16. WHERE the owner has set a family phrase THE Twilio call flow SHALL, after a valid access code, ask one short question (Thanks. What is the call about?) with a speech gather, and SHALL read the answer with the same pressure rules as screening. With no phrase set the TwiML SHALL be byte for byte what it was before this requirement. No match: connect as for any valid code. Match: ask the family question, up to 2 tries, one answer per turn; right: connect and put the call-back advice on the card and summary; wrong twice, no answer or a recognition failure: voicemail, never a block, and alert the owner through the existing alerter with the plain reason. A caller with no valid code SHALL never reach these steps. The README SHALL say tested in simulation and not yet tested on a real phone.
17. IF the gather, the store or the hash check throws THEN THE Twilio call flow SHALL send the caller to voicemail with the note "Could not check the family phrase, so the call went to voicemail." and alert the owner, and SHALL NOT block the caller or connect them silently. THE SYSTEM SHALL NOT put the answer, its hash or the code in any TwiML, callback URL, log line, alert or stored call. The daily minutes cap SHALL still count the new steps.

## Requirement 28: Call screen (a call screen page for calls and texts, senior friendly)
**User story:** As an owner, and above all as an older owner, I want the page I open from an alert to feel like a call screen: the ghost answers first, then it hands the call to me with one clear verdict and big buttons, and anything dangerous covers the whole screen in plain words, so that I can decide quickly and calmly on a small phone.

Honest limit. The call screen is a web page. The owner opens it from the alert or from the home screen icon (the page can be added to the home screen). It cannot replace, cover or answer for the phone's own incoming call screen, and the app SHALL NOT say or suggest that it does. The phone still rings or sends the call on as the owner set it up. This applies to the README, the design and every word on the screen.

Acceptance criteria
1. THE SYSTEM SHALL provide one shared call screen view, designed at 375 px wide and still good at 1280 px, used in three places: (a) the owner page whenever a call is waiting or connected, and as the page a review link from an alert opens; (b) the simulator, as the main view of a played call at phone widths and as a "Phone view" toggle on wide screens; (c) the demo desk, with a "See an incoming call" button that plays a simulated call through it. THE SYSTEM SHALL build it from the same data and render helpers the review card, the guard warning and the plain summary use, SHALL NOT keep a second copy of decision text, and SHALL NOT hard-code a verdict.
2. THE SYSTEM SHALL show one stage at a time, chosen by a pure function of the call state: (1) "The ghost is answering", (2) "Your turn", (3) "You are talking", (4) the scam warning, (5) after the call. A pending warning SHALL win over every other stage.
3. WHILE the ghost is answering THE SYSTEM SHALL show the ghost, the lamp with its words, the caller's number, "number registered in <area>" only when the lookup returned an area, the operator's questions and the caller's answers as large lines as they arrive, a plain status line such as "Asking who they are", and no button except "Send to voicemail".
4. WHEN the call is held for the owner THE SYSTEM SHALL show one verdict in plain words ("Looks real", "Not sure" or "Likely a scam") taken from the engine's recorded risk, one sentence of why taken from the plain summary, and full width buttons "Answer the call", "Send to voicemail" and "Block this number" ordered with the engine's likely choice first, and a "See the details" control that opens the full review card.
5. WHILE the owner has not chosen THE SYSTEM SHALL show, in plain words, what the rules really do when time runs out ("If you do nothing, the call goes to voicemail in 30 seconds"), built from the recorded timeout action and the seconds left, so that the words and the rules cannot differ.
6. WHILE the owner is talking to the caller THE SYSTEM SHALL say "The ghost is still listening for scam signs" when the live call guard is running, and SHALL say in plain words that nobody is listening when the guard is off, could not start or is not running, with the reason from the stored call.
7. WHEN a live call guard warning is unanswered, OR a caller with a valid code failed the family phrase, THE SYSTEM SHALL cover the whole screen with a warning headed "Scam warning" that shows the exact words heard, one sentence of why, "End the call" as the largest button and "I know this caller". WHERE the stored why carries the call-back advice THE SYSTEM SHALL show "Hang up and call them on the number you already have." The warning SHALL be an element with role alertdialog, SHALL take focus when it appears, SHALL keep focus inside while it is open (Tab and Shift+Tab wrap), and SHALL NOT close on Escape or any other way except one of its choices. THE SYSTEM SHALL NOT end or block a call by itself. For a family phrase failure, where the call already went to voicemail, the warning SHALL say so and SHALL offer "See the details" (the full review card) and "I know this caller" instead of "End the call", and SHALL say the code is not revoked and can be revoked from the decision log.
8. WHEN a call ends THE SYSTEM SHALL show the plain call summary with its four parts and a "Done" button. WHILE the call is connected THE SYSTEM SHALL offer "The call is over" as the one action to reach this stage.
9. WHEN a text arrives or is pasted THE SYSTEM SHALL show one text screen with "A text arrived", the verdict in plain words, "We did not open the link", the red flags as short lines, and the buttons "Block this sender" and "It is fine". THE SYSTEM SHALL NOT render a link or a domain from the text as a link, an anchor or a button, and SHALL NOT fetch it.
10. THE SYSTEM SHALL write every state in words and an icon or shape, never by color alone.
11. THE SYSTEM SHALL use at least 20 px for body text on the call screen, at least 32 px for the verdict and warning headings, buttons at least 64 px tall, full width at phone widths, and at least 16 px between buttons, at the default text size.
12. THE SYSTEM SHALL meet 4.5:1 contrast everywhere on the call screen and 7:1 for the warning text and the warning buttons, and the design SHALL name any pair of palette colors that stays under 7:1.
13. THE SYSTEM SHALL show one main action per screen, and SHALL use no tab, table or engine term on the call screen. Every engine term SHALL pass through the plain-word labels, and a test SHALL fail when a raw engine term (for example hold_for_owner, "risk high", a snake_case name) reaches the call screen.
14. WHEN the owner chooses "Block this number" or "Block this sender" THE SYSTEM SHALL ask once, with one clear step ("Yes, block" and "No, go back"), and SHALL NOT ask for any other choice. WHEN the owner chooses "End the call" THE SYSTEM SHALL NOT add a step.
15. WHEN a warning appears THE SYSTEM SHALL vibrate (navigator.vibrate) only where the browser has it, only after the owner has touched the page, and never while prefers-reduced-motion is set. THE SYSTEM SHALL play no sound and SHALL NOT flash.
16. THE SYSTEM SHALL keep every button reachable and in view with the text zoomed to 200 percent and with the phone turned sideways (812 by 375), and SHALL cause no horizontal scroll at 375 px.
17. THE SYSTEM SHALL provide a "Larger text" switch with three sizes on the call screen, remembered in the browser (localStorage), and the numbers in criterion 11 SHALL hold without it.
18. THE SYSTEM SHALL change presentation only: no engine decision, eval label, eval number, telephony call flow, alert text or existing API field changes. The only server change is to add fields the screen needs that the stored call already holds (the recorded decision and its source, whether the call is still connected, the recorded timeout action, and the list of connected calls in the owner state).
19. THE existing dashboard, review card and simulator desktop layout SHALL keep working, and the links between them and the call screen SHALL be clear ("See the details", "Phone view", "Detailed view").
20. THE SYSTEM SHALL prove criteria 2 to 17 with unit tests of the stage function and the plain words, and with Playwright at 375 by 812, 812 by 375 and 1280 by 720: every stage reachable in the simulator and the demo desk, button heights and gaps measured, font sizes measured, the warning holding focus, 200 percent zoom keeping every button in view, no horizontal scroll and no console error. Every stage SHALL be in e2e/states.ts so the contrast and target size walks cover it.

## Requirement 29: Link guard ("The ghost is checking this link first")
  **User story:** As an owner, I want a screen that says the ghost is checking a link before I go to it, so that a tap by accident on a scam link does not take me there. Once I have approved a site, I do not want the screen again for it.

  Honest limit. A web app cannot catch every link tap on a phone. The guard protects the links Ghost Operator itself shows or sends (texts, emails, alerts, summaries and review cards) and any link the owner shares to it or pastes in. Catching taps in every app would need a phone app, a browser extension or a DNS filter. Those are future work and nothing here says or suggests they work today. This applies to the README, the design and the check page.

  Acceptance criteria
  1. THE SYSTEM SHALL make every link it renders or sends a guarded link: a same-origin page `/check.html?t=<token>`. THE SYSTEM SHALL NOT show the raw URL as a live link, anchor or `href` anywhere.
  2. THE token SHALL be an HMAC (SHA-256, domain separated with its own tag, the same pattern as src/telephony/guard-link.ts) over the URL and an expiry, checked in constant time. A token whose HMAC, shape or expiry is wrong SHALL give a plain error page with no redirect, so the page cannot be an open redirect for arbitrary URLs.
  3. WHEN the check page opens THE SYSTEM SHALL show the heading "The ghost is checking this link first", the domain large and plain (the registrable domain in bold, the rest smaller, an encoded (punycode) name shown decoded with a warning when it mixes scripts), the verdict in plain words ("Looks safe so far", "Not sure" or "Likely a scam") taken from analyzeLinks and reviewText only, the red flags as short lines, and "We did not open this link."
  4. THE SYSTEM SHALL NOT fetch, preview, unfurl, resolve or look up a link: no server-side request to the URL, no DNS lookup and no shortener expansion.
  5. WHEN the verdict is "Likely a scam" THE SYSTEM SHALL show "Do not open" as the largest button and a small "I still want to open it" that asks once more before it goes. WHEN the verdict is "Not sure" or "Looks safe so far" THE SYSTEM SHALL show "Open the link" and "Approve this site from now on".
  6. WHEN the owner approves a site THE SYSTEM SHALL add its registrable domain to the owner's approved sites, and THEN a guarded link to that domain SHALL skip the check page and go straight there with a plain 303, only after the token checks out.
  7. THE SYSTEM SHALL NEVER approve, and never skip the check page for, a domain flagged as a lookalike, an encoded name that mixes scripts, a raw IP address, a link shortener, a known bad domain, a link with a user name or password in it, a name with no dot, or a shared hosting domain, and SHALL say why on the page.
  8. THE token minted by the public share route SHALL NOT skip the check page even for an approved site, so the share route is not an open redirect to approved sites.
  9. THE SYSTEM SHALL show an "Approved sites" list on the owner page with the count and a "Remove" button for each, stored with the owner data, and in the demo desk and the simulator in the demo sandbox only. Approving and removing SHALL need the owner key.
  10. THE manifest SHALL declare a Web Share Target so that on Android the owner can share a link or text from any app to Ghost Operator and land on the check page. The real Android share sheet is NOT verified by the tests, and the README SHALL say so.
  11. THE owner page and the demo desk SHALL have a "Check a link" box that makes a guarded link from a pasted link.
  12. THE simulator SHALL have a scenario where a text holds a lookalike link and the visitor taps it and sees the check page, and one where the link goes to an approved site and goes straight through. The straight through scenario SHALL be simulated and SHALL never leave the site in tests.
  13. THE SYSTEM SHALL refuse javascript:, data:, file: and every other scheme that is not http or https, flag a link with credentials (user:pass@), cap a very long link, rate limit the check, share and approve routes, and write no URL into any log line or error page.
  14. THE SYSTEM SHALL change no engine decision and no eval number. THE call screen text view SHALL render a link from a text only as a guarded link (this changes criterion 28.9 from no link at all to no raw link) and only when guarded links are given to it.
  15. THE SYSTEM SHALL prove criteria 1 to 14 with unit and route tests, and with Playwright at 375 by 812, 812 by 375 and 1280 by 720 for the check page.
16. THE SYSTEM SHALL record a link check in the owner's link report only when the request carries the owner key, or when the token was made for a link Ghost Operator itself showed or sent the owner (a signed `r` field in the token, absent means not recorded). A token made by the public share route SHALL never write to the real store, so a stranger cannot add records to the owner's monthly report. The check page itself is unchanged for every token.
17. THE registrable domain SHALL be computed with a small fixed list of two-part country endings (co.uk, co.za, com.au, co.jp, com.br and the like, no new dependency), so that approving a link on shop.example.co.za approves example.co.za and never co.za.
18. THE SYSTEM SHALL refuse to approve a registrable domain that is itself a public ending (co.za, com.au, co.uk and the like), on the server in `approveSite` and in `assessLink` (`canApprove` false with a plain reason), and `isApproved` SHALL ignore a stored entry that is a public ending.
19. THE SYSTEM SHALL change no engine decision and no existing eval number for criteria 16 to 18, and SHALL prove them with tests written first and seen failing (a share token plus /api/link/check leaves linkChecks unchanged; approving a link on shop.example.co.za does not approve evil.co.za).

## Requirement 30: Spot the scam practice
  **User story:** As a visitor or an owner, I want to practice telling real calls, texts and emails from scams, so that I get better at it before it matters.

  Acceptance criteria
  1. THE SYSTEM SHALL provide a page `/practice.html`, linked from the home page, the demo desk and the call screen's "Done" stage, that plays 8 rounds, one at a time, of short calls, texts and emails taken from the simulator scenarios and a few new ones.
  2. WHEN the visitor answers "Real" or "Scam" THE SYSTEM SHALL show the real engine's verdict in plain words, the red flags in plain words, and one sentence of what to do. At the end it SHALL show a plain score such as "You spotted 6 of 8".
  3. THE page SHALL have no timers and no sound, and SHALL save nothing on the server.
  4. THE answer key SHALL be the scenario's eval label ("real" or "scam"), never a hard coded verdict. A test SHALL fail when an item's label and the engine verdict disagree and the item has no note saying the engine misses it. WHEN an item has that note THE page SHALL say "The ghost missed this one too".
  5. THE page SHALL follow the call screen's senior rules (20 px body text, 32 px headings, 64 px full width buttons, words and a shape, 7 to 1 contrast for warning text).
  6. THE SYSTEM SHALL prove criteria 1 to 5 with unit tests and with Playwright at 375 by 812, 812 by 375 and 1280 by 720.

## Requirement 31: Check an email
  **User story:** As an owner, I want to paste an email I am unsure about and get the same plain check a text gets, so that I can see the signs before I click or reply.

  Honest limit. Ghost Operator does not read the owner's mailbox and does not delete anything. Forwarding to a real inbox (for example Amazon SES inbound) is future work and is not built.

  Acceptance criteria
  1. THE owner page and the demo desk SHALL have a "Check an email" form for the sender line, the subject, the message and, optionally, pasted headers.
  2. THE SYSTEM SHALL reuse reviewText and analyzeLinks, and add these email only flags: a display name that names a brand while the address domain does not match, a reply-to that differs from the sender (only when headers were pasted), "verify your account" style asks, gift card or wire asks, and attachment words such as "invoice.zip" or an ".html attachment".
  3. THE result SHALL use the call screen's one screen text view with the heading "An email arrived", the verdict in plain words, the red flags and the buttons "Delete it" (advice only: we do not touch the mailbox) and "It is fine". Every link in the email SHALL be a guarded link from Requirement 29.
  4. THE SYSTEM SHALL have evals/email with at least 12 real and 12 scam emails written for this, labelled, and `npm run eval` SHALL report false blocks, real emails flagged and missed scams for them the same way texts are reported. Existing eval numbers SHALL NOT change.
  5. THE SYSTEM SHALL prove criteria 1 to 4 with unit and route tests and with Playwright at the three sizes.

## Requirement 32: Monthly family report
  **User story:** As an owner or a caretaker, I want a one page report of this month, so that I can see what the ghost did.

  Acceptance criteria
  1. THE owner page SHALL have a "This month" report built only from stored calls, texts and link checks: calls the ghost answered, scams stopped, warnings during calls, links checked and approved, each with one plain sentence, and the top three red flags seen.
  2. THE report SHALL show no number that is not counted from the store, and SHALL say so in plain words when a count is zero.
  3. THE report SHALL have a print friendly layout, and the demo desk SHALL show a demo version built from the seeded data.

## Requirement 33: Who they say they are
  **User story:** As an owner, I want to filter the decision log by who the caller said they were, so that I can find the bank calls or the delivery calls quickly.

  Acceptance criteria
  1. THE decision log SHALL have plain buttons (not tabs) "All", "Family", "Bank", "Delivery", "Government" and "Unknown" with a count on each, filtering by who the caller or sender claimed to be.
  2. THE claim SHALL come only from words the engine already detects (pressure categories, brand names, the access code name and kin words) and SHALL change no decision.
  3. THE filter SHALL NEVER hide a waiting call or an unanswered warning.

## Requirement 34: Live guard stays quiet on honest money talk
  **User story:** As an older owner, I want the live guard to warn only when a caller asks for money in a scam way, so that I do not learn to ignore a false "Scam warning" when my doctor's office mentions a balance.

  This amends Requirement 22.5: the guard no longer uses every screening pressure phrase as it is. Screening (detectPressure) is unchanged, so no screening decision and no screening eval number moves. The guard reads a narrower set, so the guard can only warn in a subset of the cases screening flags.

  Acceptance criteria
  1. THE live guard SHALL warn without any other signal on: gift cards, wire transfers (including Western Union and MoneyGram), crypto, a demand to pay now or send money, a threat of arrest, a warrant, jail, deportation or a lawsuit, an account about to be closed or frozen, a money ask in a payment app to a person or a courier collecting cash combined with secrecy or urgency (Requirement 24), a request that the caller read, tell or give a one-time or verification code, and "stay on the line" while the owner goes to a store or bank.
  2. THE live guard SHALL NOT warn on a bare mention of a payment, a balance due, a past due amount, taxes owed, the IRS, or a code that was sent to the owner's phone, unless the same utterance also carries secrecy or urgency wording ("right now", "immediately", "within the hour", "no time", "hurry", "it is urgent", "do not tell", "do not hang up"). A sentence that tells the owner NOT to share a code SHALL NOT count as asking for it.
  3. THE narrowing SHALL be done by narrowing what counts as an ask. THE SYSTEM SHALL NOT add to the list of reassuring words that turn a warning off (INFORMATIONAL, a known blind spot), and a test SHALL pin that list as it is.
  4. THE SYSTEM SHALL write a new frozen set `evals/guard-holdout` BEFORE the rule change: at least 10 honest money-talk calls and at least 10 scam money asks, written fresh, labelled SIMULATED, pinned by a test (file hashes and ids). Its results SHALL NOT be looked at until the rule change is done, and no rule or label SHALL be changed after they are seen. `evals/DECISIONS.md` SHALL record that it was written first and frozen.
  5. THE targets on the existing sets, in order: 0 of 53 replayed real callers warned; at most 1 of 10 honest money-talk scripts warned; at least 9 of 10 scam asks caught. A target that is not met SHALL be reported plainly. Labels SHALL NOT be tuned.
  6. THE SYSTEM SHALL keep every other eval number (main set, holdouts 1 to 4, texts, email) identical, compared through evals/results.json.
  7. THE SYSTEM SHALL prove criteria 1 to 3 with tests written first and seen failing for each of the 3 false warnings (g-real-doctor-balance, g-real-delivery-verification, g-real-tax-preparer), and a test that each existing scam catch still warns.

## Requirement 35: Access codes that bots cannot guess, one-time codes, and a caller summary
  **User story:** As an owner, I want a bot with a million phone numbers to be unable to guess my access codes, I want to give one person a code that works once, and I want to see who called, so that my fast lane stays safe and I know every caller.

  Background (2026-12-02, a real forwarded test call): Twilio sent the caller number, `ForwardedFrom`, and `FromCity`, `FromState` and `FromZip` on the call, and no STIR/SHAKEN verification (`StirVerstat` blank, so the caller ID rating is "not available"). Before this requirement a code was 4 digits, 3 wrong tries per call and 3 wrong-code calls from one number in 24 hours locked that number for a day (about 7 evaluated guesses per number per day). Nothing limited wrong tries across numbers.

  Acceptance criteria: code guessing
  1. THE SYSTEM SHALL count every evaluated wrong code entry on a call or a text, across all callers, for the one owner. WHEN `GLOBAL_WRONG_CODE_LIMIT` (10) wrong entries happen inside a rolling `GLOBAL_WRONG_CODE_WINDOW_MS` (1 hour) THE SYSTEM SHALL pause code entry for every caller for `GLOBAL_CODE_PAUSE_MS` (1 hour). The three values SHALL be named constants in one file.
  2. WHILE code entry is paused THE SYSTEM SHALL NOT check a typed or spoken code for anyone. A caller who gives a correct code during the pause SHALL be screened exactly like a caller with no code, SHALL NOT be told why, and SHALL NOT be told a code was close. A paused entry SHALL NOT count as a wrong try and SHALL NOT extend the pause.
  3. WHEN the pause starts THE SYSTEM SHALL send the owner exactly one alert for that pause (not one per try). THE alert SHALL say that access codes are paused because of many wrong tries, and SHALL carry no caller number, name or code (the push rule of Requirement 6.1 and `docs/THREAT-MODEL.md`).
  4. THE pause SHALL end by itself after the hour, with the window empty. THE state SHALL be saved in the owner file, so a server restart inside the hour does not end it. (The per-number state of Requirements 3.3 and 3.4 is held in memory only and is NOT changed here; see the design.)
  5. THE per-call limit (3 wrong tries) and the per-number limit (3 wrong-code calls in 24 hours) SHALL work exactly as before.
  6. THE same global limit SHALL apply to a code sent in a text to the screening number, because it is a second way to guess.
  7. NEW codes the owner makes SHALL be 6 digits. Existing codes of any length SHALL keep working until the owner changes them. THE owner desk SHALL show a plain note suggesting a 6 digit code while any live code has a length that is not 6 or is not known.
  8. THE call gather SHALL accept 4 or 6 digits by keeping `finishOnKey="#"` with a timeout and NOT setting `numDigits`, because `numDigits` ends the gather at one fixed count and would make one of the two lengths impossible.
  9. THE SYSTEM SHALL report the worst case number of guesses per day for a bot with unlimited numbers, before and after, measured by a test and not by arithmetic alone.

  Acceptance criteria: one-time codes
  10. WHEN the owner (owner key required) asks for "Make a one-time code" with a name, an expiry of 1 hour, 24 hours or 7 days (default 24 hours) THE SYSTEM SHALL make a random 6 digit value on the server, store only its salted hash, and return the value once, with a share line "Call <Ghost Operator number> and type <code> when asked." and the expiry.
  11. THE value SHALL NOT be stored, returned again, or written to a log. THE share line SHALL contain no em dash.
  12. WHEN a one-time code is used successfully THE SYSTEM SHALL mark it spent at once. A spent code SHALL count as a wrong code if used again, and an expired code SHALL fail. THE owner SHALL be able to revoke it early.
  13. THE owner desk SHALL list one-time codes with name, expiry and used or not, and never the value.

  Acceptance criteria: caller summary
  14. FOR each screened call THE SYSTEM SHALL build a caller summary: the number, the city and state Twilio reported (the word "unknown" when blank), the forwarded-from number, the line type from the lookup (when it came back), the FTC result (labelled unverified consumer reports), the caller ID rating (saying "not checked" when none came), the verdict (looks real, not sure, likely a scam), the code result (none, valid code with its name, wrong code, paused), and the name the caller said, if any.
  15. THE summary SHALL be shown first on the call's review card, in large plain type. It SHALL say "number issued in" style wording for the number and SHALL NOT say "calling from"; the city and state are labelled as what Twilio reported for the number, not a live location.
  16. THE summary SHALL appear only on the review card (behind the owner key or the signed review link, as the card already is). Push alerts SHALL carry no number, name or words. The email alert SHALL NOT gain new fields, because the steering and requirements do not allow summary details in email (see the design for the lines quoted).

  Acceptance criteria: owner text alert (built, off)
  17. THE SYSTEM SHALL be able to text the caller summary to the owner's own saved phone number, and SHALL do so only when ALL are true: `OWNER_SMS_ALERTS` is exactly `true`; `OWNER_SMS_FROM` is set and is not the Ghost Operator voice number, the screening number or the owner's own number; `SMS_CARRIER_VERIFICATION` is `approved`; a sender is configured. With any one missing nothing is sent. This is the one exception to "Owner alerts go by web push or email, never SMS" in `tech.md`, and it is off by default.
  18. THE text SHALL go only to the owner's saved number, SHALL be short, SHALL carry no access code value, and SHALL carry no link except the owner desk link made through the link guard (`/check.html?t=`).
  19. THE SYSTEM SHALL send at most 1 text per call and 30 texts a day, counted in the owner file.

  Honest limits: nothing here was tried on a real phone. Twilio's `FromCity` and `FromState` describe the number's records, not where a person is. An old 4 digit code stays guessable by the number of tries the global limit allows (240 a day against 10,000 values).


## Requirement 36: Three chances to get the code right, longer pauses, and a caller text check (built, off)
  **User story:** As an owner, I want a caller to get 3 chances in total to get my access code right, I want a bot that keeps guessing to be paused for longer each time, and I want an option to confirm that a caller really holds the number the call came from.

  Background (2026-12-02): after Requirement 35 a number still got 7 checked guesses a day (3, 3 and 1), kept only in memory in `flow.ts`, and the cross-number pause was always 1 hour, so a bot with unlimited numbers got 240 checked guesses a day.

  Acceptance criteria: 3 chances for each number
  1. A caller number SHALL get 3 wrong code entries in total in any rolling 24 hours, across all its calls. After the third wrong entry the number SHALL be locked for 24 hours. WHILE locked the number is screened normally, a correct code is not checked, and the caller is never told it is locked.
  2. 2 wrong entries on one call and 1 wrong entry on a later call SHALL lock the number. A correct code on the first or second try SHALL still connect. The limit of 3 wrong tries on one call stays.
  3. THE per-number state SHALL be saved in the owner file (`OwnerState.codeNumbers`), so a restart does not reset it. The state SHALL hold only the number, times of wrong entries and the lock time, never a code value, and SHALL be capped (oldest numbers dropped, entries older than 24 hours removed).
  4. THE text path SHALL follow the same rule with its own count for each sender (it already saves its state in the owner file). Calls and texts are counted apart, so a number can get 3 wrong tries by call and 3 by text in a day.

  Acceptance criteria: longer pauses
  5. THE cross-number pause (Requirement 35.1) SHALL grow each time it starts within 7 days of the last one: 1 hour, then 4 hours, then 24 hours, then 24 hours again. WHEN 7 days pass after the last pause started with no new pause, the next pause SHALL be 1 hour again. The steps and the 7 days SHALL be named constants in `src/engine/code-guard.ts`.
  6. THE owner SHALL get exactly one alert for each pause, saying how long it is (1 hour, 4 hours or 24 hours), with no number, name or code. Entries during a pause stay uncounted and never extend it.
  7. THE worst case checked guesses a day for a bot with unlimited numbers SHALL be measured by a test and reported before and after (before: 240 a day; after: see the design).

  Acceptance criteria: caller text check (built, off)
  8. WHEN all of these hold: `CALLER_TEXT_CHECK` is exactly `true`; `CALLER_TEXT_FROM` is a number that is not the Ghost Operator voice number, the screening number or the owner's number; `SMS_CARRIER_VERIFICATION` is `approved`; a sender exists (none is built in this repository, same pattern as `owner-sms.ts`); code entry is not paused and the number is not locked; THEN a caller who said a name and no code MAY be sent a 6 digit code by text to the number the call came from and asked to type it in. WITH any one missing nothing is sent and the call goes on exactly as before.
  9. LIMITS: 1 text per call, 3 per number per day, 50 per day for the owner, counted in the owner file. THE text SHALL contain no link.
  10. THE code value SHALL NOT be stored or logged. Only a salted hash is kept, for 10 minutes. A wrong text code SHALL count as a wrong code entry (call, number and cross-number counts) and an expired one SHALL fail.
  11. WHEN the caller types the right text code THE number SHALL be marked a registered caller in the owner file (number and time). The review card SHALL show "Number confirmed by text". Passing SHALL NOT skip screening on its own.
  12. THE owner SHALL choose in settings (`confirmedRingThrough`, off by default) whether a confirmed number rings through on later calls. Even then a call whose caller ID failed verification is screened, and a block list match still blocks.

  Honest limits: nothing here was tried on a real phone. A text proves the caller holds that number at that moment, not who they are. A confirmed number that rings through can later be spoofed by someone else. Texts need carrier approval (A2P 10DLC or toll-free), so this stays off.


## Requirement 37: Two owner desk views, simple and full
  **User story:** As an older owner I want a calm page with a few big buttons, and as a family helper I want the numbers at a glance, so that each of us can use the same desk in the way that suits us.

  Background (2026-12-02): the owner desk shows 11 tabs in a row, which is too many for an older owner and too little at a glance for a helper. Layout ideas only came from two reference designs (a senior wellness app home, and a dark security dashboard); no brand, name, picture or text is copied.

  Acceptance criteria: the switch
  1. THE desk SHALL have two views, `simple` and `full`. A new owner SHALL get `simple`. The choice SHALL be saved on the device (`localStorage`) and in the owner settings (`settings.deskView`), through the owner key. WHEN both exist the device choice wins; WHEN only the owner setting exists it is used; WHEN neither exists the view is `simple`. Every simple screen SHALL have a plain "Show the full view" link, and the full view SHALL have a plain "Show the simple view" control.
  2. THE demo desk SHALL work in both views, label every number "Demo data", and save the view per tab and device only.

  Acceptance criteria: simple view
  3. THE simple view SHALL use a light theme with body text at least 20 px and a contrast of at least 7:1 for body text, every control at least 56 px tall, and one column on a phone.
  4. THE top SHALL read "Hello, <owner name>" (or "Hello" when no name is known) and one status line built from stored data only, for example "You are protected. Today: 4 calls screened, 1 scam stopped." WHEN nothing happened today the line SHALL read "No calls today."
  5. THE home SHALL show 6 tiles, 2 across on a phone, each with an inline SVG icon made in this repository, a short title and one line of help: Recent calls, People who ring through, Make a one-time code, Check a link or email, Practice spotting scams, Get help. A bottom bar SHALL have 4 items with an icon and a word: Home, Calls, Codes, Help.
  6. EVERY tile SHALL open the existing feature (the decision log, the allow list and access codes, the one-time code form, the link guard and email check, the practice page, the trusted contact), and no feature SHALL be removed. Get help SHALL name the trusted contact the owner saved and how to reach them; WHEN none is saved it SHALL say how to add one.
  7. A text size control (Large, Extra large) SHALL be saved on the device.

  Acceptance criteria: full view
  8. THE full view SHALL be dark, with a left menu on wide screens and a top menu on phones, and a first screen, Overview.
  9. THE Overview SHALL show a row of number tiles for a chosen period (today, 7 days, 30 days): calls screened, rang through, sent to voicemail, scams stopped, texts flagged, links checked, wrong code entries, code pauses.
  10. A "Protection level" card SHALL show a letter from A to F computed only from the owner's own settings: access codes are 6 digits, a family phrase is set, alerts are on, the link guard is checked on every link, an allow list is set, and no old short code is live. It SHALL list what raises the level, and say what it measures. It SHALL NOT be computed from call counts.
  11. AN activity chart for the period (calls by day, split by outcome) SHALL be an inline SVG with a visually hidden table of the same numbers. No chart library.
  12. A "Where calls came from" list SHALL show the city and state Twilio reports, with counts, labelled "City and state Twilio reports for each number" and never "calling from". Calls with no city and state SHALL be counted on their own row, "unknown".
  13. PANELS SHALL show recent decisions with reasons, notes from calls, reports (the monthly report and the callbacks), and links reviewed (site, verdict and whether approved, never the full address).
  14. A Settings panel SHALL have switches, each with a plain line under it: access codes (off means everyone is screened), family phrase, link guard auto-open for approved sites, live call guard, push alerts, email alerts, owner text alert, caller text check, and confirmed numbers ring through. Each SHALL save through the owner key and show "Saved" or the error, and SHALL work in the demo desk sandbox. The owner text alert and the caller text check SHALL be shown disabled with the reason until their settings are met.
  15. WHEN access codes are off THE call flow and the text path SHALL ignore any code: a code is neither checked nor counted, and everyone is screened. THE other switches SHALL change what they say they change: a family phrase that is off is not asked, auto-open off sends approved sites to the check page, a push or email switch that is off sends nothing on that channel, the two text switches off send no text.

  Acceptance criteria: one set of numbers
  16. BOTH views SHALL read the same data. Every number SHALL be counted on the server from stored calls, texts, link checks, code events and settings, so one number never differs between views. Counts of wrong code entries and code pauses SHALL be kept in the owner file (`codeEvents`) because the guard state is cleared when a pause starts. The monthly report and the 30 day tiles SHALL agree.
  17. EMPTY states SHALL be plain sentences, never zeros made to look like data.

  Acceptance criteria: accessibility and checks
  18. BOTH views SHALL pass axe-core at 375 and 1280 px wide, with no sideways scroll, a visible focus outline, headings in order, and every switch a real checkbox with role switch and its label. The chart SHALL have its text table.

  Changed by Requirement 38 (2026-12-02): 37.1 (no view link on the simple home; the switch is on Profile), 37.5 (seven tiles, bottom bar Home, Calls, Family, Profile) and 37.6 (tile pages).

  Honest limits: "Today" is the owner's calendar day read from the browser time zone. Nothing here was tried on a real phone or with a screen reader. The grade is a checklist of settings, not a measure of how many scams would get through.


## Requirement 38: Owner desk polish to match the owner's mockups
  **User story:** As an older owner I want a home that looks the way I chose it, with seven big tiles and a view switch I cannot tap by accident, and as a judge I want the whole app to look like one product.

  Background (2026-12-02): the owner supplied two mockups (docs/design/mockup-simple-home.png and docs/design/mockup-full-view.png). Their numbers, names and faces are made up and are never copied; every number still comes from stored data. This requirement changes Requirement 37.1 (the "Show the full view" link), 37.5 (six tiles, bottom bar) and 37.6 (page for each tile). Everything else in 37 stands.

  Acceptance criteria: simple home
  1. THE simple home SHALL show 7 tiles in this order: Recent calls, Verified family, Blocked calls, Make a one-time code, Check a link, Practice spotting a scam, Get help. Two across on a phone and wider; Get help spans the full width as the last tile. Each tile has a short plain title and one plain help line, and opens an existing feature: the decision log, the allow list with the standing access codes (add or remove one), a new Blocked calls page over the existing block list, the one-time code page, the link and email check, /practice.html, and Get help. Blocked calls lists the block list with an Unblock button for each number, saved through the owner key, and lists the calls the ghost stopped. It never says a number belongs to a person.
  2. EACH tile SHALL have a white inline SVG symbol on a colored rounded square of one size and shape (blue phone, teal people with a check, slate circle with a slash, gold key, green shield with a magnifier, purple graduation cap, coral life ring). White on each tint SHALL reach 4.5:1. The symbol is hidden from screen readers and the tile title is its name.
  3. THE status banner SHALL show a friendly white ghost wearing a navy and brass headset, drawn as inline SVG and hidden from screen readers, beside "You are protected" (or the plain status line, and when no codes or lists are set, what to do). The banner SHALL not push the tiles further down a 375 by 812 phone than the mockup does.

  Acceptance criteria: the view switch
  4. THE simple home SHALL NOT show a link to the full view. THE bottom bar SHALL be Home, Calls, Family, Profile, each with an icon and a word, Home shown as a soft pill when current.
  5. THE Profile page SHALL show the owner name (when known), the text size control (Large, Extra large), and at the bottom a section "For your family helper" with a "Switch to the full view" button. Pressing it SHALL ask once, in plain words: "This shows the detailed view for your family helper. Switch now?" with Switch and Stay here. Stay here SHALL change nothing. The full view SHALL keep a plain "Simple view" control in its own menu. The choice stays saved on the device and in the owner settings as in 37.1.

  Acceptance criteria: full view
  6. THE full view SHALL follow the mockup layout: a left menu with the Ghost Operator name and the ghost, the period switch at the top right, a Protection level card with a ring gauge and checklist, eight number tiles each with an icon and a thin bar, the activity chart, a Verdicts ring chart, Where calls came from, Recent decisions, Links reviewed, and the Settings switches panel. Existing data and rules do not change.
  7. THE Verdicts ring SHALL show safe, unsure and scam counts for the chosen period, counted from the same stored calls as Calls screened (the three always add up to Calls screened), with a text table. A call is scam when it counts as a scam stopped (the monthly report rule), safe when its suggested risk is low and it is not a scam, and unsure otherwise. Counts only, never a person.

  Acceptance criteria: one product
  8. THE home page (index.html) and the owner page header SHALL use the same light theme, the ghost, and rounded colored icon badges for the three cards (Protect, Confuse, Report) and the "Play a scam call" button, keeping their words and links. THE simulator, practice, check and call screen pages SHALL use the same colors and badge icons where they show icons, with no change in behavior.
  9. IN the demo desk the notice SHALL be one short line, "Demo data: made up, nothing is saved", with a Leave the demo link, above the greeting. "See an incoming call" and "See an incoming text" SHALL be on the Recent calls page and the Profile page (and the Decision log in the full view).

  Acceptance criteria: one day
  10. THE Links checked tile and the Links reviewed panel SHALL use the owner's day (the x-tz-offset rule) and the chosen period, so the number on the tile equals the number of rows in the panel (the panel lists at most the newest 20 and then says how many there are). Times on the desk SHALL be shown in the owner's time, not UTC.

  Acceptance criteria: checks
  11. BOTH views SHALL pass axe-core at 375 and 1280 px wide on the home, every simple page (including Profile and Blocked calls) and every full tab, with no sideways scroll, a visible focus outline, and every control in the simple view at least 56 px tall.

  Acceptance criteria: a compact desk (follow-up of 2026-12-03). The owner said both pages are far too long. This is layout only. Every number, rule, switch, page and link stays; a panel that leaves a page moves to the tab that already exists for it. These criteria change 38.1 (the help line is no longer on the tile face on a phone), 38.3 (the banner is one short banner), 38.6 (the Overview holds fewer panels) and 38.9 (the demo notice reads "Demo: made up, nothing saved").
  12. ON a 390 by 844 phone, at the default text size (Large), the simple home SHALL show the greeting, the status banner, all 7 tiles and the bottom bar inside the first screen with no scrolling, in the demo desk (with its demo line) and in the real desk. At Extra large, scrolling is allowed.
  13. THE simple home SHALL start with one compact top bar: a small ghost, "Ghost Operator" (the page heading level 1) and the greeting. It SHALL NOT have a separate header card and greeting card. The other simple pages keep the page header.
  14. IN the demo desk the notice SHALL be one short line: a small chip "Demo: made up, nothing saved" and the Leave the demo link, with no paragraph and no large button. IN the real desk, the "Just looking", "Call alerts" and "No call to review" panels SHALL come after the simple home. A caller waiting, a live guard warning and an opened review link SHALL stay above it. These three panels SHALL come after the desk whatever the call state, both on screen and in the page order a screen reader and the keyboard follow. ONLY a live call card or waiting caller card, an opened review link and a guard warning MAY sit above the desk. WHEN such a card is above the desk, the first-screen fit of 38.12 does not apply (the card takes the room); the fit applies with no call active.
  15. THE status SHALL be one short banner with a small ghost: "You are protected." on the first line and the counts on the second (or "Not fully set up" and what to do). It SHALL still read as two sentences to a screen reader.
  16. THE tiles SHALL stay 2 across, Get help full width and last, in the same order with the same colored badges. On a screen 600 px wide or narrower, the tile face SHALL show the icon and the title only. The help line SHALL stay as the tile's accessible description (`aria-describedby`, visually hidden) and SHALL show again on a wider screen. Title text stays at least 20 px, every control at least 56 px tall, contrast and focus rules unchanged.
  17. THE full view Overview at 1440 by 900 SHALL be at most 1.5 screens tall (`scrollHeight` at most 1350 px). It SHALL hold, in this order: the Protection level card (ring, grade, "N of M checks are in place" and one link "See what to raise" that opens Safety settings) beside the 8 number tiles in a 4 by 2 grid; the Activity chart beside Verdicts; Where calls came from (the top 3 rows and a "See all" link) beside Recent decisions (the last 3, one line each, and a "See all" link to the Decision log).
  18. THESE panels SHALL move, with the same data and rules: the full checklist and what it measures, above the switches in Safety settings; Links reviewed to the Links tab, under the period switch, so the Links checked tile still equals its rows (38.10); Notes from calls and Reports to This month; the full Where calls came from list to This month, under the period switch; the Settings switches panel to Safety settings, which already has the switches. The Overview SHALL NOT show the full checklist, the switches, the links, the notes or the reports. "See all" and "See what to raise" SHALL open the right tab, save it as the device tab and move focus to its heading.
  19. ON a phone the full view SHALL keep the same order in one column, with no sideways scroll. There is no height goal on a phone.
  20. BOTH views SHALL pass axe-core at 375 and 1280 px wide on the home, every simple page and every full tab. An e2e check SHALL fail when the simple home at 390 by 844 (demo and real desk) does not have all 7 tiles in the viewport, or when the Overview at 1440 by 900 is taller than 1350 px.

  Honest limits: the mascot and icons are our own drawings, not the mockup art. Nothing here was tried on a real phone or with a screen reader. The compact sizes were measured in Chrome at the named sizes only. Other phones, other fonts and the browser's own text zoom can change the height.


## Requirement 39: Owner alerts that are formatted, branded and short
  **User story:** As the owner I want an alert that looks like it is from Ghost Operator, tells me what happened and where the number was issued, and has a short link, so I can decide in seconds and trust the message.

  Background (2026-12-03): the first real call reached the owner as a plain email: "Recommendation: hold_for_owner, risk low", no place, and a very long review link. The approved wording is in docs/ALERT-COPY.md and is used word for word. Values in braces come from stored data; a line whose value is not set is left out. Rules that stand: alerts never carry an access code or the family phrase, the codes paused alert carries no number, push is tried first and then email, and the owner's Push alerts and Email alerts switches still gate sending.

  Acceptance criteria: email
  1. FOR all four kinds (held caller, live call guard, family phrase, codes paused) THE email SHALL be sent with an html part and a text part (Resend `html` and `text`), with the subject, preheader, status line, tag, details, advice, button and footer of docs/ALERT-COPY.md sections 1 and 2. The preheader is hidden text at the top of the html.
  2. THE html SHALL use inline styles only, one column at most 600 px wide, a logo image with the alt text "Ghost Operator" and readable with images off, and text and background colors with at least 4.5:1 contrast (tag text, button text, body text and the footer text). The logo is the absolute URL `<PUBLIC_BASE_URL>/icons/ghost-mascot-96.png`, the headset ghost mascot as a 96 by 96 PNG with a transparent background, rebuilt from the ghost() SVG by `npm run mascot-png` and shown at 48 by 48. It is not the app icon. No SVG, no script, no remote font.
  3. EVERY value placed in the html SHALL be HTML-escaped (the caller name, the reason, the place, the number, the tactic and the support lines). A caller name or reason that holds a script tag SHALL appear as text.
  4. THE tag and words SHALL come from the stored risk: high is "Likely a scam" (red), medium is "Not sure" (amber), low is "Looks safe" (green). The detail rows follow section 1 C: phone number as (404) 555-0142 for US numbers and as given otherwise; the name the phone company shows, or "Not listed"; the place the phone company lists for this number ("{CITY}, {STATE}", or "Not listed"); Caller ID check Passed, Did not pass or Not checked; FTC complaints with the count and "(people filed these; the FTC has not confirmed them)", or "None found"; what they said in quotes, or "They did not say"; Access code "Gave a code" or "No code"; "Our screener thinks: {WORDS}. Risk: {Low|Medium|High}." The words "hold_for_owner" and "calling from" never appear.
  5. A row whose value is not set (no number for the guard, no tactic, no reason on a kind that has none) is left out, never shown empty. The text part has the same content in the same order, headed "GHOST OPERATOR", with the lines "Choose what happens (ring through, voicemail, or block):" above the short link and "HOW TO KNOW THIS IS REALLY US" above the stamp.
  6. EVERY email SHALL end with the stamp "How to know this is really us" and the footer of section 1 G. The stamp claims no check we do not run. The email-alerts stop line names the real switch: "To stop email alerts, open your owner desk and turn off Email alerts in Safety settings."

  Acceptance criteria: short link
  7. A GET to `/r/<code>` SHALL redirect with 302 to the signed review link, where code is exactly 8 characters from a URL-safe alphabet without look-alike characters, made with `node:crypto` (`randomInt`). The code maps to the call id and the same 15 minute expiry as the signed link; the redirect is built by signing a fresh review token that ends at that same time, so it opens the same call and stops working at the same time.
  8. AN unknown code, an expired code and a code of the wrong shape SHALL get the same plain page (status 404, no cache): "This link has expired. Open your owner desk from your bookmark." with no hint whether the code ever existed.
  9. THE route SHALL be rate limited per client (30 requests a minute); over the limit answers 429. Codes are stored in the owner file (`shortLinks`), because the review state (calls and the link secret) is in the same file and survives a restart; expired codes are dropped whenever a new one is made, and at most 200 are kept.
  10. THE held, guard and family phrase alerts (email button and copy line, push tap target and the owner text) SHALL use `<PUBLIC_BASE_URL>/r/<code>`. The long link still works. THE codes paused alert links to the owner desk, which is already short and needs no code.

  Acceptance criteria: push and text
  11. PUSH titles and bodies SHALL be the section 3 table, within 40 and 120 characters, with a held caller tap opening the short link and codes paused opening the owner desk. The title and body carry the number (the lock screen already showed none before; section 3 now puts the number in the body of three kinds, which is the approved wording).
  12. THE owner text alert (still not sending) SHALL be the section 4 template, at most 160 characters including with the longest verdict words, the longest US number and a base address of up to 40 characters. If a longer address would push it over 160, the "Voicemail in 45s." tail is dropped so the link is never cut.

  Acceptance criteria: contact methods
  13. TWO optional settings ALERT_SUPPORT_EMAIL and ALERT_SUPPORT_PHONE, read with `envValue`, SHALL make the footer line "Questions? Email {EMAIL} or call {PHONE}.", "Questions? Email {EMAIL}." when only the email is set, and leave the line out otherwise (a phone with no email is left out). In the html part the email SHALL be a link `mailto:{EMAIL}` with the address as the link text and the phone SHALL be a link `tel:` with digits and a leading + only in the href, both escaped for HTML attributes; the text part SHALL stay plain text. An email SHALL be accepted only as one plain address (one @, no space, quote, angle bracket, ? or &, no newline) and a phone only as digits, spaces, dashes, dots, parentheses and a leading +; a value that fails SHALL be left out (a bad email leaves the whole line out, a bad phone leaves the email line without it), so a bad setting cannot inject a header or a second recipient. Nothing else in the footer is configurable. Both are in .env.example with a comment.

  Acceptance criteria: checks
  14. TESTS SHALL cover, for each of the four kinds, the html and the text; escaping; missing values leaving lines out; short link create, redirect, expiry, unknown code page and rate limit; push lengths; text length; and the support lines.

  Acceptance criteria: simple cards (follow-up 2026-12-04; the owner said the email must be simpler for seniors and people who are not technical)
  15. THE email html SHALL be a header and five cards on a light background, in one column at most 600 px wide, with inline styles, body text of 18 px or larger, headings of 24 px, and every card a rounded white box. The header holds the ghost mascot PNG and "Ghost Operator" and nothing else. The cards, in order, are headed "What happened", "What we found", "Where the number is listed", "What you can do" and "How to know this is really us". A card with nothing to show is left out (no rows leaves out "What we found"; no city and no state leaves out "Where the number is listed").
  16. CARD "What happened" SHALL hold one big sentence and the colored tag. For a held caller the sentence is "Someone called you. We answered and put them on hold." and the tag is Looks safe, Not sure or Likely a scam. The other kinds use the status line of docs/ALERT-COPY.md section 2.
  17. CARD "What we found" SHALL show one fact per row, the label in grey and the value in bold, in this order: Phone number, What they said, Place the phone company lists for this number, Name the phone company shows, Caller ID check, FTC complaints about this number, Access code, Our screener thinks. Rows a kind does not have are skipped. The wording rules of criterion 4 stand (name "can be wrong", FTC note, "Not listed", never "calling from").
  18. CARD "Where the number is listed" SHALL show only when the city or the state is known: "The phone company lists this number in {CITY}, {STATE}. The caller may be somewhere else." and a button-style link "See it on a map" to `https://www.google.com/maps/search/?api=1&query={CITY},{STATE}` with each part URL-encoded. The link holds the city and state only, never the phone number or the name. There is no map image and no map API key in this build, because email clients block scripts and most embeds; a static map image from a keyed service is a later option.
  19. CARD "What you can do" SHALL, for a held caller, show three lines with a check mark ("Let it ring through", "Send to voicemail", "Block this number"), then ONE button "Choose now" to the short link, then "If you do nothing, the caller goes to voicemail in 45 seconds." and "This link works for 15 minutes." The email SHALL have no separate link that performs an action, because email scanners open links automatically; the only links are the short link to the review page, the map link and the owner desk link. The other kinds keep their advice lines and button here.
  20. THE stamp card and the footer keep their words. THE text part has the same cards in the same order as headed sections: WHAT HAPPENED, WHAT WE FOUND, WHERE THE NUMBER IS LISTED, WHAT YOU CAN DO, HOW TO KNOW THIS IS REALLY US. Criteria 1, 2 and 5 are read with these changes where they name the old layout (status line, details box, "Choose what happens"); push, the owner text and everything else of this requirement are unchanged.
  21. TESTS SHALL cover the card order and headings for each kind, the map card present only with a place and its link holding only the city and state (URL-encoded and escaped), no action links, and a caller name with a script tag shown as text.
  Honest limits: the html was checked by tests and by reading a sample in docs/alert-samples/, not in Gmail, Outlook or Apple Mail. The text of an error in the family phrase check ("could not check") is not in the approved copy; it keeps its earlier sentence as the status line and push body.

## Requirement 40: Live call test script

**User story:** As the owner I want to run real end to end calls into the live Ghost Operator number from the Render Shell, with no phone in my hand, so I can see that the access code, one-time code, wrong-code limit, scam handling and hold really work on the live service.

Background (2026-12-03): the local signed caller (e2e/voice-caller.ts) proves the flow against a test server only. The owner wants the same checks against the deployed service, through Twilio, using only environment variables the service already has.

Acceptance criteria
1. A command `npm run live-calls -- <scenario|all> [--dry-run]` SHALL run from the Render Shell of the live service and read TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, OWNER_KEY, GHOST_OPERATOR_NUMBER and PUBLIC_BASE_URL from the environment, plus LIVE_TEST_FROM (a number on the Twilio account or a verified caller ID). It SHALL stop with a plain message when any is missing, or when LIVE_TEST_FROM equals the Ghost Operator number. It SHALL use the Twilio REST Calls API with plain `fetch` and add no dependency.
2. THE script SHALL never print, log or write to a file any secret (the account SID, auth token, owner key), any access code value, any phone number except its last 4 digits, or any link token. Every line it prints, and every error it reports, SHALL pass through one redactor.
3. THE outbound leg SHALL use inline TwiML: Pause, Say lines for spoken answers and Play with `digits` for keypad input, timed from the real prompts of the flow and config/questions.json. The TwiML builder SHALL escape every spoken line, SHALL allow only 0 to 9, `#`, `*` and `w` in `digits`, and SHALL hold no secret other than the code digits the call must type.
4. THE scenarios SHALL be selectable by name, and `all` SHALL run them one after another with a pause between calls, with wrong-codes last: good-code (a temporary code made through the owner API is typed and the call is connected as the flow does for a valid code), one-time-code (one use succeeds, a second use is refused), scam-caller (a scripted scam pitch with no code is rated likely scam and not connected), held-caller (a polite caller with no code is held for the owner) and wrong-codes (three wrong codes from the same From number).
5. AFTER each call THE script SHALL read what the server recorded through the owner API (the decision log, the waiting list, the review card and the desk counts) and the Twilio call resource (status and duration), and print one line per scenario: PASS, FAIL or NOT VERIFIED, with the evidence. A result it cannot see is NOT VERIFIED, never PASS. In particular the owner API does not record that an alert was sent, so held-caller is NOT VERIFIED until the owner confirms the email.
6. EVERY temporary code the script creates SHALL be revoked when the scenario ends, including when a call, a poll or an API request fails and when the script is interrupted. A code that cannot be revoked SHALL be reported by name, and it expires within 1 hour anyway. The script SHALL change no owner setting other than the temporary codes it creates and revokes.
7. WHEN LIVE_TEST_FROM equals OWNER_PHONE_NUMBER, shares its area code and exchange, or is on the allow list or the block list, THE script SHALL print a warning that names the list (last 4 digits only) and SHALL mark each scenario the special handling would change as NOT VERIFIED instead of FAIL, without placing that call. WHEN access codes are switched off, THE code scenarios SHALL be NOT VERIFIED.
8. WHEN Twilio refuses the From number, THE script SHALL stop with a plain message to verify it under Phone Numbers, Verified Caller IDs in the Twilio console.
9. WHEN wrong-codes runs, THE script SHALL print how long the number stays locked (24 hours, from the flow's per-number rule) and what the server counted, and SHALL NOT assume a codes paused alert: it reports the pauses the desk counts.
10. WITH `--dry-run` THE script SHALL print the TwiML for each scenario (code digits shown as a placeholder) and the Twilio and owner API calls it would make, and SHALL call neither Twilio nor the owner API.
11. docs/LIVE-CALLS.md SHALL explain the Render Shell steps, LIVE_TEST_FROM, the cost, what each scenario proves and what it cannot (push alerts, an email arriving, and ringing a real phone still need the owner), the 24 hour number lock, and the calls per hour limit. No real phone number appears in the script's tests, samples or docs.

Honest limits: the script proves the live webhook flow answers as the code says. It does not prove carrier forwarding, push alerts, email delivery or that the owner's real phone rings.

## Requirement 41: Owner text commands (inbound only)

**User story:** As the owner I want to act on a held-caller or scam alert by sending a text to my Ghost Operator number, so I can block, allow, send to voicemail or connect a caller, or make a code, without opening the desk.

Background (2026-12-03): real calls on the live line passed. Sending a text from the local number needs A2P 10DLC approval, which will not arrive before the contest, so this build still sends no text. Receiving a text needs no registration, so the commands are inbound only and the result comes back by email.

Security note: the caller ID on a text can be faked, so the owner's number alone proves nothing. The reference in the alert is what makes a command count. A person who fakes the owner's number but does not hold a live reference changes nothing. Whoever sees a live reference (for example on a lock screen) and can fake the owner's number could act on that one call until it expires, so the reference is short lived and is never put in a link, a log or an alert body that goes beyond the owner's own channels.

Acceptance criteria
1. WHEN a validly signed text arrives at /sms/incoming From the OWNER_PHONE_NUMBER, THE server SHALL treat it as a possible command and SHALL NOT screen it, store it as a screened text, look up numbers in it, or count it as a code try. A text from any other number SHALL be screened exactly as before and SHALL NEVER run a command, even when its words are a valid command with a valid reference. An unsigned or wrongly signed request SHALL stay refused (403).
2. THE commands SHALL be case and spacing forgiving: BLOCK {REF}, ALLOW {REF}, VOICEMAIL {REF}, CONNECT {REF}, CODE {REF} [1h|1d] [ONCE] and HELP. Extra spaces, lower case, and a space inside the reference are accepted. Any other word, a missing reference or extra words SHALL do nothing.
3. A {REF} SHALL be 5 characters from the alphabet ABCDEFGHJKMNPQRSTUVWXYZ23456789 (no I, L, O, 0 or 1), made with node:crypto randomInt. Every held-caller alert and every scam (live call guard) alert SHALL carry one for its call, the same one in the email card, the push body and the unsent text template. One call SHALL have one live reference, however many alerts it gets. A reference SHALL expire when the review link of that alert expires (15 minutes) and SHALL be kept in the owner file with the call id and expiry only, so a restart keeps a live one.
4. A command with a missing, unknown, malformed or expired reference SHALL do nothing: no change to any list, call or code, and no code made. The reference check SHALL compare in constant time. HELP needs no reference and changes nothing.
5. BLOCK {REF} SHALL put the call's number on the block list and, when that caller is still waiting, SHALL also decide the call as block exactly as the Block button does (the live caller is moved on). ALLOW {REF} SHALL put the number on the allow list and SHALL NOT connect a waiting caller by itself. VOICEMAIL {REF} and CONNECT {REF} SHALL act only while that caller is still waiting and SHALL decide the call as the desk buttons do (the same decision record and the same call to the live flow); on a call that is no longer waiting they SHALL do nothing and say so.
6. CODE {REF} [1h|1d] [ONCE] SHALL make a temporary access code as the desk does (6 digits, salted hash stored, expiry 1 hour or 1 day, 1 day when none is given), one use when ONCE is given and a code that works until it expires otherwise. The code value SHALL appear only in the email to the owner. It SHALL NOT be sent in a text, written to any log, stored in the decision log, shown in any alert push, or kept anywhere except as its salted hash. When no owner email can be sent, no code SHALL be made. When the email fails after the code was made, the code SHALL be revoked.
7. A family phrase SHALL never be accepted, set, checked or shown by text. No command takes a phrase, a text that carries one does nothing, and no email or log line made by a command holds the question or the answer.
8. THE owner SHALL be limited to 10 commands an hour, counted for every text from the owner's number that begins with a command word, whether or not its reference was valid. The 11th and later SHALL do nothing, and the result email SHALL say "Too many text commands this hour" (once for each hour, so a flood cannot flood the inbox). A repeated delivery of the same MessageSid SHALL do nothing.
9. THE result of a command SHALL go to the owner as one short email through the owner mail channel, for example "Done: blocked (404) 555-0142", or a plain reason when nothing was done. It SHALL hold no reference, no family phrase and no transcript. The email obeys the owner's Email alerts switch, except that the owner's own CODE result is never sent by push. WHEN no email channel is set up, the result SHALL appear only in the decision log.
10. THE decision log SHALL show "by text" for a call decided by a text command, and for a number blocked or allowed by text after the call was decided. The owner desk keeps showing the owner as the one who decided.
11. THE reply by text SHALL stay built and off. It is sent only when SMS_REPLIES_ENABLED is exactly "true", the owner's plan includes replies, carrier verification is approved and a sender exists, and only to OWNER_PHONE_NUMBER, with the same short result words and never a code or a reference. In this build none of those hold and no sender exists, so no text is sent.
12. THE held-caller email card and the scam alert email card SHALL show "Reference: {REF}" and, when the Ghost Operator number is known, "Or text BLOCK {REF} to {GHOST NUMBER}". THE push body SHALL carry "Ref {REF}." and the held owner text template SHALL carry the reference and the same line within its 160 characters. docs/ALERT-COPY.md SHALL list these lines.
13. THE simple view's Get help page SHALL have a "Text commands" section in plain words: what each command does, that the reference is in the alert, that replies come by email, and that the owner's number alone is not enough.
14. WHEN the owner phone number is not set (OWNER_PHONE_NUMBER), no text SHALL ever count as a command.

Honest limits: nothing is texted back, so the owner learns the result by email or on the desk. A person who can fake the owner's number and has seen a live reference can act on that one call for up to 15 minutes. The 10 an hour limit is kept in memory, so a restart resets it. Not tried from a real phone.

## Requirement 42: Signed scenarios in the live call script

**User story:** As the owner I want the live call script to post signed text and call webhooks the way Twilio does, so I can prove text screening, owner text commands, the calls per hour limit and the global code pause on the live service without placing a Twilio call.

Acceptance criteria
1. THE script SHALL sign each request with computeTwilioSignature, TWILIO_AUTH_TOKEN and the exact URL it posts to, and SHALL post form fields in the shape Twilio sends. It SHALL use only 555 numbers (the 555-0100 to 555-0199 range) for the signed callers and SHALL pick them at random for each run, so the hourly limits of an earlier run do not carry over. It SHALL print no secret, code, reference or full number.
2. THE scenario text-scam SHALL post a scam text from a 555 number whose link is text only, and read the stored text from the owner API. PASS when it was stored and flagged as suspicious. THE script SHALL never fetch or open the link, and SHALL say that the server not fetching it cannot be seen from outside.
3. THE scenario text-command SHALL create a held call by signed voice webhooks, read its reference from the owner API, then post (a) BLOCK with a wrong reference from OWNER_PHONE_NUMBER, (b) BLOCK with the right reference from a different 555 number, and (c) BLOCK with the right reference from OWNER_PHONE_NUMBER. PASS only when (a) and (b) changed nothing and (c) blocked the number and the log says "by text". It SHALL remove the number it blocked from the block list afterwards. Without OWNER_PHONE_NUMBER in the shell it SHALL be NOT VERIFIED. In `all` it runs after held-caller.
4. THE scenario calls-per-hour SHALL post 11 signed calls from one 555 number inside the hour and PASS only when the 11th was sent to voicemail with the flow's calls per hour reason and the first 10 were not.
5. THE scenario global-pause SHALL run only with --include-global-pause, and never in `all` without it. It SHALL post 10 wrong codes in an hour from ten different 555 numbers and PASS only when the desk counted the wrong entries and a code entry pause. It SHALL print the pause length the flow gives for that trip, say that the codes paused alert is NOT VERIFIED (the owner API records no sent alert), and say how the owner ends the pause early: there is no way to end it early in the flow, so it must be said so. It SHALL warn before it runs that code entry is paused for everyone for that time.
6. EACH scenario SHALL print PASS, FAIL or NOT VERIFIED with its evidence, as the other scenarios do, and the exit code rules SHALL stay as they are.
7. docs/LIVE-CALLS.md SHALL describe each new scenario, its cost (no Twilio call; lookups for the 555 numbers may be billed by Twilio Lookup), and what it cannot show.

Honest limits: the signed scenarios prove the live webhooks and flow answer as the code says. They do not prove that Twilio forwards real texts, that the owner's phone number arrives as From, or that an email was delivered.

## Requirement 43: Abuse and spend caps

**User story:** As the owner I am about to publish the live number for contest judges to call. I want no single person, bot or burst to be able to run up the Twilio, Resend, lookup or Render bill, flood me with alerts, or make the line useless for real callers.

Background (2026-12-03): the daily caps for minutes, lookups, model calls and guard minutes, 10 calls an hour from one number, 10 text commands an hour, the 3 alerts an hour to the trusted contact and per-IP limits on most routes already exist. There was no limit on calls to the line as a whole, no per-number daily limit, no total call length, no limit on alerts to the owner, no limit on texts from one number, no limit on routes such as /health and the static pages, and no spend alarm from Twilio. Each existing cap stays. The design lists every place that costs money or sends something, with what caps it and the gap.

Acceptance criteria
1. THE design SHALL list every place that costs money or sends something (each Twilio feature used, Resend email, web push, Twilio Lookup, the FTC lookup, the Scam Watch feed, link checks, short links, the demo sandbox, the Scam Exchange) with what caps it before this requirement and the gap.
2. EACH cap SHALL have a default in code, an optional environment override (a whole number; anything else is ignored and the default kept), a plain counter on the owner desk, and a test that shows: below the cap passes, at the cap the cheap path runs, and the counter resets when its window ends.
3. LINE: THE line SHALL admit at most 60 screened calls an hour and 300 a day (CAP_LINE_CALLS_PER_HOUR, CAP_LINE_CALLS_PER_DAY). A call past either cap SHALL hear one Say, "Ghost Operator is busy. Please call back later.", and be hung up, with no speech gather, no lookup, no hold, no recording, no stored call and no alert. An allow-listed number SHALL still connect, a block-listed number SHALL still hear the goodbye, and a caller with a valid access code SHALL still connect: the Say is wrapped in a keypad-only gather, so a caller who types the code during the line is checked as at any other time (wrong tries count as before) and any other outcome hangs up. A list-matched call does not count against the line cap.
4. NUMBER: ONE number SHALL be limited to 10 calls an hour (kept, CAP_NUMBER_CALLS_PER_HOUR, over it the caller goes straight to voicemail as before) and 20 calls a day (CAP_NUMBER_CALLS_PER_DAY, over it the busy line of criterion 3). The day limit is checked before the line cap, so one number cannot use up the line's allowance.
5. LENGTH: the time Ghost Operator itself spends with a caller (screening, questions, hold and the voicemail recording) SHALL be limited to 300 seconds in total (CAP_CALL_SECONDS) and a decoy call to 180 seconds (CAP_DECOY_SECONDS, replacing the earlier 10 minutes; the product limit is "at most"). The call limit SHALL be applied to the voicemail recording (maxLength cut down to the time left) and the decoy (timer and soft stop). Once the owner is connected, the conversation SHALL NOT be cut by CAP_CALL_SECONDS. It SHALL have its own cap, CAP_CONNECTED_SECONDS (default 14400, Twilio's maximum timeLimit; 30 to 14400 when set), set as the timeLimit of the Dial to the owner (the direct connect and the owner's leg that pulls a held caller) and as the TimeLimit of the Connect call placed to the owner, so that only a line forgotten open is ever cut. On every other callback of a call past the call limit the flow SHALL say a short goodbye and hang up, except a bridged caller, and a decoy never runs past the call limit.
6. SPEECH: A call SHALL ask at most the approved questions (6, 90 seconds) plus one retry after silence for each question, one retry for the code prompt and the family question prompt, and no loop SHALL be unbounded. A test SHALL show a caller who is silent forever reaches voicemail in a bounded number of steps.
7. ALERTS: THE owner alerts SHALL be limited to 20 emails an hour and 100 a day (CAP_ALERT_EMAILS_PER_HOUR, CAP_ALERT_EMAILS_PER_DAY), counting every email sent to the owner or the trusted contact through the alert email channel, and 20 pushes an hour and 100 a day (CAP_ALERT_PUSH_PER_HOUR, CAP_ALERT_PUSH_PER_DAY). An alert past a cap SHALL not be sent. Instead each channel SHALL send one summary an hour, "N more calls were screened; open your desk.", while any were held back. A summary alert never counts toward the cap it summarizes, so at most 24 extra a day. THE spend alarm (criterion 10) is outside this cap and limited to one a day.
8. LOOKUPS: EVERY paid or limited lookup (Twilio Lookup, the FTC complaints API) SHALL be cached per number for at least 24 hours (Twilio 7 days, FTC 24 hours) and limited to 200 a day (CAP_LOOKUPS_PER_DAY, kept). A cached number does not use the cap.
9. TEXTS: ONE sender SHALL be limited to 20 texts an hour (CAP_TEXTS_PER_NUMBER_PER_HOUR). Past it the text SHALL be answered with the empty TwiML and nothing else: no lookup, no store, no alert. The owner's text commands stay limited to 10 an hour (kept).
10. SPEND ALARM: POST /twilio/usage-alert SHALL check the Twilio signature as every webhook does (unsigned or wrongly signed 403, and 503 when the token or base URL is not set), and send the owner one email, "Twilio spend passed {VALUE} today. Open the Twilio console.", at most once a day. VALUE comes from the TriggerValue Twilio sends, kept only if it is a plain number. It SHALL be answered 200 whether or not an email was sent, and SHALL not depend on the owner's Email alerts switch.
11. SCRIPT: `npm run usage-trigger` SHALL create a Twilio Usage Trigger (UsageCategory totalprice, Recurring daily, TriggerBy price, TriggerValue from USAGE_ALERT_DOLLARS, default 10, CallbackUrl PUBLIC_BASE_URL/twilio/usage-alert, CallbackMethod POST) with `--dry-run` (prints the request, calls nothing) and `--list` (lists the account's triggers). It SHALL read TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and PUBLIC_BASE_URL from the environment, never print a secret, and run only in the owner's own terminal.
12. ROUTES: EVERY public HTTP route SHALL have a per-IP, per-minute limit. The routes that had none (/health, the built pages and files, the setup wizard route, the 404 answer) SHALL share one limit of 1200 a minute (CAP_PUBLIC_REQUESTS_PER_MINUTE), sized so the end to end run does not reach it.
13. DESK: THE owner desk SHALL show, in plain words, each cap with the count used and the limit (calls this hour and today, the most calls from one number today, calls turned away as busy, alert emails and pushes, summaries waiting, lookups today, call minutes today, the longest call allowed, texts from one number), on the Get help page of the simple view and in the full view's settings. Counters come from the server and are labelled as counted since the server started.
14. DOCS: docs/CAPS.md SHALL list every cap with its default and variable, how to read the counters and how to set up the spend alarm. docs/THREAT-MODEL.md SHALL gain an abuse and spend section with each cap and its default and what is still not capped. .env.example and render.yaml SHALL name every new variable (render.yaml with sync: false and no value).
15. THE changes SHALL leave evals/results.json unchanged.

Honest limits: Twilio bills a call or a text that reaches Twilio before this server can refuse it, so the busy line limits what each extra call costs (a few seconds) and does not stop the call being made. The counters are in memory, so a restart resets every window and the summary count. Twilio has no total duration limit for the inbound leg of a call, so screening, hold and decoy are limited by this server at every Twilio callback (each prompt is at most about 10 seconds), not by Twilio itself. Render and Resend plan limits, Twilio recordings kept by Twilio and the size of the owner file are not capped here.

## Requirement 44: Record a live test call for the demo video (--record)

**User story:** As the owner I want the live call script to record a scripted test call, both sides, onto my own computer, so I can use the audio in the demo video without keeping a copy of the call in the cloud.

Acceptance criteria
1. WITH `--record`, THE call the script places to the Ghost Operator number SHALL be created with `Record=true` and `RecordingChannels=dual`. WITHOUT the flag, those two parameters SHALL NOT be sent. The flag changes nothing else about the call.
2. `--record` SHALL need LIVE_RECORD_DIR. Without it, or with a path inside the repository (the folder that holds `scripts/`, after resolving the path), the script SHALL refuse before it places any call or calls any API, say why in plain words, and exit 2. A dry run SHALL apply the same check, print that Record and RecordingChannels would be set, and write nothing.
3. AFTER a recorded call has ended, THE script SHALL wait for Twilio to report the recording as completed (polling, with a time limit), download the mp3 with the same Twilio credentials into LIVE_RECORD_DIR (created if missing), name it `{scenario}-{date}.mp3` where date is the UTC day as YYYY-MM-DD, and print the saved path and the recording's length in seconds. A file that already exists SHALL never be overwritten: the name gets `-2`, `-3` and so on before `.mp3` (one-time-code places two calls).
4. ONLY AFTER the file has been written, THE script SHALL delete the recording from Twilio and say so. If the download or the write fails, it SHALL NOT delete the recording, and SHALL say that the recording is still in Twilio and must be deleted in the Twilio console. If the delete fails, it SHALL say that too. None of these failures changes a scenario's PASS, FAIL or NOT VERIFIED.
5. THE script SHALL never print the recording SID, the account SID or the auth token, in any line, error or dry run. The recording SID SHALL go through the same redactor as the other secrets.
6. THE signed scenarios place no call, so `--record` SHALL record nothing for them and the script SHALL say so. No real person is ever recorded: only the scripted caller calls the Ghost Operator number from LIVE_TEST_FROM.
7. docs/LIVE-CALLS.md SHALL describe `--record` and LIVE_RECORD_DIR, say that only scripted test callers are recorded (never a real person; the owner's own phone is not recorded, although the owner leg of a connect is a separate call), and that Twilio charges a small amount per recorded minute. The line "It writes no file" in the script header and the doc SHALL be corrected to say it writes a file only with `--record`.
8. THE change SHALL leave evals/results.json unchanged.

Honest limits: the stub tests prove the requests the script sends and what it prints. They do not prove that Twilio records both channels, that the recording is ready within the time limit, or the sound quality. Nothing was recorded on a real call by the run that built this.

## Requirement 45: One light, senior-first look on every page

**User story:** As an older owner (and the family helper who sets the phone up), I want every page to look like the simple desk: a light page, big plain type, short answers first, so I can read it at arm's length and always know what to tap next.

Background (2026-12-04): the owner reviewed the demo video: the black background is hard to read, the fonts are wrong, and on a phone the page scrolls far too long before it shows a result. A phone audit at 390 x 844 found that only the home page and the simple desk tiles were light. The simulator, the desk page around the tiles, Recent calls, the call screen, the link check, practice, setup, privacy, pitch and 404 pages still used the dark switchboard palette and a serif font. The simulator scenario cards took 3.7 screens, the result started near screen 4, and Recent calls took 5 screens of paragraphs with raw times. This requirement changes presentation only.

Acceptance criteria
1. LIGHT: EVERY page SHALL use one light theme: page #f4f8ff, cards #ffffff, text #14233f, muted text #33415a, primary button #1d4ed8 with white text, one sans font stack (system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif), no serif font and no font loaded from another host. No body or main background SHALL be darker than #e0e0e0 in luminance. The ghost, the lamps and the guide lines stay as small touches.
2. VERDICT COLORS: on light, Safe or Rang through SHALL be green #15803d, Not sure amber #8a5a00, Scam or Blocked red #b4402f, always with a word and an icon.
3. SIZES: body text in main SHALL be 18 px or more (20 px on the simple desk and the call screen), headings 28 px or more, buttons and tiles 56 px or more tall with 12 px or more between tap targets.
4. SIMULATOR: the scenarios SHALL be a compact two column grid of short tiles (icon, a short title, a Call or Text chip) that fit in about 1.5 phone screens, and the simulator before a call SHALL be at most 2.2 viewport heights at 390 x 844. The long caption SHALL be the tile's accessible description and one line under the selected tile. The full title stays the tile's accessible name. "Make your own caller" stays collapsed.
5. ANSWER FIRST: after a scenario is tapped, the first phone screen of the result SHALL show the lamp, the verdict word large (Blocked, Held for you, Connected, Voicemail), the ghost guide line, one line of why and one primary next step. "What we found", "What we did", "What you should do", "What happens next", the transcript and the decoy preview SHALL sit behind "See the details", closed by default, reachable by keyboard and screen reader. After "Hard scam" the verdict word SHALL be in the viewport without more scrolling.
6. RECENT CALLS: each call SHALL be a compact row: an icon badge by decision, who they say they are or the number, a verdict chip, a plain relative time ("Today 3:24 AM", "Yesterday 11:09 PM", never "2026-12-04 03:24") and one short line of why. A tap on the row SHALL open the full card. The claim filter SHALL be one horizontally scrolling row of chips that never break a word. Eight rows SHALL take at most 2 viewport heights.
7. CALL SCREEN AND TEXT SCREEN: light cards, the verdict first, the full width buttons kept, the same words.
8. SETUP AND PRIVACY: light, 18 px sans, short sections with headings, one step per card where setup has steps. PITCH AND 404: light.
9. THE change SHALL not alter engine decisions, eval labels, telephony, TwiML, API responses, alert emails or any wording a test pins for meaning (verdict words, reasons). Every feature SHALL stay reachable and reduced motion SHALL stay honoured.
10. TESTS: end to end checks at 390 x 844 SHALL cover: no dark body or main background on any page, no serif font on any page, the verdict word visible after "Hard scam", the simulator at most 2.2 viewport heights before playing, Recent calls with the 8 demo entries at most 2 viewport heights, filter chips that do not wrap words, and main body text of 18 px or more. The axe contrast and target size checks SHALL run on every page in the light theme.
11. THE change SHALL leave evals/results.json unchanged.

Honest limits: the page heights are measured in one installed Chrome at 390 x 844 with the demo data. The verdict word for a connected call stays "Connected" in the simulator because tests pin it; the home and desk use "Rang through".

**Second pass (2026-12-04),** from the owner's A-grade review of commit 1f2383d at 390 x 844. Presentation only. Criteria 12 to 18 add to criteria 1 to 11.

12. ANSWER FIRST, EVERY RESULT AND CALL STAGE: the simulator result, the phone view stages, the call screen (Your turn, After the call) and the desk call screen SHALL show, in this order: the verdict word with its icon (32 px or more, in its verdict color), one line of why that is the decision's first plain reason, the caller as a formatted number with "Number registered in <place>" when known, then the primary action. The "Simulated" note SHALL be one slim line chip. The stage heading SHALL never show a check mark for a scam or a block: it shows the verdict icon (a triangle for a likely scam, a question mark for not sure, a check only for "Looks real"). The lamp line SHALL sit below the actions.
13. PHONE NUMBERS: a number SHALL be shown for reading as (404) 555-0155 for a US number and in readable international groups for others, and SHALL never break across lines (white-space: nowrap). The raw E.164 number SHALL stay in data attributes, links, API calls, logs and stored data. A value that is not a plain E.164 number is shown unchanged.
14. RECENT CALLS ROWS: the why line SHALL wrap to at most 2 lines with no ellipsis added by the code (clamped only past 2 lines), the full text SHALL stay in the row's accessible name, and "Report ready" SHALL be a small chip button inside its row with the same behavior (its accessible name stays "Report ready, tap to file").
15. DEMO BANNER: one slim full width bar at the top, "Demo: made up, nothing saved" on the left and a "Leave demo" button on the right, 48 px tall or more (72 px or less), light amber background and navy text at 7:1 or better.
16. TRY A MADE-UP CALL: a full width secondary button with an icon that opens the two demo buttons, never a bare heading.
17. PRIVACY SUMMARY: the privacy page SHALL open with a "The short version" card of 4 or 5 plain bullets taken from the page's own text (no new claims), and the full text SHALL follow in collapsible sections, closed by default. The page SHALL be at most 1.6 viewport heights at 390 x 844 with the sections closed.
18. TESTS: unit tests for the number formatter (US, international, short or odd input unchanged), and end to end checks at 390 x 844 for: the verdict word is the first heading level text in the simulator result and sits in the viewport with its why line after "Hard scam" and after "Real-sounding caller"; no displayed phone number in main matches /\+1\d{10}/; no recent calls row text ends in an ellipsis or "..."; the demo banner is one element no taller than 72 px; privacy is at most 1.6 viewport heights. evals/results.json SHALL not change.

## Requirement 46: Audit hardening

**User story:** As an owner, I want small safety gaps from the 2026-12-04 claims audit closed, so that what the pages and emails promise is what the code does.

Acceptance criteria
1. WHEN the phone display pass runs, THE pass SHALL NOT change text inside an editable region: a node whose element or any ancestor is contenteditable (isContentEditable or the contenteditable attribute, other than "false") SHALL be skipped, as INPUT and TEXTAREA already are, while a +1 number outside it is still formatted.
2. WHEN the owner copies a report or evidence text, or the simulator, desk or call screen sends a number in a request body or URL, THE page SHALL read the raw +1XXXXXXXXXX value from data, an input value or the API response, and SHALL NOT read it from the textContent of a formatted element, so the display pass can never change what is copied or sent.
3. WHEN a trusted contact alert is built or sent for a caller number, THE subject and text SHALL NOT contain the full number or its 10 digit national form, and SHALL contain only the masked form from maskNumber.
4. WHEN keyMatches compares a given value with the expected key, THE comparison SHALL be constant time over equal length buffers, SHALL return false for an undefined or empty value or an empty expected key, and SHALL NOT throw when the lengths differ.
5. THE change SHALL add no feature, wording, layout, engine rule or eval label change, and SHALL leave evals/results.json unchanged.

Design: the display pass gains one small helper, inEditable(node), used in the same place as the SKIP check. Numbers in requests and copies already come from input values and from pre elements the display pass skips; a test runs the real pass first and then the real copy handlers and request body readers to pin that. The trusted alert already masks with maskNumber; a route level test pins that the full number never appears in what the mail sender receives. keyMatches padded both sides to 256 bytes, so two keys longer than 256 bytes that differed only after byte 256 matched; it now hashes both sides with SHA-256 before timingSafeEqual, and a table test pins the five cases plus that long key case. The test environment for the two DOM tests is jsdom, added as a dev dependency only.