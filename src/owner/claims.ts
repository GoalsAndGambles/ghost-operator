// Who the caller or sender says they are (Requirement 33). A label for the decision log filter, nothing more: it feeds no
// decision and no eval. It reads only words the engine already detects:
//   Government  the engine's "government threat" pressure words, and the brand list's IRS
//   Bank        the engine's "bank threat" pressure words, and the brand list's banks
//   Delivery    the brand list's carriers, and the package words of the text review (package, parcel, delivery)
//   Family      a valid access code, and the kin words of the secrecy rule (grandma, grandpa, mom, dad)
// Anything else is Unknown. Pure.

import { PRESSURE_PATTERNS } from '../engine/pressure.js';
import { DEFAULT_BRANDS } from '../engine/sms-flags.js';
import type { CallRecord } from './calls.js';

export type Claim = 'family' | 'bank' | 'delivery' | 'government' | 'unknown';
export const CLAIMS: readonly Claim[] = ['family', 'bank', 'delivery', 'government', 'unknown'];
export type ClaimFilter = 'all' | Claim;

export const CLAIM_LABEL: Readonly<Record<ClaimFilter, string>> = {
  all: 'All',
  family: 'Family',
  bank: 'Bank',
  delivery: 'Delivery',
  government: 'Government',
  unknown: 'Unknown',
};

const KIN = /\b(grandma|grandpa|mom|dad)\b/i;
const PACKAGE_WORDS = /\b(package|parcel|delivery)\b/i;
const BANK_BRANDS: ReadonlySet<string> = new Set(['chase', 'wellsfargo', 'bankofamerica']);
const CARRIER_BRANDS: ReadonlySet<string> = new Set(['usps', 'ups', 'fedex', 'dhl']);

function category(name: string): RegExp {
  const p = PRESSURE_PATTERNS.find((x) => x.category === name);
  if (p === undefined) throw new Error('The engine has no pressure category ' + name);
  return p.regex;
}
const GOVERNMENT_WORDS = category('government threat');
const BANK_WORDS = category('bank threat');

function namesBrand(text: string, wanted: ReadonlySet<string>): boolean {
  const tokens = new Set(text.toLowerCase().split(/[^a-z0-9]+/));
  return DEFAULT_BRANDS.some((b) => wanted.has(b.name) && tokens.has(b.name));
}

export function claimOfWords(text: string, validCode = false): Claim {
  if (validCode || KIN.test(text)) return 'family';
  if (GOVERNMENT_WORDS.test(text) || namesBrand(text, new Set(['irs']))) return 'government';
  if (BANK_WORDS.test(text) || namesBrand(text, BANK_BRANDS)) return 'bank';
  if (PACKAGE_WORDS.test(text) || namesBrand(text, CARRIER_BRANDS)) return 'delivery';
  return 'unknown';
}

export function claimOfCall(call: CallRecord): Claim {
  const parts: string[] = [];
  if (call.signals.stated !== undefined) parts.push(call.signals.stated.text);
  for (const t of call.transcript) if (t.speaker === 'caller') parts.push(t.text);
  if (call.signals.callerName !== undefined) parts.push(call.signals.callerName);
  for (const h of call.guard?.hits ?? []) parts.push(h.said);
  return claimOfWords(parts.join(' \n '), call.signals.accessCode?.valid === true);
}

export function claimOfText(text: { readonly body: string }): Claim {
  return claimOfWords(text.body);
}

export interface Filterable {
  readonly claim: Claim;
  // An unanswered live call guard warning is on this call. It is always shown.
  readonly warning: boolean;
}

export type ClaimCounts = Readonly<Record<ClaimFilter, number>>;

export function claimCounts(log: readonly Filterable[]): ClaimCounts {
  const counts: Record<ClaimFilter, number> = { all: log.length, family: 0, bank: 0, delivery: 0, government: 0, unknown: 0 };
  for (const e of log) counts[e.claim] += 1;
  return counts;
}

// The filter never hides a call with an unanswered warning.
export function filterLog<T extends Filterable>(log: readonly T[], filter: ClaimFilter): T[] {
  return log.filter((e) => e.warning || filter === 'all' || e.claim === filter);
}
