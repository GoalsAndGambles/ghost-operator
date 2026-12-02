import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { CLAIMS, claimCounts, claimOfCall, claimOfText, filterLog, type Claim } from '../../src/owner/claims.js';
import { decisionLog } from '../../src/owner/lists.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import { addGuardLine, startGuard } from '../../src/owner/guard.js';
import { seedDemoState } from '../../src/server/demo-seed.js';
import { decide } from '../../src/engine/index.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';

function said(text: string, extra: Parameters<typeof makeCall>[1] = {}) {
  const signals = { from: '+14045550100', stir: 'not_available' as const, stated: { text, pressure: [] as string[] }, ...extra };
  return makeCall({ signals, recommendation: decide(signals), transcript: [{ speaker: 'caller', text }] });
}

describe('who they say they are, for a call', () => {
  it('reads Family from a valid access code, or kin words in what the caller said', () => {
    expect(claimOfCall(said('hello', { accessCode: { valid: true, name: 'Family', id: 'c1' } }))).toBe('family');
    expect(claimOfCall(said('Grandma, it is Tyler, please help'))).toBe('family');
    expect(claimOfCall(said('Hi Dad, I am at the airport'))).toBe('family');
  });

  it('reads Government from the engine government words and the IRS name', () => {
    expect(claimOfCall(said('There is a warrant for your arrest'))).toBe('government');
    expect(claimOfCall(said('This is the IRS about taxes owed'))).toBe('government');
  });

  it('reads Bank from the engine bank words and a bank name the engine knows', () => {
    expect(claimOfCall(said('Your account will be frozen. Suspicious activity on your card'))).toBe('bank');
    expect(claimOfCall(said('This is Chase calling about your card'))).toBe('bank');
    expect(claimOfCall(said('I am calling from Wells Fargo'.replace('Wells Fargo', 'wellsfargo')))).toBe('bank');
  });

  it('reads Delivery from a carrier name or package words', () => {
    expect(claimOfCall(said('I am calling from FedEx about a parcel'))).toBe('delivery');
    expect(claimOfCall(said('Your package could not be delivered, delivery failed'))).toBe('delivery');
  });

  it('is Unknown when nothing the engine knows is said, and never guesses from a name', () => {
    expect(claimOfCall(said('This is Maria from Peachtree Family Clinic'))).toBe('unknown');
    expect(claimOfCall(makeCall())).toBe('unknown');
  });

  it('does not match a word that only contains a brand name', () => {
    expect(claimOfCall(said('I am looking at a purchase receipt for your groups account'))).toBe('unknown');
  });

  it('changes no decision: the recommendation is the same with and without a claim', () => {
    const c = said('There is a warrant for your arrest');
    const before = JSON.stringify(c.recommendation);
    claimOfCall(c);
    expect(JSON.stringify(c.recommendation)).toBe(before);
  });

  it('property: always one of the five claims', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }), (s) => {
        expect(CLAIMS).toContain(claimOfCall(said(s)));
      }),
      { numRuns: 100 },
    );
  });
});

describe('who they say they are, for a text', () => {
  const t = (body: string) => ({ body, review: { pressure: [] as string[], domains: [] as string[] } });
  it('uses the same words', () => {
    expect(claimOfText(t('USPS: your package is held'))).toBe('delivery');
    expect(claimOfText(t('Chase: your account will be frozen'))).toBe('bank');
    expect(claimOfText(t('IRS: you owe taxes owed, a warrant'))).toBe('government');
    expect(claimOfText(t('Hi Grandma it is me'))).toBe('family');
    expect(claimOfText(t('See you at noon'))).toBe('unknown');
  });
});

describe('the decision log filter', () => {
  const entry = (callId: string, claim: Claim, warning = false) => ({ callId, claim, warning });
  const log = [entry('a', 'bank'), entry('b', 'family'), entry('c', 'bank'), entry('d', 'unknown', true), entry('e', 'delivery')];

  it('counts each claim, with All counting everything', () => {
    expect(claimCounts(log)).toEqual({ all: 5, family: 1, bank: 2, delivery: 1, government: 0, unknown: 1 });
  });

  it('shows only the chosen claim, and All shows everything', () => {
    expect(filterLog(log, 'bank').map((e) => e.callId)).toEqual(['a', 'c', 'd']);
    expect(filterLog(log, 'all').map((e) => e.callId)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('never hides a call with an unanswered warning, whatever filter is chosen', () => {
    for (const f of ['all', ...CLAIMS] as const) expect(filterLog(log, f).some((e) => e.callId === 'd'), f).toBe(true);
  });

  it('property: a warning always stays, and every other entry stays only when it matches', () => {
    const claimArb = fc.constantFrom(...CLAIMS);
    fc.assert(
      fc.property(fc.array(fc.record({ callId: fc.string({ minLength: 1, maxLength: 4 }), claim: claimArb, warning: fc.boolean() }), { maxLength: 20 }), fc.constantFrom('all' as const, ...CLAIMS), (entries, f) => {
        const shown = filterLog(entries, f);
        for (const e of entries) {
          const should = e.warning || f === 'all' || e.claim === f;
          expect(shown.includes(e)).toBe(should);
        }
      }),
      { numRuns: 100 },
    );
  });
});

describe('the decision log carries the claim and the warning', () => {
  it('adds claim and warning to each entry from the stored call', () => {
    const g = addGuardLine(startGuard(NOW), 'buy gift cards and tell nobody', NOW + 1000, false).record;
    const call = makeCall({ id: 'w', status: 'decided', decided: { action: 'connect', at: NOW + 2000, source: 'owner' }, guard: g });
    const log = decisionLog({ ...emptyOwnerState, calls: { w: call } });
    expect(log[0]).toMatchObject({ callId: 'w', claim: 'unknown', warning: true });
  });

  it('works on the demo data and classifies at least one call into each of two claims', () => {
    const log = decisionLog(seedDemoState(NOW));
    expect(log.length).toBeGreaterThan(3);
    for (const e of log) expect(CLAIMS).toContain(e.claim);
    expect(new Set(log.map((e) => e.claim)).size).toBeGreaterThanOrEqual(2);
  });
});
