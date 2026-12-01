// Family phrase: a second layer behind the access code (Requirement 27). Pure, with node:crypto only.
//
// An access code proves the caller has the code, not who they are. The family phrase is one question
// and answer that only the family knows. It is asked only when a caller has given a valid access code
// AND the same pressure rules used in screening match the caller's words.
//
// The answer is normalized (lower case, trimmed, spaces collapsed, punctuation dropped) and kept only
// as a salted scrypt hash. Matching is exact after that normalization: no fuzzy, partial, phonetic or
// contains matching, because each of those lets a guess through. Speech recognition makes mistakes, and
// a misheard or empty answer is a wrong try or no answer. Nothing here can block a caller; the worst
// outcome is voicemail.

import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { detectPressure } from './pressure.js';
import type { ListMatch } from './types.js';

export const MAX_TRIES_PER_CALL = 2;
export const MAX_FAILED_PER_CODE_PER_DAY = 5;
export const MIN_ANSWER_CHARS = 3;
export const MAX_ANSWER_CHARS = 80;
const DAY_MS = 24 * 60 * 60 * 1000;

export const FAMILY_PHRASE_REASON = 'Gave a valid code and asked for money, but did not know the family phrase';
export const FAMILY_PHRASE_LOCKED_REASON =
  'This access code has used its ' + MAX_FAILED_PER_CODE_PER_DAY + ' failed family phrase tries today and the caller asked for money, so the call went to voicemail with no question. The code may have leaked.';
// Spoken before the caller answers. Short answers survive speech recognition best.
export const FAMILY_PHRASE_PROMPT_SUFFIX = 'Please say just the answer, in a few words.';

export interface FamilyPhraseRecord {
  readonly question: string;
  readonly salt: string;
  readonly hash: string;
  readonly setAt: number;
}

