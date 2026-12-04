// Plain relative times for lists (Requirement 45.6): "Today 3:24 AM", "Yesterday 11:09 PM", never a raw timestamp.
import { describe, expect, it } from 'vitest';
import { relativeWhen } from '../../src/web/owner/when.js';

const at = (iso: string): number => Date.parse(iso);

describe('relativeWhen', () => {
  const now = at('2026-12-05T15:00:00Z');

  it('says Today with a 12 hour clock, and AM and PM correctly', () => {
    expect(relativeWhen(at('2026-12-05T03:24:00Z'), undefined, now)).toBe('Today 3:24 AM UTC');
    expect(relativeWhen(at('2026-12-05T12:05:00Z'), undefined, now)).toBe('Today 12:05 PM UTC');
    expect(relativeWhen(at('2026-12-05T00:09:00Z'), undefined, now)).toBe('Today 12:09 AM UTC');
    expect(relativeWhen(at('2026-12-05T23:59:00Z'), undefined, at('2026-12-05T23:59:30Z'))).toBe('Today 11:59 PM UTC');
  });

  it('says Yesterday for the day before, in the owner\'s own day', () => {
    expect(relativeWhen(at('2026-12-04T23:09:00Z'), undefined, now)).toBe('Yesterday 11:09 PM UTC');
    // 02:00 UTC on the 5th is still the evening of the 4th for an owner five hours west of UTC.
    expect(relativeWhen(at('2026-12-05T02:00:00Z'), -300, at('2026-12-05T15:00:00Z'))).toBe('Yesterday 9:00 PM');
  });

  it('uses the month and day for older calls, with no raw timestamp', () => {
    const t = relativeWhen(at('2026-12-01T03:24:00Z'), -300, now);
    expect(t).toBe('Nov 30, 10:24 PM');
    expect(t).not.toMatch(/\d{4}-\d{2}/);
  });

  it('only says UTC when no owner offset is known', () => {
    expect(relativeWhen(at('2026-12-05T03:24:00Z'), undefined, now)).toBe('Today 3:24 AM UTC');
    expect(relativeWhen(at('2026-12-05T03:24:00Z'), undefined, now)).toBe('Today 3:24 AM UTC');
    expect(relativeWhen(at('2026-12-05T08:24:00Z'), -300, now)).toBe('Today 3:24 AM');
  });

  it('never throws and never returns an empty string for any time', () => {
    for (const ms of [0, 1, now, now + 86_400_000 * 40, -86_400_000]) expect(relativeWhen(ms, 0, now).length).toBeGreaterThan(3);
  });
});
