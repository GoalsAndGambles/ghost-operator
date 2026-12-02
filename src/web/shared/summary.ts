// Pure HTML for the plain call summary (Requirement 21). Used by the review card
// (simulator, owner page and demo desk) and the simulated text result. Every
// value is escaped, and the text is large (see .plain-summary in switchboard.css).

import { SUMMARY_HEADINGS, type PlainSummary, type SummarySentence } from '../../owner/summary.js';

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function part(heading: string, key: string, list: readonly SummarySentence[]): string {
  return (
    '<div class="summary-part" data-part="' + key + '"><h3>' + esc(heading) + '</h3>' +
    list.map((s) => '<p>' + esc(s.text) + '</p>').join('') +
    '</div>'
  );
}

// landmark is false for a copy inside the call screen (Requirement 28), so the page never has two regions with one name.
export function renderSummary(summary: PlainSummary, opts: { readonly landmark?: boolean } = {}): string {
  const lists = [summary.found, summary.did, summary.should, summary.next] as const;
  const keys = ['found', 'did', 'should', 'next'] as const;
  const landmark = opts.landmark !== false;
  return (
    (landmark ? '<section class="plain-summary" aria-label="Plain summary">' : '<div class="plain-summary">') +
    (summary.simulated ? '<p class="banner-sim"><strong>Simulated.</strong> Made-up call, made-up facts.</p>' : '') +
    SUMMARY_HEADINGS.map((h, i) => part(h, keys[i] ?? 'found', lists[i] ?? [])).join('') +
    (landmark ? '</section>' : '</div>')
  );
}