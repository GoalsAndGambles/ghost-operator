// Voice bot check (task 15b, Requirement 20). Pure.
//
// Background and sources: docs/VOICE-BOT-CHECK.md. Quiet signals first, one
// short challenge only when the score is in the uncertain middle band, and
// voicemail as the fallback. This module never blocks, never tells the caller
// they are a bot, and never scores 911 or relay callers.
//
//  score 0 to 39    low     continue normal screening
//  score 40 to 69   middle  one call-tied challenge (voice or keypad)
//  score 70 to 100  high    voicemail with the reasons (never block)
//
// Slow, accented, stuttering, long-paused or synthetic-sounding speech is not a
// signal here: the timing signal fires only on near-constant gaps in a narrow
// band, and nothing reads how a voice sounds (Requirement 20.4).

import type { BotBand, BotResult, Slot } from './types.js';
import { normalizeDigits } from './spoof.js';

// --- Inputs ---

export interface BotAnswer {
  readonly slot: Slot | string;
  readonly text: string;
  // Seconds from the end of the question to the start of the answer.
  readonly gapSeconds?: number;
  readonly overlapped?: boolean;
  readonly backchannel?: boolean;
}

export interface RelayExemptList {
  readonly source: string;
  // 911, 711, relay service numbers and 911 call centers.
  readonly numbers: readonly string[];
}

export type ChallengeAnswer =
  | { readonly kind: 'voice'; readonly text: string }
  | { readonly kind: 'keypad'; readonly digit: string }
  | { readonly kind: 'none' };

export interface BotInput {
  readonly callId: string;
  readonly from: string;
  readonly answers: readonly BotAnswer[];
  readonly ownerName?: string;
  // How many different numbers or installs gave these same answers word for word
  // (crowd data from the Exchange). Absent means unknown.
  readonly repeatedScriptInstalls?: number;
  // What the caller did when a longer prompt was talked over.
  readonly talkOver?: 'ignored_prompt' | 'recovered' | 'none';
  readonly exempt?: RelayExemptList;
  readonly challengeAnswer?: ChallengeAnswer;
  readonly repeatsUsed?: number;
}

// --- Constants ---

export const BOT_MIDDLE_AT = 40;
export const BOT_HIGH_AT = 70;
export const BOT_WEIGHTS = {
  timing: 30,
  ungrounded: 20,
  repeated_script: 50,
  talk_over: 15,
  challenge_failed: 40,
} as const;

// Gap band typical of speech to text, a language model and text to speech
// (about 0.7 to 1.5 s, docs/VOICE-BOT-CHECK.md section 1), with a little room.
export const TIMING_BAND_SECONDS = { min: 0.5, max: 1.6 } as const;
export const TIMING_MAX_SPREAD_SECONDS = 0.4;
export const TIMING_MIN_ANSWERS = 2;
export const REPEATED_SCRIPT_MIN_INSTALLS = 3;
export const MAX_CHALLENGE_REPEATS = 1;
export const MAX_CHALLENGE_WORDS = 25;

export function bandOf(score: number): BotBand {
  return score >= BOT_HIGH_AT ? 'high' : score >= BOT_MIDDLE_AT ? 'middle' : 'low';
}

// --- Exemptions (20.5) ---

const RELAY_ANNOUNCEMENT =
  /\b(this is an? (ip |video |captioned )?relay (call|service|operator)|relay (operator|service)|relay call|telecommunications relay|\btrs\b|711 relay|(calling )?(on behalf of|for) a deaf)/i;

export function announcesRelay(text: string): boolean {
  return RELAY_ANNOUNCEMENT.test(text);
}

export function isExemptNumber(from: string, list: RelayExemptList | undefined): boolean {
  if (list === undefined) return false;
  const n = normalizeDigits(from);
  return n !== '' && list.numbers.some((e) => normalizeDigits(e) === n);
}

