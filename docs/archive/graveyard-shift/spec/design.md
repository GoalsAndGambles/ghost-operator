# Design: Graveyard Shift (first draft)

Draft written outside Kiro on Nov 20, 2026. Ask Kiro to revise this after the requirements are analyzed and approved.

## Overview
A small TypeScript app: two static pages built by Vite and one Node server. The heart is a pure intake engine (`src/intake`) that turns caller turns into a call state and the next reply. A model adapter can help extract slots and phrase replies, but the engine validates everything and owns urgency.

## Architecture

```
Caller browser (call page)
  speech to text (Web Speech API) or typed input
        |
        v  POST /api/calls/:id/turn  { text }
Node server
  rate limits, input validation
        |
        v
  Intake engine (pure)
    1. emergency rules on raw text  -> urgency (code)
    2. extract slots: rules-only extractor, optional model extractor
    3. validate slots (phone, ZIP, lengths)
    4. pick next question from state
    5. phrase reply: template, optional model phrasing
    6. reply checker -> approved line or template fallback
        |
        v
  Tape store (JSON files)  -> GET /api/tapes for the owner page
        |
        v  { reply, state, urgency, done }
Caller browser speaks reply (speech synthesis) and shows caption
```

## Components and interfaces

### Call state
```ts
type Slot = 'name' | 'phone' | 'address' | 'problem';
type Urgency = 'emergency' | 'check_first' | 'normal';
interface CallState {
  id: string;
  turn: number;                 // caller turns so far, max 12
  slots: Partial<Record<Slot, string>>;
  attempts: Record<Slot, number>;
  urgency: Urgency;
  matchedRules: string[];       // emergency rule ids
  phase: 'greeting' | 'collecting' | 'confirming_phone' | 'closing' | 'done';
  transcript: { who: 'caller' | 'machine'; text: string; at: string }[];
}
```

### Intake engine
- `startCall(config): { state, reply }`
- `takeTurn(state, callerText, config, model?): Promise<{ state, reply }>`
- `checkReply(line, config): { ok: true } | { ok: false; reason: string }`
- `detectEmergency(text, config): { ruleIds: string[]; safetyLine?: string }`

All pure except the optional model call, which is injected.

### IntakeModel
```ts
interface IntakeModel {
  extract(text: string, state: CallState): Promise<Partial<Record<Slot, string>> & { urgencyHint?: Urgency }>;
  phrase(intent: ReplyIntent, state: CallState): Promise<string>;
}
```
Implementations: `RulesOnlyModel` (regex and keyword extraction, fixed templates) and one hosted model adapter chosen by the eval in `evals/DECISIONS.md`.

### Business config (`config/demo-business.json`)
Name, office line, hours and time zone, service ZIPs, services, emergency rules (`id`, trigger phrases, safety line, `page: true|false`), callback promise wording without times.

### Tape store
One JSON file per tape under `data/tapes/`, plus `data/seed/` example tapes copied in on first start. Fields: call state, summary, status (`new`, `heard`, `called_back`), created time.

### Pages
- Call page: machine graphic (CSS and SVG), ANSWER button, caption area, text box fallback, mute.
- Tapes page: grouped list, tape detail, mark called back, red LED count.

## Error handling
- Model timeout 4 s, any model error, invalid JSON, or cap reached: rules-only path for that turn. Logged with input and raw output.
- Speech recognition error: show the text box and say so in a caption.
- Storage write failure: the call still finishes; the server logs the error and returns a short message.

## Testing strategy
- Unit tests for validators, emergency rules, reply checker, next-question logic.
- Property-based tests (fast-check), to be generated or reviewed through Kiro:
  - for any caller text, a rule-matched emergency is never downgraded
  - for any model output, an approved reply never has a money amount, time promise, em dash or more than 25 words
  - for any sequence of caller turns, a call ends within 12 turns
  - for any phone string, the validator accepts exactly the valid 10-digit US numbers
- Eval: 30 scripted calls in `evals/calls/` (normal, emergency, out of area, messy speech, price ask, multi-slot answers). Measure slot accuracy, urgency accuracy, cost and latency for rules-only versus the hosted model.
- One Playwright end-to-end run: typed call to finished tape on the tapes page.

## Deployment
One Render web service. Pre-deploy command runs `npm run gate`. Environment variables: model key (if any), caps, `NODE_ENV`. Owner approves the deploy.
