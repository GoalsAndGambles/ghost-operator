// The safety limits section of the owner desk (Requirement 43.13): each cap in plain words with what has been used. It is
// shown on the Get help page of the simple view and in Safety settings of the full view. Pure HTML; every value is escaped.
// The demo desk sends no rows, so nothing is drawn there.

import { escapeHtml } from './render.js';

export interface SafetyRowView {
  readonly id: string;
  readonly words: string;
  readonly used: number | null;
  readonly limit: number | null;
}

export const SAFETY_TITLE = 'Safety limits';
export const SAFETY_INTRO = 'These limits keep one person, a robot or a burst of calls from running up your phone bill or filling your inbox. The counts start again when the server restarts.';

export function renderSafetyLimits(rows: readonly SafetyRowView[] | undefined): string {
  if (rows === undefined || rows.length === 0) return '';
  const items = rows
    .map((r) => {
      const full = r.limit !== null && r.used !== null && r.used >= r.limit;
      return '<li class="safety-row' + (full ? ' safety-full' : '') + '" data-safety="' + escapeHtml(r.id) + '">' + (full ? '<strong>Limit reached.</strong> ' : '') + escapeHtml(r.words) + '</li>';
    })
    .join('');
  return '<section class="setting safety-limits" aria-labelledby="safety-h"><h3 id="safety-h">' + SAFETY_TITLE + '</h3><p class="note">' + escapeHtml(SAFETY_INTRO) + '</p><ul class="plain">' + items + '</ul></section>';
}
