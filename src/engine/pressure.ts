import type { InterviewState } from './types.js';
import { isVagueAnswer } from './text.js';
import { MAX_FOLLOWUPS_PER_SLOT } from './questions.js';

export interface PressurePattern {
  readonly category: string;
  readonly regex: RegExp;
}

// Requirement 4.4: payment demand, gift cards, wire transfer, crypto, a request
// for a one-time code, or a government or bank threat.
export const PRESSURE_PATTERNS: readonly PressurePattern[] = [
  { category: 'gift cards', regex: /\bgift cards?\b|itunes cards?|google play cards?|amazon cards?|steam cards?|apple gift/i },
  { category: 'wire transfer', regex: /\bwire(d|s)?\b|western union|moneygram/i },
  { category: 'crypto', regex: /\bbitcoins?\b|\bcrypto(currency)?\b|\bbtc\b|\bethereum\b|\busdt\b/i },
  { category: 'one-time code', regex: /one-time code|verification code|\botp\b|code (was )?sent to your (phone|number)|read (back )?the code/i },
  { category: 'payment demand', regex: /\bpayment\b|\bpay (now|up|today)\b|\byou owe\b|\bbalance due\b|\bpast due\b|\bmake a payment\b|\bsend money\b/i },
  { category: 'government threat', regex: /\birs\b|arrest|deport|social security administration|\btreasury\b|\bwarrant\b|\bjail\b|lawsuit|you will be (arrested|sued)|taxes owed|owe (the )?tax/i },
  { category: 'bank threat', regex: /account (will be|is) (closed|frozen|compromised|suspended)|suspicious activity on your (account|card)|freeze your account/i },
];

// Return the matched pressure phrases. One match per category is enough to
// raise the signal; the phrases are stored on signals.stated.pressure.
export function detectPressure(text: string): string[] {
  const matches: string[] = [];
  const seen = new Set<string>();
  for (const p of PRESSURE_PATTERNS) {
    const m = p.regex.exec(text);
    if (m !== null && m[0] !== undefined && m[0] !== '') {
      const phrase = m[0];
      const key = phrase.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        matches.push(phrase);
      }
    }
  }
  return matches;
}

function slotExhaustedVague(state: InterviewState, slot: 'name' | 'reason'): boolean {
  const answer = state[slot];
  return (
    answer !== undefined &&
    answer.asked &&
    answer.followupsAsked >= MAX_FOLLOWUPS_PER_SLOT &&
    isVagueAnswer(answer.text)
  );
}

// Requirement 4.5: the caller avoids saying who they are or why after the
// follow-ups.
export function detectEvasive(state: InterviewState): boolean {
  return slotExhaustedVague(state, 'name') || slotExhaustedVague(state, 'reason');
}