// Returns why the caller is exempt, or undefined. 911, 911 centers, 711 and
// relay numbers are on the list; a spoken relay announcement also exempts.
export function exemptReason(input: Pick<BotInput, 'from' | 'answers' | 'exempt'>): string | undefined {
  if (isExemptNumber(input.from, input.exempt)) return 'The number is on the 911 and relay exempt list.';
  if (announcesRelay(input.answers.map((a) => a.text).join(' '))) return 'The caller said this is a relay call.';
  return undefined;
}

// --- Quiet signals ---

const PITCH =
  /exclusive offer|you qualify|you('ve| have) been (selected|chosen|pre-?approved)|limited time|pre-?approved|special offer|congratulations|free (gift|vacation|cruise)/i;
const CUE =
  /\byour\s+(?!account\b)\w+|\byou\s+(called|requested|posted|booked|ordered|asked|left|signed|scheduled|filed|submitted|applied|sent|emailed|messaged)|\d|\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|today|tomorrow|tonight|yesterday)\b|appointment|prescription|delivery/i;
const GENERIC_TARGET =
  /^\s*(is this )?(the )?(home ?owner|account holder|resident|occupant|cardholder|person (who lives|in charge)|owner|customer)\b/i;

export interface BotSignalSet {
  readonly timing: { readonly fires: boolean; readonly answers: number; readonly meanSeconds?: number };
  readonly ungrounded: boolean;
  readonly repeatedScript: boolean;
  readonly talkOver: boolean;
}

function answerFor(answers: readonly BotAnswer[], slot: string): string {
  return answers.find((a) => a.slot === slot)?.text ?? '';
}

export function botSignals(input: BotInput): BotSignalSet {
  const gaps = input.answers.filter((a) => a.gapSeconds !== undefined);
  const values = gaps.map((a) => a.gapSeconds as number);
  let timingFires = false;
  let mean: number | undefined;
  if (values.length >= TIMING_MIN_ANSWERS) {
    mean = values.reduce((s, v) => s + v, 0) / values.length;
    const inBand = values.every((v) => v >= TIMING_BAND_SECONDS.min && v <= TIMING_BAND_SECONDS.max);
    const spread = Math.max(...values) - Math.min(...values);
    const humanCues = gaps.some((a) => a.overlapped === true || a.backchannel === true);
    timingFires = inBand && spread <= TIMING_MAX_SPREAD_SECONDS && !humanCues;
  }

  // Grounded: names the owner, or gives a reason with a detail tied to this call.
  // Ungrounded: a stock pitch phrase, or a generic target with no detail at all.
  const all = input.answers.map((a) => a.text).join(' ');
  const reason = answerFor(input.answers, 'reason');
  const target = answerFor(input.answers, 'target');
  const namesOwner =
    input.ownerName !== undefined && input.ownerName.trim() !== '' && all.toLowerCase().includes(input.ownerName.trim().toLowerCase());
  const hasContent = all.trim() !== '';
  const ungrounded =
    hasContent && !namesOwner && (PITCH.test(all) || (!CUE.test(reason) && GENERIC_TARGET.test(target)));

  return {
    timing: { fires: timingFires, answers: values.length, meanSeconds: mean },
    ungrounded,
    repeatedScript: (input.repeatedScriptInstalls ?? 0) >= REPEATED_SCRIPT_MIN_INSTALLS,
    talkOver: input.talkOver === 'ignored_prompt',
  };
}

