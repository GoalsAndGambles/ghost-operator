// Trusted contact (Requirement 23). One person the owner chooses, told by email when the live call
// guard warns or a high-risk caller is blocked. Pure: no I/O, no clock reads.
//
// What a contact can ever receive: a confirmation email first, and nothing else until they confirm
// through a signed, expiring link. After that, a short alert with the time, the masked number and one
// fixed reason line. Never a transcript, never a caller's words, never an access code, never the
// owner's number. The alert text is built only from fixed wording, so free text cannot ride along.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { OwnerState } from './state.js';

export interface TrustedContact {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly status: 'pending' | 'confirmed';
  readonly addedAt: number;
  readonly confirmedAt?: number;
  readonly confirmSentAt?: number;
  readonly confirmSendError?: 'email_not_configured' | 'send_failed';
  readonly alertTimes: readonly number[];
}

export const CONFIRM_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const STOP_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const ALERTS_PER_HOUR = 3;
export const ALERTS_PER_DAY = 10;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const MIN_SECRET = 16;
const DOMAIN_TAG = 'ghost-trusted.v1.';
const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
// A plain address only: no display name, no list, no spaces, no line breaks.
const EMAIL_RE = /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(\.[A-Za-z0-9-]{1,63})+$/;

export type TrustedResult = { readonly ok: true; readonly state: OwnerState } | { readonly ok: false; readonly reason: string };

export function addTrusted(state: OwnerState, input: { name: string; email: string }, now: number, id?: string): TrustedResult {
  if (state.trusted !== undefined) return { ok: false, reason: 'already_set' };
  const name = input.name.replace(/[\u0000-\u001F\u007F\u2014\u2013<>]/g, ' ').replace(/\s+/g, ' ').trim();
  if (name.length < 1 || name.length > 60) return { ok: false, reason: 'invalid_name' };
  const email = input.email.trim().toLowerCase();
  if (email.length > 200 || !EMAIL_RE.test(email)) return { ok: false, reason: 'invalid_email' };
  const contact: TrustedContact = { id: id ?? randomBytes(9).toString('base64url'), name, email, status: 'pending', addedAt: now, alertTimes: [] };
  return { ok: true, state: { ...state, trusted: contact } };
}

// Removing the contact makes every link fail, because each link names this contact's id.
export function removeTrusted(state: OwnerState): OwnerState {
  if (state.trusted === undefined) return state;
  const { trusted: _gone, ...rest } = state;
  void _gone;
  return rest;
}

export function markConfirmSent(state: OwnerState, now: number, error?: TrustedContact['confirmSendError']): OwnerState {
  const t = state.trusted;
  if (t === undefined) return state;
  const { confirmSendError: _old, ...base } = t;
  void _old;
  return { ...state, trusted: error === undefined ? { ...base, confirmSentAt: now } : { ...base, confirmSendError: error } };
}

// --- Signed links ---

export type TrustedKind = 'confirm' | 'stop';
export type TokenCheck = { readonly ok: true; readonly contactId: string } | { readonly ok: false; readonly reason: 'malformed' | 'bad_signature' | 'expired' };

function mac(payload: string, secret: string): Buffer {
  return createHmac('sha256', secret).update(DOMAIN_TAG + payload).digest();
}

export function signTrustedToken(kind: TrustedKind, contactId: string, secret: string, now: number): string {
  if (secret.length < MIN_SECRET) throw new Error('Link secret is too short.');
  if (!ID_RE.test(contactId)) throw new Error('Contact id has characters that are not allowed.');
  const exp = now + (kind === 'confirm' ? CONFIRM_TTL_MS : STOP_TTL_MS);
  const payload = Buffer.from(JSON.stringify({ v: 1, k: kind, c: contactId, e: exp }), 'utf8').toString('base64url');
  return payload + '.' + mac(payload, secret).toString('base64url');
}

