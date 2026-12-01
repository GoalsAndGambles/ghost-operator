// evals/results.json holds the eval numbers the pitch page shows (Requirement 26.11, 26.12).
// It must equal what the eval computes right now, so a stale file fails the gate.
// To fix a failure run: npm run eval
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildEvalResults, RESULTS_FILE } from '../../evals/results.js';

describe('evals/results.json', () => {
  const now = buildEvalResults();

  it('equals the numbers the eval computes now', () => {
    const onDisk = JSON.parse(readFileSync(RESULTS_FILE, 'utf8')) as unknown;
    expect(onDisk, 'evals/results.json is stale. Run: npm run eval').toEqual(JSON.parse(JSON.stringify(now)));
  }, 120000);

  it('is labeled simulated and its counts agree with its own id lists', () => {
    expect(now.simulated).toBe(true);
    for (const set of now.sets) {
      for (const r of set.runs) {
        expect(r.realBlocked).toBe(r.realBlockedIds.length);
        expect(r.realVoicemail).toBe(r.realVoicemailIds.length);
        expect(r.realChallenged).toBe(r.realChallengedIds.length);
        expect(r.scamsMissed).toBe(r.missedIds.length);
        expect(r.scamsCaught + r.scamsMissed).toBe(r.scam);
        expect(r.real + r.scam).toBe(r.total);
      }
    }
    expect(now.guard.scamAsks.caught + now.guard.scamAsks.missedIds.length).toBe(now.guard.scamAsks.total);
    expect(now.guard.newReal.warned).toBe(now.guard.newReal.warnedIds.length);
  });

  it('covers the main set and all three holdouts', () => {
    expect(now.sets.map((s) => s.id)).toEqual(['main', 'holdout', 'holdout-2', 'holdout-3']);
  });
});