// The same normalized text gives the same fingerprint, so crowd counting can
// compare scripts word for word. FNV-1a, not a security hash.
export function scriptFingerprint(answers: readonly string[]): string {
  const norm = answers
    .map((a) => a.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim())
    .join('|');
  let h = 0x811c9dc5;
  for (let i = 0; i < norm.length; i++) {
    h ^= norm.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function botScore(signals: BotSignalSet, repeatedInstalls = 0): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  if (signals.timing.fires) {
    score += BOT_WEIGHTS.timing;
    reasons.push(
      'Answer gaps stayed almost the same (about ' + (signals.timing.meanSeconds ?? 0).toFixed(1) + ' seconds) across ' +
        signals.timing.answers + ' answers, with no overlap or mm-hm.',
    );
  }
  if (signals.ungrounded) {
    score += BOT_WEIGHTS.ungrounded;
    reasons.push('The answers were generic or read like a stock pitch, with no detail tied to this call.');
  }
  if (signals.repeatedScript) {
    score += BOT_WEIGHTS.repeated_script;
    reasons.push('The same answers, word for word, came from ' + repeatedInstalls + ' other numbers.');
  }
  if (signals.talkOver) {
    score += BOT_WEIGHTS.talk_over;
    reasons.push('The caller kept talking through a longer prompt without reacting to it.');
  }
  return { score: Math.min(100, score), reasons };
}

// --- The challenge (20.2, 20.6, 20.8) ---

export interface Challenge {
  readonly category: 'color' | 'animal';
  readonly words: readonly [string, string];
  readonly correctIndex: 0 | 1;
  // What the caller hears. It names a keypad answer and voicemail, and never
  // says why the question is asked.
  readonly text: string;
}

const CHALLENGE_SETS = {
  color: {
    article: 'a color',
    right: ['purple', 'green', 'yellow', 'silver', 'pink', 'brown', 'blue', 'orange'],
    wrong: ['river', 'table', 'window', 'bridge', 'candle', 'ladder', 'garden', 'pencil'],
  },
  animal: {
    article: 'an animal',
    right: ['horse', 'rabbit', 'turtle', 'donkey', 'salmon', 'falcon'],
    wrong: ['cloud', 'pencil', 'basket', 'mirror', 'ticket', 'blanket'],
  },
} as const;

function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

// Tied to this call: the words come from the call id and number.
export function pickChallenge(seed: string): Challenge {
  const h = hash32(seed);
  const category = h % 2 === 0 ? 'color' : 'animal';
  const set = CHALLENGE_SETS[category];
  const right = set.right[(h >>> 3) % set.right.length] as string;
  const wrong = set.wrong[(h >>> 9) % set.wrong.length] as string;
  const rightFirst = ((h >>> 15) & 1) === 0;
  const words: readonly [string, string] = rightFirst ? [right, wrong] : [wrong, right];
  const correctIndex: 0 | 1 = rightFirst ? 0 : 1;
  const text =
    'One quick question. Which of these is ' + set.article + ': ' + words[0] + ', or ' + words[1] + '? ' +
    'Press 1 for ' + words[0] + ', 2 for ' + words[1] + ', or 3 for voicemail.';
  return { category, words, correctIndex, text };
}

export function challengeWordCount(c: Challenge): number {
  return c.text.split(/\s+/).filter((w) => w !== '').length;
}

export function canRepeatChallenge(repeatsUsed: number): boolean {
  return repeatsUsed < MAX_CHALLENGE_REPEATS;
}

export type ChallengeGrade = 'passed' | 'failed' | 'repeat' | 'voicemail' | 'unanswered';

const REPEAT_REQUEST = /\b(what|sorry|pardon|repeat|again|say that|come again|didn'?t (hear|catch))\b/i;

function hasWord(text: string, word: string): boolean {
  return new RegExp('\\b' + word + '\\b', 'i').test(text);
}

export function checkChallenge(answer: ChallengeAnswer, challenge: Challenge): ChallengeGrade {
  if (answer.kind === 'none') return 'unanswered';
  if (answer.kind === 'keypad') {
    if (answer.digit === '1') return challenge.correctIndex === 0 ? 'passed' : 'failed';
    if (answer.digit === '2') return challenge.correctIndex === 1 ? 'passed' : 'failed';
    if (answer.digit === '3') return 'voicemail';
    return 'unanswered';
  }
  const text = answer.text.trim();
  if (text === '') return 'unanswered';
  const right = challenge.words[challenge.correctIndex];
  const wrong = challenge.words[challenge.correctIndex === 0 ? 1 : 0];
  const saysRight = hasWord(text, right);
  const saysWrong = hasWord(text, wrong);
  if (saysRight && !saysWrong) return 'passed';
  if (saysWrong && !saysRight) return 'failed';
  if (saysRight && saysWrong) return 'failed';
  if (/\b(voicemail|leave a message)\b/i.test(text)) return 'voicemail';
  // "the second one" must read as second, so ordinal words are checked before
  // number words.
  for (const [firstRe, secondRe] of [
    [/\b(first|1st)\b/i, /\b(second|2nd)\b/i],
    [/\b(one|1)\b/i, /\b(two|2)\b/i],
  ] as const) {
    const first = firstRe.test(text);
    const second = secondRe.test(text);
    if (first !== second) {
      const picked = first ? 0 : 1;
      return picked === challenge.correctIndex ? 'passed' : 'failed';
    }
  }
  if (REPEAT_REQUEST.test(text)) return 'repeat';
  return 'failed';
}

// --- The check ---

export interface BotLogEntry {
  readonly callId: string;
  readonly exempt: boolean;
  readonly score: number;
  readonly band: BotBand;
  readonly signals?: BotSignalSet;
  readonly reasons: readonly string[];
  readonly challenge: BotResult['challenge'];
  readonly grade?: ChallengeGrade;
}

export interface BotCheckOutput {
  readonly result: BotResult;
  // Set when the caller should hear a challenge now (or hear it again).
  readonly challenge?: Challenge;
  // Log for appeal (20.7): everything needed to see why the score came out so.
  readonly log: BotLogEntry;
}

export function runBotCheck(input: BotInput): BotCheckOutput {
  const exempt = exemptReason(input);
  if (exempt !== undefined) {
    const result: BotResult = {
      exempt: true, exemptReason: exempt, score: 0, band: 'low', reasons: [], challenge: 'not_needed', voicemail: false,
    };
    return { result, log: { callId: input.callId, exempt: true, score: 0, band: 'low', reasons: [exempt], challenge: 'not_needed' } };
  }

  const signals = botSignals(input);
  const base = botScore(signals, input.repeatedScriptInstalls ?? 0);
  let score = base.score;
  const reasons = [...base.reasons];
  let band = bandOf(score);
  let state: BotResult['challenge'] = 'not_needed';
  let voicemail = band === 'high';
  let challenge: Challenge | undefined;
  let grade: ChallengeGrade | undefined;

  if (band === 'middle') {
    challenge = pickChallenge(input.callId + '|' + input.from);
    state = 'pending';
    if (input.challengeAnswer !== undefined) {
      grade = checkChallenge(input.challengeAnswer, challenge);
      if (grade === 'repeat' && !canRepeatChallenge(input.repeatsUsed ?? 0)) grade = 'unanswered';
      switch (grade) {
        case 'passed':
          state = 'passed';
          challenge = undefined;
          reasons.push('The caller answered the short question correctly.');
          break;
        case 'failed':
          state = 'failed';
          challenge = undefined;
          score = Math.min(100, score + BOT_WEIGHTS.challenge_failed);
          band = bandOf(score);
          voicemail = band === 'high';
          reasons.push('The caller did not answer the short question correctly.');
          break;
        case 'voicemail':
          state = 'chose_voicemail';
          challenge = undefined;
          reasons.push('The caller chose voicemail.');
          break;
        case 'unanswered':
          state = 'unanswered';
          challenge = undefined;
          reasons.push('The short question got no clear answer. That is not counted against the caller.');
          break;
        case 'repeat':
          // Asked to hear it again: keep the challenge pending and play it once more.
          break;
      }
    }
  }

  const result: BotResult = { exempt: false, score, band, reasons, challenge: state, voicemail };
  return { result, challenge, log: { callId: input.callId, exempt: false, score, band, signals, reasons, challenge: state, grade } };
}