export function verifyTrustedToken(token: unknown, kind: TrustedKind, secret: string, now: number): TokenCheck {
  if (typeof token !== 'string' || token.length > 400 || secret.length < MIN_SECRET) return { ok: false, reason: 'malformed' };
  const parts = token.split('.');
  if (parts.length !== 2) return { ok: false, reason: 'malformed' };
  const [payload, sig] = parts as [string, string];
  if (!/^[A-Za-z0-9_-]+$/.test(payload) || !/^[A-Za-z0-9_-]+$/.test(sig)) return { ok: false, reason: 'malformed' };
  const given = Buffer.from(sig, 'base64url');
  const expected = mac(payload, secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return { ok: false, reason: 'bad_signature' };
  let p: unknown;
  try {
    p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  const r = (typeof p === 'object' && p !== null ? p : {}) as Record<string, unknown>;
  if (r['v'] !== 1 || r['k'] !== kind || typeof r['c'] !== 'string' || typeof r['e'] !== 'number' || !ID_RE.test(r['c'])) return { ok: false, reason: 'malformed' };
  if (now >= r['e']) return { ok: false, reason: 'expired' };
  return { ok: true, contactId: r['c'] };
}

function check(state: OwnerState, token: unknown, kind: TrustedKind, secret: string, now: number): string | undefined {
  const v = verifyTrustedToken(token, kind, secret, now);
  if (!v.ok) return v.reason;
  if (state.trusted === undefined || state.trusted.id !== v.contactId) return 'not_found';
  return undefined;
}

export function confirmTrusted(state: OwnerState, token: unknown, secret: string, now: number): TrustedResult {
  const bad = check(state, token, 'confirm', secret, now);
  if (bad !== undefined || state.trusted === undefined) return { ok: false, reason: bad ?? 'not_found' };
  if (state.trusted.status === 'confirmed') return { ok: true, state };
  return { ok: true, state: { ...state, trusted: { ...state.trusted, status: 'confirmed', confirmedAt: now } } };
}

export function stopTrusted(state: OwnerState, token: unknown, secret: string, now: number): TrustedResult {
  const bad = check(state, token, 'stop', secret, now);
  if (bad !== undefined) return { ok: false, reason: bad };
  return { ok: true, state: removeTrusted(state) };
}

// --- Alerts ---

export function canAlert(state: OwnerState, now: number): boolean {
  const t = state.trusted;
  if (t === undefined || t.status !== 'confirmed') return false;
  const hour = t.alertTimes.filter((x) => now - x < HOUR).length;
  const day = t.alertTimes.filter((x) => now - x < DAY).length;
  return hour < ALERTS_PER_HOUR && day < ALERTS_PER_DAY;
}

export function recordAlert(state: OwnerState, now: number): OwnerState {
  const t = state.trusted;
  if (t === undefined) return state;
  return { ...state, trusted: { ...t, alertTimes: [...t.alertTimes.filter((x) => now - x < DAY), now] } };
}

export function maskNumber(number: string): string {
  const d = number.replace(/\D/g, '');
  if (d.length < 4) return 'a hidden number';
  return (d.length === 11 && d.startsWith('1') ? '+1 ' : '+') + '*** *** **' + d.slice(-2);
}

export interface Email {
  readonly subject: string;
  readonly text: string;
}

export function buildConfirmEmail(p: { contactName: string; confirmUrl: string }): Email {
  return {
    subject: 'Please confirm: you were added as a trusted contact',
    text: [
      'Hello ' + p.contactName + ',',
      '',
      'Someone who uses Ghost Operator, a call screening assistant, added you as their trusted contact.',
      'If you confirm, you will get a short email when a call they accepted shows signs of a scam, or when a high-risk caller is blocked.',
      'The email gives the time, a masked number and one line of reason. It never includes what was said.',
      '',
      'You will receive nothing else until you confirm. To confirm, open this link (it works for 7 days):',
      p.confirmUrl,
      '',
      'If you do not know why you got this, ignore it and nothing more will be sent.',
    ].join('\n'),
  };
}

// The reason line comes from this fixed table. Free text (a caller's words, or anything else) never does.
const GUARD_REASONS: Readonly<Record<string, string>> = {
  'gift cards': 'A caller on a call they accepted asked for gift cards.',
  'wire transfer': 'A caller on a call they accepted asked for a wire transfer.',
  crypto: 'A caller on a call they accepted asked for crypto payment.',
  'one-time code': 'A caller on a call they accepted asked for a one-time code.',
  'payment demand': 'A caller on a call they accepted demanded a payment.',
  'government threat': 'A caller on a call they accepted made a government or arrest threat.',
  'bank threat': 'A caller on a call they accepted threatened to freeze an account.',
  'secrecy and urgent money': 'A caller on a call they accepted asked for money and for secrecy or speed.',
};

export function buildTrustedAlert(p: { kind: 'guard' | 'blocked'; category: string; number: string; at: number; stopUrl: string }): Email {
  const why =
    p.kind === 'blocked'
      ? 'A high-risk caller was blocked before the phone rang.'
      : GUARD_REASONS[p.category] ?? 'A caller on a call they accepted used a scam tactic.';
  return {
    subject: p.kind === 'blocked' ? 'Ghost Operator: a high-risk caller was blocked' : 'Ghost Operator: possible scam on a call',
    text: [
      'When: ' + new Date(p.at).toISOString().replace('T', ' ').slice(0, 16) + ' UTC',
      'Number: ' + maskNumber(p.number),
      'Why: ' + why,
      '',
      'You may want to check in with them on a number you already know.',
      'To stop these emails, open: ' + p.stopUrl,
    ].join('\n'),
  };
}
