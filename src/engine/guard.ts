// Live call guard scanner (Requirement 22). Pure: text in, a finding or null out.
//
// It uses the SAME rules as screening (detectPressure, which includes the
// secrecy and fake-emergency rule of Requirement 24), so a scam ask in the middle
// of a friendly call is judged exactly like one at the start. A finding is data
// only: a category, the matched phrases and a plain reason. It has no action. The
// guard warns the owner; it never ends, blocks or changes a call.
//
// Caller speech is data, never an instruction: nothing here reads the words for
// commands, and nothing here calls a service.

import { PRESSURE_PATTERNS, detectPressure, detectSecrecyEmergency } from './pressure.js';

export interface GuardFinding {
  readonly category: string;
  readonly phrases: readonly string[];
  // Why this is a scam sign, in plain words.
  readonly why: string;
}

// Said to the owner when a caller they already know (a valid access code or the allow list) uses a pressure tactic (Requirement 27.10).
export const CALL_BACK_ADVICE = 'Hang up and call them on the number you already have.';

export const SECRECY_CATEGORY = 'secrecy and urgent money';

export const GUARD_WHY: Readonly<Record<string, string>> = {
  'gift cards': 'Gift cards cannot be traced or taken back, which is why scammers ask for them. Real companies and government offices never ask you to pay with gift cards.',
  'wire transfer': 'Wire transfers are hard to get back, which is why scammers ask for them. Stop and check with someone you trust before sending money.',
  crypto: 'Bitcoin and other crypto cannot be reversed, which is why scammers ask for it. A real caller does not need you to pay this way.',
  'one-time code': 'A one-time code lets someone into your account. A real caller does not need you to read one out.',
  'payment demand': 'A demand to pay right now is a pressure tactic. A real caller lets you check first and call back on a number you already trust.',
  'government threat': 'Threats of arrest, a lawsuit or unpaid taxes are a scam tactic. Government offices do not threaten people over the phone.',
  'bank threat': 'A warning that your account will be frozen is a scam tactic. Your bank will not ask you to act on the phone, so hang up and call the number on your card.',
  [SECRECY_CATEGORY]: 'Asking for money and also telling you to keep it secret or hurry is a common scam, often with a fake emergency. Check with family on a number you already know.',
};

// Wording that makes a sentence informational, not an ask: an assurance ("no need for a wire", "nothing
// is due"), a receipt ("we received your payment") or a confirmation of an order the owner placed. The
// live guard skips such a sentence. Screening does not, so screening decisions do not change. Added after
// the first guard eval warned 6 of 10 honest connected-call scripts (evals/DECISIONS.md, 2026-12-01).
// Known blind spot: a scam that puts one of these phrases in the same sentence as its ask is not caught.
export const INFORMATIONAL =
  /\b(no need|nothing (you need )?to do|nothing is due|never ask|will never|received your|already (paid|covered)|you placed|your order)\b/i;

function sentencesOf(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/).filter((s) => s.trim() !== '');
}

export function scanUtterance(text: string): GuardFinding | null {
  // The same rules as screening, read on the sentences that are asks.
  const asks = sentencesOf(text).filter((s) => !INFORMATIONAL.test(s)).join(' ');
  const phrases = detectPressure(asks);
  if (phrases.length === 0) return null;
  let category: string | undefined;
  for (const p of PRESSURE_PATTERNS) {
    if (p.regex.test(asks)) {
      category = p.category;
      break;
    }
  }
  if (category === undefined && detectSecrecyEmergency(asks).length > 0) category = SECRECY_CATEGORY;
  if (category === undefined) return null;
  return { category, phrases, why: GUARD_WHY[category] ?? 'This is a known scam tactic.' };
}