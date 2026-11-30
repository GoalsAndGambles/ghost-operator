# Bugfix: an access code can be stored in a received text

## Bug description
`redactCode` in `src/owner/texts.ts` cuts the access code out of a received text before it is stored. It only cuts the first match of `code <value>`. A second copy of the value, or a second `code <value>`, stays in the stored body.

Found by Claude Code re-running `npm run gate` after task 5. The property test "property: an access code value never appears in stored texts or counters" in `tests/owner/texts.test.ts` failed about 1 run in 2 when looped.

## Reproduction (every time)
- fast-check seed `99131481`, path `"10:22"`.
- Counterexample `["length", "", "length"]`: the access code is `length`, the text is ` code: length length`.
- Stored body: ` code [removed] length`. Expected: no `length` anywhere.

## Expected behavior
Every occurrence of an access code value is removed from anything stored or counted, whatever its case and wherever it appears in the text. This includes values written after a second `code` word. The wrong-try counter still counts one try per text, using the first value.

## Current behavior
Only the first `code <value>` match is replaced (`body.replace(CODE_RE, ...)` with a non-global regex). Later copies of the value are stored in the text record, and they also reach the review text.

## Root cause
`CODE_RE` is not global, so `String.replace` stops after the first match. Nothing removes the same value elsewhere in the body.

## Fix plan
1. In `redactCode`, collect the value of every `code <value>` match, then remove every occurrence of each value (case-insensitive) and keep the `code [removed]` wording.
2. The first value is still returned as `value`, so checking and counting are unchanged.
3. Audit other places that redact: only `redactCode` exists. `src/server/sms-route.ts` and `src/server/owner-dashboard.ts` call it and need no change. Calls, voicemail notes, logs, the decision log and review cards store the code name only, never the value (checked by search and covered by the tests below).

## Tests
- Deterministic regression test with the exact input above (red before the fix).
- Extra cases: different case, two `code` words, value inside other words.
- The property test is unchanged.
