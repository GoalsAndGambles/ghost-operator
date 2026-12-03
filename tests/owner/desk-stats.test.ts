// Requirement 37.4, 37.9 to 37.12, 37.16, 37.17: every number on the desk is counted on the server from stored data, so
// both views show the same numbers. Pure module, real code.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildDesk, protectionLevel, type DeskEnv } from '../../src/owner/desk-stats.js';
import { buildMonthReport } from '../../src/owner/month-report.js';
import { noteWrongEntry, notePause } from '../../src/owner/code-events.js';
import { applySetting } from '../../src/owner/settings.js';
import { addAccessCode, addToList, makeOneTimeCode } from '../../src/owner/lists.js';
import { setFamilyPhrase } from '../../src/owner/family-phrase.js';
import { emptyOwnerState, type OwnerState } from '../../src/owner/state.js';
import type { CallRecord } from '../../src/owner/calls.js';
import type { TextRecord } from '../../src/owner/texts.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
// 15:00 UTC on 2 December 2026.
const NOW = Date.parse('2026-12-02T15:00:00Z');
const ENV: DeskEnv = { push: true, email: true, liveGuardAvailable: true };

let n = 0;
function call(over: { at: number; action?: 'connect' | 'voicemail' | 'block' | 'callback'; risk?: 'low' | 'medium' | 'high'; city?: string; state?: string; simulated?: boolean }): CallRecord {
  const id = 'c' + String(++n).padStart(16, '0');
  return {
    id,
    simulated: over.simulated === true,
    receivedAt: over.at,
    holdStartedAt: over.at,
    signals: { from: '+1404555' + String(1000 + n), stir: 'not_available' },
    recommendation: { action: 'hold_for_owner', risk: over.risk ?? 'medium', reasons: ['A reason.'] },
    transcript: [],
    status: over.action === undefined ? 'on_hold' : 'decided',
    ...(over.action === undefined ? {} : { decided: { action: over.action, at: over.at + 1000, source: 'owner' } }),
    telephony: { to: '+14045550199', callSid: 'CA' + n, ...(over.city === undefined ? {} : { fromCity: over.city }), ...(over.state === undefined ? {} : { fromState: over.state }) },
  } as unknown as CallRecord;
}
function text(at: number, suspicious: boolean): TextRecord {
  return { id: 'SM' + String(++n).padStart(10, '0'), receivedAt: at, from: '+14155550123', body: 'x', review: { flags: [], domains: [], suspicious }, lookupFlags: [], numbersInText: [], blocked: false, stop: false, suspicious, reply: { status: 'not_sent' } } as unknown as TextRecord;
}
function stateWith(calls: CallRecord[], texts: TextRecord[] = []): OwnerState {
  return {
    ...emptyOwnerState,
    calls: Object.fromEntries(calls.map((c) => [c.id, c])),
    texts: Object.fromEntries(texts.map((t) => [t.id, t])),
  };
}

