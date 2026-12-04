# Owner alert copy (approved wording)

Drafted 2026-12-03 for the owner, who asked that alerts show the logo, be formatted, carry a "really from us" stamp, say the place, use a short link and list contact methods. Values in braces are filled from stored call data. A line whose value is not set is left out, never shown empty.

## Rules for every alert
1. Lead with what happened and what the owner can do; details come after.
2. Carrier data is labeled as what it is: "the phone company shows" or "the phone company lists for this number". Missing values say "Not listed". Never write "calling from".
3. Plain words only. System values become words: Looks safe, Not sure, Likely a scam; Low, Medium, High risk. No internal names (hold_for_owner) and no long links.
4. Every alert has one main button and one short link (the map button on the place card is a second link, to a map search of the city and state only). Every email ends with the same "How to know this is really us" stamp, which only says what we never ask for and that the owner can use their own bookmark. It claims no check we do not run.
5. Short sentences. No em dashes.

Phone numbers are shown as (404) 555-0142 for US numbers, and as given otherwise.

## 1. Email: held caller
- Subject: A caller is on hold for you: {NUMBER}
- Preheader: Let them ring through, send them to voicemail, or block them. Voicemail in 45 seconds if you do nothing.

HTML layout (simple cards, 2026-12-04, for seniors and people who are not technical): inline styles, one column up to 600 px, body text 18 px or larger, headings 24 px, every card a rounded white box on a light background, readable with images off.
- Header: the ghost mascot PNG and "Ghost Operator". Nothing else.
- Card 1, "What happened": one big sentence and the colored tag. Held caller: "Someone called you. We answered and put them on hold." Tag from the verdict: "Looks safe" (green), "Not sure" (amber), "Likely a scam" (red). Other kinds use their status line from section 2.
- Card 2, "What we found": one fact per row, label in grey and value in bold, no icons. In this order, rows with no value left out:
  - Phone number: {NUMBER}
  - What they said: "{REASON}". None: "They did not say"
  - Place the phone company lists for this number: {CITY}, {STATE}. Missing: "Not listed"
  - Name the phone company shows: {NAME} (this can be wrong). Missing: "Not listed"
  - Caller ID check: Passed / Did not pass / Not checked
  - FTC complaints about this number: {N} (people filed these; the FTC has not confirmed them). Zero: "None found"
  - Access code: Gave a code / No code
  - Our screener thinks: {VERDICT WORDS}. Risk: {RISK WORD}.
- Card 3, "Where the number is listed" (only when the city or the state is known): "The phone company lists this number in {CITY}, {STATE}. The caller may be somewhere else." and a button-style link "See it on a map" to https://www.google.com/maps/search/?api=1&query={CITY},{STATE} (each part URL-encoded; city and state only, never the number or the name). No map image and no map API key in this build, because email clients block scripts and most embeds. A static map image could be added later with a keyed service.
- Card 4, "What you can do". Held caller: three lines with a check mark, "Let it ring through", "Send to voicemail", "Block this number"; then ONE big button "Choose now" to the short link; then "If you do nothing, the caller goes to voicemail in 45 seconds." and "This link works for 15 minutes." There are no separate action links, because email scanners open links automatically and a link must never perform an action by itself. Other kinds: their advice lines and button from section 2. Under every button, small: "Or copy this link: {SHORT_URL}"

