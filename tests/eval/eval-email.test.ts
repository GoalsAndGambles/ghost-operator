import { describe, expect, it } from 'vitest';
import { evaluateEmails, loadEmails } from '../../evals/email.js';

// Email eval (Requirement 31.4). The emails were written on 2026-12-02 before the email flags were run. The numbers
// are the honest result, pinned so a change to them is a visible decision. Labels are never edited to fit the result.
describe('email eval (SIMULATED)', () => {
  const set = loadEmails();

  it('has at least 12 real and 12 scam emails, labelled simulated, with unique ids', () => {
    expect(set.label).toContain('SIMULATED');
    expect(set.emails.filter((e) => e.label === 'real').length).toBeGreaterThanOrEqual(12);
    expect(set.emails.filter((e) => e.label === 'scam').length).toBeGreaterThanOrEqual(12);
    expect(new Set(set.emails.map((e) => e.id)).size).toBe(set.emails.length);
    for (const e of set.emails) expect(['real', 'scam']).toContain(e.label);
  });

  it('reports real emails flagged, scams caught and scams missed, and the counts agree', () => {
    const r = evaluateEmails();
    expect(r.real + r.scam).toBe(r.total);
    expect(r.scamsCaught + r.scamsMissed).toBe(r.scam);
    expect(r.realFlagged).toBe(r.realFlaggedIds.length);
    expect(r.scamsMissed).toBe(r.missedIds.length);
  });

  it('pins the honest numbers', () => {
    const r = evaluateEmails();
    expect({ real: r.real, scam: r.scam, realFlagged: r.realFlaggedIds, missed: r.missedIds }).toEqual(PINNED);
  });
});

// Result on 2026-12-02: 2 of 14 real emails flagged (a water bill and a PayPal receipt, because they say payment),
// 13 of 15 scams caught. The two misses are soft scams with no link, no threat and no payment word.
const PINNED = {
  real: 14,
  scam: 15,
  realFlagged: ['e-real-water-bill', 'e-real-paypal-receipt'],
  missed: ['e-scam-sweepstakes-soft', 'e-scam-inheritance-soft'],
};
