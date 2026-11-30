import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { runSimCall, type SimCallInput } from '../../src/server/simulator.js';
import { SIM_SCENARIOS } from '../../src/server/sim-scenarios.js';
import { SIMULATED_BANNER } from '../../src/report/draft.js';
import { renderDecoyNote } from '../../src/web/simulator/render.js';
import { renderReportPanel } from '../../src/web/owner/render-report.js';

const NOW = 1_800_000_000_000;
const scenario = (id: string): SimCallInput => {
  const s = SIM_SCENARIOS.find((x) => x.id === id);
  if (s?.call === undefined) throw new Error('missing scenario ' + id);
  return s.call;
};

// The hard scam sends a payment scare and failed caller ID with FTC reports.
const hard = scenario('hard-scam');

describe('simulator result: report draft and decoy note', () => {
  it('a hard scam gets a labeled report draft and a decoy would engage note', () => {
    const r = runSimCall(hard, NOW);
    expect(r.report).toBeDefined();
    expect(r.report?.simulated).toBe(true);
    expect(r.report?.ftc.text.startsWith(SIMULATED_BANNER)).toBe(true);
    expect(r.report?.ftc.text).toContain(hard.number);
    expect(r.report?.note).toContain('tap to file');
    expect(r.decoy.wouldEngage).toBe(true);
    expect(r.decoy.note).toContain('Decoy would engage');
    expect(r.decoy.note).toContain('No call is placed');
  });

  it('the report only holds the simulated caller\'s words and lookups', () => {
    const r = runSimCall(hard, NOW);
    const text = r.report?.ftc.text ?? '';
    for (const line of r.steps.filter((s) => s.who === 'operator')) {
      expect(text).not.toContain(line.text);
    }
    expect(text).not.toMatch(/calling from/i);
  });

  it('a valid access code gets no report and no decoy', () => {
    const r = runSimCall(scenario('valid-code'), NOW);
    expect(r.report).toBeUndefined();
    expect(r.decoy.wouldEngage).toBe(false);
  });

  it('a real-sounding caller gets no decoy', () => {
    const r = runSimCall(scenario('real-sounding'), NOW);
    expect(r.decoy.wouldEngage).toBe(false);
    expect(r.decoy.note).toContain('would not engage');
  });

  it('property: whenever a decoy would engage, the rules sent the call to voicemail or block, and a report exists', () => {
    const ans = fc.constantFrom('', 'Hello', 'Your account is frozen, pay now', 'buy gift cards', 'IRS arrest warrant', 'I am the pharmacy');
    fc.assert(
      fc.property(
        fc.constantFrom('A', 'B', 'failed', 'not_available') as fc.Arbitrary<'A' | 'B' | 'failed' | 'not_available'>,
        fc.integer({ min: 0, max: 8 }),
        ans,
        ans,
        fc.boolean(),
        fc.boolean(),
        (stir, ftcCount, reason, name, network, withCode) => {
          const input: SimCallInput = {
            number: '+14045550123',
            lookups: { available: true, stir, ftcCount },
            answers: { name, target: '', reason, source: '', callback: '' },
            codeAttempts: withCode ? ['maple1947'] : [],
            networkFlagged: network,
          };
          const r = runSimCall(input, NOW);
          if (r.decoy.wouldEngage) {
            expect(['voicemail', 'block']).toContain(r.decision.action);
            expect(r.report).toBeDefined();
            expect(withCode).toBe(false);
          }
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('simulator HTML', () => {
  it('shows the decoy note and a report panel with no official link and no mark button', () => {
    const r = runSimCall(hard, NOW);
    const note = renderDecoyNote(r);
    expect(note).toContain('Decoy mode: would engage');
    expect(note).toContain('Simulated.');
    const panel = renderReportPanel(r.report!, {}, { allowMarkFiled: false });
    expect(panel).toContain('Report ready, tap to file');
    expect(panel).toContain('Simulated.');
    expect(panel).not.toContain('href=');
    expect(panel).not.toContain('data-mark-filed');
    expect(panel).not.toMatch(/automatically|has been filed/i);
  });
});
