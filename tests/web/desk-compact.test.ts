// Requirement 38.12 to 38.19: the compact desk. The simple home has a top bar, one banner and tiles with the icon and the title
// on their face (the help line is the accessible description). The full Overview holds the short version of each panel, and
// every panel that left it renders in its own tab with the same data. Pure render functions and the real dashboard view; no browser.
import { describe, expect, it } from 'vitest';
import { dashboardView } from '../../src/server/owner-dashboard.js';
import { seedDemoState } from '../../src/server/demo-seed.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import type { PeriodView } from '../../src/owner/desk-stats.js';
import type { DashboardData } from '../../src/web/owner/render-dashboard.js';
import { renderSettings } from '../../src/web/owner/render-dashboard.js';
import {
  renderChecklist,
  renderLinksTabFull,
  renderMonthTab,
  renderNotes,
  renderOverview,
  renderProtection,
  renderRecentDecisions,
  renderReports,
  renderWhere,
} from '../../src/web/owner/render-full.js';
import { renderSimpleHome, simpleTiles } from '../../src/web/owner/render-simple.js';
import { DEMO_NOTICE } from '../../src/web/owner/demo.js';

const NOW = Date.parse('2026-12-02T15:00:00Z');
const ENV = { env: { push: true, email: true, liveGuardAvailable: true }, tzOffsetMinutes: 0, ownerName: 'Alex' };
const view = (state = seedDemoState(NOW)): DashboardData => JSON.parse(JSON.stringify(dashboardView(state, NOW, undefined, 'true', false, true, 'secret-for-tests-0001', ENV))) as DashboardData;
const text = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const OPTS = { size: 'large', demo: false } as const;
const count = (html: string, re: RegExp): number => (html.match(re) ?? []).length;

const data = view();
const d30 = data.desk?.periods.d30 as PeriodView;
const lots = (n: number): PeriodView => ({ ...d30, where: Array.from({ length: n }, (_, i) => ({ place: 'Town ' + i + ', GA', count: n - i })) });

