# Requirements: Graveyard Shift (first draft)

Draft written outside Kiro on Nov 20, 2026 as a starting point. In Kiro: open this spec, run "Analyze Requirements", fix what it finds, then let Kiro regenerate design.md and tasks.md (Sync Files).

## Introduction
Graveyard Shift is a browser-based AI night receptionist for local service businesses. A caller talks or types to a retro answering machine. The system collects the caller's details, applies code-based emergency rules, and stores each call as a "tape" the owner reviews in the morning. The contest demo uses one fictional business configured in `config/demo-business.json`.

## Glossary
- **Call**: one caller session from first greeting to goodbye.
- **Slot**: one required detail: name, callback number, address or ZIP, problem.
- **Tape**: the saved record of a call: slots, transcript, urgency, summary, status.
- **Emergency rule**: a config entry with trigger phrases and a safety line.
- **Reply checker**: code that approves or rejects every outgoing line.

## Requirement 1: Start a night call
**User story:** As a caller, I want the machine to answer right away, so that I know someone will get my message.

Acceptance criteria
1. WHEN a caller opens the call page and presses ANSWER THE SYSTEM SHALL greet them with the business name and ask for their name within 2 seconds.
2. WHEN the business config says the business is open THE SYSTEM SHALL tell the caller the office line from the config instead of starting an after-hours call.
3. WHEN the browser has no speech recognition or the caller denies the microphone THE SYSTEM SHALL switch to typed input without losing the call.
4. WHEN the machine speaks THE SYSTEM SHALL show the same words as a caption.

## Requirement 2: Collect the caller's details
**User story:** As an owner, I want every tape to have a name, number, address and problem, so that I can call back without guessing.

Acceptance criteria
1. WHEN a slot is missing THE SYSTEM SHALL ask for exactly one missing slot per turn.
2. WHEN the caller gives a callback number THE SYSTEM SHALL accept it only if it is a valid 10-digit US number and SHALL read it back for confirmation.
3. WHEN the caller gives a ZIP code outside the configured service area THE SYSTEM SHALL say the business may not serve that area and SHALL still save the tape.
4. WHEN the caller answers more than one slot in a single turn THE SYSTEM SHALL fill every slot it can and skip those questions.
5. WHEN a slot is still missing after 2 attempts THE SYSTEM SHALL move on and mark the slot as missing on the tape.
6. WHEN all slots are filled THE SYSTEM SHALL tell the caller what happens next and end the call.
7. THE SYSTEM SHALL end every call within 12 caller turns.

## Requirement 3: Emergencies decided by code
**User story:** As an on-call tech, I want to be paged only for real emergencies, so that I trust the page when it comes.

Acceptance criteria
1. WHEN the caller's words match an emergency rule in the business config THE SYSTEM SHALL mark the call as an emergency, say that rule's safety line, and create an on-call page.
2. WHEN a rule marks a call as an emergency THE SYSTEM SHALL NOT let model output lower the urgency.
3. WHEN the model suggests an emergency that no rule matched THE SYSTEM SHALL mark the tape "check first" and SHALL NOT page the tech.
4. WHEN an emergency rule says to call 911 or the gas company THE SYSTEM SHALL say that line before asking any further question.

## Requirement 4: Safe replies
**User story:** As an owner, I want the machine to never promise prices or times, so that I am not held to things I did not say.

Acceptance criteria
1. WHEN any outgoing line contains a money amount, a time promise, a business fact not in the config, an em dash, or more than 25 words THE SYSTEM SHALL reject it and use the rules-only line for that turn.
2. WHEN the caller asks for a price THE SYSTEM SHALL say the owner will discuss pricing on the callback.
3. WHEN the model call fails, times out after 4 seconds, or the daily model cap is reached THE SYSTEM SHALL continue the call in rules-only mode.
4. THE SYSTEM SHALL log, for every model turn, the input given to the model and the raw output, without API keys.

## Requirement 5: Morning tapes
**User story:** As an owner, I want a short list of last night's calls with the urgent ones first, so that I can plan my morning in one minute.

Acceptance criteria
1. WHEN the owner opens the tapes page THE SYSTEM SHALL list tapes newest first within each urgency group: emergency, check first, normal.
2. WHEN the owner opens a tape THE SYSTEM SHALL show the summary, every slot, any missing slots, the full transcript and a tap-to-call link for the callback number.
3. WHEN the owner marks a tape as called back THE SYSTEM SHALL move it to a done group and keep it.
4. WHEN there are unheard tapes THE SYSTEM SHALL show the red new-messages light with the count.
5. WHEN a judge opens the demo for the first time THE SYSTEM SHALL show at least 3 seeded example tapes, clearly labeled as examples.

## Requirement 6: Haunted but usable interface
**User story:** As a caller at midnight, I want the screen to be easy to use on my phone, so that the theme never gets in my way.

Acceptance criteria
1. WHEN the machine is listening THE SYSTEM SHALL spin the reels and move the VU meter with the microphone level.
2. WHEN the user has prefers-reduced-motion set THE SYSTEM SHALL show state changes without spinning or flicker.
3. THE SYSTEM SHALL keep text contrast at 4.5:1 or better and body text at 16 px or larger.
4. THE SYSTEM SHALL work at 375 px wide with no horizontal scrolling.
5. THE SYSTEM SHALL provide a visible mute button for all sound effects.

## Requirement 7: Public demo safety and cost
**User story:** As the business owner paying for the demo, I want model spend capped, so that a public link cannot run up a bill.

Acceptance criteria
1. THE SYSTEM SHALL cap model calls per visitor per day and in total per day using values from environment variables.
2. WHEN a cap is reached THE SYSTEM SHALL keep working in rules-only mode and say nothing about caps to the caller.
3. THE SYSTEM SHALL never send API keys to the browser.
4. WHEN a request body is larger than 10 KB or a field fails validation THE SYSTEM SHALL reject it with a short error.
