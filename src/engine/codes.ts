import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type {
  CallAttemptState,
  CodeCheckOutcome,
  CodeCheckResult,
  CodeRecord,
  HashParams,
  NumberAttemptState,
} from './types.js';

export const defaultHashParams: HashParams = { algorithm: 'sha256' };

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_WRONG_PER_CALL = 3;
const MAX_WRONG_CALLS_PER_NUMBER = 3;

export const freshCallState: CallAttemptState = { wrongOnCall: 0, callLocked: false };
export const freshNumberState: NumberAttemptState = { wrongCallTimestamps: [] };

// sha256 with a per-code salt. The spec allows sha256 with salt; scrypt can be
// swapped in later for stronger offline resistance.
export function hashCode(value: string, salt: string, params: HashParams = defaultHashParams): string {
  const hash = createHash(params.algorithm);
  hash.update(salt);
  hash.update(':');
  hash.update(value);
  return hash.digest('hex');
}

// Constant-time comparison of two hex hash strings.
export function constantTimeHashEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, 'hex');
  const bBuf = Buffer.from(b, 'hex');
  if (aBuf.length !== bBuf.length) return false;
  return timingSafeEqual(aBuf, bBuf);
}

// Create a code record. The value is never stored; only its salted hash is.
// `id` and `salt` are optional so tests can be deterministic; production lets
// them default to random values.
export function createCode(params: {
  name: string;
  value: string;
  expiresAt?: number;
  id?: string;
  salt?: string;
  temporary?: boolean;
  oneTime?: boolean;
}): CodeRecord {
  const salt = params.salt ?? randomBytes(16).toString('hex');
  const id = params.id ?? randomBytes(8).toString('hex');
  return {
    id,
    name: params.name,
    salt,
    hash: hashCode(params.value, salt),
    expiresAt: params.expiresAt,
    length: params.value.length,
    ...(params.temporary === true ? { temporary: true } : {}),
    ...(params.oneTime === true ? { oneTime: true } : {}),
  };
}

export function revokeCode(code: CodeRecord, now: number): CodeRecord {
  if (code.revokedAt !== undefined) return code;
  return { ...code, revokedAt: now };
}

// A one-time code that was used is spent (Requirement 35.12). A spent code is simply not usable, so using it again
// falls into the wrong-code path and is counted like any wrong try.
export function markCodeUsed(code: CodeRecord, now: number): CodeRecord {
  if (code.oneTime !== true || code.usedAt !== undefined) return code;
  return { ...code, usedAt: now };
}

function isCodeUsable(code: CodeRecord, now: number): boolean {
  if (code.oneTime === true && code.usedAt !== undefined && code.usedAt <= now) return false;
  if (code.revokedAt !== undefined && code.revokedAt <= now) return false;
  if (code.expiresAt !== undefined && code.expiresAt <= now) return false;
  return true;
}

function findValidCode(
  input: string,
  codes: readonly CodeRecord[],
  now: number,
): CodeRecord | undefined {
  for (const code of codes) {
    if (!isCodeUsable(code, now)) continue;
    if (constantTimeHashEqual(hashCode(input, code.salt), code.hash)) return code;
  }
  return undefined;
}

// Check one code attempt. State is passed in and returned (immutable), so this
// stays pure: no shared mutable counters, no I/O. The result never contains the
// code value, only the matching code name (Requirement 3.5).
export function checkCode(params: {
  input: string;
  codes: readonly CodeRecord[];
  callState: CallAttemptState;
  numberState: NumberAttemptState;
  now: number;
}): CodeCheckResult {
  const { input, codes, callState, numberState, now } = params;

  // 3.3: after 3 wrong codes on a call, no more codes are accepted on that call.
  if (callState.callLocked) {
    return { outcome: { outcome: 'call_locked' }, callState, numberState };
  }

  // 3.4: after 3 wrong-code calls in 24 hours, the number is locked out.
  if (numberState.lockedUntil !== undefined && now < numberState.lockedUntil) {
    return { outcome: { outcome: 'number_locked' }, callState, numberState };
  }

  const recentWrongCalls = numberState.wrongCallTimestamps.filter((t) => t > now - DAY_MS);

  if (recentWrongCalls.length >= MAX_WRONG_CALLS_PER_NUMBER) {
    return {
      outcome: { outcome: 'number_locked' },
      callState,
      numberState: {
        ...numberState,
        wrongCallTimestamps: recentWrongCalls,
        lockedUntil: now + DAY_MS,
      },
    };
  }

  const matched = findValidCode(input, codes, now);

  if (matched !== undefined) {
    return {
      outcome: { outcome: 'valid', codeId: matched.id, name: matched.name },
      callState,
      numberState: { ...numberState, wrongCallTimestamps: recentWrongCalls },
    };
  }

  // Wrong code: bump per-call and per-number counters.
  const newWrongOnCall = callState.wrongOnCall + 1;
  const firstWrongOnCall = callState.wrongOnCall === 0;
  const newTimestamps = firstWrongOnCall ? [...recentWrongCalls, now] : recentWrongCalls;
  const newCallLocked = newWrongOnCall >= MAX_WRONG_PER_CALL;

  let outcome: CodeCheckOutcome = { outcome: 'invalid' };
  if (newCallLocked) outcome = { outcome: 'call_locked' };
  if (newTimestamps.length >= MAX_WRONG_CALLS_PER_NUMBER) {
    outcome = { outcome: 'number_locked' };
  }

  return {
    outcome,
    callState: { wrongOnCall: newWrongOnCall, callLocked: newCallLocked },
    numberState: {
      wrongCallTimestamps: newTimestamps,
      lockedUntil:
        newTimestamps.length >= MAX_WRONG_CALLS_PER_NUMBER ? now + DAY_MS : numberState.lockedUntil,
    },
  };
}