Text command reference (Requirement 41, 2026-12-03). Held caller and scam warning cards, and only those, add two small lines under the notes when a reference was made: "Reference: {REF}" and, when the Ghost Operator number is known, "Or text BLOCK {REF} to {GHOST NUMBER}". The reference is 5 characters without look-alikes, works for the 15 minutes of the link, and is never part of a link. A card with no reference shows neither line.
- Card 5, "How to know this is really us" (a box with a shield icon): "Ghost Operator never asks for a password, a code, money or gift cards. If you are not sure, skip the link and open your owner desk from your own bookmark or app."- G. Footer:
  - "Questions? Email {SUPPORT_EMAIL} or call {SUPPORT_PHONE}." With no phone set: "Questions? Email {SUPPORT_EMAIL}." With neither set, leave the line out. In the html part the email is a link (`mailto:{SUPPORT_EMAIL}`, the address itself is the link text) and the phone is a link (`tel:` with digits and a leading + only, the phone as written is the link text). In the plain text part both stay plain text. Only a single plain address is accepted (one @, no space, quote, angle bracket, ? or &, no newline) and only a plain phone (digits, spaces, dashes, dots, parentheses and a leading +). A value that fails is left out: a bad email leaves the whole line out, a bad phone leaves the email line without the phone.
  - "You got this email because email alerts are on for your Ghost Operator line."
  - "To stop email alerts, open your owner desk and turn them off in your alert settings." (Match the desk's real label: the Email alerts switch in Safety settings.)
  - "Ghost Operator by Goals and Gambles LLC"

Plain text part: headed "GHOST OPERATOR", then the same cards in the same order as headed sections (WHAT HAPPENED, WHAT WE FOUND, WHERE THE NUMBER IS LISTED, WHAT YOU CAN DO, HOW TO KNOW THIS IS REALLY US), with "Choose now:" above the short link of a held caller and "See it on a map:" above the map link, then the footer.

## 2. The other three kinds (same header, stamp and footer)

Live call guard
- Subject: Scam warning on your call with {NUMBER}
- Preheader: Our call guard heard something scammers often say. It will not hang up for you.
- Status: "Our call guard heard a scam trick on a call you took." Tag "Scam warning" (red).
- Details: phone number, name the phone company shows, place the phone company lists, What the guard heard: {TACTIC in plain words}.
- Advice: "The guard never hangs up for you." "If something feels wrong, hang up." "Never send money, gift cards or codes to a caller." "Call family on a number you already know."
- Button "See this call". No 45 second or 15 minute lines.

Right code, wrong family phrase
- Subject: A caller had your code but not the family phrase
- Preheader: Someone may know your access code. Please check.
- Status: "A caller gave a correct access code but missed the family phrase." Tag "Please check" (amber).
- Details: phone number, name, place, what they said.
- Advice: "Someone may know your access code. You may want to change it in your owner desk." (Keep the existing leaked-code line when 5 failures today.)
- Button "See this call".

Family phrase check could not run (a correct code was given, but the check did not run; same details and button, no advice lines)
- Subject: A caller had your code, but we could not check the family phrase
- Preheader: The family phrase check did not run on this call. Please look.
- Status: "A caller gave a correct access code, but the family phrase check did not run." Tag "Please check" (amber).
- Push title: Family phrase not checked
- Push body: {NUMBER} used your access code, but the family phrase check did not run. Tap to see the call.

Code entry paused
- Subject: Code entry is paused on your line
- Preheader: Too many wrong codes were tried. Entry is paused for {PAUSE_LENGTH}.
- Status: "Too many wrong access codes were tried, so we paused code entry." Tag "Paused" (amber).
- Details: Paused for: {PAUSE_LENGTH}. (Only data the alert already has; no number, as today's rule says the pause alert carries no number or code.)
- Advice: "This can mean someone is guessing your code. If you did not expect this, change your code in your owner desk."
- Button "Open my owner desk".

## 3. Push notifications
| Kind | Title (40 max) | Body (120 max) |
|---|---|---|
| Held caller | Caller on hold: decide now | {NUMBER}. {VERDICT}, {RISK} risk. Tap to choose. Ref {REF}. Voicemail in 45 seconds if you do nothing. |
| Call guard | Scam warning on your call | Our guard heard a scam trick on your call with {NUMBER}. Ref {REF}. It won't hang up for you. Hang up if unsure. |
| Family phrase failed | Right code, wrong family phrase | {NUMBER} used your access code but missed the family phrase. Someone may know your code. Tap to check. |
| Family phrase not checked | Family phrase not checked | {NUMBER} used your access code, but the family phrase check did not run. Tap to see the call. |
| Codes paused | Code entry paused | Too many wrong codes were tried. Code entry is paused for {PAUSE_LENGTH}. Tap to open your desk. |

## 4. Owner text (built, not sending in this build)
"Ghost Operator: {NUMBER} is on hold. {VERDICT}, {RISK} risk. Decide: {SHORT_URL} Voicemail in 45s." At most 160 characters.

With a text command reference: "Ghost Operator: {NUMBER} is on hold. {VERDICT}, {RISK} risk. Decide: {SHORT_URL} Ref {REF}. Or text BLOCK {REF} to {GHOST NUMBER}". Still at most 160 characters. The "Voicemail in 45s." tail goes first. When the full reference line does not fit, it is cut to "Ref {REF}.", and the link is never cut.

## 5. Text command replies (inbound commands, built reply stays off)
The result of a command reaches the owner by email, because no text is sent in this build. Subjects and first lines: "Done: blocked {NUMBER}", "Done: allowed {NUMBER}", "Done: sent to voicemail {NUMBER}", "Done: connecting {NUMBER}", "Nothing was done" with the plain reason, "Too many text commands" once an hour, and "Your Ghost Operator access code" for CODE, which is the only message that holds a code value. No result holds a reference or a family phrase.
