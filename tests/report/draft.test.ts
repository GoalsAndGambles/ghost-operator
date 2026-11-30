import fc from 'fast-check';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DNC_URL,
  EMPTY_SUMMARY,
  FTC_URL,
  MAX_SUMMARY_WORDS,
  OWNER_FILES_NOTE,
  SIMULATED_BANNER,
  buildReport,
  isReportWorthy,
} from '../../src/report/draft.js';
import type { CallRecord } from '../../src/owner/calls.js';
import { makeCall, signalsArb } from '../helpers/owner-fixtures.js';

const words = fc.stringMatching(/^[A-Za-z0-9]{1,8}$/);
const sentence = fc.array(words, { maxLength: 40 }).map((w) => w.join(' '));
const turnArb = fc.record({ speaker: fc.constantFrom('operator', 'caller'), text: sentence }) as fc.Arbitrary<CallRecord['transcript'][number]>;
const callArb = fc.record({
  signals: signalsArb,
  transcript: fc.array(turnArb, { maxLength: 8 }),
  simulated: fc.boolean(),
  receivedAt: fc.integer({ min: 1_600_000_000_000, max: 2_000_000_000_000 }),
}).map((r) => makeCall({ transcript: r.transcript, simulated: r.simulated, receivedAt: r.receivedAt, holdStartedAt: r.receivedAt }, r.signals));

const callerWords = (c: CallRecord): string[] =>
  c.transcript.filter((t) => t.speaker === 'caller').flatMap((t) => t.text.split(/\s+/)).filter((w) => w !== '');

