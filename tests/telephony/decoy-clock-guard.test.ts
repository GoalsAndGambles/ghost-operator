import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

// Guard against clock mixing: rerun the decoy tests with the system date moved days past the harness date.
// If a test (or the app) mixes Date.now() with the harness clock on a day-based cap, the rerun fails.
describe('decoy tests do not depend on the real date', () => {
  it.each([1, 40])('pass with the system date %i days after the harness date', (days) => {
    const run = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', 'tests/telephony/decoy.test.ts'], {
      env: { ...process.env, GHOST_FAKE_DAYS_LATER: String(days) },
      encoding: 'utf8',
      timeout: 110_000,
    });
    expect(run.stdout + run.stderr).toContain('passed');
    expect(run.status).toBe(0);
  }, 120_000);
});
