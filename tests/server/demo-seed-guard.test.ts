import { describe, expect, it } from 'vitest';
import { seedDemoState } from '../../src/server/demo-seed.js';
import { guardWarnings } from '../../src/owner/guard.js';
import { NOW } from '../helpers/owner-fixtures.js';

// The demo desk has no live call to act on, so its seeded guard warning must already be answered.
// Otherwise the card would show End the call and I know this caller buttons that cannot work there.
describe('demo seed and the live call guard', () => {
  it('seeds the guard scenario with its warning answered, so no demo warning waits', () => {
    const state = seedDemoState(NOW);
    const guarded = Object.values(state.calls).filter((c) => c.guard !== undefined);
    expect(guarded).toHaveLength(1);
    expect(guarded[0]?.guard?.hits.every((h) => h.response !== undefined)).toBe(true);
    expect(guardWarnings(state, NOW)).toEqual([]);
  });
});
