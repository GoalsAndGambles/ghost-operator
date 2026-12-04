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

// 'rules' is an immediate connect or block that never waited for the owner.
// 'caller' is a voicemail or callback the caller chose from the hold menu.
export type DecisionSource = 'owner' | 'timeout' | 'rules' | 'caller';

export interface RecordedDecision {
  readonly action: OwnerAction;
  readonly at: number;
  readonly source: DecisionSource;
  // The owner decided by a text command (Requirement 41.10). The source stays 'owner'.
  readonly viaText?: true;
}

// A number put on the allow or block list by a text command after, or without, a decision (Requirement 41.5, 41.10).
export interface TextAction {
  readonly command: 'block' | 'allow';
  readonly at: number;
}

// What Twilio sent about a real call (Requirement 1.2). Optional parts are left
// out when Twilio did not send them. The caller ID rating itself is in the signals.
export interface CallInfo {
  readonly to: string;
  readonly callSid: string;
  readonly forwardedFrom?: string;
  // The raw StirVerstat value, kept for the audit trail. Absent when Twilio sent none.
  readonly stirVerstat?: string;
  // What Twilio reported for the number (Requirement 35.14). The city and state of the number's records, not where anyone is.
  readonly fromCity?: string;
  readonly fromState?: string;
  // What happened with the access code on this call. Never the value.
  readonly codeResult?: CodeResult;
  // The name the caller said at the first prompt, with any spoken code removed.
  readonly saidName?: string;
  // True when the holder of this number typed a code that was texted to it (Requirement 36.11).
  readonly numberConfirmed?: boolean;
}

export type CodeResult = 'none' | 'valid' | 'wrong' | 'paused';

export interface VoicemailInfo {
  readonly recordingUrl: string;
  readonly durationSec: number;
  readonly at: number;
}

// A decoy call (Requirement 13.7): when it ran, how long, and why it ended.
export interface DecoyInfo {
  readonly startedAt: number;
  readonly endedAt?: number;
  readonly durationSec: number;
  readonly turns: number;
  readonly endReason?: 'time_limit' | 'daily_cap' | 'caller_silent' | 'no_safe_line';
  readonly recordingUrl?: string;
  readonly recording: 'started' | 'failed' | 'not_configured';
}

// What the live call guard (Requirement 22) kept for one call. Transcript text of the
// caller's side only, never audio. It lives inside the call record, so the
// retention job removes it with the call.
export interface GuardLine {
  readonly at: number;
  readonly text: string;
}

export interface GuardHit {
  readonly id: string;
  readonly at: number;
  readonly category: string;
  readonly phrases: readonly string[];
  // The caller's own words that matched, at most 200 characters.
  readonly said: string;
  // Plain reason this is a scam sign.
  readonly why: string;
  // Set only by the owner. The guard never ends or blocks a call by itself.
  readonly response?: { readonly kind: 'end' | 'known'; readonly at: number };
}

export type GuardNotRunningWhy = 'owner_setting_off' | 'env_off' | 'cap_reached' | 'timeout' | 'error' | 'no_callback';

export interface GuardRecord {
  readonly status: 'running' | 'not_running' | 'finished';
  readonly notRunningWhy?: GuardNotRunningWhy;
  readonly startedAt?: number;
  readonly lines: readonly GuardLine[];
  readonly hits: readonly GuardHit[];
  // The owner tapped "I know this caller": no more warnings on this call.
  readonly muted?: boolean;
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
  readonly telephony?: CallInfo;
  readonly voicemail?: VoicemailInfo;
  readonly decoy?: DecoyInfo;
  // One plain sentence about what happened on the live call that the owner
  // should know (for example that Connect could not reach them).
  readonly liveNote?: string;
  // The live call guard record (Requirement 22). Absent when the guard was never asked for.
  readonly guard?: GuardRecord;
  // Numbers a text command put on a list for this call (Requirement 41.10). Absent means none.
  readonly textActions?: readonly TextAction[];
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
  source: DecisionSource = 'owner',
  viaText = false,
): ApplyResult {
  if (call.status === 'decided') return { ok: false, reason: 'already_decided' };
  return {
    ok: true,
    call: { ...call, status: 'decided', decided: { action, at: now, source, ...(viaText ? { viaText: true as const } : {}) } },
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
