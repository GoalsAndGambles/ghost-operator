// Live call sessions (task 5). Twilio webhooks carry no memory from one request
// to the next, so the interview state of each call lives here, in memory, keyed
// by our own call id. A session only lasts for the call. If the server restarts
// mid-call, the next webhook finds no session and the caller is sent to
// voicemail (never dropped). The owner's data lives in the OwnerStore instead.

import { randomBytes } from 'node:crypto';
import type { CallAttemptState, CodeRecord, Decision, Signals, SlotAnswer, Slot, StirVerstat } from '../engine/types.js';
import type { CodeResult, TranscriptTurn } from '../owner/calls.js';
import type { BotTiming } from './bot-live.js';
import type { LookupBundle } from './lookups.js';

export type Phase =
  | 'code' // asking for the name or access code
  | 'interview'
  | 'purpose' // a valid code with a family phrase set: what is the call about (Requirement 27)
  | 'phrase' // the family question, one answer at a time
  | 'textcode' // the caller was texted a 6 digit code and is asked to type it (Requirement 36.8)
  | 'challenge' // one short question from the voice check, asked only in the uncertain middle band
  | 'hold' // in the queue, the owner and the 45 second rule decide
  | 'connecting' // the owner chose Connect and Ghost Operator is calling them
  | 'bridged'
  | 'voicemail'
  | 'callback'
  | 'blocked'
  | 'decoy'
  | 'ended';

export type RouteTo = 'voicemail' | 'callback' | 'block';

export interface CallSession {
  readonly callId: string;
  readonly callSid: string;
  readonly from: string;
  readonly to: string;
  readonly forwardedFrom?: string;
  readonly stirVerstat?: string;
  readonly stir: StirVerstat;
  // What Twilio reported for the number (Requirement 35.14).
  readonly fromCity?: string;
  readonly fromState?: string;
  readonly startedAt: number;
  lastTouchAt: number;
  phase: Phase;
  codeState: CallAttemptState;
  // What happened with an access code on this call (Requirement 35.14). Never the value.
  codeResult: CodeResult;
  codeSilences: number;
  // The caller text check (Requirement 36): tried once on this call, the hash record of the texted code (never the value),
  // the name the caller said before the check, and whether this number was confirmed by text.
  textTried: boolean;
  textCode?: CodeRecord;
  pendingName?: string;
  numberConfirmed: boolean;
  accessCodeName?: string;
  // Family phrase (Requirement 27). The code's record id, what the caller said the call is about, the answers so far
  // (never stored in the call record) and the code's failed tries when the question started.
  phraseCodeId?: string;
  purposeSilences: number;
  purposeWords?: string;
  phraseSays: string[];
  phraseBase: number[];
  slots: Partial<Record<Slot, SlotAnswer>>;
  asked: number;
  interviewStartedAt?: number;
  pending?: { readonly slot: Slot; readonly text: string };
  repeated: boolean;
  // Voice check (Requirement 20): when the question now being asked was sent, how long it
  // takes to say, when Twilio first reported speech after it, and the timing kept per slot.
  promptSentAt?: number;
  promptSeconds: number;
  firstPartialAt?: number;
  // Counts the prompts sent in the interview. Partial results name the prompt they belong to.
  promptSeq: number;
  botTiming: Record<string, BotTiming>;
  botRepeats: number;
  transcript: TranscriptTurn[];
  lookup: Promise<LookupBundle>;
  signals?: Signals;
  decision?: Decision;
  // Where the caller leg goes next once it leaves the queue.
  routeTo?: RouteTo;
  holdStartedAt?: number;
  // Set when a cap or a limit means this caller is screened by rules only and goes straight to voicemail.
  voicemailOnlyWhy?: string;
  // The line was over a cap when this call came in (Requirement 43.3): only a valid access code typed on the keypad goes on.
  busy?: boolean;
  decoyStartedAt?: number;
  cancelTimer?: () => void;
  callbackNumber?: string;
  callbackRounds: number;
  decoyLines: string[];
  decoyTurns: number;
  decoySilent: number;
  decoyMinutesUsed: number;
}

export interface SessionInit {
  readonly callSid: string;
  readonly from: string;
  readonly to: string;
  readonly forwardedFrom?: string;
  readonly stirVerstat?: string;
  readonly stir: StirVerstat;
  readonly fromCity?: string;
  readonly fromState?: string;
  readonly startedAt: number;
  readonly lookup: Promise<LookupBundle>;
}

export interface SessionStore {
  create(init: SessionInit): CallSession;
  get(callId: string): CallSession | undefined;
  size(): number;
}

export const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
export const MAX_SESSIONS = 500;
const CALL_ID = /^c[0-9a-f]{16}$/;

export function isCallId(value: string | null | undefined): value is string {
  return typeof value === 'string' && CALL_ID.test(value);
}

export function newCallId(): string {
  return 'c' + randomBytes(8).toString('hex');
}

export function createSessionStore(now: () => number): SessionStore {
  const map = new Map<string, CallSession>();
  const sweep = (): void => {
    const n = now();
    for (const [id, s] of map) if (n - s.lastTouchAt > SESSION_TTL_MS) map.delete(id);
    // Still full: drop the oldest, so a flood of calls cannot grow memory without limit.
    while (map.size >= MAX_SESSIONS) {
      const oldest = map.keys().next();
      if (oldest.done === true) break;
      map.get(oldest.value)?.cancelTimer?.();
      map.delete(oldest.value);
    }
  };
  return {
    create(init) {
      sweep();
      const session: CallSession = {
        ...init,
        callId: newCallId(),
        lastTouchAt: init.startedAt,
        phase: 'code',
        codeState: { wrongOnCall: 0, callLocked: false },
        codeResult: 'none',
        codeSilences: 0,
        textTried: false,
        numberConfirmed: false,
        purposeSilences: 0,
        phraseSays: [],
        phraseBase: [],
        slots: {},
        asked: 0,
        repeated: false,
        promptSeconds: 0,
        promptSeq: 0,
        botTiming: {},
        botRepeats: 0,
        transcript: [],
        callbackRounds: 0,
        decoyLines: [],
        decoyTurns: 0,
        decoySilent: 0,
        decoyMinutesUsed: 0,
      };
      map.set(session.callId, session);
      return session;
    },
    get: (callId) => map.get(callId),
    size: () => map.size,
  };
}
