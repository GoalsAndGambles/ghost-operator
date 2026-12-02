// Approved sites and link check records (Requirement 29). Pure functions over OwnerState, no I/O and no
// node imports, so the owner page can import the types. The assessment comes from link-check.ts and is
// passed in as a plain value.

import { isPublicEnding, registrableDomain } from '../engine/sms-flags.js';
import type { OwnerState } from './state.js';

export const MAX_APPROVED_SITES = 200;
export const MAX_LINK_CHECKS = 500;
// The same domain and verdict is recorded once a minute at most, so a page refresh is not a second check.
const DEDUPE_MS = 60_000;

export interface ApprovedSite {
  // A registrable domain such as example.com.
  readonly domain: string;
  readonly at: number;
}

// One check of a link: which site, what the ghost said, which kinds of warning, when. Never the address.
export interface LinkCheckRecord {
  readonly domain: string;
  readonly verdict: 'safe' | 'unsure' | 'scam';
  readonly kinds: readonly string[];
  readonly at: number;
}

// The parts of an assessment this module needs.
export interface Approvable {
  readonly registrable: string;
  readonly canApprove: boolean;
  readonly verdict: 'safe' | 'unsure' | 'scam';
  readonly kinds: readonly string[];
}

export function approvedSites(state: OwnerState): readonly ApprovedSite[] {
  return state.approvedSites ?? [];
}

export function isApproved(state: OwnerState, host: string): boolean {
  const reg = registrableDomain(host.toLowerCase().replace(/^www\./, ''));
  // An entry that is a whole ending (stored by an older version) approves nothing.
  return approvedSites(state).some((s) => s.domain === reg && !isPublicEnding(s.domain));
}

export type ApproveResult =
  | { readonly ok: true; readonly state: OwnerState }
  | { readonly ok: false; readonly reason: 'not_approvable' | 'full' };

export function approveSite(state: OwnerState, link: Approvable, now: number): ApproveResult {
  // The rule is here and not only on the page, so a crafted request cannot approve a lookalike.
  if (!link.canApprove) return { ok: false, reason: 'not_approvable' };
  // A whole country or industry ending is many sites. Refused here too, so a crafted assessment cannot approve one.
  if (isPublicEnding(link.registrable)) return { ok: false, reason: 'not_approvable' };
  const have = approvedSites(state);
  if (have.some((s) => s.domain === link.registrable)) return { ok: true, state };
  if (have.length >= MAX_APPROVED_SITES) return { ok: false, reason: 'full' };
  return { ok: true, state: { ...state, approvedSites: [...have, { domain: link.registrable, at: now }] } };
}

export function removeApproved(state: OwnerState, domain: string): OwnerState {
  return { ...state, approvedSites: approvedSites(state).filter((s) => s.domain !== domain) };
}

export function recordLinkCheck(state: OwnerState, link: Approvable, now: number): OwnerState {
  const have = state.linkChecks ?? [];
  const recent = have.some((c) => c.domain === link.registrable && c.verdict === link.verdict && now - c.at < DEDUPE_MS);
  if (recent) return state;
  const next = [...have, { domain: link.registrable, verdict: link.verdict, kinds: [...link.kinds], at: now }];
  return { ...state, linkChecks: next.length > MAX_LINK_CHECKS ? next.slice(next.length - MAX_LINK_CHECKS) : next };
}
