// Requirement 38.7 and 38.10: the Verdicts ring counts the same stored calls as Calls screened, and the Links checked tile
// equals the Links reviewed panel for the chosen period and the owner's day. Real modules, no browser.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildDesk, PERIOD_KEYS, type DeskEnv } from '../../src/owner/desk-stats.js';
import { emptyOwnerState, type OwnerState } from '../../src/owner/state.js';
import type { CallRecord } from '../../src/owner/calls.js';
import { renderLinksReviewed, renderOverview, renderVerdicts, whenLocal } from '../../src/web/owner/render-full.js';
import type { DashboardData } from '../../src/web/owner/render-dashboard.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const NOW = Date.parse('2026-12-02T15:00:00Z');
const ENV: DeskEnv = { push: true, email: true, liveGuardAvailable: true };

let n = 0;
function call(at: number, action: 'connect' | 'voicemail' | 'block' | 'callback' | undefined, risk: 'low' | 'medium' | 'high'): CallRecord {
  const id = 'v' + String(++n).padStart(16, '0');
  return {
    id,
    simulated: false,
    receivedAt: at,
    holdStartedAt: at,
    signals: { from: '+1404555' + String(2000 + n), stir: 'not_available' },
    recommendation: { action: 'hold_for_owner', risk, reasons: ['A reason.'] },
    transcript: [],
    status: action === undefined ? 'on_hold' : 'decided',
    ...(action === undefined ? {} : { decided: { action, at: at + 1000, source: 'owner' } }),
    telephony: { to: '+14045550199', callSid: 'CA' + n },
  } as unknown as CallRecord;
}

const RISKS = ['low', 'medium', 'high'] as const;
const ACTIONS = ['connect', 'voicemail', 'block', 'callback', undefined] as const;

describe('verdict counts (Requirement 38.7)', () => {
  it('safe, unsure and scam are counted from stored calls and add up to calls screened, for every period', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ ago: fc.integer({ min: 0, max: 45 * DAY }), action: fc.constantFrom(...ACTIONS), risk: fc.constantFrom(...RISKS) }), { maxLength: 30 }),
        fc.integer({ min: -840, max: 840 }),
        (rows, offset) => {
          const calls = rows.map((r) => call(NOW - r.ago, r.action, r.risk));
          const state: OwnerState = { ...emptyOwnerState, calls: Object.fromEntries(calls.map((c) => [c.id, c])) };
          const desk = buildDesk(state, NOW, offset, ENV);
          return PERIOD_KEYS.every((k) => {
            const p = desk.periods[k];
            return p.verdicts.safe + p.verdicts.unsure + p.verdicts.scam === p.tiles.callsScreened && p.verdicts.scam === p.tiles.scamsStopped;
          });
        },
      ),
    );
  });

  it('a blocked call is a scam, a low risk call that is not a scam is safe, a high risk call that connected is unsure', () => {
    const calls = [call(NOW - HOUR, 'block', 'low'), call(NOW - HOUR, 'connect', 'low'), call(NOW - HOUR, 'connect', 'high'), call(NOW - HOUR, 'voicemail', 'high'), call(NOW - HOUR, undefined, 'medium')];
    const state: OwnerState = { ...emptyOwnerState, calls: Object.fromEntries(calls.map((c) => [c.id, c])) };
    expect(buildDesk(state, NOW, 0, ENV).periods.today.verdicts).toEqual({ safe: 1, unsure: 2, scam: 2 });
  });

  it('the ring draws a text table with the same counts and never says a number is a person', () => {
    const calls = [call(NOW - HOUR, 'block', 'high'), call(NOW - 2 * HOUR, 'connect', 'low'), call(NOW - 3 * HOUR, 'connect', 'low')];
    const state: OwnerState = { ...emptyOwnerState, calls: Object.fromEntries(calls.map((c) => [c.id, c])) };
    const p = buildDesk(state, NOW, 0, ENV).periods.today;
    const html = renderVerdicts(p);
    expect(html).toContain('role="img"');
    expect(html).toMatch(/<th scope="row">Safe<\/th><td>2<\/td>/);
    expect(html).toMatch(/<th scope="row">Scam<\/th><td>1<\/td>/);
    expect(html).toMatch(/<th scope="row">Unsure<\/th><td>0<\/td>/);
  });
});

