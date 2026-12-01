import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  ALERTS_PER_DAY,
  ALERTS_PER_HOUR,
  CONFIRM_TTL_MS,
  addTrusted,
  buildConfirmEmail,
  buildTrustedAlert,
  canAlert,
  confirmTrusted,
  maskNumber,
  recordAlert,
  removeTrusted,
  signTrustedToken,
  stopTrusted,
  verifyTrustedToken,
} from '../../src/owner/trusted.js';
import { emptyOwnerState, type OwnerState } from '../../src/owner/state.js';
import { NOW } from '../helpers/owner-fixtures.js';

const SECRET = 'trusted-secret-for-tests-0001';

function added(state: OwnerState = emptyOwnerState): OwnerState {
  const r = addTrusted(state, { name: 'Maria', email: 'Maria@Example.test' }, NOW, 'tc1');
  if (!r.ok) throw new Error(r.reason);
  return r.state;
}

describe('trusted contact (Requirement 23)', () => {
  it('adds one contact, pending, with a lowercased email', () => {
    const s = added();
    expect(s.trusted).toMatchObject({ id: 'tc1', name: 'Maria', email: 'maria@example.test', status: 'pending', addedAt: NOW });
  });

  it('refuses a bad name, a bad email, a display-name email, and a second contact', () => {
    expect(addTrusted(emptyOwnerState, { name: '', email: 'a@b.test' }, NOW).ok).toBe(false);
    expect(addTrusted(emptyOwnerState, { name: 'x'.repeat(61), email: 'a@b.test' }, NOW).ok).toBe(false);
    for (const email of ['nope', 'a@b', 'Maria <a@b.test>', 'a@b.test,c@d.test', 'a b@c.test', 'a@b.test\nBcc: x@y.test']) {
      expect(addTrusted(emptyOwnerState, { name: 'M', email }, NOW).ok, email).toBe(false);
    }
    const second = addTrusted(added(), { name: 'Other', email: 'o@x.test' }, NOW);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe('already_set');
  });

  it('signed links: confirm and stop work, expire, and fail when edited, for another kind, or after removal', () => {
    const s = added();
    const t = signTrustedToken('confirm', 'tc1', SECRET, NOW);
    expect(verifyTrustedToken(t, 'confirm', SECRET, NOW + 1)).toEqual({ ok: true, contactId: 'tc1' });
    expect(verifyTrustedToken(t, 'confirm', SECRET, NOW + CONFIRM_TTL_MS + 1)).toMatchObject({ ok: false, reason: 'expired' });
    expect(verifyTrustedToken(t, 'stop', SECRET, NOW + 1).ok).toBe(false);
    expect(verifyTrustedToken(t.slice(0, -2) + 'AA', 'confirm', SECRET, NOW).ok).toBe(false);
    expect(verifyTrustedToken(t, 'confirm', 'another-secret-0000000', NOW).ok).toBe(false);
    const c = confirmTrusted(s, t, SECRET, NOW + 10);
    expect(c.ok).toBe(true);
    if (c.ok) expect(c.state.trusted).toMatchObject({ status: 'confirmed', confirmedAt: NOW + 10 });
    const gone = removeTrusted(s);
    expect(confirmTrusted(gone, t, SECRET, NOW + 10).ok).toBe(false);
    // A link for an old contact does not confirm a new one added later.
    const readded = addTrusted(gone, { name: 'New', email: 'n@x.test' }, NOW, 'tc2');
    if (!readded.ok) throw new Error('should add');
    expect(confirmTrusted(readded.state, t, SECRET, NOW + 10).ok).toBe(false);
  });

  it('stop link removes the contact', () => {
    const s = added();
    const stop = signTrustedToken('stop', 'tc1', SECRET, NOW);
    const r = stopTrusted(s, stop, SECRET, NOW + 5);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.state.trusted).toBeUndefined();
  });

  it('sends nothing before confirmation, and caps alerts per hour and per day', () => {
    const pending = added();
    expect(canAlert(pending, NOW)).toBe(false);
    const c = confirmTrusted(pending, signTrustedToken('confirm', 'tc1', SECRET, NOW), SECRET, NOW);
    if (!c.ok) throw new Error('should confirm');
    let s = c.state;
    for (let i = 0; i < ALERTS_PER_HOUR; i++) {
      expect(canAlert(s, NOW + i)).toBe(true);
      s = recordAlert(s, NOW + i);
    }
    expect(canAlert(s, NOW + 100)).toBe(false);
    let t = NOW;
    let sent = ALERTS_PER_HOUR;
    while (sent < ALERTS_PER_DAY) {
      t += 61 * 60 * 1000;
      for (let i = 0; i < ALERTS_PER_HOUR && sent < ALERTS_PER_DAY; i++, sent++) s = recordAlert(s, t + i);
    }
    expect(canAlert(s, t + 61 * 60 * 1000)).toBe(false);
    expect(canAlert(s, NOW + 25 * 60 * 60 * 1000)).toBe(true);
  });

  it('masks a number to the last two digits', () => {
    expect(maskNumber('+14045550100')).toBe('+1 *** *** **00');
    expect(maskNumber('')).toBe('a hidden number');
  });

  it('the confirmation email says who added them, what they will get, and has the link and no call data', () => {
    const e = buildConfirmEmail({ contactName: 'Maria', confirmUrl: 'https://ghost.example.test/trusted/confirm?t=abc' });
    expect(e.subject).toMatch(/trusted contact/i);
    expect(e.text).toContain('https://ghost.example.test/trusted/confirm?t=abc');
    expect(e.text).toMatch(/nothing else until you confirm/i);
    expect(e.text).not.toMatch(/[\u2014\u2013]/);
  });

  it('the alert is time, masked number and one reason line, with a stop link', () => {
    const a = buildTrustedAlert({ kind: 'guard', category: 'gift cards', number: '+14045550177', at: NOW, stopUrl: 'https://ghost.example.test/trusted/stop?t=s' });
    expect(a.text).toContain('+1 *** *** **77');
    expect(a.text).toContain(new Date(NOW).toISOString().replace('T', ' ').slice(0, 16) + ' UTC');
    expect(a.text).toContain('asked for gift cards');
    expect(a.text).toContain('https://ghost.example.test/trusted/stop?t=s');
    expect(a.text).not.toContain('4045550177');
    expect(a.text.split('\n').filter((l) => l.startsWith('Why:'))).toHaveLength(1);
  });

  it('property: an alert never carries more than the time, the masked number, one fixed reason and the link', () => {
    fc.assert(
      fc.property(
        fc.constantFrom('guard', 'blocked'),
        fc.string({ maxLength: 40 }),
        fc.stringMatching(/^\+1[2-9][0-9]{9}$/),
        fc.stringMatching(/^[a-z]{6,10}[0-9]{2,4}$/),
        (kind, category, number, secretCode) => {
          // Whatever category text arrives (it could even hold a code value), only fixed wording is used.
          const a = buildTrustedAlert({ kind, category: category + ' ' + secretCode, number, at: NOW, stopUrl: 'https://x.test/trusted/stop?t=1' });
          expect(a.text).not.toContain(secretCode);
          expect(a.text).not.toContain(number.slice(2, 10));
          expect(a.subject).not.toContain(secretCode);
        },
      ),
      { numRuns: 300 },
    );
  });
});
