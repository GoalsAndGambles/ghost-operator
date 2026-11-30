// Live collection for the voice bot check (Requirement 20). This file only
// measures and hands over what the interview saw. All scoring, the band, the
// challenge and the exemptions live in src/engine/bot.ts; nothing here scores.
//
// What Twilio gives us is coarse. A speech Gather can post partial results
// (partialResultCallback) while the caller is still talking. The time the first
// partial arrives is the best marker of "speech started" we have, so:
//   gap       = first partial time, minus when the question was sent, minus the
//               estimated time the question takes to say
//   overlap   = the first partial arrived before the question was done (talk-over)
// With no partial there is no timing for that answer, and the engine's timing
// signal simply has less to go on. It never fires on missing data.

import type { BotAnswer, ChallengeAnswer } from '../engine/bot.js';
import type { SlotAnswer } from '../engine/types.js';

export interface BotTiming {
  readonly gapSeconds?: number;
  readonly overlapped?: boolean;
}

// Plain text to speech reads about 2.6 words a second. The estimate is only used
// to tell "answered after the question" from "talked over it".
export const WORDS_PER_SECOND = 2.6;

export function estimatePromptSeconds(text: string): number {
  const words = text.split(/\s+/).filter((w) => w !== '').length;
  return words / WORDS_PER_SECOND;
}

// Timing for one answer, or undefined when Twilio reported no partial result.
export function timingFor(sentAt: number | undefined, promptSeconds: number, firstPartialAt: number | undefined): BotTiming | undefined {
  if (sentAt === undefined || firstPartialAt === undefined) return undefined;
  const raw = (firstPartialAt - sentAt) / 1000 - promptSeconds;
  return raw < 0 ? { gapSeconds: 0, overlapped: true } : { gapSeconds: Math.round(raw * 100) / 100, overlapped: false };
}

// The caller's non-empty answers in the order of the interview, with their timing.
export function botAnswersFrom(
  slots: Readonly<Partial<Record<string, SlotAnswer>>>,
  timing: Readonly<Record<string, BotTiming>>,
): BotAnswer[] {
  const out: BotAnswer[] = [];
  for (const [slot, a] of Object.entries(slots)) {
    if (a === undefined || a.text.trim() === '') continue;
    out.push({ slot, text: a.text, ...(timing[slot] ?? {}) });
  }
  return out;
}

// What the caller gave at the challenge: a key press wins over speech.
export function challengeAnswerFrom(fields: Readonly<Record<string, string>>): ChallengeAnswer {
  const digit = (fields['Digits'] ?? '').trim();
  if (digit !== '') return { kind: 'keypad', digit: digit.slice(0, 1) };
  const text = (fields['SpeechResult'] ?? '').replace(/[\u2014\u2013]/g, ' ').trim().slice(0, 300);
  return text === '' ? { kind: 'none' } : { kind: 'voice', text };
}
