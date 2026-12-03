// The caller text check (Requirement 36.8 to 36.12). Built, and off.
//
// A caller who says a name and no code can be sent a 6 digit code by text to the number the call came from, and asked
// to type it in. Passing proves the caller holds that number at that moment (a spoofed number cannot receive the text).
// It does not prove who they are, and it does not skip screening. It only runs when ALL of these hold:
//   - CALLER_TEXT_CHECK is exactly "true"
//   - CALLER_TEXT_FROM is a number used for nothing else (not the Ghost Operator number, the owner's number, or the
//     owner alert sender)
//   - SMS_CARRIER_VERIFICATION is "approved" (the same rule as text replies)
//   - a sender exists (none is built into this repository, as for text replies and owner text alerts)
// Limits: 1 text per call, 3 per number per day, 50 per day for the owner. The text carries no link. The code value is
// kept nowhere: only a salted hash with a 10 minute expiry, in the call session. Pure apart from `randomInt`.

import { randomInt } from 'node:crypto';
import { createCode } from '../engine/codes.js';
import type { CodeRecord } from '../engine/types.js';
import { normalizeNumber } from './lists.js';
import { utcDay } from './sms-reply.js';
import type { CallerCheckState, OwnerState } from './state.js';

export const CALLER_TEXT_EXPIRY_MS = 10 * 60 * 1000;
export const MAX_CALLER_TEXTS_PER_NUMBER_PER_DAY = 3;
export const MAX_CALLER_TEXTS_PER_OWNER_PER_DAY = 50;
const MAX_REGISTERED = 500;

export interface CallerTextConfig {
  readonly enabled: boolean;
  readonly fromRaw?: string;
  readonly from?: string;
  readonly carrierApproved: boolean;
  // Numbers used for something else, which can never be the sender.
  readonly otherNumbers: readonly string[];
}

export function callerTextConfigFromEnv(env: Readonly<Record<string, string | undefined>>): CallerTextConfig {
  const read = (k: string): string | undefined => {
    const v = env[k]?.trim();
    return v === undefined || v === '' ? undefined : v;
  };
  const fromRaw = read('CALLER_TEXT_FROM');
  const others = ['GHOST_OPERATOR_NUMBER', 'OWNER_PHONE_NUMBER', 'OWNER_SMS_FROM']
    .map((k) => read(k))
    .map((v) => (v === undefined ? undefined : (normalizeNumber(v) ?? undefined)))
    .filter((v): v is string => v !== undefined);
  return {
    enabled: env['CALLER_TEXT_CHECK']?.trim() === 'true',
    ...(fromRaw === undefined ? {} : { fromRaw }),
    ...(fromRaw === undefined || normalizeNumber(fromRaw) === null ? {} : { from: normalizeNumber(fromRaw) as string }),
    carrierApproved: env['SMS_CARRIER_VERIFICATION']?.trim() === 'approved',
    otherNumbers: others,
  };
}

// The first thing missing before the caller text check can run, in plain words, or undefined when its settings are met.
export function callerTextGap(config: CallerTextConfig, senderExists: boolean): string | undefined {
  if (!config.enabled) return 'It needs CALLER_TEXT_CHECK=true.';
  if (config.fromRaw === undefined) return 'It needs CALLER_TEXT_FROM, a number used for nothing else.';
  if (config.from === undefined) return 'CALLER_TEXT_FROM is not a phone number.';
  if (config.otherNumbers.includes(config.from)) return 'CALLER_TEXT_FROM is a number used for something else.';
  if (!config.carrierApproved) return 'It needs SMS_CARRIER_VERIFICATION=approved.';
  if (!senderExists) return 'No text sender is built into this server yet.';
  return undefined;
}

export type CallerTextNoSend =
  | 'disabled'
  | 'no_sender_number'
  | 'not_approved'
  | 'bad_sender'
  | 'sender_shared'
  | 'no_sender'
  | 'call_limit'
  | 'number_limit'
  | 'owner_limit';

export type CallerTextDecision =
  | { readonly send: true; readonly from: string; readonly to: string }
  | { readonly send: false; readonly reason: CallerTextNoSend };

function todayOf(state: OwnerState, now: number): CallerCheckState {
  const day = utcDay(now);
  const saved = state.callerCheck;
  if (saved !== undefined && saved.day === day) return saved;
  return { day, ownerCount: 0, perNumber: {}, registered: saved?.registered ?? [] };
}

