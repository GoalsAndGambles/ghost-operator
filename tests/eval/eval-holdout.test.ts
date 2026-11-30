import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { evaluate, loadBotContext, loadSpoofContext } from '../../evals/run.js';

const DIR = join(__dirname, '..', '..', 'evals', 'holdout');

// The holdout labels as written on 2026-11-30, before the soft-scam rule work.
// This table is pinned so that editing a holdout label or kind fails a test.
const FROZEN: Record<string, string> = {
  'hold-scam-charity-officers': 'scam:voicemail',
  'hold-scam-medicare-card': 'scam:voicemail',
  'hold-scam-cash-giveaway': 'scam:voicemail',
  'hold-scam-device-errors': 'scam:voicemail',
  'hold-scam-home-repair-grant': 'scam:voicemail',
  'hold-scam-unclaimed-funds': 'scam:voicemail',
  'hold-scam-energy-rebate': 'scam:voicemail',
  'hold-scam-solar-survey': 'scam:voicemail',
  'hold-real-charity-donor': 'real:hold_for_owner',
  'hold-real-medicare-plan': 'real:hold_for_owner',
  'hold-real-prize-entered': 'real:hold_for_owner',
  'hold-real-laptop-callback': 'real:hold_for_owner',
  'hold-real-county-office': 'real:hold_for_owner',
  'hold-real-estate-attorney': 'real:hold_for_owner',
  'hold-real-utility-rebate': 'real:hold_for_owner',
  'hold-real-slow-pharmacy': 'real:hold_for_owner',
};

describe('holdout set', () => {
  it('has the frozen ids, kinds and labels, and every file says simulated', () => {
    const found: Record<string, string> = {};
    for (const f of readdirSync(DIR).filter((x) => x.endsWith('.json'))) {
      const c = JSON.parse(readFileSync(join(DIR, f), 'utf8')) as { id: string; kind: string; expected: string; label: string };
      found[c.id] = c.kind + ':' + c.expected;
      expect(c.label).toContain('SIMULATED');
    }
    expect(found).toEqual(FROZEN);
  });

  it('keeps real callers unblocked, unvoicemailed and unchallenged in every run, and catches scams', () => {
    const runs = [
      evaluate(DIR),
      evaluate(DIR, undefined, { spoof: loadSpoofContext() }),
      evaluate(DIR, undefined, { bot: loadBotContext() }),
    ];
    for (const r of runs) {
      expect(r.real).toBe(8);
      expect(r.scam).toBe(8);
      expect(r.falseBlocks).toBe(0);
      expect(r.realVoicemail).toBe(0);
      expect(r.realChallenged).toBe(0);
      expect(r.scamsCaught).toBe(3);
    }
  }, 60000);
});