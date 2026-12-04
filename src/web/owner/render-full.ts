// The full view of the owner desk (Requirements 37.8 to 37.13 and 38.6, 38.7, 38.10): numbers, a protection level, charts and
// panels, for the family helper. Pure HTML; every dynamic value is escaped and every number is read from the server's `desk`
// data, so it is the same number the simple view shows. The charts are inline SVG, each with a text table.

import { escapeHtml } from './render.js';
import { renderLinksTab } from './render-links.js';
import { renderMonth } from './render-month.js';
import { whenLocal } from './when.js';
import { ghost, icon, type IconName } from '../shared/icons.js';
import type { ChartDay, DeskTiles, PeriodKey, PeriodView, Protection } from '../../owner/desk-stats.js';
import type { DashboardData } from './render-dashboard.js';

export { whenLocal } from './when.js';

const PERIODS: readonly { readonly key: PeriodKey; readonly label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'd7', label: '7 days' },
  { key: 'd30', label: '30 days' },
];

interface TileDef {
  readonly key: keyof DeskTiles;
  readonly label: string;
  readonly icon: IconName;
}

export const TILE_DEFS: readonly TileDef[] = [
  { key: 'callsScreened', label: 'Calls screened', icon: 'calls' },
  { key: 'rangThrough', label: 'Rang through', icon: 'ring' },
  { key: 'voicemail', label: 'Sent to voicemail', icon: 'voicemail' },
  { key: 'scamsStopped', label: 'Scams stopped', icon: 'scam' },
  { key: 'textsFlagged', label: 'Texts flagged', icon: 'texts' },
  { key: 'linksChecked', label: 'Links checked', icon: 'links' },
  { key: 'wrongCodeEntries', label: 'Wrong code entries', icon: 'wrong' },
  { key: 'codePauses', label: 'Code pauses', icon: 'pause' },
];

const VERDICT_WORDS: Readonly<Record<string, string>> = { safe: 'Looks safe', unsure: 'Not sure', scam: 'Looks like a scam' };
const ACTION_WORDS: Readonly<Record<string, string>> = { connect: 'Rang through', voicemail: 'Voicemail', callback: 'Callback', block: 'Blocked' };

export function renderPeriodButtons(current: PeriodKey): string {
  return (
    '<div class="period" role="group" aria-label="Period">' +
    PERIODS.map((p) => '<button type="button" class="small" data-period="' + p.key + '" aria-pressed="' + (p.key === current) + '">' + p.label + '</button>').join('') +
    '</div>'
  );
}

export function renderTiles(p: PeriodView): string {
  const all = Object.values(p.tiles);
  // Eight zeros would look like data. Say it in a sentence instead.
  if (all.every((n) => n === 0)) return '<p class="note empty-note" id="tiles-empty">' + escapeHtml(p.emptyText) + '</p>';
  // The thin bar compares each number with the largest number in this row.
  const biggest = Math.max(1, ...all);
  return (
    '<ul class="stats" aria-label="Numbers for ' + escapeHtml(p.label.toLowerCase()) + '">' +
    TILE_DEFS.map((d) => {
      const n = p.tiles[d.key];
      const bar = '<span class="bar" aria-hidden="true"><span style="width:' + Math.round((n / biggest) * 100) + '%"></span></span>';
      return (
        '<li class="stat" data-stat="' + d.key + '"><span class="stat-icon" aria-hidden="true">' + icon(d.icon) + '</span>' +
        '<span class="stat-num">' + n + '</span><span class="stat-label">' + d.label + '</span>' + bar + '</li>'
      );
    }).join('') +
    '</ul>'
  );
}

