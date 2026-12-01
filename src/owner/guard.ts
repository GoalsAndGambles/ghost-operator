// The guard record for one live call (Requirement 22). Pure: no I/O, no clock reads.
//
// Nothing here can end, block or change a call. The functions only keep text and
// warnings; "End the call" is a separate, owner-initiated request handled by the
// server. The record lives inside the call record, so the retention job removes it.
// Only transcript text of the caller's side is kept, never audio.

import { CALL_BACK_ADVICE, scanUtterance } from '../engine/guard.js';
import type { GuardHit, GuardNotRunningWhy, GuardRecord } from './calls.js';
import type { OwnerState } from './state.js';
import { redactCode } from './texts.js';

export const MAX_GUARD_LINES = 200;
export const MAX_LINE_CHARS = 300;
export const MAX_SAID_CHARS = 200;

// code maple1947 (the text rule) and also my code is maple1947. Every copy of the value goes.
const SPOKEN_CODE_RE = /\bcode\s+(?:is|was|equals)\s+([A-Za-z0-9]{4,12})\b/gi;

export function removeSpokenCode(text: string): string {
  const first = redactCode(text).text;
  const values = [...first.matchAll(SPOKEN_CODE_RE)].map((m) => m[1]).filter((v): v is string => v !== undefined);
  if (values.length === 0) return first;
  const copies = new RegExp([...new Set(values.map((v) => v.toLowerCase()))].sort((a, b) => b.length - a.length).join('|'), 'gi');
  return first.replace(copies, '[removed]');
}

export function startGuard(now: number): GuardRecord {
  return { status: 'running', startedAt: now, lines: [], hits: [] };
}

function plain(text: string): string {
  return text.replace(/[\u2014\u2013]/g, ' ').replace(/\s+/g, ' ').trim();
}

export interface AddResult {
  readonly record: GuardRecord;
  // Set only when this line started a new warning.
  readonly hit?: GuardHit;
}

// Add one final utterance from the caller's track. The words are scanned as they
// were said; what is stored has any spoken access code value removed.
// known is true for a caller with a valid access code or on the allow list: the warning then ends with the call-back advice.
export function addGuardLine(record: GuardRecord, text: string, now: number, known = false): AddResult {
  if (record.status !== 'running') return { record };
  const said = plain(text);
  if (said === '') return { record };
  const stored = plain(removeSpokenCode(said)).slice(0, MAX_LINE_CHARS);
  const lines = record.lines.length >= MAX_GUARD_LINES ? record.lines : [...record.lines, { at: now, text: stored }];
  const finding = record.muted === true ? null : scanUtterance(said);
  if (finding === null || record.hits.some((h) => h.category === finding.category)) {
    return { record: { ...record, lines } };
  }
  const hit: GuardHit = {
    id: 'g' + (record.hits.length + 1),
    at: now,
    category: finding.category,
    phrases: finding.phrases.map(plain),
    said: stored.slice(0, MAX_SAID_CHARS),
    why: known ? finding.why + ' ' + CALL_BACK_ADVICE : finding.why,
  };
  return { record: { ...record, lines, hits: [...record.hits, hit] }, hit };
}

// The owner's answer to a warning. "known" stops new warnings on this call.
export function respondToHit(record: GuardRecord, hitId: string, kind: 'end' | 'known', now: number): GuardRecord {
  if (!record.hits.some((h) => h.id === hitId)) return record;
  const hits = record.hits.map((h) => (h.id === hitId && h.response === undefined ? { ...h, response: { kind, at: now } } : h));
  return kind === 'known' ? { ...record, hits, muted: true } : { ...record, hits };
}

export function unansweredHits(record: GuardRecord): GuardHit[] {
  return record.hits.filter((h) => h.response === undefined);
}

export function markNotRunning(record: GuardRecord, why: GuardNotRunningWhy): GuardRecord {
  if (record.status === 'not_running') return record;
  return { ...record, status: 'not_running', notRunningWhy: why };
}

export function finishGuard(record: GuardRecord): GuardRecord {
  return record.status === 'running' ? { ...record, status: 'finished' } : record;
}

// A warning that still waits for the owner's answer, for the owner page banner.
export interface GuardWarning {
  readonly callId: string;
  readonly hitId: string;
  readonly number: string;
  readonly category: string;
  readonly said: string;
  readonly why: string;
  readonly at: number;
  // True while the guard is still listening, so the call may still be going.
  readonly live: boolean;
}

export const WARNING_MAX_AGE_MS = 30 * 60 * 1000;

export function guardWarnings(state: OwnerState, now: number): GuardWarning[] {
  const out: GuardWarning[] = [];
  for (const call of Object.values(state.calls)) {
    const g = call.guard;
    if (g === undefined) continue;
    for (const hit of unansweredHits(g)) {
      if (now - hit.at > WARNING_MAX_AGE_MS) continue;
      out.push({ callId: call.id, hitId: hit.id, number: call.signals.from, category: hit.category, said: hit.said, why: hit.why, at: hit.at, live: g.status === 'running' });
    }
  }
  return out.sort((a, b) => b.at - a.at);
}