// Pure signal type and signing for the Scam Exchange.
//
// A signal carries only the fields a Scam Exchange may hold (Requirement 15.1):
// the caller number, the scam category, the decision the install made, the
// caller ID verification rating, the issued area code, the carrier, the line
// type, the hour time bucket and a pseudonymous install id. It never carries
// the owner number, a transcript, a recording or voice (Requirement 15.2); the
// type itself forbids those fields, and the property test checks that.
//
// Each signal is HMAC-signed with the install's key (Requirement 15.8). The
// receiver checks the signature, a timestamp window and a unique nonce so a
// captured signal cannot be replayed.
//
// This module is pure: it imports only node:crypto and engine types, never
// telephony, server, web or network I/O.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { LineType, StirVerstat } from '../engine/types.js';

// The decision that ended the call on the reporting install. A counter-signal
// (Requirement 15.7) uses 'connect-real': the owner connected a network-flagged
// caller and marked it real, which lowers the number's score.
export type SignalDecision = 'block' | 'voicemail' | 'decoy' | 'connect-real';

// The fields a Scam Exchange signal may carry. Adding the owner number, a
// transcript, a recording or voice here is a type error, which is how
// Requirement 15.2 is enforced at compile time.
export interface Signal {
  readonly number: string;
  readonly category: string;
  readonly decision: SignalDecision;
  readonly callerIdRating: StirVerstat;
  readonly issuedAreaCode: string;
  readonly carrier?: string;
  readonly lineType?: LineType;
  readonly hourBucket: number;
  readonly installId: string;
  readonly counter?: boolean;
  readonly timestamp: number;
  readonly nonce: string;
}

// Input for buildSignal. timestamp and nonce default to now and a random value
// so production signals are unique; tests pass them in for determinism. This
// matches the engine code convention (see src/engine/codes.ts).
export interface SignalInput {
  readonly number: string;
  readonly category: string;
  readonly decision: SignalDecision;
  readonly callerIdRating: StirVerstat;
  readonly issuedAreaCode: string;
  readonly carrier?: string;
  readonly lineType?: LineType;
  readonly hourBucket: number;
  readonly installId: string;
  readonly counter?: boolean;
  readonly timestamp?: number;
  readonly nonce?: string;
}

export interface SignedSignal {
  readonly signal: Signal;
  readonly signature: string;
}

export interface VerifyOptions {
  // Reject signals older than this many milliseconds.
  readonly maxAgeMs: number;
  // Tolerate this many milliseconds of clock skew into the future.
  readonly clockSkewMs: number;
  // Nonces already seen by the receiver. The receiver adds a verified nonce
  // to its own mutable set; this read-only view is checked for replays.
  readonly seenNonces: ReadonlySet<string>;
}

export type VerifyResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string };

// The allowed field names, in a fixed order, for the canonical signing string
// and for the "no owner number or transcript field" property test.
export const SIGNAL_FIELDS: readonly string[] = [
  'number',
  'category',
  'decision',
  'callerIdRating',
  'issuedAreaCode',
  'carrier',
  'lineType',
  'hourBucket',
  'installId',
  'counter',
  'timestamp',
  'nonce',
];

// Deterministic string form of a signal, in a fixed field order. Absent
// optional fields serialize as the empty string or false so two signals with
// the same present fields sign identically.
export function canonicalSignal(signal: Signal): string {
  return JSON.stringify([
    signal.number,
    signal.category,
    signal.decision,
    signal.callerIdRating,
    signal.issuedAreaCode,
    signal.carrier ?? '',
    signal.lineType ?? '',
    signal.hourBucket,
    signal.installId,
    signal.counter ?? false,
    signal.timestamp,
    signal.nonce,
  ]);
}

// HMAC-SHA256 over the canonical signal, keyed by the install's key.
export function signSignal(signal: Signal, installKey: string): string {
  const hmac = createHmac('sha256', installKey);
  hmac.update(canonicalSignal(signal));
  return hmac.digest('hex');
}

// Assemble and sign a signal. The caller chooses the install key; the install
// id is pseudonymous and must not be the owner number.
export function buildSignal(input: SignalInput, installKey: string): SignedSignal {
  const signal: Signal = {
    number: input.number,
    category: input.category,
    decision: input.decision,
    callerIdRating: input.callerIdRating,
    issuedAreaCode: input.issuedAreaCode,
    carrier: input.carrier,
    lineType: input.lineType,
    hourBucket: input.hourBucket,
    installId: input.installId,
    counter: input.counter,
    timestamp: input.timestamp ?? Date.now(),
    nonce: input.nonce ?? randomBytes(16).toString('hex'),
  };
  return { signal, signature: signSignal(signal, installKey) };
}

function hexTimingSafeEqual(a: string, b: string): boolean {
  const aBuf = Buffer.from(a, 'hex');
  const bBuf = Buffer.from(b, 'hex');
  if (aBuf.length !== bBuf.length) return false;
  return timingSafeEqual(aBuf, bBuf);
}

// Verify a signed signal: check the signature, the timestamp window and the
// nonce. Returns ok only when the signature matches the install key, the
// timestamp is within [now - maxAgeMs, now + clockSkewMs] and the nonce has not
// been seen. On ok the caller must add signal.nonce to its seen set so the same
// signal cannot be accepted twice (replay rejection, Requirement 15.8).
export function verifySignal(
  signed: SignedSignal,
  installKey: string,
  now: number,
  opts: VerifyOptions,
): VerifyResult {
  const expected = signSignal(signed.signal, installKey);
  if (!hexTimingSafeEqual(expected, signed.signature)) {
    return { ok: false, reason: 'bad signature' };
  }
  if (signed.signal.timestamp > now + opts.clockSkewMs) {
    return { ok: false, reason: 'signal timestamp is in the future' };
  }
  if (now - signed.signal.timestamp > opts.maxAgeMs) {
    return { ok: false, reason: 'signal timestamp is too old' };
  }
  if (opts.seenNonces.has(signed.signal.nonce)) {
    return { ok: false, reason: 'replayed signal nonce' };
  }
  return { ok: true };
}

// True when the signal's own fields are only the allowed ones. Used by the
// "no owner number or transcript field" property test.
export function hasOnlyAllowedFields(signal: Signal): boolean {
  const keys = Object.keys(signal);
  return keys.every((k) => (SIGNAL_FIELDS as readonly string[]).includes(k));
}
