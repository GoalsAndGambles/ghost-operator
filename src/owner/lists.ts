// Owner dashboard operations (task 6.3, Requirements 7.3 and 3.6): the allow and
// block lists, the callback list, the access code manager and the decision log.
// Pure functions over OwnerState. Server side only: it uses the engine's code
// hashing, which needs node:crypto.
//
// An access code value is hashed on the way in and never stored, returned or
// logged. The public view of a code has no hash, no salt and no value.

import { createCode, hashCode, constantTimeHashEqual, revokeCode } from '../engine/codes.js';
import type { CodeRecord, ListMatch } from '../engine/types.js';
import type { DecisionSource, OwnerAction } from './calls.js';
import type { OwnerState } from './state.js';
import { isReportWorthy } from '../report/draft.js';
import type { ReportKind } from '../report/draft.js';
import { buildCallSummary, summaryContextFor } from './summary.js';
import { claimOfCall, type Claim } from './claims.js';
import { unansweredHits } from './guard.js';

export type ListName = 'allow' | 'block';

// US numbers may be typed as 10 digits, with or without punctuation. Anything
// else must already be in international form (+ and 7 to 15 digits).
export function normalizeNumber(input: string): string | null {
  const trimmed = input.trim();
  if (trimmed.length === 0 || trimmed.length > 24) return null;
  const digits = trimmed.replace(/[\s().-]/g, '');
  if (/^\+[1-9]\d{6,14}$/.test(digits)) return digits;
  if (/^\d{10}$/.test(digits)) return '+1' + digits;
  if (/^1\d{10}$/.test(digits)) return '+' + digits;
  return null;
}

export type ListResult =
  | { readonly ok: true; readonly state: OwnerState }
  | { readonly ok: false; readonly reason: 'invalid_number' };

// A number is on one list at a time. Adding to one list takes it off the other.
export function addToList(state: OwnerState, list: ListName, raw: string): ListResult {
  const n = normalizeNumber(raw);
  if (n === null) return { ok: false, reason: 'invalid_number' };
  const other: ListName = list === 'allow' ? 'block' : 'allow';
  const mine = state[list].includes(n) ? state[list] : [...state[list], n];
  const theirs = state[other].filter((x) => x !== n);
  return { ok: true, state: { ...state, [list]: mine, [other]: theirs } };
}

export function removeFromList(state: OwnerState, list: ListName, raw: string): ListResult {
  const n = normalizeNumber(raw);
  if (n === null) return { ok: false, reason: 'invalid_number' };
  return { ok: true, state: { ...state, [list]: state[list].filter((x) => x !== n) } };
}

// What the engine's listMatch signal should be for this number.
export function listMatchFor(state: OwnerState, number: string): ListMatch | undefined {
  if (state.allow.includes(number)) return 'allow';
  if (state.block.includes(number)) return 'block';
  return undefined;
}

export function removeCallback(state: OwnerState, id: string): OwnerState {
  return { ...state, callbacks: state.callbacks.filter((c) => c.id !== id) };
}

// --- Access codes ---

export const MAX_CODE_NAME = 40;

export type CodeResult =
  | { readonly ok: true; readonly state: OwnerState; readonly code: PublicCode }
  | { readonly ok: false; readonly reason: 'invalid_name' | 'invalid_value' | 'invalid_expiry' | 'duplicate' };

export interface PublicCode {
  readonly id: string;
  readonly name: string;
  readonly expiresAt?: number;
  readonly revokedAt?: number;
  readonly status: 'active' | 'expired' | 'revoked';
}

export function publicCode(code: CodeRecord, now: number): PublicCode {
  const status =
    code.revokedAt !== undefined && code.revokedAt <= now
      ? 'revoked'
      : code.expiresAt !== undefined && code.expiresAt <= now
        ? 'expired'
        : 'active';
  return { id: code.id, name: code.name, expiresAt: code.expiresAt, revokedAt: code.revokedAt, status };
}

