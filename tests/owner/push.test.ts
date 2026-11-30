import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { MAX_PUSH_SUBSCRIPTIONS, addSubscription, checkSubscription, removeSubscription } from '../../src/owner/push.js';
import { emptyOwnerState } from '../../src/owner/state.js';

const KEYS = { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' };
const GOOD = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc123', keys: KEYS };

describe('push subscription check', () => {
  it('accepts an https endpoint on a public host with both keys', () => {
    expect(checkSubscription(GOOD)).toEqual({ ok: true, endpoint: GOOD.endpoint, keys: KEYS });
  });

  it.each([
    ['not an object', 'x'],
    ['no endpoint', { keys: KEYS }],
    ['http endpoint', { ...GOOD, endpoint: 'http://push.example.com/x' }],
    ['localhost', { ...GOOD, endpoint: 'https://localhost/x' }],
    ['ip address', { ...GOOD, endpoint: 'https://10.0.0.5/x' }],
    ['ipv6 address', { ...GOOD, endpoint: 'https://[::1]/x' }],
    ['internal name', { ...GOOD, endpoint: 'https://db.internal/x' }],
    ['credentials in the address', { ...GOOD, endpoint: 'https://user:pw@push.example.com/x' }],
    ['no keys', { endpoint: GOOD.endpoint }],
    ['short key', { endpoint: GOOD.endpoint, keys: { p256dh: 'abc', auth: KEYS.auth } }],
    ['bad key characters', { endpoint: GOOD.endpoint, keys: { p256dh: KEYS.p256dh, auth: 'not valid!!not valid!!' } }],
    ['very long endpoint', { ...GOOD, endpoint: 'https://push.example.com/' + 'a'.repeat(3000) }],
  ])('refuses %s', (_name, value) => {
    expect(checkSubscription(value).ok).toBe(false);
  });
});

describe('push subscription storage', () => {
  it('keeps one entry per endpoint and removes by endpoint', () => {
    const a = addSubscription(emptyOwnerState, GOOD, 1);
    const b = addSubscription(a, { ...GOOD, keys: { ...KEYS, auth: 'zzzzzzzzzzzzzzzzzzzzzz' } }, 2);
    expect(b.pushSubscriptions).toHaveLength(1);
    expect(b.pushSubscriptions[0]?.keys.auth).toBe('zzzzzzzzzzzzzzzzzzzzzz');
    expect(removeSubscription(b, GOOD.endpoint).pushSubscriptions).toEqual([]);
  });

  it('property: endpoints stay unique and never pass the limit', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 30 }), { maxLength: 60 }), (ids) => {
        let state = emptyOwnerState;
        ids.forEach((id, i) => {
          state = addSubscription(state, { endpoint: 'https://push.example.com/' + String(id), keys: KEYS }, i);
        });
        const endpoints = state.pushSubscriptions.map((s) => s.endpoint);
        expect(new Set(endpoints).size).toBe(endpoints.length);
        expect(endpoints.length).toBeLessThanOrEqual(MAX_PUSH_SUBSCRIPTIONS);
      }),
    );
  });
});
