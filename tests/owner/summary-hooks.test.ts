import { describe, expect, it } from 'vitest';
import { buildReviewCard } from '../../src/owner/card.js';
import { decisionLog } from '../../src/owner/lists.js';
import { addCall, emptyOwnerState } from '../../src/owner/state.js';
import { allSentences, checkSummarySentence, summaryContextFor } from '../../src/owner/summary.js';
import { runSimCall, runSimText } from '../../src/server/simulator.js';
import { DEMO_CODE, SIM_SCENARIOS } from '../../src/server/sim-scenarios.js';
import { seedDemoState } from '../../src/server/demo-seed.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';

describe('plain summary hooks (Requirement 21.9)', () => {
  it('the review card carries the four-part summary', () => {
    const card = buildReviewCard(makeCall({}, { stir: 'B', issuedIn: 'Marietta, GA' }), NOW);
    expect(card.summary.found.length).toBeGreaterThan(0);
    expect(card.summary.did.length).toBeGreaterThan(0);
    expect(card.summary.should).toHaveLength(1);
    expect(card.summary.next.length).toBeGreaterThan(0);
    expect(card.summary.simulated).toBe(false);
  });

  it('a simulated call card says simulated', () => {
    const card = buildReviewCard(makeCall({ simulated: true }, { stir: 'B' }), NOW);
    expect(card.summary.simulated).toBe(true);
  });

  it('the decision log entry has a one line headline', () => {
    const call = makeCall({ status: 'decided', decided: { action: 'block', at: NOW + 1, source: 'owner' } }, { stir: 'failed' });
    const log = decisionLog(addCall(emptyOwnerState, call));
    expect(log[0]?.headline).toBe('You chose to block the caller.');
  });

  it('summaryContextFor reads the block list and the filed marks, and sharing is off', () => {
    const call = makeCall({}, { from: '+14045550100' });
    const state = { ...emptyOwnerState, block: ['+14045550100'], reportsFiled: { [call.id]: { ftc: NOW } } };
    expect(summaryContextFor(state, call)).toEqual({ sharingOn: false, numberOnBlockList: true, reportFiled: true });
    expect(summaryContextFor(emptyOwnerState, call)).toEqual({ sharingOn: false, numberOnBlockList: false, reportFiled: false });
  });

  it('every simulator call returns a plain summary, labeled simulated, with every sentence grounded and no demo code', () => {
    for (const s of SIM_SCENARIOS) {
      if (s.call === undefined) continue;
      const r = runSimCall(s.call, NOW, 'sim-sum');
      expect(r.plainSummary.simulated).toBe(true);
      expect(r.plainSummary.dropped).toBe(0);
      expect(r.plainSummary.should).toHaveLength(1);
      for (const x of allSentences(r.plainSummary)) {
        expect(checkSummarySentence(x, r.call, [DEMO_CODE])).toBe('ok');
        expect(x.text).not.toContain(DEMO_CODE);
      }
    }
  });

  it('the hard scam simulator summary names the number location the right way and the action', () => {
    const hard = SIM_SCENARIOS.find((s) => s.id === 'hard-scam')?.call;
    if (hard === undefined) throw new Error('missing');
    const r = runSimCall(hard, NOW, 'sim-hard');
    const t = allSentences(r.plainSummary).map((x) => x.text).join(' ');
    expect(t).toContain('number registered in Houston, TX');
    expect(r.plainSummary.should[0]?.text).toMatch(/tap to file the report/i);
  });

  it('a simulated text returns a plain summary too', () => {
    const r = runSimText('USPS: your package is held. Pay a $1.99 fee within 24 hours: https://bit.ly/3xYz-redeliver');
    if (!r.ok) throw new Error('should be ok');
    expect(r.value.plainSummary.subject).toBe('text');
    expect(r.value.plainSummary.simulated).toBe(true);
    expect(r.value.plainSummary.should[0]?.text).toMatch(/7726/);
  });

  it('every demo desk call has a card summary labeled simulated through the demo route logic', () => {
    const state = seedDemoState(NOW);
    for (const c of Object.values(state.calls)) {
      const card = buildReviewCard({ ...c, simulated: true }, NOW, summaryContextFor(state, c));
      expect(card.summary.simulated).toBe(true);
      expect(card.summary.dropped).toBe(0);
    }
  });
});