function isActive(code: CodeRecord, now: number): boolean {
  return publicCode(code, now).status === 'active';
}

// Name each code (one person or group) and give it an optional expiry. The same
// value cannot be live on two codes, because then the log could not say which
// code was used.
export function addAccessCode(
  state: OwnerState,
  params: { name: string; value: string; expiresAt?: number },
  now: number,
  id?: string,
): CodeResult {
  const name = params.name.trim().replace(/[\u2014\u2013]/g, ' ');
  if (name.length === 0 || name.length > MAX_CODE_NAME) return { ok: false, reason: 'invalid_name' };
  if (!/^[A-Za-z0-9]{4,12}$/.test(params.value)) return { ok: false, reason: 'invalid_value' };
  if (params.expiresAt !== undefined && (!Number.isFinite(params.expiresAt) || params.expiresAt <= now)) {
    return { ok: false, reason: 'invalid_expiry' };
  }
  for (const existing of state.codes) {
    if (isActive(existing, now) && constantTimeHashEqual(hashCode(params.value, existing.salt), existing.hash)) {
      return { ok: false, reason: 'duplicate' };
    }
  }
  const record = createCode({ name, value: params.value, expiresAt: params.expiresAt, id });
  return {
    ok: true,
    state: { ...state, codes: [...state.codes, record] },
    code: publicCode(record, now),
  };
}

export function revokeAccessCode(
  state: OwnerState,
  id: string,
  now: number,
): { readonly ok: true; readonly state: OwnerState } | { readonly ok: false; readonly reason: 'not_found' } {
  const found = state.codes.find((c) => c.id === id);
  if (found === undefined) return { ok: false, reason: 'not_found' };
  return { ok: true, state: { ...state, codes: state.codes.map((c) => (c.id === id ? revokeCode(c, now) : c)) } };
}

// --- Decision log (Requirement 7.3) ---

export interface LogEntry {
  readonly callId: string;
  readonly number: string;
  readonly receivedAt: number;
  readonly decidedAt: number;
  readonly action: OwnerAction;
  readonly decidedBy: DecisionSource;
  readonly recommended: string;
  readonly risk: string;
  readonly reasons: readonly string[];
  // The name of the access code used, never its value.
  readonly codeName?: string;
  // A report draft can be offered for this call (task 11).
  readonly reportReady: boolean;
  // When the owner marked each report as filed. Ghost Operator files nothing itself.
  readonly filed: Readonly<Partial<Record<ReportKind, number>>>;
  // One plain line about what was done (the plain summary headline, Requirement 21).
  readonly headline: string;
  // Who the caller said they were, from words the engine already detects (Requirement 33). A label only.
  readonly claim: Claim;
  // A live call guard warning on this call is still unanswered. The log filter never hides such a call.
  readonly warning: boolean;
}

// Newest first. Calls still on hold are not in the log yet.
export function decisionLog(state: OwnerState): LogEntry[] {
  const entries: LogEntry[] = [];
  for (const call of Object.values(state.calls)) {
    if (call.simulated || call.decided === undefined) continue;
    entries.push({
      callId: call.id,
      number: call.signals.from,
      receivedAt: call.receivedAt,
      decidedAt: call.decided.at,
      action: call.decided.action,
      decidedBy: call.decided.source,
      recommended: call.recommendation.action,
      risk: call.recommendation.risk,
      reasons: call.recommendation.reasons,
      codeName: call.signals.accessCode?.name,
      reportReady: isReportWorthy(call),
      filed: state.reportsFiled[call.id] ?? {},
      headline: buildCallSummary(call, summaryContextFor(state, call)).headline,
      claim: claimOfCall(call),
      warning: call.guard !== undefined && unansweredHits(call.guard).length > 0,
    });
  }
  return entries.sort((a, b) => b.decidedAt - a.decidedAt);
}
