// Shared types for the pure decision engine. This file has no runtime code and
// no I/O. Other engine modules import these types so the decision logic stays
// free of telephony, server, web and network code.

// --- Caller ID and line signals ---

export type StirVerstat = 'A' | 'B' | 'C' | 'failed' | 'not_available';

export type LineType = 'mobile' | 'landline' | 'voip' | 'other';

export type ListMatch = 'allow' | 'block';

export type Risk = 'low' | 'medium' | 'high';

export type Action = 'connect' | 'voicemail' | 'callback' | 'block' | 'hold_for_owner';

export interface FtcComplaints {
  readonly count: number;
  readonly subjects: readonly string[];
  readonly first: string;
  readonly last: string;
}

export interface WatchListMatch {
  readonly reason: string;
  readonly source: 'scam-watch';
}

export interface StatedReason {
  readonly text: string;
  readonly pressure: readonly string[];
}

export interface AccessCodeGiven {
  readonly valid: true;
  readonly name: string;
}

// What the Scam Exchange said about the caller number (Requirement 15.5, 16).
// `simulated` marks demo data (Requirement 16.4). Absent means no network data
// (timeout, error, or sharing off), which the engine treats as not flagged.
export interface NetworkFlag {
  readonly flagged: boolean;
  readonly installs: number;
  readonly categories: readonly string[];
  readonly simulated?: boolean;
}

// The engine input. Fields beyond the design draft are marked: `evasive` carries
// the screening-interview signal (Requirement 4.5 / 5.5) and `accessCode` carries
// the result of the access-code check (Requirement 3.2 / 5.9).
export interface Signals {
  readonly from: string;
  readonly stir: StirVerstat;
  readonly lineType?: LineType;
  readonly carrier?: string;
  readonly callerName?: string;
  readonly issuedIn?: string;
  readonly ftc?: FtcComplaints;
  readonly watchList?: WatchListMatch;
  readonly listMatch?: ListMatch;
  readonly stated?: StatedReason;
  readonly evasive?: boolean;
  readonly accessCode?: AccessCodeGiven;
  readonly network?: NetworkFlag;
}

export interface Decision {
  readonly action: Action;
  readonly risk: Risk;
  readonly reasons: readonly string[];
}

export interface Rules {
  readonly ftcBlockThreshold: number;
}

// --- Access codes ---

export interface HashParams {
  readonly algorithm: 'sha256';
}

export interface CodeRecord {
  readonly id: string;
  readonly name: string;
  readonly hash: string;
  readonly salt: string;
  readonly expiresAt?: number;
  readonly revokedAt?: number;
}

export interface CallAttemptState {
  readonly wrongOnCall: number;
  readonly callLocked: boolean;
}

export interface NumberAttemptState {
  readonly wrongCallTimestamps: readonly number[];
  readonly lockedUntil?: number;
}

export type CodeCheckOutcome =
  | { readonly outcome: 'valid'; readonly codeId: string; readonly name: string }
  | { readonly outcome: 'invalid' }
  | { readonly outcome: 'call_locked' }
  | { readonly outcome: 'number_locked' };

export interface CodeCheckResult {
  readonly outcome: CodeCheckOutcome;
  readonly callState: CallAttemptState;
  readonly numberState: NumberAttemptState;
}

// --- Question bank ---

export type Slot = 'name' | 'target' | 'reason' | 'source' | 'callback';

export interface BankQuestion {
  readonly id: string;
  readonly slot: Slot;
  readonly text: string;
  readonly followup?: boolean;
}

export interface QuestionBank {
  readonly questions: readonly BankQuestion[];
}

export interface SlotAnswer {
  readonly text: string;
  readonly followupsAsked: number;
  readonly asked: boolean;
}

export type InterviewState = Readonly<Partial<Record<Slot, SlotAnswer>>>;

// --- Review text ---

export type ReviewCheckResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };
