// Requirement 35.10 to 35.13: a code the owner sends one person. Real modules, no mocks.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkCode, freshCallState, freshNumberState, hashCode } from '../../src/engine/codes.js';
import { emptyOwnerState, type OwnerState } from '../../src/owner/state.js';
import {
  EXPIRY_CHOICES,
  addAccessCode,
  makeOneTimeCode,
  markCodeSpent,
  oneTimeShareLine,
  publicCode,
  revokeAccessCode,
} from '../../src/owner/lists.js';

const NOW = Date.parse('2026-12-02T15:00:00Z');
const HOUR = 60 * 60 * 1000;

function make(state: OwnerState = emptyOwnerState, params: { name?: string; expiresIn?: string; oneUse?: boolean } = {}, pick?: () => number) {
  const r = makeOneTimeCode(state, { name: params.name ?? 'Plumber', expiresIn: params.expiresIn, oneUse: params.oneUse }, NOW, pick);
  if (!r.ok) throw new Error('setup failed: ' + r.reason);
  return r;
}
const check = (state: OwnerState, input: string, now = NOW, numberState = freshNumberState) =>
  checkCode({ input, codes: state.codes, callState: freshCallState, numberState, now });

describe('makeOneTimeCode', () => {
  it('makes a 6 digit value, keeps leading zeros, and offers three expiry choices with 24 hours as the default', () => {
    expect(EXPIRY_CHOICES).toEqual({ '1h': HOUR, '24h': 24 * HOUR, '7d': 7 * 24 * HOUR });
    const r = make(emptyOwnerState, {}, () => 42);
    expect(r.value).toBe('000042');
    expect(r.expiresAt).toBe(NOW + 24 * HOUR);
    for (const [k, ms] of Object.entries(EXPIRY_CHOICES)) {
      expect(make(emptyOwnerState, { expiresIn: k }).expiresAt).toBe(NOW + ms);
    }
  });

  it('refuses any other expiry and an empty or long name', () => {
    for (const expiresIn of ['forever', '2h', '', '0', '30d']) {
      const r = makeOneTimeCode(emptyOwnerState, { name: 'Sam', expiresIn }, NOW);
      expect(r).toEqual({ ok: false, reason: 'invalid_expiry' });
    }
    expect(makeOneTimeCode(emptyOwnerState, { name: '  ' }, NOW)).toEqual({ ok: false, reason: 'invalid_name' });
    expect(makeOneTimeCode(emptyOwnerState, { name: 'x'.repeat(41) }, NOW)).toEqual({ ok: false, reason: 'invalid_name' });
  });

  it('property: every value is 6 digits and works once, then never again', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 999999 }), (pick) => {
        const r = make(emptyOwnerState, {}, () => pick);
        expect(r.value).toMatch(/^\d{6}$/);
        expect(check(r.state, r.value).outcome.outcome).toBe('valid');
      }),
    );
  });

  it('stores only a salted hash: the value is not in the saved state, and the record has no value field', () => {
    const r = make(emptyOwnerState, {}, () => 123456);
    expect(JSON.stringify(r.state)).not.toContain('123456');
    const record = r.state.codes[0];
    expect(record?.hash).toBe(hashCode('123456', record?.salt ?? ''));
    expect(Object.keys(record ?? {})).not.toContain('value');
  });

  it('does not repeat a value that a live code already uses', () => {
    const first = addAccessCode(emptyOwnerState, { name: 'Old', value: '555555' }, NOW);
    if (!first.ok) throw new Error('setup');
    const picks = [555555, 555555, 777777];
    const r = make(first.state, {}, () => picks.shift() ?? 1);
    expect(r.value).toBe('777777');
  });
});

describe('a one-time code is spent after one use (Requirement 35.12)', () => {
  it('works once; the second use is a wrong code and is counted', () => {
    const r = make(emptyOwnerState, {}, () => 246810);
    const first = check(r.state, r.value);
    expect(first.outcome.outcome).toBe('valid');
    if (first.outcome.outcome !== 'valid') return;
    const spent = markCodeSpent(r.state, first.outcome.codeId, NOW + 1000);
    const again = check(spent, r.value, NOW + 2000);
    expect(again.outcome.outcome).toBe('invalid');
    expect(again.numberState.wrongCallTimestamps).toHaveLength(1);
    expect(again.callState.wrongOnCall).toBe(1);
  });

  it('a code made to work more than once is not spent by marking', () => {
    const r = make(emptyOwnerState, { oneUse: false }, () => 135790);
    const first = check(r.state, r.value);
    if (first.outcome.outcome !== 'valid') throw new Error('should be valid');
    const after = markCodeSpent(r.state, first.outcome.codeId, NOW + 1000);
    expect(check(after, r.value, NOW + 2000).outcome.outcome).toBe('valid');
  });

  it('an expired code fails, just before the end it still works', () => {
    const r = make(emptyOwnerState, { expiresIn: '1h' }, () => 111222);
    expect(check(r.state, r.value, NOW + HOUR - 1).outcome.outcome).toBe('valid');
    expect(check(r.state, r.value, NOW + HOUR).outcome.outcome).toBe('invalid');
  });

  it('the owner can revoke it before anyone uses it', () => {
    const r = make(emptyOwnerState, {}, () => 999000);
    const revoked = revokeAccessCode(r.state, r.code.id, NOW + 10);
    if (!revoked.ok) throw new Error('setup');
    expect(check(revoked.state, r.value, NOW + 20).outcome.outcome).toBe('invalid');
  });

  it('marking an unknown id changes nothing', () => {
    const r = make();
    expect(markCodeSpent(r.state, 'nope', NOW)).toEqual(r.state);
  });
});

describe('what the desk can see (Requirement 35.13)', () => {
  it('lists name, expiry, temporary and used, never the value, hash or salt', () => {
    const r = make(emptyOwnerState, { name: 'Roofer' }, () => 314159);
    const fresh = publicCode(r.state.codes[0]!, NOW);
    expect(fresh).toMatchObject({ name: 'Roofer', temporary: true, used: false, status: 'active', expiresAt: NOW + 24 * HOUR });
    const spent = markCodeSpent(r.state, fresh.id, NOW + 5);
    const after = publicCode(spent.codes[0]!, NOW + 10);
    expect(after).toMatchObject({ used: true, status: 'used' });
    const json = JSON.stringify([fresh, after]);
    expect(json).not.toContain('314159');
    expect(json).not.toMatch(/hash|salt/);
  });
});

describe('the share line', () => {
  it('says call the number and type the code when asked, with no em dash or en dash', () => {
    const line = oneTimeShareLine('+14045550199', '482913');
    expect(line).toBe('Call +14045550199 and type 482913 when asked.');
    expect(line).not.toMatch(/[\u2013\u2014]/);
  });

  it('names the Ghost Operator number plainly when the server does not know it', () => {
    const line = oneTimeShareLine(undefined, '482913');
    expect(line).toContain('482913');
    expect(line).not.toContain('undefined');
    expect(line).not.toMatch(/[\u2013\u2014]/);
  });
});
