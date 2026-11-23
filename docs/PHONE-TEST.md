# Phone test without code (task 0 answers, no Kiro credits needed)

Goal: before Kiro writes any phone code, prove on Tony's real AT&T line that (1) forwarding reaches Twilio, (2) the real caller's number comes through, (3) the caller ID rating comes through, and (4) a caller can say or type an answer, including while on hold.

Tools: Twilio console only, using **TwiML Bins** (Twilio's built-in reply boxes; no server, no app code). TwiML Bins can read Twilio's request values with templates such as `{{From}}` ([Twilio support](https://support.twilio.com/hc/en-us/articles/230878368-How-to-Use-Templates-with-TwiML-Bins), [docs](https://www.twilio.com/docs/serverless/twiml-bins/getting-started)). Whether `{{Digits}}`, `{{SpeechResult}}` and `{{StirVerstat}}` render in a bin is not confirmed in the docs; this test checks it.

Claude Code did not run this test. Tony does every step (accounts, phone settings and calls are his).

## You need
- The Twilio account with a spend limit set, and one local voice number (about $1 to $2 a month; price not checked).
- Your AT&T phone and a second phone that is **not** in your contacts.
- 20 minutes.

## Step 1. Make three TwiML Bins
In the Twilio console: **Develop, TwiML Bins** (or search "TwiML Bins"), **Create new TwiML Bin**. Paste each block below, save, and copy each bin's URL.

**Bin A "go-answer"** (what callers hear first):
```xml
<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Ghost Operator test. This call may be recorded.</Say>
  <Say>Caller {{From}}. Forwarded from {{ForwardedFrom}}. Verification {{StirVerstat}}.</Say>
  <Gather input="dtmf speech" numDigits="4" timeout="6" speechTimeout="auto" action="BIN_B_URL">
    <Say>Say your name, or type a four digit code.</Say>
  </Gather>
  <Say>No answer heard. Goodbye.</Say>
</Response>
```
Replace `BIN_B_URL` with Bin B's URL after you create Bin B.

**Bin B "go-heard"** (reads back what was said or typed, then tests hold):
```xml
<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>You typed {{Digits}}. You said {{SpeechResult}}.</Say>
  <Enqueue waitUrl="BIN_C_URL">ghost-test</Enqueue>
</Response>
```

**Bin C "go-hold"** (hold with a key press):
```xml
<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Gather numDigits="1" timeout="10" action="BIN_D_URL">
    <Say>You are on hold. Press 1 to leave a message.</Say>
  </Gather>
  <Leave/>
</Response>
```

**Bin D "go-pressed"**:
```xml
<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>You pressed {{Digits}} while on hold. Test complete. Goodbye.</Say>
  <Hangup/>
</Response>
```
Create B, C, D first if that is easier, then fill in the URLs in A, B and C.

## Step 2. Point the number at Bin A
**Phone Numbers, Manage, Active numbers**, click your number, under **Voice Configuration**, "A call comes in": choose **TwiML Bin**, pick "go-answer", save.

Quick check: call the Twilio number directly from your phone. You should hear the test lines.

## Step 3. Turn on AT&T forwarding
1. Save the Twilio number in your contacts as "Ghost Operator".
2. Turn on **Silence Unknown Callers** (iPhone: Settings, Apps, Phone) or Do Not Disturb with contacts allowed (Android).
3. Dial `*61*<Twilio number>#` and press call. You should get a confirmation. (Undo later with `#61#`.) If AT&T rejects it, call AT&T and ask for "conditional call forwarding on no answer".

## Step 4. The four test calls (from the second phone)
| # | Do this | Write down what you hear and see |
|---|---|---|
| 1 | Call your AT&T number from the second phone; do not answer on your phone | Did your phone stay silent? Did the second phone hear "Ghost Operator test"? |
| 2 | Same call: listen to the "Caller ... Forwarded from ... Verification ..." line | Was the caller number the second phone's number (good) or yours? Was "forwarded from" your number? Was there a verification value (for example `TN-Validation-Passed-A`) or blank? |
| 3 | When asked, say your name; on another call, type 1234 | Did it read back your name? Did it read back 1234? |
| 4 | When on hold, press 1 | Did you hear "You pressed 1 while on hold"? |

Also open **Monitor, Logs, Calls** in Twilio, click the test call, and note the From number and anything labeled STIR/SHAKEN or verification.

## Step 5. Record the results
Add one line per question to `docs/KIRO-LOG.md` under a heading "Task 0 phone test (manual, Twilio console)", for example:
- forwarding reaches Twilio: yes/no
- real caller number in From: yes/no
- ForwardedFrom present: yes/no
- StirVerstat present on forwarded calls: yes/no, value
- speech and keypad answers: yes/no
- key press during hold: yes/no

These answers decide the design (see task 0 in `.kiro/specs/ghost-operator/tasks.md`): if the key press during hold fails, the menu moves before hold; if StirVerstat is missing on forwarded calls, the caller ID signal becomes "not available" for forwarded calls.

## After the test
Leave forwarding on only if you want unanswered calls to keep going to the test bin. To get AT&T voicemail back, dial `#61#`.
