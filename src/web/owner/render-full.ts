// The full view of the owner desk (Requirement 37.8 to 37.13): numbers, a protection level, a chart and panels, for the
// family helper. Pure HTML; every dynamic value is escaped and every number is read from the server's `desk` data, so it
// is the same number the simple view shows. The chart is an inline SVG with a text table for screen readers.

import { escapeHtml } from './render.js';
import type { ChartDay, DeskTiles, PeriodKey, PeriodView, Protection } from '../../owner/desk-stats.js';
import type { DashboardData } from './render-dashboard.js';

const PERIODS: readonly { readonly key: PeriodKey; readonly label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'd7', label: '7 days' },
  { key: 'd30', label: '30 days' },
];

interface TileDef {
  readonly key: keyof DeskTiles;
  readonly label: string;
  // Show a small bar for the share of all calls screened.
  readonly share: boolean;
}

export const TILE_DEFS: readonly TileDef[] = [
  { key: 'callsScreened', label: 'Calls screened', share: false },
  { key: 'rangThrough', label: 'Rang through', share: true },
  { key: 'voicemail', label: 'Sent to voicemail', share: true },
  { key: 'scamsStopped', label: 'Scams stopped', share: true },
  { key: 'textsFlagged', label: 'Texts flagged', share: false },
  { key: 'linksChecked', label: 'Links checked', share: false },
  { key: 'wrongCodeEntries', label: 'Wrong code entries', share: false },
  { key: 'codePauses', label: 'Code pauses', share: false },
];

const VERDICT_WORDS: Readonly<Record<string, string>> = { safe: 'Looks safe', unsure: 'Not sure', scam: 'Looks like a scam' };
const ACTION_WORDS: Readonly<Record<string, string>> = { connect: 'Rang through', voicemail: 'Voicemail', callback: 'Callback', block: 'Blocked' };

function when(ms: number): string {
  return new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}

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
  return (
    '<ul class="stats" aria-label="Numbers for ' + escapeHtml(p.label.toLowerCase()) + '">' +
    TILE_DEFS.map((d) => {
      const n = p.tiles[d.key];
      const total = p.tiles.callsScreened;
      const bar = d.share && total > 0 ? '<span class="bar" aria-hidden="true"><span style="width:' + Math.min(100, Math.round((n / total) * 100)) + '%"></span></span>' : '';
      return '<li class="stat" data-stat="' + d.key + '"><span class="stat-num">' + n + '</span><span class="stat-label">' + d.label + '</span>' + bar + '</li>';
    }).join('') +
    '</ul>'
  );
}

