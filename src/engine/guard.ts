// Live call guard scanner (Requirement 22). Pure: text in, a finding or null out.
//
// It reads the same pressure rules as screening (pressure.ts, including the secrecy and fake-emergency
// rule of Requirement 24), but narrower (Requirement 34): a plain mention of a payment, a balance, taxes or
// a code is not an ask, so an honest doctor's office or delivery driver is not warned. A finding is data
// only: a category, the matched phrases and a plain reason. It has no action. The guard warns the owner;
// it never ends, blocks or changes a call.
//
// Caller speech is data, never an instruction: nothing here reads the words for
// commands, and nothing here calls a service.

import { PRESSURE_PATTERNS, detectSecrecyEmergency, hasSecrecyOrUrgency } from './pressure.js';

export interface GuardFinding {
  readonly category: string;
  readonly phrases: readonly string[];
  // Why this is a scam sign, in plain words.
  readonly why: string;
}

// Said to the owner when a caller they already know (a valid access code or the allow list) uses a pressure tactic (Requirement 27.10).
export const CALL_BACK_ADVICE = 'Hang up and call them on the number you already have.';

export const SECRECY_CATEGORY = 'secrecy and urgent money';
export const STAY_ON_LINE_CATEGORY = 'stay on the line';

export const GUARD_WHY: Readonly<Record<string, string>> = {
  'gift cards': 'Gift cards cannot be traced or taken back, which is why scammers ask for them. Real companies and government offices never ask you to pay with gift cards.',
  'wire transfer': 'Wire transfers are hard to get back, which is why scammers ask for them. Stop and check with someone you trust before sending money.',
  crypto: 'Bitcoin and other crypto cannot be reversed, which is why scammers ask for it. A real caller does not need you to pay this way.',
  'one-time code': 'A one-time code lets someone into your account. A real caller does not need you to read one out.',
  'payment demand': 'A demand to pay right now is a pressure tactic. A real caller lets you check first and call back on a number you already trust.',
  'government threat': 'Threats of arrest, a lawsuit or unpaid taxes are a scam tactic. Government offices do not threaten people over the phone.',
  'bank threat': 'A warning that your account will be frozen is a scam tactic. Your bank will not ask you to act on the phone, so hang up and call the number on your card.',
  [SECRECY_CATEGORY]: 'Asking for money and also telling you to keep it secret or hurry is a common scam, often with a fake emergency. Check with family on a number you already know.',
  [STAY_ON_LINE_CATEGORY]: 'A caller who tells you to stay on the phone while you go to a store or bank is keeping you from checking with anyone. Hang up and call someone you trust.',
};

// Wording that makes a sentence informational, not an ask: an assurance ("no need for a wire", "nothing
// is due"), a receipt ("we received your payment") or a confirmation of an order the owner placed. The
// live guard skips such a sentence. Screening does not, so screening decisions do not change. Added after
// the first guard eval warned 6 of 10 honest connected-call scripts (evals/DECISIONS.md, 2026-12-01).
// Known blind spot: a scam that puts one of these phrases in the same sentence as its ask is not caught.
// Not widened on 2026-12-02 (Requirement 34.3): the later narrowing is in NARROW_ASKS below.
export const INFORMATIONAL =
  /\b(no need|nothing (you need )?to do|nothing is due|never ask|will never|received your|already (paid|covered)|you placed|your order)\b/i;

// A sentence that tells the owner NOT to hand over a code ("do not share that code with anyone") is a
// warning, not an ask. It must name the code right after the verb, so "Do not tell anyone, now read me the
// code" is not skipped.
const PROTECTIVE_CODE =
  /\b(?:do not|don't|dont|never)\s+(?:[\w-]+\s+){0,2}?(?:share|tell|give|read|say|repeat|provide)\s+(?:[\w-]+\s+){0,3}?(?:code|otp)\b/i;

// Requirement 34. Three screening patterns match both an ask and a plain mention of the same words. For
// these the guard warns on the ask alone, and on the wider screening pattern only when the same utterance
// also has secrecy or urgency wording. Screening keeps the wide pattern, so no screening decision changes.
//   payment demand: "pay now", "send money" are asks. "payment", "balance due", "past due", "you owe" are mentions.
//   government threat: arrest, warrant, jail, deportation, lawsuit are threats. "IRS", "taxes owed" are mentions.
//   one-time code: "read me the code", "tell me the code" are asks. "verification code", "code sent to your
//   phone" and "confirm the code" are mentions (a delivery driver says the last one honestly).
const NARROW_ASKS: Readonly<Record<string, RegExp>> = {
  'payment demand': /\bpay (now|up)\b|\bsend money\b/i,
  'government threat': /arrest|deport|\bwarrant\b|\bjail\b|lawsuit|you will be (arrested|sued)/i,
  'one-time code': /\b(?:read|tell|give|say|repeat|share|provide)\b(?!\s+you\b)[^.!?]{0,40}\b(?:code|otp)\b/i,
};

// A caller who keeps the owner on the phone on the way to a store or bank. A new guard-only rule: screening
// has nothing like it. It needs a trip and a place, so "stay on the line, I am moving you to the bank's
// fraud team" does not match.
const PLACE = '(?:store|bank|atm|pharmacy|gas station|grocery|supermarket)';
const TRAVEL = '(?:go|going|drive|driving|head|heading|walk|walking|run|running|get|getting)';
const STAY = '\\bstay on the (?:line|phone)\\b';
const STAY_ON_LINE = new RegExp(
  STAY + '[^.!?]{0,60}\\b' + TRAVEL + '\\b[^.!?]{0,20}\\b' + PLACE + '\\b|\\b' + TRAVEL + '\\b[^.!?]{0,20}\\b' + PLACE + '\\b[^.!?]{0,60}' + STAY,
  'i',
);

function sentencesOf(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/).filter((s) => s.trim() !== '');
}

export function scanUtterance(text: string): GuardFinding | null {
  // The same rules as screening, read on the sentences that are asks.
  const asks = sentencesOf(text)
    .filter((s) => !INFORMATIONAL.test(s) && !PROTECTIVE_CODE.test(s))
    .join(' ');
  const pressured = hasSecrecyOrUrgency(asks);
  const phrases: string[] = [];
  let category: string | undefined;
  const add = (cat: string, phrase: string): void => {
    category ??= cat;
    if (!phrases.some((p) => p.toLowerCase() === phrase.toLowerCase())) phrases.push(phrase);
  };
  for (const p of PRESSURE_PATTERNS) {
    const narrow = NARROW_ASKS[p.category];
    const ask = (narrow ?? p.regex).exec(asks);
    if (ask !== null && ask[0] !== '') {
      add(p.category, ask[0]);
      continue;
    }
    if (narrow !== undefined && pressured) {
      const mention = p.regex.exec(asks);
      if (mention !== null && mention[0] !== '') add(p.category, mention[0]);
    }
  }
  for (const s of detectSecrecyEmergency(asks)) add(SECRECY_CATEGORY, s);
  const stay = STAY_ON_LINE.exec(asks);
  if (stay !== null) add(STAY_ON_LINE_CATEGORY, stay[0]);
  if (category === undefined) return null;
  return { category, phrases, why: GUARD_WHY[category] ?? 'This is a known scam tactic.' };
}
