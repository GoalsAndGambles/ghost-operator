// Report state for the owner desk (task 11.2, Requirements 14.2 to 14.4). Pure.
// The only thing recorded is that the owner says they filed a report. Ghost
// Operator never files anything: there is no public filing API.

import { isReportWorthy, type ReportKind } from '../report/draft.js';
import type { OwnerState } from './state.js';

export const REPORT_KINDS: readonly ReportKind[] = ['ftc', 'dnc'];

export function isReportKind(v: unknown): v is ReportKind {
  return v === 'ftc' || v === 'dnc';
}

export type FiledResult =
  | { readonly ok: true; readonly state: OwnerState }
  | { readonly ok: false; readonly reason: 'not_found' | 'simulated' | 'not_reportable' };

// Record that the owner says they filed this report. The first mark wins, so a
// double tap keeps the original time.
export function markReportFiled(state: OwnerState, callId: string, kind: ReportKind, now: number): FiledResult {
  const call = state.calls[callId];
  if (call === undefined) return { ok: false, reason: 'not_found' };
  if (call.simulated) return { ok: false, reason: 'simulated' };
  if (!isReportWorthy(call)) return { ok: false, reason: 'not_reportable' };
  const mine = state.reportsFiled[callId] ?? {};
  if (mine[kind] !== undefined) return { ok: true, state };
  return { ok: true, state: { ...state, reportsFiled: { ...state.reportsFiled, [callId]: { ...mine, [kind]: now } } } };
}
