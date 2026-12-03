// Wrong code entries and code pauses, kept in the owner file so the desk can count them (Requirement 37.16). The guard state
// is cleared when a pause starts, so it cannot be counted from there. Times only: no number, no code. Pure.

import type { OwnerState } from './state.js';

export interface CodeEvents {
  readonly wrong: readonly number[];
  readonly pauses: readonly { readonly at: number; readonly pauseMs: number }[];
}

export const CODE_EVENT_KEEP_MS = 90 * 24 * 60 * 60 * 1000;
export const MAX_WRONG_EVENTS = 2000;
export const MAX_PAUSE_EVENTS = 200;

function trimmed(events: CodeEvents | undefined, now: number): CodeEvents {
  const e = events ?? { wrong: [], pauses: [] };
  return {
    wrong: e.wrong.filter((t) => t > now - CODE_EVENT_KEEP_MS).slice(-MAX_WRONG_EVENTS),
    pauses: e.pauses.filter((p) => p.at > now - CODE_EVENT_KEEP_MS).slice(-MAX_PAUSE_EVENTS),
  };
}

// One checked wrong entry, on a call or in a text.
export function noteWrongEntry(state: OwnerState, now: number): OwnerState {
  const e = trimmed(state.codeEvents, now);
  return { ...state, codeEvents: { ...e, wrong: [...e.wrong, now].slice(-MAX_WRONG_EVENTS) } };
}

// A pause on code entry just started.
export function notePause(state: OwnerState, now: number, pauseMs: number): OwnerState {
  const e = trimmed(state.codeEvents, now);
  return { ...state, codeEvents: { ...e, pauses: [...e.pauses, { at: now, pauseMs }].slice(-MAX_PAUSE_EVENTS) } };
}
