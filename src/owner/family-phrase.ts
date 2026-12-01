// The owner's family phrase (Requirement 27). Pure: no I/O, no clock reads.
//
// One question and one answer. The answer is kept only as a salted scrypt hash (src/engine/family-phrase.ts).
// It is returned once, normalized, by the call that sets it, and never again: not in the view, the log,
// a card, a summary, an alert or any other response.

import {
  createFamilyPhrase,
  failuresInWindow,
  normalizeAnswer,
  validateAnswer,
  type FamilyPhraseRecord,
} from '../engine/family-phrase.js';
import type { OwnerState } from './state.js';

export const MIN_QUESTION_CHARS = 8;
export const MAX_QUESTION_CHARS = 120;

// The record plus the failed tries per access code, as times in the last 24 hours.
export interface StoredFamilyPhrase extends FamilyPhraseRecord {
  readonly failures: Readonly<Record<string, readonly number[]>>;
}

// Sanitized like other owner text: control characters and dashes become plain spaces, runs of spaces collapse.
export function sanitizeQuestion(text: string): string | undefined {
  const q = text
    .replace(/[\u0000-\u001f\u007f\u2014\u2013]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return q.length < MIN_QUESTION_CHARS || q.length > MAX_QUESTION_CHARS ? undefined : q;
}

export type SetPhraseResult =
  | { readonly ok: true; readonly state: OwnerState; readonly shownOnce: string }
  | { readonly ok: false; readonly reason: 'invalid_question' | 'answer_too_short' | 'answer_too_long' | 'answer_in_question' };

// Setting again changes the phrase. The old answer stops working and the failure counts start over.
export function setFamilyPhrase(state: OwnerState, params: { question: string; answer: string }, now: number): SetPhraseResult {
  const question = sanitizeQuestion(params.question);
  if (question === undefined) return { ok: false, reason: 'invalid_question' };
  const checked = validateAnswer(params.answer);
  if (!checked.ok) return { ok: false, reason: checked.reason === 'too_short' ? 'answer_too_short' : 'answer_too_long' };
  // A question that contains its own answer would hand it to anyone who sees the question.
  if (normalizeAnswer(question).includes(checked.normalized)) return { ok: false, reason: 'answer_in_question' };
  const record = createFamilyPhrase({ question, answer: params.answer, setAt: now });
  return { ok: true, state: { ...state, familyPhrase: { ...record, failures: {} } }, shownOnce: checked.normalized };
}

export function removeFamilyPhrase(state: OwnerState): OwnerState {
  if (state.familyPhrase === undefined) return state;
  const { familyPhrase: _gone, ...rest } = state;
  return rest;
}

export type FamilyPhraseView = { readonly set: false } | { readonly set: true; readonly question: string; readonly setAt: number };

export function familyPhraseView(state: OwnerState): FamilyPhraseView {
  const p = state.familyPhrase;
  return p === undefined ? { set: false } : { set: true, question: p.question, setAt: p.setAt };
}

export function failuresFor(state: OwnerState, codeId: string, now: number): number[] {
  return failuresInWindow(state.familyPhrase?.failures[codeId] ?? [], now);
}

// Save the code's failure times (already including this call's). Older than 24 hours is dropped.
export function recordFamilyFailures(state: OwnerState, codeId: string, times: readonly number[], now: number): OwnerState {
  const p = state.familyPhrase;
  if (p === undefined) return state;
  const failures: Record<string, readonly number[]> = { ...p.failures, [codeId]: failuresInWindow(times, now) };
  if ((failures[codeId] ?? []).length === 0) delete failures[codeId];
  return { ...state, familyPhrase: { ...p, failures } };
}
