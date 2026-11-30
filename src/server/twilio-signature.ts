// Twilio webhook signature check (tech steering: validate webhook signatures).
// Twilio signs the full request URL plus every POST field, sorted by name, with
// HMAC-SHA1 and the account auth token, and sends it base64 encoded in the
// X-Twilio-Signature header. Algorithm:
// https://www.twilio.com/docs/usage/security#validating-requests
//
// Pure apart from node:crypto. The token is never logged or returned.

import { createHmac, timingSafeEqual } from 'node:crypto';

export function computeTwilioSignature(authToken: string, url: string, params: Readonly<Record<string, string>>): string {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, key) => acc + key + (params[key] ?? ''), url);
  return createHmac('sha1', authToken).update(data, 'utf8').digest('base64');
}

export function isValidTwilioSignature(
  authToken: string,
  url: string,
  params: Readonly<Record<string, string>>,
  header: string | undefined,
): boolean {
  if (header === undefined || header === '' || authToken === '') return false;
  const expected = Buffer.from(computeTwilioSignature(authToken, url, params));
  const given = Buffer.from(header);
  if (expected.length !== given.length) return false;
  return timingSafeEqual(expected, given);
}
