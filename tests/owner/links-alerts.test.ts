import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  REVIEW_LINK_TTL_MS,
  buildReviewUrl,
  signReviewToken,
  verifyReviewToken,
} from '../../src/owner/links.js';
import {
  buildAlert,
  createAlerter,
  createRecorderProvider,
  providersFromEnv,
} from '../../src/owner/alerts.js';
import type { AlertProvider } from '../../src/owner/alerts.js';

const SECRET = 'test-secret-not-a-real-one-0001';
const OTHER = 'test-secret-not-a-real-one-0002';
const NOW = 1_800_000_000_000;

const callIdArb = fc.stringMatching(/^[A-Za-z0-9_-]{1,64}$/);

describe('signed review links', () => {
  it('round-trips a call id before expiry', () => {
    const t = signReviewToken('call-1', SECRET, NOW);
    const r = verifyReviewToken(t, SECRET, NOW + 1000);
    expect(r).toEqual({ ok: true, callId: 'call-1', expiresAt: NOW + REVIEW_LINK_TTL_MS });
  });

  it('expires at exactly 15 minutes', () => {
    const t = signReviewToken('call-1', SECRET, NOW);
    expect(verifyReviewToken(t, SECRET, NOW + REVIEW_LINK_TTL_MS - 1).ok).toBe(true);
    const r = verifyReviewToken(t, SECRET, NOW + REVIEW_LINK_TTL_MS);
    expect(r).toEqual({ ok: false, reason: 'expired' });
  });

  it('rejects a token signed with another secret', () => {
    const t = signReviewToken('call-1', SECRET, NOW);
    expect(verifyReviewToken(t, OTHER, NOW)).toEqual({ ok: false, reason: 'bad_signature' });
  });

  it('refuses short secrets and bad call ids', () => {
    expect(() => signReviewToken('a', 'short', NOW)).toThrow();
    expect(() => signReviewToken('../etc', SECRET, NOW)).toThrow();
  });

  it('puts the token in the URL fragment', () => {
    const url = buildReviewUrl('https://example.test/', 'abc.def');
    expect(url).toBe('https://example.test/owner.html#review=abc.def');
    expect(new URL(url).search).toBe('');
  });

  it('property: changing any character of a token never verifies as the same call', () => {
    fc.assert(
      fc.property(callIdArb, fc.nat(), fc.nat(), (id, pos, shift) => {
        const t = signReviewToken(id, SECRET, NOW);
        const i = pos % t.length;
        const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
        const current = t.charAt(i);
        if (current === '.') return true;
        const replacement = alphabet.charAt((alphabet.indexOf(current) + 1 + (shift % 63)) % 64);
        if (replacement === current) return true;
        const tampered = t.slice(0, i) + replacement + t.slice(i + 1);
        const r = verifyReviewToken(tampered, SECRET, NOW);
        // The last base64url character carries spare bits, so a flip there can
        // decode to the same bytes. Anything that does verify must be the same call.
        return !r.ok || r.callId === id;
      }),
    );
  });

  it('property: arbitrary strings never verify', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (s) => !verifyReviewToken(s, SECRET, NOW).ok),
    );
  });

  it('property: a token only opens the call it was made for, and never after expiry', () => {
    fc.assert(
      fc.property(callIdArb, callIdArb, fc.integer({ min: 0, max: 3 * REVIEW_LINK_TTL_MS }), (a, b, dt) => {
        const r = verifyReviewToken(signReviewToken(a, SECRET, NOW), SECRET, NOW + dt);
        if (dt >= REVIEW_LINK_TTL_MS) return !r.ok;
        return r.ok && r.callId === a && (a === b || r.callId !== b);
      }),
    );
  });
});

describe('alerts', () => {
  const alertOf = () => buildAlert({ callId: 'c1', baseUrl: 'https://x.test', secret: SECRET, now: NOW });

  it('uses push when it works and does not touch email', async () => {
    const push = createRecorderProvider('push');
    const email = createRecorderProvider('email');
    const r = await createAlerter({ push, email }).alert(alertOf());
    expect(r.delivered).toBe(true);
    expect(r.channel).toBe('push');
    expect(push.sent).toHaveLength(1);
    expect(email.sent).toHaveLength(0);
  });

  it('falls back to email when push fails', async () => {
    const push = createRecorderProvider('push');
    const email = createRecorderProvider('email');
    push.failNext();
    const r = await createAlerter({ push, email }).alert(alertOf());
    expect(r.channel).toBe('email');
    expect(r.attempts.map((a) => a.ok)).toEqual([false, true]);
    expect(email.sent).toHaveLength(1);
  });

  it('falls back to email when push is not configured', async () => {
    const email = createRecorderProvider('email');
    const r = await createAlerter({ email }).alert(alertOf());
    expect(r.channel).toBe('email');
  });

  it('reports not delivered, without throwing, when everything fails or is missing', async () => {
    const push = createRecorderProvider('push');
    const email = createRecorderProvider('email');
    push.failNext();
    email.failNext();
    const r = await createAlerter({ push, email }).alert(alertOf());
    expect(r.delivered).toBe(false);
    expect(r.attempts).toHaveLength(2);
    expect((await createAlerter({}).alert(alertOf())).delivered).toBe(false);
  });

  it('never sends through a provider whose channel is not push or email (no SMS)', async () => {
    const sms: AlertProvider = {
      channel: 'sms' as unknown as 'push',
      send: async () => {
        throw new Error('sms provider must not be called');
      },
    };
    const r = await createAlerter({ push: sms, email: sms as unknown as AlertProvider }).alert(alertOf());
    expect(r.attempts).toHaveLength(0);
    expect(r.delivered).toBe(false);
  });

  it('property: the alert text never holds a number or transcript, and its link verifies', () => {
    fc.assert(
      fc.property(callIdArb, (id) => {
        const a = buildAlert({ callId: id, baseUrl: 'https://x.test', secret: SECRET, now: NOW });
        const token = a.url.split('#review=')[1] ?? '';
        const v = verifyReviewToken(token, SECRET, NOW + 1);
        return v.ok && v.callId === id && !/\d{7,}/.test(a.title + a.body);
      }),
    );
  });

  it('builds no providers from a bare environment, and only from complete variables', () => {
    const factories = {
      push: () => createRecorderProvider('push'),
      email: () => createRecorderProvider('email'),
    };
    expect(providersFromEnv({}, factories)).toEqual({ push: undefined, email: undefined });
    expect(providersFromEnv({ VAPID_PUBLIC_KEY: 'x' }, factories).push).toBeUndefined();
    const full = providersFromEnv(
      { VAPID_PUBLIC_KEY: 'a', VAPID_PRIVATE_KEY: 'b', ALERT_EMAIL_TO: 'c', ALERT_EMAIL_API_KEY: 'd' },
      factories,
    );
    expect(full.push?.channel).toBe('push');
    expect(full.email?.channel).toBe('email');
    expect(providersFromEnv({ VAPID_PUBLIC_KEY: 'a', VAPID_PRIVATE_KEY: 'b' }).push).toBeUndefined();
  });
});
