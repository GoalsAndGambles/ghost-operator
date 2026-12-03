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
  // True when the lookup read only part of the FTC data, so the true count may be higher.
  readonly atLeast?: boolean;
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
  // The code's record id, so the owner's card can offer to revoke it. Never the code value.
  readonly id?: string;
}

// What happened when a caller with a valid code was asked the family phrase (Requirement 27). Absent when
// no phrase is set or the caller was not asked. Carries no answer and no hash.
export interface FamilyPhraseSignal {
  readonly outcome: 'passed' | 'failed' | 'no_answer' | 'locked';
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

// One spoofing signal with its plain-language reason and where it came from
// (Requirement 18.9: every spoof signal is shown on the review card with its source).
export interface SpoofReason {
  readonly id: string;
  readonly text: string;
  readonly source: string;
  readonly weight: number;
}

// Result of the pure spoof check (task 15, Requirement 18). `risk` is a point
// total: 0 is neutral, and nothing here can lower risk below neutral.
export interface SpoofResult {
  readonly risk: number;
  readonly reasons: readonly SpoofReason[];
  readonly screenRequired: boolean;
}

// Result of the voice bot check (task 15b, Requirement 20). A score with
// reasons, never a verdict. `voicemail` is true only when the score stays
// high; the engine never blocks on it. Exempt callers (911, relay) carry no score.
export type BotBand = 'low' | 'middle' | 'high';
export type BotChallengeState =
  | 'not_needed'
  | 'pending'
  | 'passed'
  | 'failed'
  | 'unanswered'
  | 'chose_voicemail';

export interface BotResult {
  readonly exempt: boolean;
  readonly exemptReason?: string;
  readonly score: number;
  readonly band: BotBand;
  readonly reasons: readonly string[];
  readonly challenge: BotChallengeState;
  readonly voicemail: boolean;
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
  readonly familyPhrase?: FamilyPhraseSignal;
  readonly network?: NetworkFlag;
  // Spoofing and number-cycling signals (task 15). Absent means not computed.
  readonly spoof?: SpoofResult;
  // Voice bot check result (task 15b). Absent means not computed.
  readonly bot?: BotResult;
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
  // Requirement 35. How many characters the value had, saved at creation so the desk can suggest 6 digits. Old records have none.
  readonly length?: number;
  // A code the owner made for one person (Requirement 35.10). Listed on the desk apart from the standing codes.
  readonly temporary?: boolean;
  // Spent after the first successful use. A spent code counts as a wrong code when used again.
  readonly oneTime?: boolean;
  readonly usedAt?: number;
}

export interface CallAttemptState {
  readonly wrongOnCall: number;
  readonly callLocked: boolean;
}

export interface NumberAttemptState {
  // When each checked wrong entry happened. Older than 24 hours are dropped when the state is next used (Requirement 36.1).
  readonly wrongTimes: readonly number[];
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
