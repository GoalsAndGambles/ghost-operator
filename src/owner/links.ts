// Signed, expiring review links (Requirement 6.1, design "Owner layer").
//
// A token is `<payload>.<signature>`. The payload is base64url JSON holding the
// call id and an expiry. The signature is an HMAC-SHA256 over the payload with a
// server secret, so a token cannot be edited or minted without the secret, and
// it only opens the one call it was made for. Pure: no I/O, no clock reads
// (callers pass `now`), and the secret is always passed in, never stored here.

import { createHmac, timingSafeEqual } from 'node:crypto';

export const REVIEW_LINK_TTL_MS = 15 * 60 * 1000;
export const MIN_SECRET_LENGTH = 16;

const CALL_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const DOMAIN_TAG = 'ghost-review.v1.';

export type VerifyResult =
  | { readonly ok: true; readonly callId: string; readonly expiresAt: number }
  | { readonly ok: false; readonly reason: 'malformed' | 'bad_signature' | 'expired' };

export function isValidCallId(callId: string): boolean {
  return CALL_ID_PATTERN.test(callId);
}

function b64url(buf: Buffer): string {
  return buf.toString('base64url');
}

function sign(payload: string, secret: string): Buffer {
  return createHmac('sha256', secret).update(DOMAIN_TAG + payload).digest();
}

function assertSecret(secret: string): void {
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error('Link secret must be at least ' + MIN_SECRET_LENGTH + ' characters.');
  }
}

export function signReviewToken(
  callId: string,
  secret: string,
  now: number,
  ttlMs: number = REVIEW_LINK_TTL_MS,
): string {
  assertSecret(secret);
  if (!isValidCallId(callId)) throw new Error('Call id has characters that are not allowed.');
  const payload = b64url(Buffer.from(JSON.stringify({ v: 1, c: callId, e: now + ttlMs }), 'utf8'));
  return payload + '.' + b64url(sign(payload, secret));
}

export function verifyReviewToken(token: string, secret: string, now: number): VerifyResult {
  assertSecret(secret);
  if (typeof token !== 'string' || token.length > 600) return { ok: false, reason: 'malformed' };
  const parts = token.split('.');
  if (parts.length !== 2) return { ok: false, reason: 'malformed' };
  const [payload, sig] = parts as [string, string];
  if (!/^[A-Za-z0-9_-]+$/.test(payload) || !/^[A-Za-z0-9_-]+$/.test(sig)) {
    return { ok: false, reason: 'malformed' };
  }

  const given = Buffer.from(sig, 'base64url');
  const expected = sign(payload, secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { ok: false, reason: 'bad_signature' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (typeof parsed !== 'object' || parsed === null) return { ok: false, reason: 'malformed' };
  const rec = parsed as Record<string, unknown>;
  const callId = rec['c'];
  const exp = rec['e'];
  if (rec['v'] !== 1 || typeof callId !== 'string' || typeof exp !== 'number' || !isValidCallId(callId)) {
    return { ok: false, reason: 'malformed' };
  }
  if (now >= exp) return { ok: false, reason: 'expired' };
  return { ok: true, callId, expiresAt: exp };
}

// The token rides in the URL fragment so it is not sent to the server in the
// request line, not written to access logs and not passed in a Referer header.
export function buildReviewUrl(baseUrl: string, token: string): string {
  return baseUrl.replace(/\/+$/, '') + '/owner.html#review=' + token;
}
