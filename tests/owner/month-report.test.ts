import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { MONTH_DAYS, buildMonthReport } from '../../src/owner/month-report.js';
import { emptyOwnerState, type OwnerState } from '../../src/owner/state.js';
import { addGuardLine, startGuard } from '../../src/owner/guard.js';
import type { TextRecord } from '../../src/owner/texts.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';

const DAY = 24 * 60 * 60 * 1000;

function withCalls(...calls: ReturnType<typeof makeCall>[]): OwnerState {
  return { ...emptyOwnerState, calls: Object.fromEntries(calls.map((c) => [c.id, c])) };
}

function guardWith(lines: string[], at: number) {
  let rec = startGuard(at);
  for (const l of lines) rec = addGuardLine(rec, l, at + 1000, false).record;
  return rec;
}

function textWith(id: string, at: number, kinds: string[]): TextRecord {
  return {
    id, receivedAt: at, from: '+14045550100', body: 'x',
    review: { domains: [], phones: [], pressure: [], flags: kinds.map((k) => ({ id: k, text: k })), suspicious: kinds.length > 0 },
    lookupFlags: [], numbersInText: [], blocked: false, stop: false, suspicious: kinds.length > 0, reply: { status: 'not_sent' },
  };
}

describe('the monthly report', () => {
  it('says zero in plain words for an empty store and invents nothing', () => {
    const r = buildMonthReport(emptyOwnerState, NOW);
    expect(r).toMatchObject({ callsAnswered: 0, scamsStopped: 0, warnings: 0, linksChecked: 0, sitesApproved: 0, topFlags: [] });
    const t = r.lines.map((l) => l.text).join(' ');
    expect(t).toContain('answered no calls');
    expect(t).toContain('No scam calls were stopped');
    expect(t).toContain('No warnings');
    expect(t).toContain('No links were checked');
    expect(r.flagsLine).toBe('No red flags were seen this month.');
  });

  it('counts calls in the last 30 days only, and never simulated calls', () => {
    const s = withCalls(
      makeCall({ id: 'a', receivedAt: NOW - 5 * DAY }),
      makeCall({ id: 'b', receivedAt: NOW - (MONTH_DAYS - 1) * DAY }),
      makeCall({ id: 'old', receivedAt: NOW - (MONTH_DAYS + 5) * DAY }),
      makeCall({ id: 'sim', receivedAt: NOW - DAY, simulated: true }),
    );
    expect(buildMonthReport(s, NOW).callsAnswered).toBe(2);
  });

  it('counts a blocked call and a high risk call that did not connect as stopped scams, not a connected one', () => {
    const blocked = makeCall({ id: 'blk', status: 'decided', decided: { action: 'block', at: NOW - DAY, source: 'owner' } }, { stir: 'failed' });
    const high = makeCall({ id: 'hi', status: 'decided', decided: { action: 'voicemail', at: NOW - DAY, source: 'rules' }, recommendation: { action: 'voicemail', risk: 'high', reasons: [] } });
    const connected = makeCall({ id: 'con', status: 'decided', decided: { action: 'connect', at: NOW - DAY, source: 'owner' }, recommendation: { action: 'connect', risk: 'high', reasons: [] } });
    const waiting = makeCall({ id: 'wait' });
    const r = buildMonthReport(withCalls(blocked, high, connected, waiting), NOW);
    expect(r.scamsStopped).toBe(2);
    expect(r.callsAnswered).toBe(4);
  });

  it('counts warnings during calls from the stored guard hits and failed family phrases', () => {
    const g = guardWith(['You need to buy gift cards today', 'and do not tell anyone about this'], NOW - 2 * DAY);
    const hits = g.hits.length;
    expect(hits).toBeGreaterThan(0);
    const phrase = makeCall({ id: 'ph' }, { familyPhrase: { outcome: 'failed' } });
    const passed = makeCall({ id: 'ok' }, { familyPhrase: { outcome: 'passed' } });
    const r = buildMonthReport(withCalls(makeCall({ id: 'g', guard: g, receivedAt: NOW - 2 * DAY }), phrase, passed), NOW);
    expect(r.warnings).toBe(hits + 1);
  });

  it('counts links checked and sites approved in the window, and the top three red flags by count', () => {
    const state: OwnerState = {
      ...emptyOwnerState,
      linkChecks: [
        { domain: 'a.example', verdict: 'scam', kinds: ['lookalike', 'tld'], at: NOW - DAY },
        { domain: 'b.example', verdict: 'unsure', kinds: ['shortener'], at: NOW - 2 * DAY },
        { domain: 'old.example', verdict: 'scam', kinds: ['lookalike'], at: NOW - 60 * DAY },
      ],
      approvedSites: [{ domain: 'ok-site.com', at: NOW - 3 * DAY }, { domain: 'older.com', at: NOW - 90 * DAY }],
      texts: {
        t1: textWith('t1', NOW - DAY, ['pressure', 'lookalike:x']),
        t2: textWith('t2', NOW - DAY, ['pressure', 'urgency']),
        t3: textWith('t3', NOW - DAY, ['pressure']),
        t4: textWith('t4', NOW - 50 * DAY, ['urgency', 'urgency', 'urgency']),
      },
    };
    const r = buildMonthReport(state, NOW);
    expect(r.linksChecked).toBe(2);
    expect(r.sitesApproved).toBe(1);
    expect(r.topFlags).toHaveLength(3);
    expect(r.topFlags[0]).toEqual({ label: 'Asked for money or used pressure', count: 3 });
    // lookalike appears twice (a text and a link check), urgency once in the window.
    expect(r.topFlags[1]).toEqual({ label: 'Lookalike website names', count: 2 });
    expect(r.topFlags.map((f) => f.count)).toEqual([...r.topFlags.map((f) => f.count)].sort((a, b) => b - a));
  });

  it('writes one plain sentence per count, with the right singular and plural', () => {
    const one = buildMonthReport({ ...withCalls(makeCall({ id: 'a', receivedAt: NOW - DAY })), linkChecks: [{ domain: 'a.example', verdict: 'safe', kinds: [], at: NOW - DAY }] }, NOW);
    const t = one.lines.map((l) => l.text).join(' ');
    expect(t).toContain('answered 1 call ');
    expect(t).toContain('1 link was checked');
    const many = buildMonthReport(withCalls(makeCall({ id: 'a' }), makeCall({ id: 'b' })), NOW);
    expect(many.lines[0]?.text).toContain('answered 2 calls');
  });

  it('property: every number in the sentences is a count taken from the store', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 60 }), { maxLength: 12 }), fc.array(fc.integer({ min: 0, max: 60 }), { maxLength: 12 }), (callDays, checkDays) => {
        const calls = callDays.map((d, i) => makeCall({ id: 'c' + i, receivedAt: NOW - d * DAY }));
        const state: OwnerState = {
          ...withCalls(...calls),
          linkChecks: checkDays.map((d, i) => ({ domain: 'd' + i + '.example', verdict: 'safe' as const, kinds: [], at: NOW - d * DAY })),
        };
        const r = buildMonthReport(state, NOW);
        expect(r.callsAnswered).toBe(callDays.filter((d) => d < MONTH_DAYS).length);
        expect(r.linksChecked).toBe(checkDays.filter((d) => d < MONTH_DAYS).length);
        const allowed = new Set([r.callsAnswered, r.scamsStopped, r.warnings, r.linksChecked, r.sitesApproved, MONTH_DAYS]);
        for (const l of r.lines) for (const n of l.text.match(/\d+/g) ?? []) expect(allowed.has(Number(n)), l.text).toBe(true);
      }),
      { numRuns: 60 },
    );
  });

  it('uses no em dash', () => {
    const r = buildMonthReport(emptyOwnerState, NOW);
    expect(JSON.stringify(r)).not.toContain('\u2014');
  });
});
