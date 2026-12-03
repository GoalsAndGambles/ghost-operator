// Requirement 37: the two desk views are drawn from the same server data, so the same number never differs between them.
// Pure render functions and the real dashboard view; no browser.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { dashboardView } from '../../src/server/owner-dashboard.js';
import { seedDemoState } from '../../src/server/demo-seed.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import { applySetting } from '../../src/owner/settings.js';
import type { DashboardData } from '../../src/web/owner/render-dashboard.js';
import { renderOverview, renderTiles, renderChart, renderLinksTabFull, renderMonthTab } from '../../src/web/owner/render-full.js';
import { greeting, renderHelp, renderSimpleFrame, renderSimpleHome, simpleTiles } from '../../src/web/owner/render-simple.js';
import { renderSwitches, SWITCHES } from '../../src/web/owner/render-switches.js';
import { chooseView } from '../../src/web/owner/view-pref.js';

const NOW = Date.parse('2026-12-02T15:00:00Z');
const ENV = { env: { push: true, email: true, liveGuardAvailable: true }, tzOffsetMinutes: 0, ownerName: 'Alex' };
const view = (state = seedDemoState(NOW)): DashboardData => JSON.parse(JSON.stringify(dashboardView(state, NOW, undefined, 'true', false, true, 'secret-for-tests-0001', ENV))) as DashboardData;

const text = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');

describe('the two views read the same data', () => {
  const data = view();

  it('the simple status line and the full Today tiles show the same two numbers', () => {
    const today = data.desk?.periods.today;
    expect(today).toBeDefined();
    const simple = text(renderSimpleHome(data, { size: 'large', demo: true }));
    const full = text(renderOverview(data, 'today', { demo: true }));
    const calls = today?.tiles.callsScreened ?? 0;
    const scams = today?.tiles.scamsStopped ?? 0;
    expect(simple).toContain((data.desk?.status ?? 'x'));
    if (calls === 0) {
      expect(data.desk?.status).toBe('No calls today.');
      expect(full).toContain('No calls today.');
    } else {
      expect(simple).toContain(calls + (calls === 1 ? ' call' : ' calls') + ' screened');
      expect(full).toMatch(new RegExp(calls + '\\s*Calls screened'));
      expect(full).toMatch(new RegExp(scams + '\\s*Scams stopped'));
    }
  });

  it('every period shows its own tiles from the same data, and 30 days is never less than 7 days', () => {
    const periods = data.desk?.periods;
    expect(periods?.d30.tiles.callsScreened).toBeGreaterThanOrEqual(periods?.d7.tiles.callsScreened ?? 0);
    expect(periods?.d7.tiles.callsScreened).toBeGreaterThanOrEqual(periods?.today.tiles.callsScreened ?? 0);
    const tiles = text(renderTiles(periods?.d30 ?? (data.desk as never)));
    expect(tiles).toMatch(new RegExp((periods?.d30.tiles.callsScreened ?? 0) + '\\s*Calls screened'));
  });

  it('the chart table adds up to the calls screened, and the chart has a name for screen readers', () => {
    const p = data.desk?.periods.d30;
    if (p === undefined) throw new Error('no period');
    const html = renderChart(p);
    expect(html).toContain('role="img"');
    expect(html).toContain('<table>');
    const cells = [...html.matchAll(/<td>(\d+)<\/td>/g)].reduce((s, m) => s + Number(m[1]), 0);
    expect(cells).toBe(p.tiles.callsScreened);
  });
});

describe('plain empty states (Requirement 37.17)', () => {
  const empty = view(emptyOwnerState);

  it('says No calls today. and draws no row of zeros', () => {
    const full = renderOverview(empty, 'today', { demo: false });
    expect(text(full)).toContain('No calls today.');
    expect(full).not.toContain('class="stats"');
    expect(text(renderSimpleHome(empty, { size: 'large', demo: false }))).toContain('No calls today.');
  });

  it('every panel says in a sentence that there is nothing yet, each in the tab that holds it (Requirement 38.18)', () => {
    const t = text(renderOverview(empty, 'd30', { demo: false }) + renderLinksTabFull(empty, 'd30') + renderMonthTab(empty, 'd30', { demo: false }));
    for (const s of ['No decided calls yet.', 'No notes from calls yet.', 'No links were checked in the last 30 days.', 'No callback requests.']) expect(t).toContain(s);
  });
});