// The compact card on the Overview: the ring, the grade, how many checks are in place, and one link to the full checklist
// in Safety settings (Requirement 38.17).
export function renderProtection(p: Protection): string {
  const arc = Math.round((p.score / p.outOf) * 100);
  return (
    '<section class="card protect" aria-labelledby="protect-h"><h3 id="protect-h">' + icon('check') + 'Protection level</h3>' +
    '<div class="grade-row"><svg class="gauge" viewBox="0 0 36 36" width="96" height="96" aria-hidden="true" focusable="false">' +
    '<circle cx="18" cy="18" r="15.9" fill="none" stroke="#dfe6f5" stroke-width="3"/>' +
    '<circle cx="18" cy="18" r="15.9" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-dasharray="' + arc + ' 100" transform="rotate(-90 18 18)"/>' +
    '<text x="18" y="23.5" text-anchor="middle" font-size="16" font-weight="bold" fill="#1e3a8a">' + p.letter + '</text></svg>' +
    '<p class="grade-text"><strong class="grade-letter">Grade ' + p.letter + '</strong><br><span>' + p.score + ' of ' + p.outOf + ' checks are in place.</span></p></div>' +
    '<p class="card-link"><a href="#settings" data-goto-tab="settings">See what to raise</a></p></section>'
  );
}

// The full checklist, what it measures and what raises the level. It lives in Safety settings, above the switches.
export function renderChecklist(p: Protection): string {
  return (
    '<section class="card checklist" aria-labelledby="checklist-h"><h3 id="checklist-h">' + icon('check') + 'Protection checklist</h3>' +
    '<p class="grade-line"><strong>Grade ' + p.letter + '</strong>. ' + p.score + ' of ' + p.outOf + ' checks are in place.</p>' +
    '<p class="note">' + escapeHtml(p.measures) + '</p>' +
    '<ul class="checks">' +
    p.items
      .map((i) => '<li class="' + (i.ok ? 'check-ok' : 'check-todo') + '"><strong>' + (i.ok ? 'In place: ' : 'To raise it: ') + '</strong>' + escapeHtml(i.label) + '<br><span class="note">' + escapeHtml(i.help) + '</span></li>')
      .join('') +
    '</ul></section>'
  );
}

const SERIES: readonly { readonly key: 'rangThrough' | 'voicemail' | 'blocked' | 'other'; readonly label: string; readonly cls: string }[] = [
  { key: 'rangThrough', label: 'Rang through', cls: 'seg-ring' },
  { key: 'voicemail', label: 'Voicemail', cls: 'seg-voice' },
  { key: 'blocked', label: 'Blocked', cls: 'seg-block' },
  { key: 'other', label: 'Callback or still waiting', cls: 'seg-other' },
];

