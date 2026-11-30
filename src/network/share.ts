// Community sharing (Requirement 11.3). When the owner turns sharing on, a
// screened-out caller is shared with Scam Watch as exactly three fields: the
// caller's number, a category and the issued area code. Nothing else leaves the
// install: not the owner's number, not a transcript, not a name, not a rating.
//
// The category comes from a fixed list, so free text from a caller (which could
// hold anything) can never ride along. Sharing is off unless the owner turned
// it on. Pure: no I/O.
//
// Note: the Scam Exchange signal in signal.ts (Requirement 15.1) carries more
// fields for the opt-in network. This is the narrower record for Scam Watch.

import { PRESSURE_PATTERNS } from '../engine/pressure.js';

export type ShareDecision = 'block' | 'voicemail' | 'decoy' | 'connect' | 'callback' | 'hold_for_owner';

export interface CommunityShare {
  readonly number: string;
  readonly category: string;
  readonly areaCode: string;
}

export const SHARE_CATEGORIES: readonly string[] = [
  ...PRESSURE_PATTERNS.map((p) => p.category),
  'failed caller ID',
  'watch list',
  'scam network',
  'other',
];

// Only calls the owner's install screened out are shared. A connected call, or
// one still waiting on the owner, never is.
const SHAREABLE: ReadonlySet<ShareDecision> = new Set(['block', 'voicemail', 'decoy']);

export function areaCodeOf(number: string): string | null {
  const m = /^\+1([2-9]\d{2})[2-9]\d{6}$/.exec(number);
  return m?.[1] ?? null;
}

export function safeCategory(category: string): string {
  return SHARE_CATEGORIES.includes(category) ? category : 'other';
}

export function toCommunityShare(
  call: { readonly number: string; readonly category: string; readonly decision: ShareDecision },
  sharingOn: boolean,
): CommunityShare | null {
  if (sharingOn !== true) return null;
  if (!SHAREABLE.has(call.decision)) return null;
  const areaCode = areaCodeOf(call.number);
  if (areaCode === null) return null;
  // Build the record field by field so extra properties on the input are dropped.
  return { number: call.number, category: safeCategory(call.category), areaCode };
}
