// Safety wiring (task 10): the rules-only fallback when a cap is hit or a model
// is unavailable. Telephony asks these functions; it never decides itself.
//
// 1. applyCapFallback: when the day's minutes cap is hit, a caller who would be
//    held for the owner goes to voicemail instead, because holding costs paid
//    minutes. It changes nothing else: an allow-listed number or valid code
//    still connects (grounding rule 2), a block stays a block, and no path turns
//    a non-connect into a connect.
// 2. guardedSummary: a model may write the owner's one-paragraph summary only if
//    the model cap allows it, it answers in time, and the answer passes the
//    checks below. On any failure the rules-only text is used (grounding rule 1).

import { buildReviewText, checkReview, decide } from '../engine/index.js';
import type { Decision, Rules, Signals } from '../engine/index.js';
import type { CapTracker } from './caps.js';

export function applyCapFallback(decision: Decision, minutesCapHit: boolean): Decision {
  if (!minutesCapHit || decision.action !== 'hold_for_owner') return decision;
  return {
    action: 'voicemail',
    risk: decision.risk,
    reasons: [
      ...decision.reasons,
      'The daily minutes cap is reached, so the caller goes to voicemail instead of waiting on hold.',
    ],
  };
}

export function decideWithCaps(signals: Signals, caps: CapTracker, now: number, rules?: Rules): Decision {
  const base = rules === undefined ? decide(signals) : decide(signals, rules);
  return applyCapFallback(base, caps.isHit('minutes', now));
}

// --- Model summary guard ---

export const MODEL_TIMEOUT_MS = 3000;
export const MAX_SUMMARY_CHARS = 600;

export interface SummaryLog {
  readonly modelInput: string;
  readonly rawOutput?: string;
  readonly source: 'model' | 'rules';
  readonly why?: string;
}

export interface SummaryResult {
  readonly text: string;
  readonly log: SummaryLog;
}

// The summary may only restate looked-up facts and the caller's own words. These
// checks are deliberately strict, because the fallback is always available.
export function validateSummary(output: unknown, signals: Signals, rulesText: string): { ok: true; text: string } | { ok: false; why: string } {
  if (typeof output !== 'string') return { ok: false, why: 'not text' };
  const text = output.trim();
  if (text.length === 0 || text.length > MAX_SUMMARY_CHARS) return { ok: false, why: 'empty or too long' };
  const grounded = checkReview(text, signals);
  if (!grounded.ok) return { ok: false, why: grounded.reason };
  if (/https?:\/\/|www\./i.test(text) || /\b[a-z0-9-]+\.(com|net|org|io|xyz|top|co|info)\b/i.test(text)) {
    return { ok: false, why: 'contains a link' };
  }
  const corpus = (rulesText + ' ' + (signals.stated?.text ?? '') + ' ' + (signals.callerName ?? '')).toLowerCase();
  // Every number must already be in the facts.
  for (const n of text.match(/\d+/g) ?? []) {
    if (!corpus.includes(n)) return { ok: false, why: 'states a number that is not in the facts' };
  }
  // Every capitalized word that is not the start of a sentence must already be in the facts.
  const sentences = text.split(/(?<=[.!?])\s+/);
  for (const s of sentences) {
    const words = s.split(/\s+/).slice(1);
    for (const w of words) {
      const clean = w.replace(/[^A-Za-z]/g, '');
      if (/^[A-Z][a-z]{2,}$/.test(clean) && !corpus.includes(clean.toLowerCase())) {
        return { ok: false, why: 'names something that is not in the facts' };
      }
    }
  }
  return { ok: true, text };
}

export async function guardedSummary(params: {
  signals: Signals;
  caps: CapTracker;
  now: number;
  // The model call. Absent means no model is configured.
  model?: (input: string) => Promise<unknown>;
  timeoutMs?: number;
}): Promise<SummaryResult> {
  const rulesText = buildReviewText(params.signals);
  const fallback = (why: string, raw?: string): SummaryResult => ({
    text: rulesText,
    log: { modelInput: rulesText, rawOutput: raw, source: 'rules', why },
  });
  if (params.model === undefined) return fallback('no model configured');
  if (!params.caps.tryConsume('modelCalls', 1, params.now)) return fallback('daily model cap reached');

  let raw: unknown;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    raw = await Promise.race([
      params.model(rulesText),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), params.timeoutMs ?? MODEL_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return fallback('model unavailable or too slow');
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
  const rawText = typeof raw === 'string' ? raw.slice(0, MAX_SUMMARY_CHARS * 2) : undefined;
  const checked = validateSummary(raw, params.signals, rulesText);
  if (!checked.ok) return fallback('model output rejected: ' + checked.why, rawText);
  return { text: checked.text, log: { modelInput: rulesText, rawOutput: rawText, source: 'model' } };
}