export function decideCallerText(
  config: CallerTextConfig,
  facts: { readonly state: OwnerState; readonly to: string; readonly callAlreadyTexted: boolean; readonly senderExists: boolean; readonly now: number },
): CallerTextDecision {
  if (!config.enabled) return { send: false, reason: 'disabled' };
  if (config.fromRaw === undefined) return { send: false, reason: 'no_sender_number' };
  if (!config.carrierApproved) return { send: false, reason: 'not_approved' };
  if (config.from === undefined) return { send: false, reason: 'bad_sender' };
  if (config.otherNumbers.includes(config.from)) return { send: false, reason: 'sender_shared' };
  if (!facts.senderExists) return { send: false, reason: 'no_sender' };
  if (facts.callAlreadyTexted) return { send: false, reason: 'call_limit' };
  const today = todayOf(facts.state, facts.now);
  if ((today.perNumber[facts.to] ?? 0) >= MAX_CALLER_TEXTS_PER_NUMBER_PER_DAY) return { send: false, reason: 'number_limit' };
  if (today.ownerCount >= MAX_CALLER_TEXTS_PER_OWNER_PER_DAY) return { send: false, reason: 'owner_limit' };
  return { send: true, from: config.from, to: facts.to };
}

// Count one text, before it is sent, so two calls at once cannot both pass a limit.
export function recordCallerText(state: OwnerState, to: string, now: number): OwnerState {
  const today = todayOf(state, now);
  return {
    ...state,
    callerCheck: { ...today, ownerCount: today.ownerCount + 1, perNumber: { ...today.perNumber, [to]: (today.perNumber[to] ?? 0) + 1 } },
  };
}

// Give one count back when the send failed.
export function undoCallerText(state: OwnerState, to: string, now: number): OwnerState {
  const today = todayOf(state, now);
  const perNumber = { ...today.perNumber };
  const left = Math.max(0, (perNumber[to] ?? 0) - 1);
  if (left === 0) delete perNumber[to];
  else perNumber[to] = left;
  return { ...state, callerCheck: { ...today, ownerCount: Math.max(0, today.ownerCount - 1), perNumber } };
}

// A fresh 6 digit value and the record to check it against. The record holds a salted hash and the expiry, never the value.
export function makeTextCode(now: number): { readonly value: string; readonly record: CodeRecord } {
  const value = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const record = createCode({ name: 'Text check', value, id: 'caller-text', expiresAt: now + CALLER_TEXT_EXPIRY_MS });
  return { value, record };
}

// The whole text. No link, no name, nothing but the code and what to do with it.
export function callerTextBody(value: string): string {
  return 'Ghost Operator: your code is ' + value + '. Type it on the phone call to confirm this number. If you did not call, ignore this text.';
}

export function isRegistered(state: OwnerState, number: string): boolean {
  return (state.callerCheck?.registered ?? []).some((r) => r.number === number);
}

export function markRegistered(state: OwnerState, number: string, now: number): OwnerState {
  const today = todayOf(state, now);
  if (today.registered.some((r) => r.number === number)) return { ...state, callerCheck: today };
  const registered = [...today.registered, { number, at: now }].slice(-MAX_REGISTERED);
  return { ...state, callerCheck: { ...today, registered } };
}

export interface CallerTextSender {
  send(from: string, to: string, body: string): Promise<{ readonly ok: boolean }>;
}

// The one place that calls a sender. A missing sender or a failed send is a plain "not sent"; nothing throws.
export async function dispatchCallerText(sender: CallerTextSender | undefined, from: string, to: string, body: string): Promise<boolean> {
  if (sender === undefined) return false;
  try {
    return (await sender.send(from, to, body)).ok;
  } catch {
    return false;
  }
}

export interface RecordingCallerTextSender extends CallerTextSender {
  readonly sent: { readonly from: string; readonly to: string; readonly body: string }[];
}

// A sender that only records what it was asked to send. Used in tests.
export function createRecordingCallerTextSender(): RecordingCallerTextSender {
  const sent: { from: string; to: string; body: string }[] = [];
  return {
    sent,
    async send(from, to, body) {
      sent.push({ from, to, body });
      return { ok: true };
    },
  };
}

export interface CallerTextDeps {
  readonly config: CallerTextConfig;
  readonly sender?: CallerTextSender;
}
