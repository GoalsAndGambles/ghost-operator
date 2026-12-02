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

// Secrecy and fake-emergency pressure (Requirement 24). Two signals are needed:
// a money ask in other words AND a secrecy or urgency phrase. Either one alone
// is common in real calls (a hospital, a party planner, a bail bond office, a
// bank), so neither alone matches. The money ask must be directed at the person
// called ("Venmo me", "send me money", "bail money", a courier collecting cash);
// "I will Venmo you" is an offer, not an ask.
const MONEY_ASK_REGEXES: readonly RegExp[] = [
  /\b(cash ?app|venmo|zelle|paypal)\s+(me|us|him|her|them)\b/i,
  /\b(to|on) my (cash ?app|venmo|zelle|paypal)\b/i,
  /\bsend\s+(me |us |him |her |them )?(some |the )?(money|cash|\$\s?\d[\d,]*|\d[\d,]*\s+dollars)/i,
  /\bbail( bond)? money\b|\bmoney for (his|her|my|the) bail\b/i,
  /\bcourier\b[^.!?]{0,40}\b(pick ?up|collect|come to your)\b|\b(pick ?up|collect)\b[^.!?]{0,30}\bcash\b/i,
];

const SECRECY_URGENCY_REGEXES: readonly RegExp[] = [
  /\b(do not|don't|dont) tell (anyone|anybody|mom|dad|grandma|grandpa|the family|your (mom|dad|family|wife|husband|son|daughter)|my (wife|husband|parents))\b/i,
  /\bkeep (this|it|that) (just )?(between us|a secret|private|quiet|confidential)\b|\bconfidential\b/i,
  /\b(do not|don't|dont) (call|hang up|talk to)\b/i,
  /\bright now\b|\bimmediately\b|\bwithin the hour\b|\bno time\b|\bhurry\b|\bit is urgent\b/i,
];

function firstMatch(text: string, regexes: readonly RegExp[]): string | undefined {
  for (const re of regexes) {
    const m = re.exec(text);
    if (m !== null && m[0] !== '') return m[0].replace(/[\u2014\u2013]/g, ' ');
  }
  return undefined;
}

export function detectSecrecyEmergency(text: string): string[] {
  const money = firstMatch(text, MONEY_ASK_REGEXES);
  if (money === undefined) return [];
  const secrecy = firstMatch(text, SECRECY_URGENCY_REGEXES);
  if (secrecy === undefined) return [];
  return [money, secrecy];
}

// True when the text has a secrecy or urgency phrase (the second group of the rule above), with or without
// a money ask. The live guard uses it to decide whether a plain mention of a payment, a balance or a code is
// part of a pressure tactic. Screening does not use it.
export function hasSecrecyOrUrgency(text: string): boolean {
  return firstMatch(text, SECRECY_URGENCY_REGEXES) !== undefined;
}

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
  for (const phrase of detectSecrecyEmergency(text)) {
    const key = phrase.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      matches.push(phrase);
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

// Soft ask (soft-scam rule, 2026-11-30): the caller asks you to confirm or
// hand over personal details. The noun list is deliberately narrow. A mailing,
// service or billing address, a parcel number, a charge or a device model are
// not on it, because real charities, utilities, county offices and shops ask
// for those. Returns the matched phrase, or an empty list.
const SOFT_ASK_REGEX =
  /\b(verify|confirm|check|need|provide|read|update)\b[^.,;]{0,40}?\b(your|the)\s+(personal\s+)?(information|details|date of birth|birth date|identity|medicare number|medicare card number|account details|social security number|ssn)\b/i;

export function detectSoftAsk(text: string): string[] {
  const m = SOFT_ASK_REGEX.exec(text);
  return m !== null && m[0] !== '' ? [m[0]] : [];
}

// Known scam topic (used only as a second signal next to a soft ask). Narrow on
// purpose: the words that prize, grant, sweepstakes, unclaimed money,
// inheritance and refund scams use. Returns the matched phrase, or an empty list.
const SCAM_TOPIC_REGEX = /\b(prize|grant|sweepstakes|unclaimed\s+(money|funds|property)|inheritance|refund)\b/i;

export function detectScamTopic(text: string): string[] {
  const m = SCAM_TOPIC_REGEX.exec(text);
  return m !== null && m[0] !== '' ? [m[0]] : [];
}
