import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluateGuard } from '../../evals/run.js';

const DIR = join(__dirname, '..', '..', 'evals', 'guard');
const load = (f: string): { label: string; scripts: { id: string }[] } => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as never;

// Live call guard eval (Requirement 22.14). The scripts were written on 2026-12-01 before any guard rule was
// run. The numbers below are the honest result, pinned so a change to them is a visible decision.
describe('live call guard eval (SIMULATED)', () => {
  it('has the frozen real and scam scripts, labeled simulated, with at least 6 honest real scripts', () => {
    const real = load('real-connected.json');
    const scam = load('scam-connected.json');
    expect(real.label).toContain('SIMULATED');
    expect(scam.label).toContain('SIMULATED');
    expect(real.scripts.map((s) => s.id)).toEqual([
      'g-real-store-giftcard-order',
      'g-real-bank-last-four',
      'g-real-pharmacy-copay',
      'g-real-doctor-balance',
      'g-real-utility-payment-received',
      'g-real-delivery-verification',
      'g-real-insurance-no-wire',
      'g-real-tax-preparer',
      'g-real-friend-chat',
      'g-real-hospital-relative',
    ]);
    expect(scam.scripts.length).toBeGreaterThanOrEqual(6);
  });

  it('reports the real callers it warns, and does not hide them', () => {
    const g = evaluateGuard();
    // Every real caller from the screening sets, replayed as a connected call: nobody warned.
    expect(g.replayedReal.total).toBe(53);
    expect(g.replayedReal.warned).toBe(0);
    // The new honest scripts: 3 of 10 are still warned after one tightening. Target is 0, and it is not met.
    expect(g.newReal.total).toBe(10);
    expect(g.newReal.warnedIds).toEqual(['g-real-doctor-balance', 'g-real-delivery-verification', 'g-real-tax-preparer']);
    // Scam mid-call asks: 9 of 10, and the miss is the known blind spot.
    expect(g.scams.total).toBe(10);
    expect(g.scams.warned).toBe(9);
    expect(g.scams.warnedIds).not.toContain('g-scam-retainer-app');
  });
});
