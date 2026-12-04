// Owner dashboard operations (task 6.3, Requirements 7.3 and 3.6): the allow and
// block lists, the callback list, the access code manager and the decision log.
// Pure functions over OwnerState. Server side only: it uses the engine's code
// hashing, which needs node:crypto.
//
// An access code value is hashed on the way in and never stored, returned or
// logged. The public view of a code has no hash, no salt and no value.

import { randomInt } from 'node:crypto';
import { createCode, hashCode, constantTimeHashEqual, markCodeUsed, revokeCode } from '../engine/codes.js';
import type { CodeRecord, ListMatch } from '../engine/types.js';
import type { DecisionSource, OwnerAction } from './calls.js';
import type { OwnerState } from './state.js';
import type { CallRecord } from './calls.js';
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
export const NEW_CODE_PATTERN = /^\d{6}$/;

export type CodeResult =
  | { readonly ok: true; readonly state: OwnerState; readonly code: PublicCode }
  | { readonly ok: false; readonly reason: 'invalid_name' | 'invalid_value' | 'invalid_expiry' | 'duplicate' };

export interface PublicCode {
  readonly id: string;
  readonly name: string;
  readonly expiresAt?: number;
  readonly revokedAt?: number;
  readonly status: 'active' | 'expired' | 'revoked' | 'used';
  // A code the owner made for one person (Requirement 35). Never the value, hash or salt.
  readonly temporary?: boolean;
  readonly used?: boolean;
}

export function publicCode(code: CodeRecord, now: number): PublicCode {
  const status =
    code.revokedAt !== undefined && code.revokedAt <= now
      ? 'revoked'
      : code.oneTime === true && code.usedAt !== undefined && code.usedAt <= now
        ? 'used'
        : code.expiresAt !== undefined && code.expiresAt <= now
          ? 'expired'
          : 'active';
  return {
    id: code.id,
    name: code.name,
    expiresAt: code.expiresAt,
    revokedAt: code.revokedAt,
    status,
    ...(code.temporary === true ? { temporary: true, used: code.usedAt !== undefined } : {}),
  };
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
  // 'new' is what the owner API uses: exactly 6 digits (Requirement 35.7). 'legacy' keeps the old 4 to 12 letters or digits for stored data, fixtures and the demo seed.
  format: 'legacy' | 'new' = 'legacy',
): CodeResult {
  const name = params.name.trim().replace(/[\u2014\u2013]/g, ' ');
  if (name.length === 0 || name.length > MAX_CODE_NAME) return { ok: false, reason: 'invalid_name' };
  const shape = format === 'new' ? NEW_CODE_PATTERN : /^[A-Za-z0-9]{4,12}$/;
  if (!shape.test(params.value)) return { ok: false, reason: 'invalid_value' };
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

export function markCodeSpent(state: OwnerState, codeId: string, now: number): OwnerState {
  if (!state.codes.some((c) => c.id === codeId)) return state;
  return { ...state, codes: state.codes.map((c) => (c.id === codeId ? markCodeUsed(c, now) : c)) };
}

// --- One-time codes the owner sends a person (Requirement 35.10 to 35.13) ---

const HOUR_MS = 60 * 60 * 1000;
export const EXPIRY_CHOICES: Readonly<Record<'1h' | '24h' | '7d', number>> = { '1h': HOUR_MS, '24h': 24 * HOUR_MS, '7d': 7 * 24 * HOUR_MS };
export const DEFAULT_EXPIRY = '24h';

export type OneTimeResult =
  | { readonly ok: true; readonly state: OwnerState; readonly code: PublicCode; readonly value: string; readonly expiresAt: number }
  | { readonly ok: false; readonly reason: 'invalid_name' | 'invalid_expiry' | 'could_not_make' };

// The value is made here, returned once, and only its salted hash is kept. `pick` is for tests; it must return 0 to 999999.
export function makeOneTimeCode(
  state: OwnerState,
  params: { name: string; expiresIn?: string; oneUse?: boolean },
  now: number,
  pick: () => number = () => randomInt(0, 1_000_000),
  id?: string,
): OneTimeResult {
  const name = params.name.trim().replace(/[\u2014\u2013]/g, ' ');
  if (name.length === 0 || name.length > MAX_CODE_NAME) return { ok: false, reason: 'invalid_name' };
  const choice = params.expiresIn ?? DEFAULT_EXPIRY;
  if (!Object.prototype.hasOwnProperty.call(EXPIRY_CHOICES, choice)) return { ok: false, reason: 'invalid_expiry' };
  const expiresAt = now + EXPIRY_CHOICES[choice as keyof typeof EXPIRY_CHOICES];
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const value = String(pick()).padStart(6, '0');
    if (!NEW_CODE_PATTERN.test(value)) continue;
    // A value a live code already uses would make the log unable to say which code was used.
    if (state.codes.some((c) => isActive(c, now) && constantTimeHashEqual(hashCode(value, c.salt), c.hash))) continue;
    const record = createCode({ name, value, expiresAt, id, temporary: true, oneTime: params.oneUse !== false });
    return { ok: true, state: { ...state, codes: [...state.codes, record] }, code: publicCode(record, now), value, expiresAt };
  }
  return { ok: false, reason: 'could_not_make' };
}

// The line the owner copies. It holds the value, so it is built from the one response that carries the value and never stored.
export function oneTimeShareLine(ghostNumber: string | undefined, value: string): string {
  return 'Call ' + (ghostNumber === undefined || ghostNumber === '' ? 'your Ghost Operator number' : ghostNumber) + ' and type ' + value + ' when asked.';
}

export const SIX_DIGIT_NOTE =
  'Some of your access codes may be shorter than 6 digits. A 6 digit code is much harder to guess. Make a new 6 digit code, then revoke the old one.';

// Shown on the owner desk while a standing code is not known to have 6 characters. Records made before the length was saved have none.
export function codeLengthNote(state: OwnerState, now: number): string | undefined {
  return state.codes.some((c) => c.temporary !== true && isActive(c, now) && c.length !== 6) ? SIX_DIGIT_NOTE : undefined;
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
  // A plain sentence about the live call that the owner should know, when there is one (the desk shows it as a note).
  readonly note?: string;
  // Who the caller said they were, from words the engine already detects (Requirement 33). A label only.
  readonly claim: Claim;
  // A live call guard warning on this call is still unanswered. The log filter never hides such a call.
  readonly warning: boolean;
  // Set when a text command decided the call, or put its number on a list (Requirement 41.10). Plain words, no reference.
  readonly byText?: string;
}

// "Decided by text" and "Number blocked by text", joined when both happened.
function byTextWords(call: CallRecord): string | undefined {
  const parts: string[] = [];
  if (call.decided?.viaText === true) parts.push('Decided by text');
  for (const a of call.textActions ?? []) parts.push('Number ' + (a.command === 'block' ? 'blocked' : 'allowed') + ' by text');
  return parts.length === 0 ? undefined : parts.join('. ');
}

// Newest first. Calls still on hold are not in the log yet.
export function decisionLog(state: OwnerState): LogEntry[] {
  const entries: LogEntry[] = [];
  for (const call of Object.values(state.calls)) {
    if (call.simulated || call.decided === undefined) continue;
    const byText = byTextWords(call);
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
      ...(call.liveNote === undefined ? {} : { note: call.liveNote }),
      ...(byText === undefined ? {} : { byText }),
    });
  }
  return entries.sort((a, b) => b.decidedAt - a.decidedAt);
}
