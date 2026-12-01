// The pitch player is a pure state machine (Requirement 26.2 to 26.5). Property tests cover the
// "always" and "never" rules: it never advances without Play, never ticks under reduced motion,
// and never leaves the scene range.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { back, initialState, jump, next, restart, setReduced, start, tick, togglePlay, totalElapsedMs, type PlayerState } from '../../src/web/pitch/player.js';
import { SCENES, TOTAL_MS } from '../../src/web/pitch/scenes.js';

const LAST = SCENES.length - 1;

describe('pitch player', () => {
  it('starts on the poster: nothing plays and nothing ticks until Play', () => {
    const s = initialState(false);
    expect(s).toEqual({ index: -1, elapsedMs: 0, playing: false, reduced: false });
    expect(tick(s, 60_000)).toEqual(s);
  });

  it('Play starts scene 1 and plays', () => {
    const s = start(initialState(false));
    expect(s).toMatchObject({ index: 0, elapsedMs: 0, playing: true });
  });

  it('reduced motion: Play shows scene 1 but never plays or ticks', () => {
    const s = start(initialState(true));
    expect(s).toMatchObject({ index: 0, playing: false, reduced: true });
    expect(tick(s, 10 * TOTAL_MS)).toEqual(s);
    expect(togglePlay(s)).toEqual(s);
  });

  it('a tick moves through a scene and into the next one', () => {
    let s = start(initialState(false));
    const first = SCENES[0]?.durationMs ?? 0;
    s = tick(s, first - 1);
    expect(s).toMatchObject({ index: 0, elapsedMs: first - 1 });
    s = tick(s, 1);
    expect(s).toMatchObject({ index: 1, elapsedMs: 0, playing: true });
    s = tick(s, 500);
    expect(s).toMatchObject({ index: 1, elapsedMs: 500 });
  });

  it('pausing stops time, and playing again continues', () => {
    let s = tick(start(initialState(false)), 3000);
    s = togglePlay(s);
    expect(s.playing).toBe(false);
    expect(tick(s, 5000)).toEqual(s);
    s = togglePlay(s);
    expect(s.playing).toBe(true);
    expect(tick(s, 1000).elapsedMs).toBe(4000);
  });

  it('the last scene ends and stops; Play again from the end restarts at scene 1', () => {
    let s = jump(start(initialState(false)), LAST);
    s = tick(s, 10 * TOTAL_MS);
    expect(s).toMatchObject({ index: LAST, playing: false, elapsedMs: SCENES[LAST]?.durationMs });
    s = togglePlay(s);
    expect(s).toMatchObject({ index: 0, elapsedMs: 0, playing: true });
  });

  it('Next and Back move one scene, reset its time and keep the play state', () => {
    let s = tick(start(initialState(false)), 2000);
    s = next(s);
    expect(s).toMatchObject({ index: 1, elapsedMs: 0, playing: true });
    s = back(s);
    expect(s).toMatchObject({ index: 0, elapsedMs: 0, playing: true });
    s = back(s);
    expect(s.index).toBe(0);
    expect(back(initialState(false)).index).toBe(-1);
    expect(next(initialState(false))).toMatchObject({ index: 0, playing: false });
    expect(next(jump(initialState(false), LAST)).index).toBe(LAST);
  });

  it('Restart goes to scene 1 time 0, playing unless reduced motion', () => {
    expect(restart(jump(start(initialState(false)), 5))).toMatchObject({ index: 0, elapsedMs: 0, playing: true });
    expect(restart(jump(start(initialState(true)), 5))).toMatchObject({ index: 0, elapsedMs: 0, playing: false });
  });

  it('turning reduced motion on pauses at once', () => {
    const s = setReduced(start(initialState(false)), true);
    expect(s).toMatchObject({ playing: false, reduced: true });
  });

  it('total elapsed is the sum of earlier scenes plus the time in this one', () => {
    expect(totalElapsedMs(initialState(false))).toBe(0);
    const s = tick(jump(start(initialState(false)), 2), 1234);
    const before = (SCENES[0]?.durationMs ?? 0) + (SCENES[1]?.durationMs ?? 0);
    expect(totalElapsedMs(s)).toBe(before + 1234);
  });

  it('property: a full play-through of any tick sizes takes exactly the configured total', () => {
    fc.assert(
      fc.property(fc.integer({ min: 100, max: 5000 }), (dt) => {
        let s = start(initialState(false));
        let t = 0;
        while (s.playing) {
          s = tick(s, dt);
          t += dt;
          if (totalElapsedMs(s) > TOTAL_MS) throw new Error('over the total');
        }
        expect(s.index).toBe(LAST);
        expect(totalElapsedMs(s)).toBe(TOTAL_MS);
        expect(t).toBeGreaterThanOrEqual(TOTAL_MS);
        expect(t).toBeLessThan(TOTAL_MS + dt);
      }),
      { numRuns: 25 },
    );
  });

  type Op = { kind: 'tick'; dt: number } | { kind: 'next' } | { kind: 'back' } | { kind: 'jump'; i: number } | { kind: 'toggle' } | { kind: 'restart' } | { kind: 'start' };
  const opArb: fc.Arbitrary<Op> = fc.oneof(
    fc.record({ kind: fc.constant('tick' as const), dt: fc.integer({ min: 0, max: 40_000 }) }),
    fc.constant({ kind: 'next' as const }),
    fc.constant({ kind: 'back' as const }),
    fc.record({ kind: fc.constant('jump' as const), i: fc.integer({ min: -5, max: 20 }) }),
    fc.constant({ kind: 'toggle' as const }),
    fc.constant({ kind: 'restart' as const }),
    fc.constant({ kind: 'start' as const }),
  );
  function apply(s: PlayerState, op: Op): PlayerState {
    switch (op.kind) {
      case 'tick': return tick(s, op.dt);
      case 'next': return next(s);
      case 'back': return back(s);
      case 'jump': return jump(s, op.i);
      case 'toggle': return togglePlay(s);
      case 'restart': return restart(s);
      case 'start': return start(s);
    }
  }

  it('property: any sequence of actions keeps the index and time in range', () => {
    fc.assert(
      fc.property(fc.boolean(), fc.array(opArb, { maxLength: 40 }), (reduced, ops) => {
        let s = initialState(reduced);
        for (const op of ops) {
          s = apply(s, op);
          expect(s.index).toBeGreaterThanOrEqual(-1);
          expect(s.index).toBeLessThanOrEqual(LAST);
          expect(s.elapsedMs).toBeGreaterThanOrEqual(0);
          if (s.index >= 0) expect(s.elapsedMs).toBeLessThanOrEqual(SCENES[s.index]?.durationMs ?? 0);
          else expect(s.elapsedMs).toBe(0);
        }
      }),
      { numRuns: 100 },
    );
  });

  it('property: never plays by itself before Play, and never at all under reduced motion', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 60_000 }), { maxLength: 10 }), (dts) => {
        let s = initialState(false);
        for (const dt of dts) s = tick(s, dt);
        expect(s).toEqual(initialState(false));
      }),
      { numRuns: 30 },
    );
    fc.assert(
      fc.property(fc.array(opArb, { maxLength: 40 }), (ops) => {
        let s = initialState(true);
        for (const op of ops) {
          const before = s;
          s = apply(s, op);
          expect(s.playing).toBe(false);
          if (op.kind === 'tick') expect(s).toEqual(before);
        }
      }),
      { numRuns: 100 },
    );
  });
});