// One line for each outcome across the days, with a dot on every day so a single day still shows. The same numbers are in the table.
export function renderChart(p: PeriodView): string {
  if (p.empty) return '<section class="card chart" aria-labelledby="chart-h"><h3 id="chart-h">' + icon('decisions') + 'Activity</h3><p class="note">' + escapeHtml(p.emptyText) + '</p></section>';
  const days: readonly ChartDay[] = p.chart;
  const W = 640;
  const H = 150;
  const padL = 30;
  const padB = 24;
  const padT = 8;
  const max = Math.max(1, ...days.map((d) => Math.max(d.rangThrough, d.voicemail, d.blocked, d.other)));
  const step = days.length > 1 ? (W - padL - 12) / (days.length - 1) : 0;
  const xAt = (i: number): number => (days.length > 1 ? padL + i * step : padL + (W - padL) / 2);
  const yAt = (n: number): number => H - padB - ((H - padB - padT) * n) / max;
  const every = Math.ceil(days.length / 7);
  let marks = '';
  for (const frac of [0, 0.5, 1]) {
    const v = Math.round(max * frac);
    marks += '<line x1="' + padL + '" y1="' + yAt(max * frac).toFixed(1) + '" x2="' + W + '" y2="' + yAt(max * frac).toFixed(1) + '" stroke="currentColor" stroke-opacity="0.25" stroke-width="1"/>' +
      '<text x="' + (padL - 6) + '" y="' + (yAt(max * frac) + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="currentColor">' + v + '</text>';
  }
  let lines = '';
  for (const s of SERIES) {
    const pts = days.map((d, i) => xAt(i).toFixed(1) + ',' + yAt(d[s.key]).toFixed(1));
    if (days.length > 1) lines += '<polyline class="line ' + s.cls + '" fill="none" stroke-width="2.5" stroke-linejoin="round" points="' + pts.join(' ') + '"/>';
    days.forEach((d, i) => {
      lines += '<circle class="dot ' + s.cls + '" cx="' + xAt(i).toFixed(1) + '" cy="' + yAt(d[s.key]).toFixed(1) + '" r="3.5"><title>' + escapeHtml(d.day + ': ' + d[s.key] + ' ' + s.label.toLowerCase()) + '</title></circle>';
    });
  }
  days.forEach((d, i) => {
    if (i % every === 0) marks += '<text x="' + xAt(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="11" fill="currentColor">' + escapeHtml(d.day.slice(5)) + '</text>';
  });
  const table =
    '<div class="visually-hidden"><table><caption>Calls by day, ' + escapeHtml(p.label.toLowerCase()) + '</caption><thead><tr><th scope="col">Day</th>' +
    SERIES.map((s) => '<th scope="col">' + s.label + '</th>').join('') + '</tr></thead><tbody>' +
    days.map((d) => '<tr><th scope="row">' + escapeHtml(d.day) + '</th>' + SERIES.map((s) => '<td>' + d[s.key] + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>';
  return (
    '<section class="card chart" aria-labelledby="chart-h"><h3 id="chart-h">' + icon('decisions') + 'Activity</h3>' +
    '<ul class="legend">' + SERIES.map((s) => '<li><span class="swatch ' + s.cls + '" aria-hidden="true"></span>' + s.label + '</li>').join('') + '</ul>' +
    '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Calls by day, one line for each thing that happened. The numbers are in the table after the chart.">' +
    marks + lines + '</svg>' + table + '</section>'
  );
}

const VERDICT_ROWS: readonly { readonly key: 'safe' | 'unsure' | 'scam'; readonly label: string; readonly cls: string }[] = [
  { key: 'safe', label: 'Safe', cls: 'seg-ring' },
  { key: 'unsure', label: 'Unsure', cls: 'seg-voice' },
  { key: 'scam', label: 'Scam', cls: 'seg-block' },
];

// A ring of safe, unsure and scam counts (Requirement 38.7), from the same stored calls as Calls screened. Counts only.
export function renderVerdicts(p: PeriodView): string {
  const total = p.verdicts.safe + p.verdicts.unsure + p.verdicts.scam;
  if (total === 0) return '<section class="card verdicts" aria-labelledby="verdicts-h"><h3 id="verdicts-h">' + icon('verdict') + 'Verdicts</h3><p class="note">' + escapeHtml(p.emptyText) + '</p></section>';
  let offset = 0;
  const arcs = VERDICT_ROWS.map((r) => {
    const len = (p.verdicts[r.key] / total) * 100;
    const arc = len === 0 ? '' : '<circle class="ring-seg ' + r.cls + '" cx="18" cy="18" r="15.9" fill="none" stroke-width="4" stroke-dasharray="' + len.toFixed(2) + ' ' + (100 - len).toFixed(2) + '" stroke-dashoffset="' + (-offset).toFixed(2) + '" transform="rotate(-90 18 18)"/>';
    offset += len;
    return arc;
  }).join('');
  const rows = VERDICT_ROWS.map(
    (r) => '<tr><th scope="row">' + r.label + '</th><td>' + p.verdicts[r.key] + '</td><td>' + Math.round((p.verdicts[r.key] / total) * 100) + '%</td></tr>',
  ).join('');
  return (
    '<section class="card verdicts" aria-labelledby="verdicts-h"><h3 id="verdicts-h">' + icon('verdict') + 'Verdicts</h3>' +
    '<div class="verdict-row"><svg class="ring" viewBox="0 0 36 36" width="112" height="112" role="img" aria-label="Safe, unsure and scam calls, as a ring. The numbers are in the table beside it.">' + arcs +
    '<text x="18" y="19.5" text-anchor="middle" font-size="7" font-weight="bold" fill="currentColor">' + total + '</text>' +
    '<text x="18" y="25" text-anchor="middle" font-size="3.4" fill="currentColor">calls</text></svg>' +
    '<table class="verdict-table"><caption>Calls by verdict, ' + escapeHtml(p.label.toLowerCase()) + '</caption><thead><tr><th scope="col">Verdict</th><th scope="col">Calls</th><th scope="col">Share</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
    '<p class="note">Counted from the same stored calls as Calls screened. A scam is a call that was blocked or stopped. A safe call had a low suggested risk.</p></section>'
  );
}

// Where calls came from. With a limit it is the short list for the Overview (the top rows and a See all link to This month);
// without one it is the full list (Requirement 38.17, 38.18).
export function renderWhere(p: PeriodView, opts: { readonly limit?: number } = {}): string {
  const rows = opts.limit === undefined ? p.where : p.where.slice(0, opts.limit);
  return (
    '<section class="card where" aria-labelledby="where-h"><h3 id="where-h">' + icon('where') + 'Where calls came from</h3>' +
    '<p class="note">City and state Twilio reports for each number</p>' +
    (p.where.length === 0
      ? '<p class="note">' + escapeHtml(p.emptyText) + '</p>'
      : '<ul class="plain">' + rows.map((w) => '<li><span>' + escapeHtml(w.place) + '</span><strong>' + w.count + '</strong></li>').join('') + '</ul>') +
    (opts.limit !== undefined && p.where.length > 0 ? '<p class="card-link"><a href="#month" data-goto-tab="month">See all</a></p>' : '') +
    '</section>'
  );
}

function panel(id: string, title: string, body: string): string {
  return '<section class="card" aria-labelledby="' + id + '-h"><h3 id="' + id + '-h">' + title + '</h3>' + body + '</section>';
}

function whenIn(data: DashboardData): (ms: number) => string {
  const off = data.desk?.tzOffsetMinutes ?? 0;
  return (ms) => whenLocal(ms, off);
}

// The last 3 decisions, one line each, and a See all link to the Decision log. The reasons stay in the text of the row; the
// style cuts the line, the markup does not.
export function renderRecentDecisions(data: DashboardData): string {
  const at = whenIn(data);
  const decisions = data.log.slice(0, 3);
  const body =
    decisions.length === 0
      ? '<p class="note">No decided calls yet.</p>'
      : '<ul class="plain recent-list">' +
        decisions
          .map(
            (e) =>
              '<li class="recent-row"><strong>' + escapeHtml(ACTION_WORDS[e.action] ?? e.action) + '</strong> for ' + escapeHtml(e.number) + ' <span class="note">' +
              escapeHtml(at(e.decidedAt)) + '. ' + e.reasons.map(escapeHtml).join(' ') + '</span></li>',
          )
          .join('') +
        '</ul><p class="card-link"><a href="#log" data-goto-tab="log">See all</a></p>';
  return panel('recent', icon('decisions') + 'Recent decisions', body);
}

// Notes from calls (This month tab).
export function renderNotes(data: DashboardData): string {
  const at = whenIn(data);
  const noted = data.log.filter((e) => e.note !== undefined && e.note !== '').slice(0, 5);
  const notes =
    noted.length === 0
      ? '<p class="note">No notes from calls yet.</p>'
      : '<ul class="plain">' + noted.map((e) => '<li><div>' + escapeHtml(e.note ?? '') + '<br><span class="note">' + escapeHtml(e.number) + ', ' + escapeHtml(at(e.decidedAt)) + '</span></div></li>').join('') + '</ul>';
  return panel('notes', 'Notes from calls', notes);
}

// Reports: the monthly report lines, the callbacks and the calls with a report ready (This month tab).
export function renderReports(data: DashboardData): string {
  const ready = data.log.filter((e) => e.reportReady).length;
  const reports =
    '<ul class="plain">' +
    (data.month === undefined ? '<li class="note">No monthly report yet.</li>' : data.month.lines.map((l) => '<li>' + escapeHtml(l.text) + '</li>').join('')) +
    '<li>' + (data.callbacks.length === 0 ? 'No callback requests.' : data.callbacks.length + (data.callbacks.length === 1 ? ' callback is waiting.' : ' callbacks are waiting.')) + '</li>' +
    '<li>' + (ready === 0 ? 'No calls have a report ready.' : ready + (ready === 1 ? ' call has a report ready, tap to file it from the Decision log.' : ' calls have a report ready, tap to file them from the Decision log.')) + '</li></ul>';
  return panel('reports', 'Reports', reports);
}

// Links reviewed (Links tab). It lists the same checks the Links checked tile counts, for the chosen period and the owner's
// day (Requirement 38.10).
export function renderLinksReviewed(data: DashboardData, p: PeriodView): string {
  const at = whenIn(data);
  const when = p.key === 'today' ? 'today' : 'in the last ' + (p.key === 'd7' ? '7' : '30') + ' days';
  const reviewed =
    p.links.length === 0
      ? '<p class="note">No links were checked ' + when + '.</p>'
      : '<p class="note">' + p.linksTotal + (p.linksTotal === 1 ? ' link was' : ' links were') + ' checked ' + when +
        (p.linksTotal > p.links.length ? '. Showing the newest ' + p.links.length + '.' : '.') + '</p><ul class="plain">' +
        p.links
          .map((l) => '<li class="link-row"><div><strong>' + escapeHtml(l.domain) + '</strong> <span class="tag">' + (VERDICT_WORDS[l.verdict] ?? l.verdict) + '</span> <span class="tag">' + (l.approved ? 'Approved' : 'Not approved') + '</span><br><span class="note">' + escapeHtml(at(l.at)) + '</span></div></li>')
          .join('') +
        '</ul>';
  return panel('links', icon('links') + 'Links reviewed', reviewed);
}

// The full view's Links tab: the link check and approved sites, then Links reviewed under the period switch.
export function renderLinksTabFull(data: DashboardData, period: PeriodKey): string {
  const base = renderLinksTab(data.approvedSites ?? []);
  const p = data.desk?.periods[period];
  if (p === undefined) return base;
  return base + '<div class="tab-more">' + renderPeriodButtons(period) + renderLinksReviewed(data, p) + '</div>';
}

// The full view's This month tab: the report, then (outside the printed part) the full Where calls came from list under the
// period switch, Notes from calls and Reports.
export function renderMonthTab(data: DashboardData, period: PeriodKey, opts: { readonly demo: boolean }): string {
  const report = data.month === undefined ? '<p class="note">No report yet.</p>' : renderMonth(data.month, opts);
  const p = data.desk?.periods[period];
  return (
    report + '<div class="tab-more">' +
    (p === undefined ? '' : renderPeriodButtons(period) + renderWhere(p)) +
    '<div class="panels">' + renderNotes(data) + renderReports(data) + '</div></div>'
  );
}

export interface OverviewOptions {
  readonly demo: boolean;
}

export function renderOverview(data: DashboardData, period: PeriodKey, opts: OverviewOptions): string {
  const desk = data.desk;
  if (desk === undefined) return '<h2>Overview</h2><p class="note">The numbers are not available yet.</p>';
  const p = desk.periods[period];
  return (
    '<div class="overview-head"><h2>Overview</h2>' + renderPeriodButtons(period) + '</div>' + (opts.demo ? '<p class="demo-tag">Demo data</p>' : '') +
    '<div class="top-grid">' + renderProtection(desk.protection) + '<div class="tiles-col">' + renderTiles(p) + '</div></div>' +
    '<div class="overview-grid">' + renderChart(p) + renderVerdicts(p) + '</div>' +
    '<div class="overview-lower">' + renderWhere(p, { limit: 3 }) + renderRecentDecisions(data) + '</div>'
  );
}

export function renderFullFrame(menu: string, body: string): string {
  return (
    '<div class="desk desk-full" data-view="full"><div class="desk-grid">' +
    '<div class="desk-side"><div class="brand">' + ghost('brand-ghost') + '<p class="brand-name">GHOST<span>OPERATOR</span></p></div>' +
    '<nav aria-label="Dashboard" class="desk-menu">' + menu + '</nav>' +
    '<div class="side-foot"><button type="button" class="small" data-switch-view="simple">Simple view</button></div></div>' +
    '<div class="desk-content"><div id="tab-body">' + body + '</div><div id="card-view" aria-live="polite"></div></div></div>' +
    '</div>'
  );
}