describe('links checked equals links reviewed (Requirement 38.10)', () => {
  // 02:00 UTC on 2 December is 21:00 on 1 December in New York (UTC-5): the same UTC day, a different owner day.
  const EARLY = Date.parse('2026-12-02T02:00:00Z');
  const checks = [
    { domain: 'a.example', verdict: 'safe' as const, kinds: [], at: EARLY - 3 * HOUR },
    { domain: 'b.example', verdict: 'scam' as const, kinds: ['tld'], at: EARLY - HOUR },
    { domain: 'c.example', verdict: 'unsure' as const, kinds: [], at: EARLY - 2 * DAY },
  ];
  const state: OwnerState = { ...emptyOwnerState, linkChecks: checks };

  it('for each period and offset the tile equals the number of rows in the panel', () => {
    for (const offset of [0, -300, 330, 840, -840]) {
      const desk = buildDesk(state, EARLY, offset, ENV);
      for (const k of PERIOD_KEYS) {
        const p = desk.periods[k];
        expect(p.links.length, `${k} at ${offset}`).toBe(p.tiles.linksChecked);
        expect(p.linksTotal).toBe(p.tiles.linksChecked);
      }
    }
  });

  it('property: tile equals panel rows (up to the 20 shown) for any set of checks, period and offset', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 40 * DAY }), { maxLength: 40 }), fc.integer({ min: -840, max: 840 }), (agos, offset) => {
        const s: OwnerState = { ...emptyOwnerState, linkChecks: agos.map((a, i) => ({ domain: 'd' + i + '.example', verdict: 'safe' as const, kinds: [], at: NOW - a })) };
        const desk = buildDesk(s, NOW, offset, ENV);
        return PERIOD_KEYS.every((k) => desk.periods[k].linksTotal === desk.periods[k].tiles.linksChecked && desk.periods[k].links.length === Math.min(20, desk.periods[k].linksTotal));
      }),
    );
  });

  it('the rendered tile and the rendered panel agree for the chosen period (New York, early evening there)', () => {
    const desk = buildDesk(state, EARLY, -300, ENV);
    const data = { log: [], callbacks: [], desk, linksReviewed: [], month: undefined } as unknown as DashboardData;
    for (const k of PERIOD_KEYS) {
      const html = renderOverview(data, k, { demo: false });
      const tileMatch = /data-stat="linksChecked">[\s\S]*?<span class="stat-num">(\d+)<\/span>/.exec(html);
      const panel = renderLinksReviewed(data, desk.periods[k]);
      const rows = (panel.match(/class="link-row"/g) ?? []).length;
      // With nothing in any period the tiles are replaced by a sentence; then the panel must have no rows either.
      if (tileMatch === null) expect(rows).toBe(0);
      else expect(rows).toBe(Number(tileMatch[1]));
    }
    // The owner's today starts at 05:00 UTC on 1 December, so both checks made 2 or 3 hours before 02:00 UTC count today.
    expect(desk.periods.today.tiles.linksChecked).toBe(2);
  });

  it('shows times in the owner time, not UTC', () => {
    expect(whenLocal(Date.parse('2026-12-02T02:00:00Z'), -300)).toBe('2026-12-01 21:00');
    expect(whenLocal(Date.parse('2026-12-02T02:00:00Z'), 0)).toBe('2026-12-02 02:00');
    expect(whenLocal(Date.parse('2026-12-02T02:00:00Z'), 330)).toBe('2026-12-02 07:30');
  });
});
