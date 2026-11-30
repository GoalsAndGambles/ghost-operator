// Pure helpers for the screening interview (Requirements 4.1 to 4.5), shared by
// the live call path and the judge simulator so both fill the question slots
// the same way. The engine picks the questions (pickNextQuestion) and judges the
// answers (detectPressure, detectEvasive); nothing here decides.

import type { InterviewState, Slot, SlotAnswer } from '../engine/types.js';
import { normalizeNumber } from '../owner/lists.js';
import { spokenDigits } from './code-input.js';

// Record the answer to the question just asked. Asking the same slot again is a
// follow-up, so its counter goes up by one. Returns a new state.
export function recordAnswer(state: InterviewState, slot: Slot, text: string): InterviewState {
  const prev = state[slot];
  const next: SlotAnswer = {
    text,
    followupsAsked: prev === undefined || !prev.asked ? 0 : prev.followupsAsked + 1,
    asked: true,
  };
  return { ...state, [slot]: next };
}

// Everything the caller said in the interview, for the pressure detector.
export function allAnswerText(state: InterviewState): string {
  return Object.values(state)
    .map((a) => a?.text ?? '')
    .filter((t) => t !== '')
    .join(' ');
}

// What the caller said per slot, for the silent-caller signal.
export function answersBySlot(state: InterviewState): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [slot, a] of Object.entries(state)) out[slot] = a?.text ?? '';
  return out;
}

// A callback number given by voice or keypad, or undefined when it is not a phone number.
export function callbackNumberFrom(text: string): string | undefined {
  const typed = normalizeNumber(text);
  if (typed !== null) return typed;
  const spoken = spokenDigits(text);
  return spoken === '' ? undefined : (normalizeNumber(spoken) ?? undefined);
}
