import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { CAP_KINDS, DEFAULT_LIMITS, createCapTracker, limitsFromEnv } from '../../src/server/caps.js';
import { guardAvailability, getSettings, setLiveGuard } from '../../src/owner/settings.js';
import { createOwnerStore } from '../../src/server/store.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import { NOW } from '../helpers/owner-fixtures.js';

describe('guard minutes cap (Requirement 22.11)', () => {
  it('is a cap kind with a default and an environment variable', () => {
    expect(CAP_KINDS).toContain('guardMinutes');
    expect(DEFAULT_LIMITS.guardMinutes).toBe(30);
    expect(limitsFromEnv({ CAP_GUARD_MINUTES_PER_DAY: '5' }).guardMinutes).toBe(5);
    expect(limitsFromEnv({ CAP_GUARD_MINUTES_PER_DAY: 'lots' }).guardMinutes).toBe(30);
  });
  it('refuses past the limit and says the cap is hit', () => {
    const caps = createCapTracker({ ...DEFAULT_LIMITS, guardMinutes: 2 });
    expect(caps.tryConsume('guardMinutes', 1, NOW)).toBe(true);
    expect(caps.tryConsume('guardMinutes', 1, NOW)).toBe(true);
    expect(caps.tryConsume('guardMinutes', 1, NOW)).toBe(false);
    expect(caps.isHit('guardMinutes', NOW)).toBe(true);
    // The other caps are untouched.
    expect(caps.isHit('minutes', NOW)).toBe(false);
  });
  it('property: used never passes the limit', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 1, max: 5 }), { maxLength: 30 }), (amounts) => {
        const caps = createCapTracker({ ...DEFAULT_LIMITS, guardMinutes: 10 });
        for (const a of amounts) caps.tryConsume('guardMinutes', a, NOW);
        expect(caps.used('guardMinutes', NOW)).toBeLessThanOrEqual(10);
      }),
    );
  });
});

describe('live guard setting (Requirement 22.1)', () => {
  it('is off by default', () => {
    expect(getSettings(emptyOwnerState).liveGuard).toBe(false);
  });
  it('is available only when the owner setting is on AND LIVE_GUARD is the exact string true', () => {
    const on = setLiveGuard(emptyOwnerState, true);
    expect(guardAvailability(on, 'true')).toEqual({ active: true });
    expect(guardAvailability(on, undefined)).toEqual({ active: false, why: 'env_off' });
    expect(guardAvailability(on, 'TRUE')).toEqual({ active: false, why: 'env_off' });
    expect(guardAvailability(on, '1')).toEqual({ active: false, why: 'env_off' });
    expect(guardAvailability(emptyOwnerState, 'true')).toEqual({ active: false, why: 'owner_setting_off' });
  });
  it('property: any env value other than "true" is never active', () => {
    fc.assert(
      fc.property(fc.option(fc.string({ maxLength: 10 }), { nil: undefined }), fc.boolean(), (env, setting) => {
        const state = setLiveGuard(emptyOwnerState, setting);
        if (env !== 'true') expect(guardAvailability(state, env).active).toBe(false);
      }),
    );
  });
  it('survives a restart, and an old data file with no settings loads as off', () => {
    const dir = mkdtempSync(join(tmpdir(), 'go-settings-'));
    try {
      const file = join(dir, 'owner.json');
      const store = createOwnerStore(file);
      store.set(setLiveGuard(store.get(), true));
      expect(getSettings(createOwnerStore(file).get()).liveGuard).toBe(true);
      const old = join(dir, 'old.json');
      writeFileSync(old, JSON.stringify({ calls: {}, allow: [], block: [], callbacks: [], codes: [] }), 'utf8');
      expect(getSettings(createOwnerStore(old).get()).liveGuard).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