describe('simple view', () => {
  const data = view();

  it('greets by name, or just says Hello, and has seven tiles that each name a feature that exists', () => {
    expect(greeting('Alex')).toBe('Hello, Alex');
    expect(greeting(undefined)).toBe('Hello');
    expect(greeting('  ')).toBe('Hello');
    const tiles = simpleTiles(data);
    expect(tiles.map((t) => t.title)).toEqual(['Recent calls', 'Verified family', 'Blocked calls', 'Make a one-time code', 'Check a link', 'Practice spotting a scam', 'Get help']);
    const html = renderSimpleHome(data, { size: 'large', demo: false });
    expect((html.match(/class="badge badge-/g) ?? []).length).toBe(7);
    expect(html).not.toMatch(/<img|url\(|https?:\/\//);
  });

  it('escapes the owner name', () => {
    const evil = { ...data, ownerName: '<script>alert(1)</script>' };
    expect(renderSimpleHome(evil, { size: 'large', demo: false })).not.toContain('<script>');
  });

  it('the frame has a bottom bar of four items, no link to the full view, and a way back from a page', () => {
    const home = renderSimpleFrame('home', 'x', { size: 'large', demo: false });
    expect((home.match(/class="bar-item"/g) ?? []).length).toBe(4);
    expect(home).not.toContain('Show the full view');
    expect(home).not.toContain('Back to home');
    expect(renderSimpleFrame('calls', 'x', { size: 'xl', demo: false })).toContain('Back to home');
    expect(renderSimpleFrame('calls', 'x', { size: 'xl', demo: false })).toContain('data-size="xl"');
  });

  it('Get help names the saved trusted contact, or says how to add one', () => {
    expect(text(renderHelp({ name: 'Sam', email: 'sam@example.com', status: 'confirmed', emailReady: false }))).toContain('Your family helper is Sam.');
    expect(renderHelp({ name: 'Sam', email: 'sam@example.com', status: 'confirmed', emailReady: false })).toContain('mailto:sam@example.com');
    expect(text(renderHelp({ name: 'Sam', status: 'pending', emailReady: false }))).toContain('has not confirmed yet');
    expect(text(renderHelp(undefined))).toContain('No family helper is saved yet.');
    expect(text(renderHelp(undefined))).toContain('open the full view, choose Safety settings');
  });
});

describe('switches', () => {
  it('every switch is a checkbox with role switch, a label, and a plain line it is described by', () => {
    const html = renderSwitches(view());
    expect((html.match(/role="switch"/g) ?? []).length).toBe(SWITCHES.length);
    for (const s of SWITCHES) {
      expect(html).toContain('for="sw-' + s.key + '"');
      expect(html).toContain('aria-describedby="sw-' + s.key + '-line sw-' + s.key + '-status"');
      expect(html).toContain('id="sw-' + s.key + '-line"');
    }
  });

  it('a switch the server cannot honour is disabled and says why', () => {
    const bare = { ...view(), settingsPanel: { ...view().settingsPanel, callerTextCheck: { on: false, available: false, reason: 'Off on the server. It needs CALLER_TEXT_CHECK=true.' } } } as DashboardData;
    const html = renderSwitches(bare);
    expect(html).toMatch(/id="sw-callerTextCheck"[^>]*disabled/);
    expect(html).toContain('It needs CALLER_TEXT_CHECK=true.');
  });

  it('shows Saved or the error under the switch that was changed, and nowhere else', () => {
    const html = renderSwitches(view(), { key: 'codesOn', text: 'Saved' });
    expect(html).toMatch(/id="sw-codesOn-status" role="status">Saved</);
    expect(html).toMatch(/id="sw-pushAlerts-status" role="status"><\/p>/);
    expect(renderSwitches(view(), { key: 'codesOn', text: 'Boom', error: true })).toContain('class="error">Boom');
  });

  it('shows what the server sent: off stays off', () => {
    const off = applySetting(seedDemoState(NOW), 'codesOn', false);
    if (!off.ok) throw new Error('setup failed');
    expect(renderSwitches(view(off.state))).not.toMatch(/id="sw-codesOn"[^>]*checked/);
    expect(renderSwitches(view())).toMatch(/id="sw-codesOn"[^>]*checked/);
  });
});

describe('text rules for both views', () => {
  it('no em dash and never "calling from" in any rendered piece', () => {
    const data = view();
    const all = [
      renderSimpleHome(data, { size: 'large', demo: true }),
      renderOverview(data, 'today', { demo: true }),
      renderOverview(data, 'd7', { demo: true }),
      renderOverview(data, 'd30', { demo: true }),
      renderSwitches(data),
      renderHelp(data.trusted),
    ].join('\n');
    expect(all).not.toMatch(/[\u2013\u2014]/);
    expect(all.toLowerCase()).not.toContain('calling from');
  });
});

describe('which view opens (Requirement 37.1)', () => {
  it('the device choice wins, then the owner setting, then simple', () => {
    expect(chooseView('full', 'simple')).toBe('full');
    expect(chooseView('simple', 'full')).toBe('simple');
    expect(chooseView(undefined, 'full')).toBe('full');
    expect(chooseView(undefined, undefined)).toBe('simple');
    expect(chooseView('bogus', 'bogus')).toBe('simple');
    expect(chooseView('bogus', 'full')).toBe('full');
  });

  it('property: it always returns simple or full', () => {
    fc.assert(fc.property(fc.option(fc.string(), { nil: undefined }), fc.option(fc.string(), { nil: undefined }), (a, b) => ['simple', 'full'].includes(chooseView(a, b))));
  });
});