export function renderProtection(p: Protection): string {
  const arc = Math.round((p.score / p.outOf) * 100);
  return (
    '<section class="card protect" aria-labelledby="protect-h"><h3 id="protect-h">Protection level</h3>' +
    '<div class="grade-row"><svg class="gauge" viewBox="0 0 36 36" width="96" height="96" aria-hidden="true" focusable="false">' +
    '<circle cx="18" cy="18" r="15.9" fill="none" stroke="#2b3a2f" stroke-width="3.5"/>' +
    '<circle cx="18" cy="18" r="15.9" fill="none" stroke="currentColor" stroke-width="3.5" stroke-dasharray="' + arc + ' 100" transform="rotate(-90 18 18)"/>' +
    '<text x="18" y="23" text-anchor="middle" font-size="16" fill="currentColor">' + p.letter + '</text></svg>' +
    '<p class="grade-text"><strong class="grade-letter">Grade ' + p.letter + '</strong><br><span>' + p.score + ' of ' + p.outOf + ' checks are in place.</span></p></div>' +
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

export function renderChart(p: PeriodView): string {
  if (p.empty) return '<section class="card chart" aria-labelledby="chart-h"><h3 id="chart-h">Calls by day</h3><p class="note">' + escapeHtml(p.emptyText) + '</p></section>';
  const days: readonly ChartDay[] = p.chart;
  const W = 640;
  const H = 180;
  const pad = 24;
  const max = Math.max(1, ...days.map((d) => d.rangThrough + d.voicemail + d.blocked + d.other));
  const slot = (W - pad) / days.length;
  const barW = Math.max(4, slot * 0.7);
  const every = Math.ceil(days.length / 8);
  let bars = '';
  days.forEach((d, i) => {
    const x = pad + i * slot + (slot - barW) / 2;
    let y = H - pad;
    for (const s of SERIES) {
      const n = d[s.key];
      if (n === 0) continue;
      const h = ((H - pad - 8) * n) / max;
      y -= h;
      bars += '<rect class="' + s.cls + '" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + barW.toFixed(1) + '" height="' + h.toFixed(1) + '"><title>' + escapeHtml(d.day + ': ' + n + ' ' + s.label.toLowerCase()) + '</title></rect>';
    }
    if (i % every === 0) bars += '<text x="' + (x + barW / 2).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="11" fill="currentColor">' + escapeHtml(d.day.slice(5)) + '</text>';
  });
  const table =
    '<div class="visually-hidden"><table><caption>Calls by day, ' + escapeHtml(p.label.toLowerCase()) + '</caption><thead><tr><th scope="col">Day</th>' +
    SERIES.map((s) => '<th scope="col">' + s.label + '</th>').join('') + '</tr></thead><tbody>' +
    days.map((d) => '<tr><th scope="row">' + escapeHtml(d.day) + '</th>' + SERIES.map((s) => '<td>' + d[s.key] + '</td>').join('') + '</tr>').join('') +
    '</tbody></table></div>';
  return (
    '<section class="card chart" aria-labelledby="chart-h"><h3 id="chart-h">Calls by day</h3>' +
    '<svg class="chart-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Calls by day, split by what happened. The numbers are in the table after the chart.">' +
    '<line x1="' + pad + '" y1="' + (H - pad) + '" x2="' + W + '" y2="' + (H - pad) + '" stroke="currentColor" stroke-width="1"/>' + bars + '</svg>' +
    '<ul class="legend">' + SERIES.map((s) => '<li><span class="swatch ' + s.cls + '" aria-hidden="true"></span>' + s.label + '</li>').join('') + '</ul>' + table + '</section>'
  );
}

export function renderWhere(p: PeriodView): string {
  return (
    '<section class="card where" aria-labelledby="where-h"><h3 id="where-h">Where calls came from</h3>' +
    '<p class="note">City and state Twilio reports for each number</p>' +
    (p.where.length === 0
      ? '<p class="note">' + escapeHtml(p.emptyText) + '</p>'
      : '<ul class="plain">' + p.where.map((w) => '<li><span>' + escapeHtml(w.place) + '</span><strong>' + w.count + '</strong></li>').join('') + '</ul>') +
    '</section>'
  );
}

function panel(id: string, title: string, body: string): string {
  return '<section class="card" aria-labelledby="' + id + '-h"><h3 id="' + id + '-h">' + title + '</h3>' + body + '</section>';
}

export function renderPanels(data: DashboardData): string {
  const decisions = data.log.slice(0, 5);
  const recent =
    decisions.length === 0
      ? '<p class="note">No decided calls yet.</p>'
      : '<ul class="plain">' +
        decisions
          .map(
            (e) =>
              '<li><div><strong>' + escapeHtml(ACTION_WORDS[e.action] ?? e.action) + '</strong> for ' + escapeHtml(e.number) + '<br><span class="note">' +
              escapeHtml(when(e.decidedAt)) + '. ' + e.reasons.map(escapeHtml).join(' ') + '</span></div></li>',
          )
          .join('') +
        '</ul>';
  const noted = data.log.filter((e) => e.note !== undefined && e.note !== '').slice(0, 5);
  const notes =
    noted.length === 0
      ? '<p class="note">No notes from calls yet.</p>'
      : '<ul class="plain">' + noted.map((e) => '<li><div>' + escapeHtml(e.note ?? '') + '<br><span class="note">' + escapeHtml(e.number) + ', ' + escapeHtml(when(e.decidedAt)) + '</span></div></li>').join('') + '</ul>';
  const ready = data.log.filter((e) => e.reportReady).length;
  const reports =
    '<ul class="plain">' +
    (data.month === undefined ? '<li class="note">No monthly report yet.</li>' : data.month.lines.map((l) => '<li>' + escapeHtml(l.text) + '</li>').join('')) +
    '<li>' + (data.callbacks.length === 0 ? 'No callback requests.' : data.callbacks.length + (data.callbacks.length === 1 ? ' callback is waiting.' : ' callbacks are waiting.')) + '</li>' +
    '<li>' + (ready === 0 ? 'No calls have a report ready.' : ready + (ready === 1 ? ' call has a report ready, tap to file it from the Decision log.' : ' calls have a report ready, tap to file them from the Decision log.')) + '</li></ul>';
  const links = data.linksReviewed ?? [];
  const reviewed =
    links.length === 0
      ? '<p class="note">No links were checked yet.</p>'
      : '<ul class="plain">' +
        links
          .map((l) => '<li><div><strong>' + escapeHtml(l.domain) + '</strong> <span class="tag">' + (VERDICT_WORDS[l.verdict] ?? l.verdict) + '</span> <span class="tag">' + (l.approved ? 'Approved' : 'Not approved') + '</span><br><span class="note">' + escapeHtml(when(l.at)) + '</span></div></li>')
          .join('') +
        '</ul>';
  return (
    '<div class="panels">' + panel('recent', 'Recent decisions', recent) + panel('notes', 'Notes from calls', notes) + panel('reports', 'Reports', reports) + panel('links', 'Links reviewed', reviewed) + '</div>'
  );
}

export function renderOverview(data: DashboardData, period: PeriodKey, opts: { readonly demo: boolean }): string {
  const desk = data.desk;
  if (desk === undefined) return '<h2>Overview</h2><p class="note">The numbers are not available yet.</p>';
  const p = desk.periods[period];
  return (
    '<h2>Overview</h2>' + (opts.demo ? '<p class="demo-tag">Demo data</p>' : '') + renderPeriodButtons(period) + renderTiles(p) +
    '<div class="overview-grid">' + renderProtection(desk.protection) + renderChart(p) + renderWhere(p) + '</div>' + renderPanels(data)
  );
}

export function renderFullFrame(menu: string, body: string): string {
  return (
    '<div class="desk desk-full" data-view="full"><p class="switch-view"><a href="#simple" data-switch-view="simple">Show the simple view</a></p>' +
    '<div class="desk-grid"><nav aria-label="Dashboard" class="desk-menu">' + menu + '</nav>' +
    '<div class="desk-content"><div id="tab-body">' + body + '</div><div id="card-view" aria-live="polite"></div></div></div>' +
    '</div>'
  );
}