describe('simple home is compact (38.13, 38.15, 38.16)', () => {
  const html = renderSimpleHome(data, OPTS);

  it('starts with one top bar: a small ghost, the page heading Ghost Operator, and the greeting', () => {
    expect(html).toMatch(/^<div class="topbar">/);
    expect(html).toContain('<h1 class="topbar-name">Ghost Operator</h1>');
    expect(html).toContain('<h2 class="hello">Hello, Alex</h2>');
    expect(html.indexOf('topbar')).toBeLessThan(html.indexOf('class="banner"'));
    expect(count(html, /<h1/g)).toBe(1);
    expect(html).not.toContain('hello-row');
    expect(html).not.toContain('pill-status');
  });

  it('the banner has two lines for the status and one small ghost, and still reads as two sentences', () => {
    expect(html).toContain('<span class="status-big">You are protected.</span> <span class="status-rest">Today: ');
    expect(text(html)).toMatch(/You are protected\. Today: \d+ calls? screened/);
    expect(count(html, /class="mascot"/g)).toBe(1);
  });

  it('a gap in setup keeps its words, in the same two lines', () => {
    const t = text(renderSimpleHome(view(emptyOwnerState), OPTS));
    expect(t).toContain('Not fully set up Add a family number or a code so the ghost knows who to ring through.');
    expect(t).toContain('No calls today.');
  });

  it('every tile names itself by its title and is described by its help line, which is not on the face for a screen reader twice', () => {
    for (const t of simpleTiles(data)) {
      const id = 'tile-help-' + t.id;
      expect(html).toMatch(new RegExp('data-tile="' + t.id + '"[^>]*aria-describedby="' + id + '"|aria-describedby="' + id + '"[^>]*data-tile="' + t.id + '"'));
      expect(html).toContain('<span class="tile-help" id="' + id + '" aria-hidden="true">');
      expect(html).toContain('>' + t.help.replace(/'/g, '&#39;') + '</span>');
    }
    expect(count(html, /class="tile-title"/g)).toBe(7);
  });

  it('the demo notice is one short line', () => {
    expect(DEMO_NOTICE).toBe('Demo: made up, nothing saved');
  });
});

describe('Overview is short (38.17, 38.18)', () => {
  const html = renderOverview(data, 'd30', { demo: true });

  it('has the compact protection card with one link, See what to raise, and no checklist', () => {
    const card = renderProtection(data.desk?.protection as never);
    expect(text(card)).toMatch(/Grade [A-F]/);
    expect(text(card)).toMatch(/\d+ of \d+ checks are in place\./);
    expect(card).toMatch(/<a [^>]*data-goto-tab="settings"[^>]*>See what to raise<\/a>/);
    expect(count(card, /<a /g)).toBe(1);
    expect(html).not.toContain('class="checks"');
    expect(html).not.toContain('only reads your own settings');
    expect(html).not.toContain('To raise it:');
  });

  it('shows none of the switches, the links reviewed, the notes or the reports', () => {
    expect(html).not.toContain('role="switch"');
    expect(html).not.toContain('id="links-h"');
    expect(html).not.toContain('id="notes-h"');
    expect(html).not.toContain('id="reports-h"');
    expect(html).not.toContain('class="switches"');
    expect(text(html)).not.toContain('Notes from calls');
  });

  it('keeps 8 tiles, the chart, Verdicts, Where and Recent decisions, in that order', () => {
    expect(count(html, /<li class="stat"/g)).toBe(8);
    const at = (s: string): number => html.indexOf(s);
    const order = ['id="protect-h"', 'class="stats"', 'id="chart-h"', 'id="verdicts-h"', 'id="where-h"', 'id="recent-h"'].map(at);
    expect(order.every((n) => n >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('Where calls came from shows the top 3 rows and a See all link to This month, with the same top rows as the full list', () => {
    const p = lots(6);
    const short = renderWhere(p, { limit: 3 });
    expect(count(short, /<li>/g)).toBe(3);
    expect(short).toContain('City and state Twilio reports for each number');
    expect(short).toMatch(/<a [^>]*data-goto-tab="month"[^>]*>See all<\/a>/);
    expect(short).toContain('Town 0, GA');
    expect(short).not.toContain('Town 3, GA');
    const full = renderWhere(p);
    expect(count(full, /<li>/g)).toBe(6);
    expect(full).not.toContain('data-goto-tab');
  });

  it('Recent decisions is the last 3 as one-line rows and a See all link to the Decision log', () => {
    const rows = renderRecentDecisions(data);
    expect(count(rows, /<li class="recent-row"/g)).toBe(Math.min(3, data.log.length));
    expect(rows).toMatch(/<a [^>]*data-goto-tab="log"[^>]*>See all<\/a>/);
    // The reasons stay in the page text (the row is cut by the style, not by the markup).
    const first = data.log[0];
    expect(first).toBeDefined();
    for (const r of first?.reasons ?? []) expect(text(rows)).toContain(r);
    expect(text(renderRecentDecisions(view(emptyOwnerState)))).toContain('No decided calls yet.');
  });

  it('every sentence for an empty desk is still there', () => {
    const empty = text(renderOverview(view(emptyOwnerState), 'today', { demo: false }));
    expect(empty).toContain('No decided calls yet.');
    expect(empty).toContain('No calls today.');
  });
});

describe('moved panels render in their own tab with the same data (38.18)', () => {
  it('the checklist and what it measures sit in Safety settings, above the switches', () => {
    const p = data.desk?.protection;
    if (p === undefined) throw new Error('no protection');
    const check = renderChecklist(p);
    expect(check).toContain('class="checks"');
    expect(text(check)).toContain(p.measures);
    for (const i of p.items) expect(text(check)).toContain(i.label);
    expect(count(check, /check-ok|check-todo/g)).toBe(p.items.length);
    const settings = renderSettings(data, {}, undefined, check);
    expect(settings.indexOf('class="checks"')).toBeGreaterThan(settings.indexOf('<h2>Safety settings</h2>'));
    expect(settings.indexOf('class="checks"')).toBeLessThan(settings.indexOf('role="switch"'));
    expect(count(settings, /role="switch"/g)).toBe(8);
    expect(renderSettings(data)).not.toContain('class="checks"');
  });

  it('Links reviewed is in the Links tab with the period switch, and its rows are the Links checked tile', () => {
    for (const key of ['today', 'd7', 'd30'] as const) {
      const p = data.desk?.periods[key] as PeriodView;
      const html = renderLinksTabFull(data, key);
      expect(html).toContain('id="links-h"');
      expect(html).toContain('data-period="' + key + '" aria-pressed="true"');
      expect(count(html, /class="link-row"/g)).toBe(p.tiles.linksChecked);
      expect(html).toContain('<h2>Links</h2>');
      expect(html).toContain('id="link-form"');
      for (const l of p.links) expect(html).toContain(l.domain);
    }
  });

  it('Notes from calls and Reports are in This month, next to the report, with the same lines', () => {
    const html = renderMonthTab(data, 'd30', { demo: true });
    expect(html).toContain('<h2>This month</h2>');
    expect(html).toContain('id="notes-h"');
    expect(html).toContain('id="reports-h"');
    expect(html).toBe(renderMonthTab(data, 'd30', { demo: true }));
    for (const l of data.month?.lines ?? []) expect(text(html)).toContain(l.text);
    expect(text(renderReports(data))).toContain(data.month?.lines[0]?.text ?? 'x');
    for (const n of data.log.filter((e) => e.note !== undefined && e.note !== '').slice(0, 5)) expect(text(renderNotes(data))).toContain(n.note ?? 'x');
    expect(text(renderNotes(view(emptyOwnerState)))).toContain('No notes from calls yet.');
    expect(text(renderReports(view(emptyOwnerState)))).toContain('No callback requests.');
  });

  it('the full Where calls came from list is in This month under the period switch', () => {
    const html = renderMonthTab(data, 'd7', { demo: false });
    const p = data.desk?.periods.d7 as PeriodView;
    expect(html).toContain('id="where-h"');
    expect(html).toContain('data-period="d7" aria-pressed="true"');
    for (const w of p.where) expect(text(html)).toContain(w.place);
    expect(html.indexOf('data-period')).toBeLessThan(html.indexOf('id="where-h"'));
  });

  it('This month still says so when there is no report yet', () => {
    const none = { ...data, month: undefined } as DashboardData;
    expect(text(renderMonthTab(none, 'd30', { demo: false }))).toContain('No report yet.');
  });
});

describe('text rules for the compact pieces', () => {
  it('no em dash and never "calling from"', () => {
    const p = data.desk?.protection;
    if (p === undefined) throw new Error('no protection');
    const all = [
      renderSimpleHome(data, OPTS),
      renderOverview(data, 'd7', { demo: true }),
      renderChecklist(p),
      renderLinksTabFull(data, 'd30'),
      renderMonthTab(data, 'd30', { demo: true }),
      DEMO_NOTICE,
    ].join('\n');
    expect(all).not.toMatch(/[\u2013\u2014]/);
    expect(all.toLowerCase()).not.toContain('calling from');
  });
});
