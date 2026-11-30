import fc from 'fast-check';
import type { CallRecord } from '../../src/owner/calls.js';
import type { Signals, StirVerstat } from '../../src/engine/types.js';
import { decide } from '../../src/engine/index.js';

export const NOW = 1_800_000_000_000;

export function makeCall(overrides: Partial<CallRecord> = {}, signals: Partial<Signals> = {}): CallRecord {
  const s: Signals = { from: '+14045550100', stir: 'not_available', ...signals };
  return {
    id: 'call-1',
    simulated: false,
    receivedAt: NOW,
    holdStartedAt: NOW,
    signals: s,
    recommendation: decide(s),
    transcript: [
      { speaker: 'operator', text: 'May I have your name, please?' },
      { speaker: 'caller', text: 'This is Dana from the pharmacy' },
    ],
    status: 'on_hold',
    ...overrides,
  };
}

const stirArb: fc.Arbitrary<StirVerstat> = fc.constantFrom('A', 'B', 'C', 'failed', 'not_available');
const wordArb = fc.stringMatching(/^[A-Za-z0-9 ,.<>&"']{0,30}$/);

export const signalsArb: fc.Arbitrary<Signals> = fc.record(
  {
    from: fc.constant('+14045550100'),
    stir: stirArb,
    lineType: fc.constantFrom('mobile', 'landline', 'voip', 'other'),
    carrier: wordArb,
    callerName: wordArb,
    issuedIn: wordArb,
    ftc: fc.record({
      count: fc.integer({ min: 0, max: 50 }),
      subjects: fc.array(wordArb, { maxLength: 3 }),
      first: fc.constant('2025-01-01'),
      last: fc.constant('2025-06-01'),
    }),
  },
  { requiredKeys: ['from', 'stir'] },
) as fc.Arbitrary<Signals>;
