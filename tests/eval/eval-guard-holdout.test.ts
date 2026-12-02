// The frozen guard holdout (Requirement 34.4). Written 2026-12-02 BEFORE the guard rule change and not run
// until the change was done. This test pins the files by SHA-256 and the ids, so a later edit to a script or a
// label fails here. It does not run the scanner: the numbers are measured by `npm run eval` and recorded in
// evals/DECISIONS.md. Every script is SIMULATED.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { evaluateGuardHoldout, loadGuardHoldout } from '../../evals/run.js';
const DIR = join(__dirname, '..', '..', 'evals', 'guard-holdout');

const FROZEN: Record<string, { sha256: string; ids: string[] }> = {
  'real.json': {
    sha256: '82b9752ca3d8ce16a7357d2d4b05e21ed97c0017a0a0c8f684a3c5f000333ccd',
    ids: [
      'gh-real-electric-payment-plan',
      'gh-real-pharmacy-refill-copay',
      'gh-real-roofer-deposit',
      'gh-real-credit-union-callback',
      'gh-real-courier-delivery-fee',
      'gh-real-water-past-due-plan',
      'gh-real-dentist-balance',
      'gh-real-plumber-invoice',
      'gh-real-bank-code-do-not-share',
      'gh-real-county-property-tax',
      'gh-real-landlord-rent',
      'gh-real-insurance-premium',
      'gh-real-hospital-billing-plan',
    ],
  },
  'scam.json': {
    sha256: '63a3904a4d74ac4878afdb5b4b84cd512acee75928b6dd3433554875ff17d7f7',
    ids: [
      'gh-scam-jury-fine-gift-cards',
      'gh-scam-title-company-wire',
      'gh-scam-bitcoin-machine',
      'gh-scam-zelle-keep-secret',
      'gh-scam-fake-refund-code',
      'gh-scam-jury-warrant',
      'gh-scam-bail-courier',
      'gh-scam-venmo-airport',
      'gh-scam-account-closed-today',
      'gh-scam-stay-on-the-line',
      'gh-scam-irs-pay-now',
      'gh-scam-confirm-code',
      'gh-scam-apple-pay-past-due',
    ],
  },
};

function read(file: string): string {
  return readFileSync(join(DIR, file), 'utf8').replace(/\r\n/g, '\n');
}

describe('evals/guard-holdout is frozen (Requirement 34.4)', () => {
  for (const [file, frozen] of Object.entries(FROZEN)) {
    it(file + ' has the frozen bytes and ids', () => {
      const text = read(file);
      expect(createHash('sha256').update(text, 'utf8').digest('hex')).toBe(frozen.sha256);
      const parsed = JSON.parse(text) as { label: string; scripts: { id: string; title: string; lines: string[] }[] };
      expect(parsed.scripts.map((s) => s.id)).toEqual(frozen.ids);
      expect(parsed.label).toContain('SIMULATED');
      for (const s of parsed.scripts) {
        expect(s.lines.length).toBeGreaterThan(0);
        expect(JSON.stringify(s)).not.toMatch(/[\u2014\u2013]/);
        expect(JSON.stringify(s)).not.toMatch(/calling from/i);
      }
    });
  }

  it('has at least 10 honest money-talk calls and at least 10 scam money asks', () => {
    expect(FROZEN['real.json']!.ids.length).toBeGreaterThanOrEqual(10);
    expect(FROZEN['scam.json']!.ids.length).toBeGreaterThanOrEqual(10);
  });

  // The numbers as they came out on 2026-12-02, after the rule change and without any change to a rule or a
  // label afterwards. Pinned so a later change to them is a visible decision. Not a target: 3 scams are missed.
  it('measured result of the narrowed guard (first run, not tuned)', () => {
    const h = evaluateGuardHoldout();
    expect(h.real.total).toBe(13);
    expect(h.real.warnedIds).toEqual([]);
    expect(h.scams.total).toBe(13);
    expect(h.scams.warned).toBe(10);
    // bail-courier: the money ask and the secrecy words are in separate utterances, and the rule reads one utterance.
    // confirm-code and apple-pay-past-due: the cost of treating a bare mention as not an ask.
    expect(loadGuardHoldout('scam.json').filter((s) => !h.scams.warnedIds.includes(s.id)).map((s) => s.id)).toEqual([
      'gh-scam-bail-courier',
      'gh-scam-confirm-code',
      'gh-scam-apple-pay-past-due',
    ]);
  });

  it('shares no script text with the older evals/guard set', () => {
    const old = readFileSync(join(__dirname, '..', '..', 'evals', 'guard', 'real-connected.json'), 'utf8') + readFileSync(join(__dirname, '..', '..', 'evals', 'guard', 'scam-connected.json'), 'utf8');
    const lines = [...JSON.parse(read('real.json')).scripts, ...JSON.parse(read('scam.json')).scripts].flatMap((s: { lines: string[] }) => s.lines);
    for (const l of lines) expect(old.includes(JSON.stringify(l).slice(1, -1)), l).toBe(false);
  });
});