describe('buildReport', () => {
  const call = makeCall(
    {
      transcript: [
        { speaker: 'operator', text: 'OPERATORSECRET what is this about' },
        { speaker: 'caller', text: 'Your account is frozen, buy gift cards now' },
      ],
    },
    {
      stir: 'failed',
      lineType: 'voip',
      carrier: 'Sim Carrier',
      callerName: 'ACME DEBT',
      issuedIn: 'Atlanta, GA',
      ftc: { count: 5, subjects: ['x'], first: '2025-09-01', last: '2025-11-20' },
      stated: { text: 'x', pressure: ['gift cards'] },
    },
  );

  it('states the number, time with zone, rating, lookups, caller words and what was asked for', () => {
    const d = buildReport(call, 'America/New_York');
    expect(d.ftc.text).toContain('+14045550100');
    expect(d.ftc.text).toMatch(/\(America\/New_York\)/);
    expect(d.whenLocal).toMatch(/E[SD]T/);
    expect(d.ftc.text).toContain('failed verification');
    expect(d.ftc.text).toContain('may be faked');
    expect(d.ftc.text).toContain('Number issued in: Atlanta, GA');
    expect(d.ftc.text).not.toMatch(/calling from/i);
    expect(d.ftc.text).toContain('5 unverified consumer reports from 2025-09-01 to 2025-11-20');
    expect(d.ftc.text).toContain('Your account is frozen, buy gift cards now');
    expect(d.ftc.text).toContain('gift cards');
    expect(d.ftc.text).not.toContain('OPERATORSECRET');
    expect(d.dnc.text).toContain('Do Not Call complaint');
    expect(d.ftc.url).toBe(FTC_URL);
    expect(d.dnc.url).toBe(DNC_URL);
  });

  it('says the owner files it and never claims automatic filing', () => {
    const d = buildReport(call);
    expect(d.note).toBe(OWNER_FILES_NOTE);
    expect(d.note).toContain('tap to file');
    for (const t of [d.note, d.ftc.text, d.dnc.text]) {
      expect(t).not.toMatch(/automatically|has been (filed|submitted|reported)|we (filed|submitted)|was filed/i);
    }
  });

  it('falls back to UTC for a bad time zone', () => {
    expect(buildReport(call, 'Not/AZone').timeZone).toBe('UTC');
    expect(buildReport(call).timeZone).toBe('UTC');
  });

  it('leaves out lookups that were not returned and says nothing about the caller when silent', () => {
    const bare = makeCall({ transcript: [{ speaker: 'operator', text: 'Hello' }] });
    const d = buildReport(bare);
    expect(d.summary).toBe(EMPTY_SUMMARY);
    expect(d.ftc.text).not.toContain('Caller name');
    expect(d.ftc.text).not.toContain('issued in');
    expect(d.ftc.text).not.toContain('unverified');
    expect(d.ftc.text).toContain('not available');
  });

  it('labels a simulated call so it is not filed by mistake', () => {
    const d = buildReport({ ...call, simulated: true });
    expect(d.ftc.text.startsWith(SIMULATED_BANNER)).toBe(true);
    expect(d.dnc.text.startsWith(SIMULATED_BANNER)).toBe(true);
    expect(buildReport({ ...call, simulated: false }).ftc.text).not.toContain('SIMULATED');
  });

  it('property: the summary holds only the caller\'s words, at most 100, no dashes', () => {
    fc.assert(
      fc.property(callArb, (c) => {
        const d = buildReport(c);
        const allowed = new Set(callerWords(c));
        if (allowed.size === 0) {
          expect(d.summary).toBe(EMPTY_SUMMARY);
        } else {
          const out = d.summary.split(' ');
          expect(out.length).toBeLessThanOrEqual(MAX_SUMMARY_WORDS);
          for (const w of out) expect(allowed.has(w)).toBe(true);
        }
        expect(d.ftc.text).not.toMatch(/[\u2014\u2013]/);
      }),
    );
  });

  it('property: operator words never appear and every fact line has a source', () => {
    fc.assert(
      fc.property(callArb, (c) => {
        const marked = {
          ...c,
          transcript: [...c.transcript, { speaker: 'operator' as const, text: 'ZZOPERATORZZ' }],
        };
        const d = buildReport(marked, 'UTC');
        expect(d.ftc.text).not.toContain('ZZOPERATORZZ');
        const s = c.signals;
        expect(d.ftc.text.includes('Caller name')).toBe(Boolean(s.callerName));
        expect(d.ftc.text.includes('Number issued in')).toBe(Boolean(s.issuedIn));
        expect(d.ftc.text.includes('unverified consumer reports')).toBe(Boolean(s.ftc && s.ftc.count > 0));
        expect(d.ftc.text).toContain('Phone number that called: ' + s.from);
        expect(d.ftc.text).not.toMatch(/calling from/i);
        expect(d.note).toBe(OWNER_FILES_NOTE);
      }),
    );
  });

  it('property: a simulated call is always labeled and a real one never is', () => {
    fc.assert(
      fc.property(callArb, (c) => {
        const d = buildReport(c);
        expect(d.ftc.text.includes(SIMULATED_BANNER)).toBe(c.simulated);
        expect(d.dnc.text.includes(SIMULATED_BANNER)).toBe(c.simulated);
      }),
    );
  });

  it('has no code path that submits a report', () => {
    const dir = new URL('../../src/report/', import.meta.url);
    for (const f of readdirSync(dir)) {
      const src = readFileSync(new URL(f, dir), 'utf8');
      expect(src).not.toMatch(/\bfetch\s*\(|node:http|node:https|XMLHttpRequest|sendBeacon|WebSocket/);
    }
  });
});

describe('isReportWorthy', () => {
  it('offers a report for a block or a pressure tactic, never for an allow-listed or coded caller', () => {
    expect(isReportWorthy(makeCall({}, { stated: { text: 'x', pressure: ['gift cards'] } }))).toBe(true);
    expect(isReportWorthy(makeCall({}, { stir: 'failed', ftc: { count: 4, subjects: [], first: 'a', last: 'b' } }))).toBe(true);
    expect(isReportWorthy(makeCall())).toBe(false);
    expect(isReportWorthy(makeCall({}, { listMatch: 'allow', stated: { text: 'x', pressure: ['wire'] } }))).toBe(false);
    expect(isReportWorthy(makeCall({}, { accessCode: { valid: true, name: 'Mom' }, stated: { text: 'x', pressure: ['wire'] } }))).toBe(false);
  });
});
