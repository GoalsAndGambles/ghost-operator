// Pure HTML for the owner page "Scam network" tab (Requirement 17.1 to 17.4):
// hotspot tables for 7 and 28 days, recently reported numbers, and the
// evidence pack with a copy button. Every dynamic value is escaped. Locations
// are always "numbers issued in", never where a caller is.

import { escapeHtml } from './render.js';

export interface BucketView { readonly key: string; readonly count: number }
export interface TableView {
  readonly windowDays: number;
  readonly total: number;
  readonly byAreaCode: readonly BucketView[];
  readonly byCarrier: readonly BucketView[];
  readonly byLineType: readonly BucketView[];
  readonly byCategory: readonly BucketView[];
  readonly byHour: readonly BucketView[];
  readonly callerIdFailureRate: number;
}
export interface HotspotsView {
  readonly note: string;
  readonly simulated: boolean;
  readonly tables: readonly TableView[];
}
export interface RecentView {
  readonly number: string;
  readonly category: string;
  readonly areaCode: string;
  readonly simulated: boolean;
}
export interface EvidenceView {
  readonly text: string;
  readonly filedReports: number;
  readonly installs: number;
}

const TOP = 5;

function bucketList(title: string, rows: readonly BucketView[], label: (k: string) => string = (k) => k): string {
  if (rows.length === 0) return '<div><h4>' + escapeHtml(title) + '</h4><p class="note">None.</p></div>';
  return (
    '<div><h4>' + escapeHtml(title) + '</h4><ol class="plain">' +
    rows.slice(0, TOP).map((r) => '<li>' + escapeHtml(label(r.key)) + ': ' + String(r.count) + '</li>').join('') +
    '</ol></div>'
  );
}

function table(t: TableView): string {
  return (
    '<section aria-label="Last ' + String(t.windowDays) + ' days"><h3>Last ' + String(t.windowDays) + ' days</h3>' +
    '<p class="note">' + String(t.total) + ' reported numbers. Caller ID failed on ' + String(Math.round(t.callerIdFailureRate * 100)) + '% of them.</p>' +
    '<div class="hotspot-grid">' +
    bucketList('Number issued in area code', t.byAreaCode) +
    bucketList('Carrier', t.byCarrier) +
    bucketList('Line type', t.byLineType) +
    bucketList('Scam category', t.byCategory) +
    bucketList('Hour of day (UTC)', t.byHour, (k) => k.padStart(2, '0') + ':00') +
    '</div></section>'
  );
}

export function renderHotspots(h: HotspotsView): string {
  return (
    '<h2>Scam network hotspots</h2>' +
    (h.simulated ? '<p class="banner-sim"><strong>Simulated.</strong> This is made-up demo data, not real reports.</p>' : '') +
    '<p class="note">' + escapeHtml(h.note) + ' Reports are unverified consumer reports.</p>' +
    h.tables.map(table).join('')
  );
}

export function renderRecent(list: readonly RecentView[]): string {
  const unique: RecentView[] = [];
  for (const r of list) if (!unique.some((u) => u.number === r.number)) unique.push(r);
  return (
    '<h3>Numbers reported lately</h3><ul class="plain">' +
    (unique.length === 0
      ? '<li class="note">Nothing reported yet.</li>'
      : unique.slice(0, 20).map((r) =>
          '<li><span>' + escapeHtml(r.number) + ' <span class="note">' + escapeHtml(r.category) + ', number issued in area code ' + escapeHtml(r.areaCode) +
          (r.simulated ? ' (simulated)' : '') + '</span></span><button type="button" class="small" data-evidence="' + escapeHtml(r.number) +
          '">Evidence pack</button></li>').join('')) +
    '</ul>' +
    '<form id="evidence-form"><label for="evidence-number">Evidence pack for a number</label>' +
    '<input id="evidence-number" type="text" inputmode="tel" autocomplete="off" placeholder="+14045550100">' +
    '<p><button type="submit" class="small">Build evidence pack</button></p></form>' +
    '<p id="evidence-error" class="error" role="alert"></p>'
  );
}

export function renderEvidence(e: EvidenceView, simulated: boolean): string {
  return (
    '<section class="panel" aria-label="Evidence pack"><h3>Evidence pack</h3>' +
    (simulated ? '<p class="banner-sim"><strong>Simulated.</strong> Made-up data. Do not send this to anyone.</p>' : '') +
    '<p class="note">Built from ' + String(e.filedReports) + ' owner-filed reports. Copy it for an FTC or FCC complaint, or for the carrier that owns the number. Nothing is sent for you.</p>' +
    '<pre class="report-text" id="evidence-text" tabindex="0">' + escapeHtml(e.text) + '</pre>' +
    '<p><button type="button" class="small" data-copy-evidence>Copy evidence pack</button></p>' +
    '<p id="evidence-msg" class="note" role="status"></p></section>'
  );
}
