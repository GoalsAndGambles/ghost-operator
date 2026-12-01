// The pitch player: a pure state machine (Requirement 26.2 to 26.5). Index -1 is the poster.
// Nothing here reads a clock. The page feeds it `tick(dt)` while it is playing.
// Under reduced motion `tick` never changes anything and nothing starts playing.

import { SCENES } from './scenes.js';

export interface PlayerState {
  readonly index: number;
  readonly elapsedMs: number;
  readonly playing: boolean;
  readonly reduced: boolean;
}

const LAST = SCENES.length - 1;

function durationOf(index: number): number {
  return SCENES[index]?.durationMs ?? 0;
}

export function initialState(reduced: boolean): PlayerState {
  return { index: -1, elapsedMs: 0, playing: false, reduced };
}

export function start(s: PlayerState): PlayerState {
  return { ...s, index: 0, elapsedMs: 0, playing: !s.reduced };
}

export function restart(s: PlayerState): PlayerState {
  return start(s);
}

export function togglePlay(s: PlayerState): PlayerState {
  if (s.reduced) return s;
  if (s.index < 0) return start(s);
  if (!s.playing && s.index === LAST && s.elapsedMs >= durationOf(LAST)) return start(s);
  return { ...s, playing: !s.playing };
}

export function jump(s: PlayerState, i: number): PlayerState {
  const index = Math.min(LAST, Math.max(0, Math.floor(i)));
  return { ...s, index, elapsedMs: 0 };
}

export function next(s: PlayerState): PlayerState {
  if (s.index < 0) return { ...s, index: 0, elapsedMs: 0, playing: false };
  if (s.index >= LAST) return s;
  return jump(s, s.index + 1);
}

export function back(s: PlayerState): PlayerState {
  if (s.index < 0) return s;
  return jump(s, s.index - 1);
}

export function setReduced(s: PlayerState, reduced: boolean): PlayerState {
  return { ...s, reduced, playing: reduced ? false : s.playing };
}

export function tick(s: PlayerState, dtMs: number): PlayerState {
  if (!s.playing || s.reduced || s.index < 0 || dtMs <= 0) return s;
  let index = s.index;
  let elapsed = s.elapsedMs + dtMs;
  while (elapsed >= durationOf(index)) {
    if (index >= LAST) return { ...s, index: LAST, elapsedMs: durationOf(LAST), playing: false };
    elapsed -= durationOf(index);
    index += 1;
  }
  return { ...s, index, elapsedMs: elapsed };
}

export function totalElapsedMs(s: PlayerState): number {
  if (s.index < 0) return 0;
  let t = 0;
  for (let i = 0; i < s.index; i++) t += durationOf(i);
  return t + s.elapsedMs;
}
