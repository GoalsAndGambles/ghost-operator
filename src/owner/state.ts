// The owner's stored data as one immutable value, and the pure operations that
// change it. The server keeps one OwnerState and saves it to a JSON file; these
// functions do no I/O.
//
// Type-only engine imports keep this bundle-safe.

import type { CodeRecord } from '../engine/types.js';
import type { CodeGuardState } from '../engine/code-guard.js';
import type { NumberAttemptState } from '../engine/types.js';
import type { CodeEvents } from './code-events.js';
import type { CallRecord, DecisionSource, OwnerAction } from './calls.js';
import { applyDecision } from './calls.js';
import type { ReportKind } from '../report/draft.js';
import type { TextRecord, TextState } from './texts.js';
import type { PushSubscriptionRecord } from './push.js';
import type { OwnerSettings } from './settings.js';
import type { TrustedContact } from './trusted.js';
import type { StoredFamilyPhrase } from './family-phrase.js';
import type { ApprovedSite, LinkCheckRecord } from './approved-sites.js';
import type { ShortLinkRecord } from './short-links.js';
import type { CommandRefRecord } from './command-refs.js';

export interface CallbackEntry {
  readonly id: string;
  readonly callId: string;
  readonly number: string;
  readonly requestedAt: number;
}

export interface OwnerState {
  // Real calls only. Simulated calls never enter this state (Requirement 10.2).
  readonly calls: Readonly<Record<string, CallRecord>>;
  readonly allow: readonly string[];
  readonly block: readonly string[];
  readonly callbacks: readonly CallbackEntry[];
  readonly codes: readonly CodeRecord[];
  // When the owner said they filed a report, per call. Ghost Operator files nothing itself.
  readonly reportsFiled: Readonly<Record<string, Readonly<Partial<Record<ReportKind, number>>>>>;
  // Texts received on the screening number (task 8). Real texts only.
  readonly texts: Readonly<Record<string, TextRecord>>;
  readonly textState: TextState;
  // Browsers the owner turned call alerts on in (task 6.5).
  readonly pushSubscriptions: readonly PushSubscriptionRecord[];
  // Owner settings (task 21). Absent in older data files: every setting is then off.
  readonly settings?: OwnerSettings;
  // The trusted contact (task 22). Absent means none.
  readonly trusted?: TrustedContact;
  // The family phrase (Requirement 27): a question and a salted hash of the answer. Absent means none.
  readonly familyPhrase?: StoredFamilyPhrase;
  // Sites the owner approved in the link guard (Requirement 29). Absent means none.
  readonly approvedSites?: readonly ApprovedSite[];
  // Link checks, for the monthly report. Domain, verdict and kinds only, never the address.
  readonly linkChecks?: readonly LinkCheckRecord[];
  // Wrong access code entries across all callers, and the pause they can start (Requirement 35.1). Absent means none yet.
  readonly codeGuard?: CodeGuardState;
  // Wrong code entries for each caller number: times and lock time only, never a code (Requirement 36.3). Absent means none.
  // Times of wrong code entries and pauses, for the desk numbers (Requirement 37.16). Absent means none.
  readonly codeEvents?: CodeEvents;
  readonly codeNumbers?: Readonly<Record<string, NumberAttemptState>>;
  // Owner text alerts sent today, so the limits survive a restart (Requirement 35.19). Absent means none.
  readonly ownerSms?: OwnerSmsCount;
  // The caller text check (Requirement 36.9, 36.11): texts sent today and the numbers that passed. Absent means none.
  readonly callerCheck?: CallerCheckState;
  // Short review links (Requirement 39.9): a code, the call it opens and when it stops. Absent means none.
  readonly shortLinks?: readonly ShortLinkRecord[];
  // References for owner text commands (Requirement 41.3): a reference, the call it is for and when it stops. Absent means none.
  readonly commandRefs?: readonly CommandRefRecord[];
}

export interface CallerCheckState {
  readonly day: string;
  readonly ownerCount: number;
  readonly perNumber: Readonly<Record<string, number>>;
  // Numbers whose holder typed a code that was texted to that number. A number and a time, nothing else.
  readonly registered: readonly { readonly number: string; readonly at: number }[];
}

export interface OwnerSmsCount {
  readonly day: string;
  readonly count: number;
  readonly callIds: readonly string[];
}

export const emptyOwnerState: OwnerState = {
  calls: {},
  allow: [],
  block: [],
  callbacks: [],
  codes: [],
  reportsFiled: {},
  texts: {},
  textState: { optOuts: [], lastReplyDay: {}, codeAttempts: {} },
  pushSubscriptions: [],
};

export type DecideResult =
  | { readonly ok: true; readonly state: OwnerState; readonly call: CallRecord }
  | { readonly ok: false; readonly reason: 'not_found' | 'already_decided' | 'simulated' };

export function addCall(state: OwnerState, call: CallRecord): OwnerState {
  if (call.simulated) return state;
  return { ...state, calls: { ...state.calls, [call.id]: call } };
}

// Record the owner's (or the timeout's) decision. A Callback decision also puts
// the caller on the callback list, using the number they gave or, failing that,
// the number they called from.
export function decideCall(
  state: OwnerState,
  callId: string,
  action: OwnerAction,
  now: number,
  source: DecisionSource = 'owner',
  viaText = false,
): DecideResult {
  const call = state.calls[callId];
  if (call === undefined) return { ok: false, reason: 'not_found' };
  if (call.simulated) return { ok: false, reason: 'simulated' };
  const applied = applyDecision(call, action, now, source, viaText);
  if (!applied.ok) return { ok: false, reason: 'already_decided' };

  const callbacks =
    action === 'callback'
      ? [
          ...state.callbacks,
          {
            id: 'cb-' + callId,
            callId,
            number: call.callbackNumber ?? call.signals.from,
            requestedAt: now,
          },
        ]
      : state.callbacks;

  return {
    ok: true,
    call: applied.call,
    state: { ...state, calls: { ...state.calls, [callId]: applied.call }, callbacks },
  };
}

// The caller confirmed (or corrected) their callback number (Requirement 7.2).
// It updates the call and, if the callback is already listed, the list entry.
export function setCallbackNumber(state: OwnerState, callId: string, number: string): OwnerState {
  const call = state.calls[callId];
  if (call === undefined) return state;
  return {
    ...state,
    calls: { ...state.calls, [callId]: { ...call, callbackNumber: number } },
    callbacks: state.callbacks.map((c) => (c.callId === callId ? { ...c, number } : c)),
  };
}
