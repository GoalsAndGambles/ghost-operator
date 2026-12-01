// The token on the live guard's transcription callback URL (Requirement 22.3).
// Twilio signs the whole request, and this token adds a second check that the
// callback belongs to this call: an HMAC of the call id with the link secret.
// A callback for another call id fails. Constant-time compare. Pure.

import { createHmac, timingSafeEqual } from 'node:crypto';

const DOMAIN_TAG = 'ghost-guard.v1.';

export function guardToken(callId: string, secret: string): string {
  return createHmac('sha256', secret).update(DOMAIN_TAG + callId).digest('hex').slice(0, 32);
}

export function verifyGuardToken(callId: string, token: string, secret: string): boolean {
  if (!/^[0-9a-f]{32}$/.test(token)) return false;
  const expected = Buffer.from(guardToken(callId, secret));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}