export function normalizeAnswer(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export type AnswerCheck =
  | { readonly ok: true; readonly normalized: string }
  | { readonly ok: false; readonly reason: 'too_short' | 'too_long' };

export function validateAnswer(answer: string): AnswerCheck {
  const normalized = normalizeAnswer(answer);
  if (normalized.length < MIN_ANSWER_CHARS) return { ok: false, reason: 'too_short' };
  if (normalized.length > MAX_ANSWER_CHARS) return { ok: false, reason: 'too_long' };
  return { ok: true, normalized };
}

function derive(normalized: string, saltHex: string): Buffer {
  return scryptSync(normalized, Buffer.from(saltHex, 'hex'), 32, { N: 16384, r: 8, p: 1 });
}

// The answer must already pass validateAnswer. The record keeps no copy of it.
export function createFamilyPhrase(params: { question: string; answer: string; setAt: number; salt?: string }): FamilyPhraseRecord {
  const salt = params.salt ?? randomBytes(16).toString('hex');
  return {
    question: params.question,
    salt,
    hash: derive(normalizeAnswer(params.answer), salt).toString('hex'),
    setAt: params.setAt,
  };
}

// Exact match after normalization, compared in constant time.
export function checkFamilyAnswer(answer: string, record: FamilyPhraseRecord): boolean {
  const normalized = normalizeAnswer(answer);
  if (normalized === '') return false;
  const given = derive(normalized, record.salt);
  const stored = Buffer.from(record.hash, 'hex');
  return given.length === stored.length && timingSafeEqual(given, stored);
}

// The pressure phrases that make the question necessary, or an empty list. Never fires without a phrase,
// without a valid code, or for a listed number (the lists are read before the code in the engine).
export function phraseTrigger(params: {
  readonly record: FamilyPhraseRecord | undefined;
  readonly accessCodeValid: boolean;
  readonly listMatch?: ListMatch;
  readonly words: string;
}): string[] {
  if (params.record === undefined || !params.accessCodeValid) return [];
  if (params.listMatch !== undefined) return [];
  return detectPressure(params.words);
}

export function failuresInWindow(times: readonly number[], now: number): number[] {
  return times.filter((t) => t > now - DAY_MS && t <= now);
}

export type FamilyOutcome = 'passed' | 'failed' | 'no_answer' | 'locked';

export interface FamilyRun {
  readonly asked: boolean;
  readonly outcome: 'none' | FamilyOutcome;
  readonly tries: number;
  // The code's failure times in the last 24 hours, including this run's. The caller stores them.
  readonly failureTimes: readonly number[];
  // The pressure phrases that made the question necessary.
  readonly pressure: readonly string[];
  // True when the caller was wrong or silent and may still answer: a phone call asks one answer at a time and uses
  // this to ask again. Always false once the 2 tries or the daily limit are used.
  readonly canTryAgain: boolean;
}

export interface PhraseGate {
  // none: nothing to do with the phrase. ask: ask the family question. locked: voicemail with no question.
  readonly action: 'none' | 'ask' | 'locked';
  readonly pressure: readonly string[];
  readonly failureTimes: readonly number[];
}

// Whether the family question is needed, with no try taken. The phone flow calls this when it has heard what the
// caller says is the call about, and then asks one answer at a time through runFamilyPhrase.
export function phraseGate(params: {
  readonly record: FamilyPhraseRecord | undefined;
  readonly accessCodeValid: boolean;
  readonly listMatch?: ListMatch;
  readonly words: string;
  readonly failureTimes: readonly number[];
  readonly now: number;
}): PhraseGate {
  const prior = failuresInWindow(params.failureTimes, params.now);
  const none: PhraseGate = { action: 'none', pressure: [], failureTimes: prior };
  if (params.record === undefined || !params.accessCodeValid || params.listMatch !== undefined) return none;
  // A caller whose words do not trip the pressure rules is never touched by the phrase, locked code or not.
  const pressure = phraseTrigger({ record: params.record, accessCodeValid: true, words: params.words });
  if (pressure.length === 0) return none;
  // A locked code (5 failed tries today): a caller who does trip them goes to voicemail with no question and no more guesses.
  return { action: prior.length >= MAX_FAILED_PER_CODE_PER_DAY ? 'locked' : 'ask', pressure, failureTimes: prior };
}

export function runFamilyPhrase(params: {
  readonly record: FamilyPhraseRecord | undefined;
  readonly accessCodeValid: boolean;
  readonly listMatch?: ListMatch;
  readonly codeId: string;
  readonly words: string;
  // One spoken answer per try. An empty string is silence or a recognition failure.
  readonly says: readonly string[];
  readonly failureTimes: readonly number[];
  readonly now: number;
}): FamilyRun {
  const gate = phraseGate(params);
  const prior = [...gate.failureTimes];
  const { record } = params;
  const none: FamilyRun = { asked: false, outcome: 'none', tries: 0, failureTimes: prior, pressure: [], canTryAgain: false };
  if (record === undefined || gate.action === 'none') return none;
  const pressure = gate.pressure;
  if (gate.action === 'locked') return { ...none, outcome: 'locked', pressure };
  const allowed = Math.min(MAX_TRIES_PER_CALL, MAX_FAILED_PER_CODE_PER_DAY - prior.length);
  const attempts = params.says.length === 0 ? [''] : params.says.slice(0, allowed);
  const failures = [...prior];
  let tries = 0;
  let anyHeard = false;
  for (const said of attempts) {
    tries += 1;
    if (normalizeAnswer(said) !== '') anyHeard = true;
    if (checkFamilyAnswer(said, record)) return { asked: true, outcome: 'passed', tries, failureTimes: failures, pressure, canTryAgain: false };
    failures.push(params.now);
  }
  const canTryAgain = params.says.length > 0 && params.says.length <= tries && tries < allowed;
  return { asked: true, outcome: anyHeard ? 'failed' : 'no_answer', tries, failureTimes: failures, pressure, canTryAgain };
}
