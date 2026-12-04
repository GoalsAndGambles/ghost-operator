// What an alert says about a call, built from the stored record (Requirement 39.4).
import { describe, expect, it } from 'vitest';
import { alertFactsFromCall } from '../../src/owner/alert-facts.js';
import { makeCall } from '../helpers/owner-fixtures.js';

describe('alertFactsFromCall', () => {
  it('reads the number, name, place, caller ID, FTC count, reason, code flag and risk', () => {
    const call = makeCall(
      { telephony: { to: '+14045550199', callSid: 'CA1', fromCity: 'ATLANTA', fromState: 'GA' } },
      { from: '+14045550142', stir: 'failed', callerName: 'JANE DOE', ftc: { count: 4, subjects: [], first: '2026-01-01', last: '2026-02-01' }, stated: { text: 'It is about your car warranty', pressure: [] } },
    );
    const f = alertFactsFromCall(call);
    expect(f).toMatchObject({
      number: '+14045550142',
      name: 'JANE DOE',
      city: 'ATLANTA',
      state: 'GA',
      callerId: 'failed',
      ftcCount: 4,
      reason: 'It is about your car warranty',
      accessCode: 'none',
    });
    expect(f.risk).toBe(call.recommendation.risk);
  });

  it('maps A, B and C to passed and not_available to not_checked', () => {
    for (const stir of ['A', 'B', 'C'] as const) expect(alertFactsFromCall(makeCall({}, { stir })).callerId).toBe('passed');
    expect(alertFactsFromCall(makeCall({}, { stir: 'not_available' })).callerId).toBe('not_checked');
  });

  it('leaves out what is not set: no name, no place, no FTC lookup, no reason', () => {
    const f = alertFactsFromCall(makeCall());
    expect(f.name).toBeUndefined();
    expect(f.city).toBeUndefined();
    expect(f.state).toBeUndefined();
    expect(f.ftcCount).toBeUndefined();
    expect(f.reason).toBeUndefined();
  });

  it('removes a spoken access code from what they said, and any dash', () => {
    const f = alertFactsFromCall(makeCall({}, { stated: { text: 'my code is maple1947 \u2014 please connect me', pressure: [] } }));
    expect(f.reason).not.toContain('maple1947');
    expect(f.reason).not.toMatch(/[\u2013\u2014]/);
  });

  it('keeps what they said to 200 characters', () => {
    const f = alertFactsFromCall(makeCall({}, { stated: { text: 'word '.repeat(100), pressure: [] } }));
    expect((f.reason ?? '').length).toBeLessThanOrEqual(200);
  });
});
