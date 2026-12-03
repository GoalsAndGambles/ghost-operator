// Requirement 37.16: wrong code entries and code pauses are kept in the owner file, so the desk can count them.
import { afterEach, describe, expect, it } from 'vitest';
import { buildDesk } from '../../src/owner/desk-stats.js';
import { START, Phone, startHarness, type Harness } from '../helpers/voice-sim.js';

const HOUR = 60 * 60 * 1000;
const harnesses: Harness[] = [];
afterEach(async () => {
  for (const h of harnesses.splice(0)) await h.close();
});
let n = 0;

describe('code events', () => {
  it('count every checked wrong entry and each pause start, and the desk tiles agree', async () => {
    const h = await startHarness({ codes: [{ name: 'Dana', value: '493827' }] });
    harnesses.push(h);
    for (let i = 0; i < 12; i += 1) {
      const p = new Phone(h, '+1404556' + String(7000 + ++n));
      await p.ring();
      await p.digits('000000');
    }
    const events = h.store.get().codeEvents;
    // 10 checked entries; the 2 after the pause started were not checked, so they are not counted.
    expect(events?.wrong).toHaveLength(10);
    expect(events?.pauses).toEqual([{ at: START, pauseMs: HOUR }]);
    const desk = buildDesk(h.store.get(), START + 1000, 0, { push: false, email: false, liveGuardAvailable: false });
    expect(desk.periods.today.tiles.wrongCodeEntries).toBe(10);
    expect(desk.periods.today.tiles.codePauses).toBe(1);
    expect(JSON.stringify(events)).not.toContain('+1404');
  });

  it('a right code adds nothing', async () => {
    const h = await startHarness({ codes: [{ name: 'Dana', value: '493827' }] });
    harnesses.push(h);
    const p = new Phone(h, '+14045561234');
    await p.ring();
    await p.digits('493827');
    expect(h.store.get().codeEvents).toBeUndefined();
  });
});