describe('the tiles for each period', () => {
  const calls = [
    call({ at: NOW - 2 * HOUR, action: 'connect', city: 'Atlanta', state: 'GA' }),
    call({ at: NOW - 3 * HOUR, action: 'voicemail', city: 'Atlanta', state: 'GA' }),
    call({ at: NOW - 4 * HOUR, action: 'block', risk: 'high', city: 'Forney', state: 'TX' }),
    call({ at: NOW - 5 * HOUR }),
    call({ at: NOW - 2 * DAY, action: 'connect' }),
    call({ at: NOW - 10 * DAY, action: 'block', risk: 'high', city: 'Forney', state: 'TX' }),
    call({ at: NOW - 40 * DAY, action: 'connect' }),
    call({ at: NOW - HOUR, action: 'connect', simulated: true }),
  ];
  let state: OwnerState = stateWith(calls, [text(NOW - HOUR, true), text(NOW - HOUR, false), text(NOW - 3 * DAY, true)]);
  state = { ...state, linkChecks: [{ domain: 'a.example', verdict: 'safe', kinds: [], at: NOW - HOUR }, { domain: 'b.example', verdict: 'scam', kinds: ['tld'], at: NOW - 5 * DAY }] };
  state = noteWrongEntry(noteWrongEntry(state, NOW - 2 * HOUR), NOW - 6 * DAY);
  state = notePause(state, NOW - 2 * HOUR, HOUR);
  const desk = buildDesk(state, NOW, 0, ENV);

  it('today counts only real calls since midnight in the owner time zone', () => {
    expect(desk.periods.today.tiles).toEqual({
      callsScreened: 4, rangThrough: 1, voicemail: 1, scamsStopped: 1, textsFlagged: 1, linksChecked: 1, wrongCodeEntries: 1, codePauses: 1,
    });
  });

  it('7 days and 30 days widen the window and never count simulated calls', () => {
    expect(desk.periods.d7.tiles).toMatchObject({ callsScreened: 5, rangThrough: 2, voicemail: 1, scamsStopped: 1, textsFlagged: 2, linksChecked: 2, wrongCodeEntries: 2 });
    expect(desk.periods.d30.tiles).toMatchObject({ callsScreened: 6, scamsStopped: 2 });
  });

  it('the 30 day tiles equal the monthly report', () => {
    const month = buildMonthReport(state, NOW);
    expect(desk.periods.d30.tiles.callsScreened).toBe(month.callsAnswered);
    expect(desk.periods.d30.tiles.scamsStopped).toBe(month.scamsStopped);
    expect(desk.periods.d30.tiles.linksChecked).toBe(month.linksChecked);
  });

  it('the time zone moves the day line: 15:00 UTC is already tomorrow in the far east and still today in the far west', () => {
    const early = call({ at: Date.parse('2026-12-02T02:00:00Z'), action: 'connect' });
    const s = stateWith([early]);
    expect(buildDesk(s, NOW, 0, ENV).periods.today.tiles.callsScreened).toBe(1);
    // UTC-5 (minus 300): midnight is 05:00 UTC, so a call at 02:00 UTC was yesterday.
    expect(buildDesk(s, NOW, -300, ENV).periods.today.tiles.callsScreened).toBe(0);
  });

  it('property: tiles never exceed the calls stored, and the outcome counts add up', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: 0, max: 35 * DAY }), fc.constantFrom('connect', 'voicemail', 'block', 'callback', undefined)), { maxLength: 40 }),
        (items) => {
          const s = stateWith(items.map(([ago, action]) => call({ at: NOW - ago, action })));
          const d = buildDesk(s, NOW, 0, ENV);
          return (['today', 'd7', 'd30'] as const).every((k) => {
            const t = d.periods[k].tiles;
            const chart = d.periods[k].chart.reduce((a, day) => a + day.rangThrough + day.voicemail + day.blocked + day.other, 0);
            return t.callsScreened <= items.length && t.rangThrough + t.voicemail <= t.callsScreened && chart === t.callsScreened;
          });
        },
      ),
    );
  });
});

describe('the activity chart and where calls came from', () => {
  const calls = [
    call({ at: NOW - HOUR, action: 'connect', city: 'Atlanta', state: 'GA' }),
    call({ at: NOW - 2 * HOUR, action: 'block', city: 'Atlanta', state: 'GA' }),
    call({ at: NOW - 3 * HOUR, action: 'voicemail' }),
    call({ at: NOW - 2 * DAY, action: 'callback', city: 'Forney', state: 'TX' }),
  ];
  const desk = buildDesk(stateWith(calls), NOW, 0, ENV);

  it('has one entry for each day of the period, with the outcomes split', () => {
    const week = desk.periods.d7.chart;
    expect(week).toHaveLength(7);
    const today = week[week.length - 1];
    expect(today).toMatchObject({ day: '2026-12-02', rangThrough: 1, voicemail: 1, blocked: 1, other: 0 });
    expect(week.find((d) => d.day === '2026-11-30')).toMatchObject({ other: 1 });
  });

  it('lists the city and state Twilio reports with counts, and counts unknown on its own row', () => {
    expect(desk.periods.d7.where).toEqual([
      { place: 'Atlanta, GA', count: 2 },
      { place: 'Forney, TX', count: 1 },
      { place: 'unknown', count: 1 },
    ]);
  });

  it('a call with only a state, or only a city, is not called unknown and never says where anyone is', () => {
    const s = stateWith([call({ at: NOW - HOUR, action: 'connect', state: 'TX' }), call({ at: NOW - HOUR, action: 'connect', city: 'Forney' })]);
    const where = buildDesk(s, NOW, 0, ENV).periods.today.where.map((w) => w.place);
    expect(where).toEqual(expect.arrayContaining(['city unknown, TX', 'Forney, state unknown']));
    expect(JSON.stringify(desk).toLowerCase()).not.toContain('calling from');
  });
});

