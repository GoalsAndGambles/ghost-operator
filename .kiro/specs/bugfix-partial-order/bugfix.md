# Bugfix: a late partial result from the previous question changes the next answer's timing

## Bug description
`src/telephony/flow.ts` keeps one `firstPartialAt` per session. `questionVerbs` resets it when a question is asked (line 392), and the `partial` handler (lines 461 to 466) stores the first partial result it sees. The partial URL names only the call, not the question. A partial result posted for question N that arrives after question N+1 was asked is stored as the first partial of N+1.

Found by the security-reviewer agent.

## Reproduction
1. Ring in, say a name, so question 2 is asked. Twilio starts posting partial results to `/voice/partial?callId=<id>`.
2. The caller answers question 2. The answer webhook runs and question 3 is asked, which resets `firstPartialAt`.
3. A delayed partial result from question 2 arrives (same signed URL). It lands just after question 3 was sent.
4. `timingFor` computes the gap for answer 3 as a negative number, so the answer is marked "overlapped" (talk-over). The real first partial of question 3 is ignored, because one is already stored.

## Expected behavior
A partial result counts only for the question it belongs to. Answer N+1 gets the same timing, and the same bot score and reasons, with or without a late partial from question N. Requirement 20.4: timing artifacts must not push a real person toward the challenge.

## Current behavior
The late partial is stored for question N+1. The gap is wrong and a talk-over is recorded that never happened. This changes the bot score in either direction: a false talk-over, or a lost "steady gap" signal.

## Root cause
The partial webhook has no way to tell which question a partial belongs to, and the session has a single `firstPartialAt` slot that the next question reuses.

## Fix plan
1. Add `promptSeq` to the session. `questionVerbs` increments it for every prompt it sends (a repeated question after silence counts too), so a late partial from the first attempt is also ignored.
2. Put `q=<promptSeq>` in the `partialResultCallback` URL. The URL goes through the same `url()` builder and the same signature check as every other route.
3. In `partial`, ignore any partial whose `q` is missing or does not equal the session's current `promptSeq`.
4. Engine rules and eval labels are not touched.

## Tests
- Regression test with signed simulated Twilio requests (`tests/telephony/partial-order.test.ts`), red before the fix.
- Extra cases: missing `q`, wrong `q`, and an unsigned partial still refused.
- Existing bot check tests post partials with the `q` from the TwiML they received.
