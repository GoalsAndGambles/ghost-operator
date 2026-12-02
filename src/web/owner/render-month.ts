// Pure HTML for the "This month" report on the owner page (Requirement 32). Every number comes from the report, which
// counts the stored calls, texts and link checks. The container has a print layout (month.css).

import type { MonthReport } from '../../owner/month-report.js';
import { escapeHtml } from './render.js';

export function renderMonth(r: MonthReport, opts: { demo: boolean }): string {
  return (
    '<section class="month" aria-label="This month">' +
    '<h2>This month</h2>' +
    (opts.demo ? '<p class="banner-sim"><strong>Simulated.</strong> Built from the made-up demo data. Nothing here is real.</p>' : '') +
    '<p class="note">The last ' + r.days + ' days, counted from what Ghost Operator stored. Nothing here is estimated.</p>' +
    '<ul class="month-lines">' + r.lines.map((l) => '<li data-line="' + l.key + '">' + escapeHtml(l.text) + '</li>').join('') + '</ul>' +
    '<h3>Red flags seen most</h3>' +
    (r.topFlags.length === 0
      ? '<p>' + escapeHtml(r.flagsLine) + '</p>'
      : '<ol class="month-flags">' + r.topFlags.map((f) => '<li class="month-flag">' + escapeHtml(f.label) + ' <span class="note">seen ' + f.count + (f.count === 1 ? ' time' : ' times') + '</span></li>').join('') + '</ol>') +
    '<p class="month-actions"><button type="button" class="small" data-print>Print this page</button></p>' +
    '</section>'
  );
}