describe('plain empty states and the status line (Requirement 37.4, 37.17)', () => {
  it('says "No calls today." and flags every period as empty when nothing is stored', () => {
    const desk = buildDesk(emptyOwnerState, NOW, 0, ENV);
    expect(desk.status).toBe('No calls today.');
    for (const k of ['today', 'd7', 'd30'] as const) {
      expect(desk.periods[k].empty).toBe(true);
      expect(desk.periods[k].emptyText).toMatch(/^No calls/);
      expect(desk.periods[k].where).toEqual([]);
    }
  });

  it('builds the line from stored data only', () => {
    const s = stateWith([
      call({ at: NOW - HOUR, action: 'connect' }),
      call({ at: NOW - 2 * HOUR, action: 'voicemail' }),
      call({ at: NOW - 3 * HOUR, action: 'block', risk: 'high' }),
      call({ at: NOW - 4 * HOUR, action: 'voicemail' }),
    ]);
    expect(buildDesk(s, NOW, 0, ENV).status).toBe('You are protected. Today: 4 calls screened, 1 scam stopped.');
    const one = stateWith([call({ at: NOW - HOUR, action: 'connect' })]);
    expect(buildDesk(one, NOW, 0, ENV).status).toBe('You are protected. Today: 1 call screened, no scams stopped.');
  });

  it('never counts calls from other days in the status line', () => {
    const s = stateWith([call({ at: NOW - 2 * DAY, action: 'connect' })]);
    expect(buildDesk(s, NOW, 0, ENV).status).toBe('No calls today.');
  });
});

describe('protection level (Requirement 37.10)', () => {
  const codeIn = (s: OwnerState, value: string, format: 'legacy' | 'new'): OwnerState => {
    const r = addAccessCode(s, { name: 'Family', value }, NOW, undefined, format);
    if (!r.ok) throw new Error('setup failed');
    return r.state;
  };
  const best = (): OwnerState => {
    let s = codeIn(emptyOwnerState, '493827', 'new');
    const p = setFamilyPhrase(s, { question: 'What was the name of our first dog?', answer: 'Biscuit' }, NOW);
    if (!p.ok) throw new Error('setup failed');
    s = p.state;
    const a = addToList(s, 'allow', '+14045550111');
    if (!a.ok) throw new Error('setup failed');
    s = a.state;
    const off = applySetting(s, 'linkAutoOpen', false);
    if (!off.ok) throw new Error('setup failed');
    return off.state;
  };

  it('is A when every one of the six checks holds', () => {
    const level = protectionLevel(best(), NOW, ENV);
    expect(level.letter).toBe('A');
    expect(level.items).toHaveLength(6);
    expect(level.items.every((i) => i.ok)).toBe(true);
  });

  it('is F for a fresh owner with nothing set, and says what raises it', () => {
    const level = protectionLevel(emptyOwnerState, NOW, { push: false, email: false, liveGuardAvailable: false });
    expect(level.letter).toBe('F');
    expect(level.items.filter((i) => !i.ok).every((i) => i.help.length > 10)).toBe(true);
    expect(level.measures).toMatch(/only reads your own settings/);
    expect(level.measures).toMatch(/does not count calls/);
  });

  it('an old 4 digit code lowers it, and a one-time code of 6 digits does not', () => {
    const old = codeIn(best(), 'maple1947', 'legacy');
    expect(protectionLevel(old, NOW, ENV).items.find((i) => i.id === 'no-old-codes')?.ok).toBe(false);
    expect(protectionLevel(old, NOW, ENV).letter).toBe('C');
    const otc = makeOneTimeCode(best(), { name: 'Roofer' }, NOW);
    if (!otc.ok) throw new Error('setup failed');
    expect(protectionLevel(otc.state, NOW, ENV).letter).toBe('A');
  });

  it('turning codes off, the phrase off, or alerts off each lowers it', () => {
    const offs = ['codesOn', 'familyPhraseOn', 'pushAlerts'] as const;
    for (const key of offs) {
      const r = applySetting(best(), key, false);
      if (!r.ok) throw new Error('setup failed');
      const withSubs = { ...r.state, pushSubscriptions: [] };
      expect(protectionLevel(withSubs, NOW, { push: true, email: false, liveGuardAvailable: true }).letter).not.toBe('A');
    }
  });

  it('property: the letter never changes with the calls, texts or checks stored', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 40 * DAY }), { maxLength: 30 }), fc.boolean(), (ages, withTexts) => {
        const base = best();
        const busy: OwnerState = {
          ...base,
          calls: Object.fromEntries(ages.map((ago) => call({ at: NOW - ago, action: 'block', risk: 'high' })).map((c) => [c.id, c])),
          texts: withTexts ? Object.fromEntries(ages.map((ago) => text(NOW - ago, true)).map((t) => [t.id, t])) : {},
        };
        return protectionLevel(busy, NOW, ENV).letter === protectionLevel(base, NOW, ENV).letter;
      }),
      { numRuns: 25 },
    );
  });
});

describe('text rules for the desk', () => {
  it('no em dash and never "calling from" anywhere in the desk numbers', () => {
    const s = stateWith([call({ at: NOW - HOUR, action: 'connect', city: 'Atlanta', state: 'GA' })]);
    const all = JSON.stringify(buildDesk(s, NOW, 0, ENV));
    expect(all).not.toMatch(/[\u2013\u2014]/);
    expect(all.toLowerCase()).not.toContain('calling from');
  });
});
