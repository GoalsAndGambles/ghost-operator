// References for owner text commands (Requirement 41.3, 41.4).
//
// An alert for a held caller or a scam warning carries a short reference. The owner texts "BLOCK {REF}" to the Ghost Operator
// number. The caller ID on a text can be faked, so the owner's number proves nothing: the reference is what makes a command
// count. It is 5 characters from an alphabet without look-alikes (no I, L, O, 0 or 1), drawn with node:crypto randomInt, and it
// dies with the review link of the alert that carried it. A call has one live reference however many alerts it gets, so the
// email, the push and the text template agree.
//
// The records hold the reference, the call id and the expiry only, in the owner file, so a restart keeps a live one.
// Pure apart from the random source, which is passed in.

import { randomInt, timingSafeEqual } from 'node:crypto';
import type { OwnerState } from './state.js';

export const REF_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const REF_LENGTH = 5;
export const MAX_COMMAND_REFS = 200;

export interface CommandRefRecord {
  readonly ref: string;
  readonly callId: string;
  readonly expiresAt: number;
}

export type RandomInt = (max: number) => number;

const SHAPE = new RegExp('^[' + REF_ALPHABET + ']{' + String(REF_LENGTH) + '}$');

export function isRefShape(value: string): boolean {
  return typeof value === 'string' && SHAPE.test(value);
}

// Case and spacing forgiving: upper case, no white space.
export function normalizeRef(input: string): string {
  return input.replace(/\s+/g, '').toUpperCase();
}

function newRef(random: RandomInt): string {
  let out = '';
  for (let i = 0; i < REF_LENGTH; i++) out += REF_ALPHABET.charAt(random(REF_ALPHABET.length));
  return out;
}

// The live reference of a call, made when it has none. A later alert for the same call can only extend the expiry.
// Expired records are dropped first and only the newest MAX_COMMAND_REFS are kept.
export function makeCommandRef(
  state: OwnerState,
  callId: string,
  expiresAt: number,
  now: number,
  random: RandomInt = (max) => randomInt(max),
): { readonly state: OwnerState; readonly ref: string } {
  const live = (state.commandRefs ?? []).filter((r) => r.expiresAt > now);
  const existing = live.find((r) => r.callId === callId);
  if (existing !== undefined) {
    if (existing.expiresAt >= expiresAt) return { state: { ...state, commandRefs: live }, ref: existing.ref };
    const extended = live.map((r) => (r === existing ? { ...r, expiresAt } : r));
    return { state: { ...state, commandRefs: extended }, ref: existing.ref };
  }
  let ref = newRef(random);
  // 31^5 references and at most 200 in use: a clash is very rare. The loop is bounded so a broken random source cannot hang.
  for (let tries = 0; tries < 20 && live.some((r) => r.ref === ref); tries++) ref = newRef(random);
  if (live.some((r) => r.ref === ref)) throw new Error('Could not make a unique command reference.');
  return { state: { ...state, commandRefs: [...live, { ref, callId, expiresAt }].slice(-MAX_COMMAND_REFS) }, ref };
}

// The call a live reference belongs to. Every live record is compared, in constant time, so a near miss and a wrong guess
// take the same path.
export function resolveCommandRef(
  state: OwnerState,
  input: string,
  now: number,
): { readonly callId: string; readonly expiresAt: number } | undefined {
  const wanted = normalizeRef(input);
  if (!isRefShape(wanted)) return undefined;
  const given = Buffer.from(wanted, 'utf8');
  let found: CommandRefRecord | undefined;
  for (const r of state.commandRefs ?? []) {
    const same = timingSafeEqual(given, Buffer.from(r.ref, 'utf8'));
    if (same && r.expiresAt > now) found = r;
  }
  return found === undefined ? undefined : { callId: found.callId, expiresAt: found.expiresAt };
}

// The live reference of a call, for the owner key view of a waiting caller.
export function liveRefOf(state: OwnerState, callId: string, now: number): string | undefined {
  return (state.commandRefs ?? []).find((r) => r.callId === callId && r.expiresAt > now)?.ref;
}
