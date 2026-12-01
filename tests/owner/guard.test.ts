import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  MAX_GUARD_LINES,
  MAX_LINE_CHARS,
  addGuardLine,
  finishGuard,
  markNotRunning,
  respondToHit,
  startGuard,
  unansweredHits,
} from '../../src/owner/guard.js';
import { NOW } from '../helpers/owner-fixtures.js';

describe('guard record (Requirement 22)', () => {
  it('starts running and empty', () => {
    const g = startGuard(NOW);
    expect(g).toEqual({ status: 'running', startedAt: NOW, lines: [], hits: [] });
  });

  it('keeps an ordinary line and makes no hit', () => {
    const r = addGuardLine(startGuard(NOW), 'Hello there, how are you', NOW + 1);
    expect(r.hit).toBeUndefined();
    expect(r.record.lines).toHaveLength(1);
  });

  it('makes one hit for a scam ask, with the caller words, the reason and no response', () => {
    const r = addGuardLine(startGuard(NOW), 'I need you to buy gift cards and keep this between us', NOW + 5);
    expect(r.hit?.category).toBe('gift cards');
    expect(r.hit?.said).toContain('gift cards');
    expect(r.hit?.why.length).toBeGreaterThan(20);
    expect(r.hit?.response).toBeUndefined();
    expect(unansweredHits(r.record)).toHaveLength(1);
  });

  it('warns once per category, not on every sentence', () => {
    let rec = startGuard(NOW);
    const first = addGuardLine(rec, 'buy gift cards', NOW + 1);
    rec = first.record;
    const second = addGuardLine(rec, 'yes the gift cards, go now', NOW + 2);
    expect(second.hit).toBeUndefined();
    const third = addGuardLine(second.record, 'or wire the money', NOW + 3);
    expect(third.hit?.category).toBe('wire transfer');
    expect(third.record.hits).toHaveLength(2);
  });

  it('"I know this caller" mutes new warnings and changes nothing else', () => {
    const first = addGuardLine(startGuard(NOW), 'buy gift cards', NOW + 1);
    const hit = first.hit;
    if (hit === undefined) throw new Error('expected a hit');
    const known = respondToHit(first.record, hit.id, 'known', NOW + 2);
    expect(known.muted).toBe(true);
    expect(known.hits[0]?.response).toEqual({ kind: 'known', at: NOW + 2 });
    expect(known.status).toBe('running');
    const later = addGuardLine(known, 'send bitcoin', NOW + 3);
    expect(later.hit).toBeUndefined();
    expect(later.record.lines.length).toBe(known.lines.length + 1);
  });

  it('"End the call" is only recorded as the owner choice; the record does not end anything', () => {
    const first = addGuardLine(startGuard(NOW), 'buy gift cards', NOW + 1);
    const hit = first.hit;
    if (hit === undefined) throw new Error('expected a hit');
    const ended = respondToHit(first.record, hit.id, 'end', NOW + 2);
    expect(ended.hits[0]?.response?.kind).toBe('end');
    expect(ended.muted).not.toBe(true);
  });

  it('a response to an unknown hit changes nothing', () => {
    const rec = startGuard(NOW);
    expect(respondToHit(rec, 'nope', 'known', NOW)).toEqual(rec);
  });

  it('a record that is not running takes no more lines', () => {
    const stopped = markNotRunning(startGuard(NOW), 'cap_reached');
    expect(stopped.status).toBe('not_running');
    expect(stopped.notRunningWhy).toBe('cap_reached');
    const r = addGuardLine(stopped, 'buy gift cards', NOW + 1);
    expect(r.record).toEqual(stopped);
    expect(r.hit).toBeUndefined();
    expect(finishGuard(stopped).status).toBe('not_running');
  });

  it('finish keeps everything and sets finished', () => {
    const r = addGuardLine(startGuard(NOW), 'hello', NOW + 1);
    const done = finishGuard(r.record);
    expect(done.status).toBe('finished');
    expect(done.lines).toHaveLength(1);
  });

  it('caps lines and line length, and removes a spoken access code value', () => {
    let rec = startGuard(NOW);
    for (let i = 0; i < MAX_GUARD_LINES + 20; i++) rec = addGuardLine(rec, 'line ' + i, NOW + i).record;
    expect(rec.lines).toHaveLength(MAX_GUARD_LINES);
    const long = addGuardLine(startGuard(NOW), 'x'.repeat(MAX_LINE_CHARS * 3), NOW).record.lines[0]?.text ?? '';
    expect(long.length).toBeLessThanOrEqual(MAX_LINE_CHARS);
    const spoken = addGuardLine(startGuard(NOW), 'my code is maple1947 and buy gift cards', NOW);
    expect(JSON.stringify(spoken.record)).not.toContain('maple1947');
  });

  it('property: no sequence of lines ever produces a record with an end, block or call action', () => {
    fc.assert(
      fc.property(fc.array(fc.string({ maxLength: 80 }), { maxLength: 30 }), (lines) => {
        let rec = startGuard(NOW);
        lines.forEach((l, i) => {
          rec = addGuardLine(rec, l, NOW + i).record;
        });
        const json = JSON.stringify(rec);
        expect(json).not.toMatch(/"(action|decided|blocked|ended)"/);
        expect(rec.hits.every((h) => h.response === undefined)).toBe(true);
        expect(rec.status).toBe('running');
      }),
      { numRuns: 200 },
    );
  });

  it('property: a spoken access code value never lands in a line or a warning', () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z]{5,8}[0-9]{2,4}$/), fc.constantFrom('buy gift cards', 'wire the money', 'hello there'), (code, tail) => {
        const r = addGuardLine(startGuard(NOW), 'the code ' + code + ' ' + tail, NOW);
        expect(JSON.stringify(r.record).toLowerCase()).not.toContain(code.toLowerCase());
        expect(JSON.stringify(r.hit ?? {}).toLowerCase()).not.toContain(code.toLowerCase());
      }),
      { numRuns: 200 },
    );
  });
});
