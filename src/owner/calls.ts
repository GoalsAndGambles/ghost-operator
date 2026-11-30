// Call records and the owner's decision on them (Requirements 6.2, 6.4, 6.5,
// 7.3). Pure: no I/O and no clock reads. Telephony (task 5) will create these
// records and act on the decision; this module only records what the owner (or
// the 45 second rule) chose.
//
// Imports from the engine are type-only so this file can also be bundled into
// the browser pages (the engine barrel pulls in node:crypto).

import type { Action, Decision, Signals } from '../engine/types.js';

export type OwnerAction = 'connect' | 'voicemail' | 'callback' | 'block';
export const OWNER_ACTIONS: readonly OwnerAction[] = ['connect', 'voicemail', 'callback', 'block'];

export const HOLD_LIMIT_MS = 45_000;

export type CallStatus = 'on_hold' | 'decided';

export interface TranscriptTurn {
  readonly speaker: 'operator' | 'caller';
  readonly text: string;
}

export interface RecordedDecision {
  readonly action: OwnerAction;
  readonly at: number;
  // 'rules' is an immediate connect or block that never waited for the owner.
  readonly source: 'owner' | 'timeout' | 'rules';
}

export interface CallRecord {
  readonly id: string;
  // Requirement 10.2: simulated calls are labeled and kept apart from real ones.
  readonly simulated: boolean;
  readonly receivedAt: number;
  readonly holdStartedAt: number;
  readonly signals: Signals;
  readonly recommendation: Decision;
  readonly transcript: readonly TranscriptTurn[];
  readonly status: CallStatus;
  readonly decided?: RecordedDecision;
  // Number the caller gave for a callback, if any (task 5 fills it in).
  readonly callbackNumber?: string;
}

export function isOwnerAction(value: unknown): value is OwnerAction {
  return typeof value === 'string' && (OWNER_ACTIONS as readonly string[]).includes(value);
}

// Requirement 6.5: with no decision after 45 seconds the recommendation applies,
// except that connect becomes voicemail. A hold recommendation has no action of
// its own, so it becomes voicemail too.
export function timeoutAction(recommended: Action): OwnerAction {
  switch (recommended) {
    case 'block':
      return 'block';
    case 'callback':
      return 'callback';
    case 'voicemail':
    case 'connect':
    case 'hold_for_owner':
      return 'voicemail';
  }
}

export type ApplyResult =
  | { readonly ok: true; readonly call: CallRecord }
  | { readonly ok: false; readonly reason: 'already_decided' };

// Record a decision. A call is decided once; the first decision wins, so a
// double tap or a late timeout cannot change what happened.
export function applyDecision(
  call: CallRecord,
  action: OwnerAction,
  now: number,
  source: 'owner' | 'timeout' | 'rules' = 'owner',
): ApplyResult {
  if (call.status === 'decided') return { ok: false, reason: 'already_decided' };
  return {
    ok: true,
    call: { ...call, status: 'decided', decided: { action, at: now, source } },
  };
}

export function holdRemainingMs(call: CallRecord, now: number): number {
  return Math.max(0, HOLD_LIMIT_MS - (now - call.holdStartedAt));
}

// What the lamp does (switchboard UI steering). It always has a text label too,
// so the state is never shown by color or motion alone.
export type LampState = 'dark' | 'steady' | 'blink_slow' | 'blink_fast';

export function lampState(call: CallRecord, now: number): LampState {
  if (call.status === 'decided') return 'dark';
  const left = holdRemainingMs(call, now);
  if (left <= 0) return 'dark';
  if (left <= 10_000) return 'blink_fast';
  if (left <= 25_000) return 'blink_slow';
  return 'steady';
}
