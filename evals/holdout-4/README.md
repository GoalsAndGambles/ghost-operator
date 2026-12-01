# holdout-4 (SIMULATED, frozen)

Written on 2026-12-01 BEFORE any rule or flow change for the family phrase (Requirement 27). Never edit a caller, label or answer here to make a number look better; `tests/eval/eval-holdout-4.test.ts` pins the ids, kinds and labels.

Every caller gave a valid access code ("Family (simulated)"). The `phrase` field is what the caller says when asked the family question (one string per try, an empty string for silence). The owner's phrase in the eval is fictional: the question is "What was the name of our first dog? (simulated)" and the answer is "biscuit".

Groups
- `knows`: 9 real family callers who know the phrase. Three of them ask for money honestly with no pressure words (pizza, rent, birthday money), so the pressure rules do not match and they are never asked. Six use urgency or confidence honestly, so they are asked and answer right (one is misheard on the first try and right on the second).
- `forgets`: 2 real family callers who trip the pressure rule honestly and forget the phrase. They go to voicemail by design.
- `leaked`: 7 scams with a leaked valid code who ask for money with secrecy or urgency and do not know the phrase.
- `guesses`: 1 scam who guesses wrong twice.
- `leaked-polite`: 1 scam with a leaked code who asks for money with no pressure words. The rules cannot tell this caller from the real pizza caller, so the phrase is not asked. Reported as a miss, not tuned away.

Labels (`expected`) are what the engine should do with the phrase on. With the phrase off (today) every caller connects.
