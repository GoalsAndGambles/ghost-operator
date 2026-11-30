// Data retention (ASVS V8.3). Pure: no I/O, no clock reads. Removes stored calls
// (with their transcripts and decisions), texts, callback entries and report
// "filed" marks older than the retention window.
//
// It never touches the allow and block lists, access codes, push subscriptions or
// the text opt-out and code-attempt state. Voice consent lives in the voice store,
// not here. Recordings held by Twilio are not deleted by this app.

import type { OwnerState } from './state.js';

export const DEFAULT_RETENTION_DAYS = 30;
export const DAY_MS = 24 * 60 * 60 * 1000;

// RETENTION_DAYS: a whole number of days, 1 or more. Anything else means the default.
export function retentionDaysFromEnv(value: string | undefined): number {
  const v = value?.trim();
  if (v === undefined || !/^\d{1,5}$/.test(v)) return DEFAULT_RETENTION_DAYS;
  const n = Number(v);
  return n >= 1 ? n : DEFAULT_RETENTION_DAYS;
}

export interface PruneResult {
  readonly state: OwnerState;
  readonly removedCalls: number;
  readonly removedTexts: number;
}

export function pruneOwnerState(state: OwnerState, now: number, retentionDays: number): PruneResult {
  const cutoff = now - retentionDays * DAY_MS;
  const keptCalls = Object.entries(state.calls).filter(([, c]) => c.receivedAt >= cutoff);
  const keptTexts = Object.entries(state.texts).filter(([, t]) => t.receivedAt >= cutoff);
  const removedCalls = Object.keys(state.calls).length - keptCalls.length;
  const removedTexts = Object.keys(state.texts).length - keptTexts.length;
  const callIds = new Set(keptCalls.map(([id]) => id));
  const callbacks = state.callbacks.filter((c) => c.requestedAt >= cutoff && callIds.has(c.callId));
  const reportsFiled = Object.fromEntries(Object.entries(state.reportsFiled).filter(([id]) => callIds.has(id)));
  if (
    removedCalls === 0 &&
    removedTexts === 0 &&
    callbacks.length === state.callbacks.length &&
    Object.keys(reportsFiled).length === Object.keys(state.reportsFiled).length
  ) {
    return { state, removedCalls: 0, removedTexts: 0 };
  }
  return {
    state: { ...state, calls: Object.fromEntries(keptCalls), texts: Object.fromEntries(keptTexts), callbacks, reportsFiled },
    removedCalls,
    removedTexts,
  };
}
