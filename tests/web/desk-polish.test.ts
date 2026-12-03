// Requirement 38: the simple home with seven tiles, the badges and ghost, the Profile switch, the Blocked calls page and the
// full view pieces. Pure render functions and the real dashboard view; no browser.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dashboardView } from '../../src/server/owner-dashboard.js';
import { seedDemoState } from '../../src/server/demo-seed.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import type { DashboardData } from '../../src/web/owner/render-dashboard.js';
import { renderOverview, renderFullFrame } from '../../src/web/owner/render-full.js';
import {
  CONFIRM_QUESTION,
  renderBlocked,
  renderFamily,
  renderIncoming,
  renderProfile,
  renderSimpleFrame,
  renderSimpleHome,
  simpleTiles,
} from '../../src/web/owner/render-simple.js';
import { BADGE_TINTS, badge, ghost, icon } from '../../src/web/shared/icons.js';

const NOW = Date.parse('2026-12-02T15:00:00Z');
const ENV = { env: { push: true, email: true, liveGuardAvailable: true }, tzOffsetMinutes: 0, ownerName: 'Alex' };
const view = (state = seedDemoState(NOW)): DashboardData => JSON.parse(JSON.stringify(dashboardView(state, NOW, undefined, 'true', false, true, 'secret-for-tests-0001', ENV))) as DashboardData;
const text = (html: string): string => html.replace(/<[^>]*>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
const OPTS = { size: 'large', demo: false } as const;

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0);
}
const whiteOn = (hex: string): number => 1.05 / (luminance(hex) + 0.05);

describe('seven tiles (Requirement 38.1)', () => {
  const data = view();

  it('are these seven, in this order, and each opens an existing feature', () => {
    const tiles = simpleTiles(data);
    expect(tiles.map((t) => t.title)).toEqual(['Recent calls', 'Verified family', 'Blocked calls', 'Make a one-time code', 'Check a link', 'Practice spotting a scam', 'Get help']);
    expect(tiles.map((t) => t.page ?? t.href)).toEqual(['calls', 'family', 'blocked', 'otc', 'check', '/practice.html', 'help']);
    expect(tiles.map((t) => t.wide === true)).toEqual([false, false, false, false, false, false, true]);
  });

  it('the home draws seven tiles with seven badges in that order, Get help last and wide', () => {
    const html = renderSimpleHome(data, OPTS);
    const titles = [...html.matchAll(/class="tile-title">([^<]*)</g)].map((m) => m[1]);
    expect(titles).toEqual(['Recent calls', 'Verified family', 'Blocked calls', 'Make a one-time code', 'Check a link', 'Practice spotting a scam', 'Get help']);
    expect((html.match(/class="badge badge-/g) ?? []).length).toBe(7);
    expect(html).toMatch(/<li class="tile-item tile-wide"><button[^>]*data-go="help"/);
    expect(html).toContain('href="/practice.html"');
    expect(html).not.toMatch(/<img|url\(|https?:\/\//);
  });

  it('titles and help lines are short and plain', () => {
    for (const t of simpleTiles(data)) {
      expect(t.title.length).toBeLessThanOrEqual(30);
      expect(t.help.length).toBeLessThanOrEqual(60);
    }
  });

  it('has no link to the full view on the home or on any simple page', () => {
    for (const page of ['home', 'calls', 'family', 'blocked', 'otc', 'check', 'help', 'profile'] as const) {
      const html = renderSimpleFrame(page, 'x', OPTS);
      expect(html).not.toContain('Show the full view');
      expect(html).not.toContain('data-switch-view');
    }
    expect(renderSimpleHome(data, OPTS)).not.toContain('full view');
  });

  it('the bottom bar is Home, Calls, Family, Profile with an icon and a word, and Home is current on the home', () => {
    const html = renderSimpleFrame('home', 'x', OPTS);
    const items = [...html.matchAll(/<button type="button" class="bar-item" data-go="(\w+)"[^>]*>(?:<svg[\s\S]*?<\/svg>)<span>(\w+)<\/span>/g)].map((m) => [m[1], m[2]]);
    expect(items).toEqual([['home', 'Home'], ['calls', 'Calls'], ['family', 'Family'], ['profile', 'Profile']]);
    expect(html).toMatch(/data-go="home" aria-current="page"/);
    expect(renderSimpleFrame('blocked', 'x', OPTS)).not.toMatch(/data-go="home" aria-current/);
  });
});

describe('icons and the ghost (Requirement 38.2, 38.3)', () => {
  it('white reaches 4.5:1 on every badge tint', () => {
    for (const [name, tint] of Object.entries(BADGE_TINTS)) expect(whiteOn(tint), name).toBeGreaterThanOrEqual(4.5);
  });

  it('theme.css holds the same tints as the table', () => {
    const css = readFileSync('src/web/shared/theme.css', 'utf8').toLowerCase();
    for (const tint of new Set(Object.values(BADGE_TINTS))) expect(css).toContain(tint);
  });

  it('badges and the ghost are inline SVG, hidden from screen readers, and no image file is used', () => {
    for (const name of Object.keys(BADGE_TINTS) as (keyof typeof BADGE_TINTS)[]) {
      const html = badge(name);
      expect(html).toContain('aria-hidden="true"');
      expect(html).toContain('<svg');
      expect(html).not.toMatch(/<img|url\(|href=|xlink/);
      expect(icon(name)).toContain('aria-hidden="true"');
    }
    expect(ghost()).toContain('aria-hidden="true"');
    expect(ghost()).not.toMatch(/<img|url\(|href=/);
  });

  it('the status banner has the ghost and the plain status; a gap in setup says what to do', () => {
    const data = view();
    const html = renderSimpleHome(data, OPTS);
    expect(html).toContain('class="mascot"');
    expect(text(html)).toContain(data.desk?.status.replace('You are protected. ', '') ?? 'x');
    expect(text(html)).toContain('You are protected');
    const bare = view(emptyOwnerState);
    const bareText = text(renderSimpleHome(bare, OPTS));
    expect(bareText).toContain('Add a family number or a code');
    expect(bareText).not.toContain('You are protected');
  });

  it('the banner reads as two sentences: "You are protected." in its own block, then the day line', () => {
    const data = view();
    const html = renderSimpleHome(data, OPTS);
    expect(html).toContain('<span class="status-big">You are protected.</span>');
    expect(text(html)).toMatch(/You are protected\. Today: /);
  });
});

describe('landmarks in the full view (axe landmark-complementary-is-top-level)', () => {
  it('has no aside, and the menu stays a navigation named Dashboard', () => {
    const html = renderFullFrame('<ul class="tabs"></ul>', 'body');
    expect(html).not.toContain('<aside');
    expect(html).toContain('<nav aria-label="Dashboard"');
  });
});

describe('Profile and the view switch (Requirement 38.5)', () => {
  const data = view();

  it('shows the name, the text size and a section for the family helper with the switch button, and asks nothing yet', () => {
    const html = renderProfile(data, OPTS);
    const t = text(html);
    expect(t).toContain('Alex');
    expect(html).toContain('data-size="large"');
    expect(html).toContain('data-size="xl"');
    expect(t).toContain('For your family helper');
    expect(html).toContain('data-ask-full');
    expect(t).toContain('Switch to the full view');
    expect(t).not.toContain(CONFIRM_QUESTION);
    expect(html.indexOf('For your family helper')).toBeGreaterThan(html.indexOf('data-size="xl"'));
  });

  it('asks once in plain words with Switch and Stay here', () => {
    const html = renderProfile(data, { ...OPTS, confirmSwitch: true });
    expect(text(html)).toContain('This shows the detailed view for your family helper. Switch now?');
    expect(html).toContain('data-confirm-switch');
    expect(html).toContain('data-stay');
    expect((html.match(/data-confirm-switch/g) ?? []).length).toBe(1);
    expect(text(html)).toContain('Stay here');
  });

  it('only the demo shows the incoming call buttons, on Profile', () => {
    expect(renderProfile(data, OPTS)).not.toContain('id="see-call"');
    expect(renderProfile(data, { ...OPTS, demo: true })).toContain('id="see-call"');
    expect(renderIncoming()).toContain('id="see-text"');
  });

  it('the full view keeps a plain Simple view control in its own menu, outside the Dashboard nav', () => {
    const html = renderFullFrame('<ul class="tabs"></ul>', 'body');
    expect(html).toMatch(/<button type="button"[^>]*data-switch-view="simple"[^>]*>Simple view<\/button>/);
    expect(html.indexOf('data-switch-view')).toBeGreaterThan(html.indexOf('</nav>'));
  });
});

describe('Blocked calls and Family (Requirement 38.1)', () => {
  const data = view();

  it('Blocked calls lists the block list with an Unblock button for each number, using the existing list route', () => {
    expect(data.block.length).toBeGreaterThan(0);
    const html = renderBlocked(data);
    expect(html).toContain('<h2>Blocked calls</h2>');
    for (const n of data.block) {
      expect(html).toContain(n);
      expect(html).toContain('data-list="block" data-remove="' + n + '"');
      expect(html).toContain('aria-label="Unblock ' + n + '"');
    }
    expect((html.match(/>Unblock</g) ?? []).length).toBe(data.block.length);
  });

  it('says plainly when nothing is blocked, and never names an owner of a number', () => {
    const t = text(renderBlocked(view(emptyOwnerState)));
    expect(t).toContain('No numbers are blocked.');
    expect(text(renderBlocked(data)).toLowerCase()).not.toContain('calling from');
  });

  it('lists the calls the ghost stopped from the decision log, once for each number', () => {
    const html = renderBlocked(data);
    const stopped = new Set(data.log.filter((e) => e.action === 'block').map((e) => e.number));
    expect(stopped.size).toBeGreaterThan(0);
    for (const n of stopped) expect(html.split(n).length - 1).toBeGreaterThanOrEqual(1);
  });

  it('Verified family shows the allow list and only the standing codes, with add and remove', () => {
    const html = renderFamily(data);
    for (const n of data.allow) expect(html).toContain('data-list="allow" data-remove="' + n + '"');
    expect(html).toContain('id="list-form"');
    expect(html).toContain('value="allow"');
    expect(html).toContain('id="code-form"');
    for (const c of data.codes.filter((x) => x.temporary !== true)) expect(html).toContain(c.name);
    for (const c of data.codes.filter((x) => x.temporary === true)) expect(html).not.toContain(c.name);
  });
});

describe('full view (Requirement 38.6)', () => {
  const data = view();
  const html = renderOverview(data, 'd30', { demo: true });

  it('has eight number tiles each with an icon and a bar, the protection ring, the Verdicts ring and the panels', () => {
    expect((html.match(/<li class="stat"/g) ?? []).length).toBe(8);
    expect((html.match(/class="stat-icon"/g) ?? []).length).toBe(8);
    expect((html.match(/class="bar"/g) ?? []).length).toBe(8);
    expect(html).toContain('id="verdicts-h"');
    expect(html).toContain('id="protect-h"');
    for (const h of ['Recent decisions', 'Links reviewed', 'Where calls came from']) expect(html).toContain(h);
  });

  it('draws the verdict counts it was given', () => {
    const v = data.desk?.periods.d30.verdicts;
    expect(v).toBeDefined();
    expect(html).toMatch(new RegExp('<th scope="row">Safe</th><td>' + v?.safe + '</td>'));
    expect(html).toMatch(new RegExp('<th scope="row">Scam</th><td>' + v?.scam + '</td>'));
  });

  it('has no em dash and never says "calling from" in any new piece', () => {
    const all = [
      html,
      renderSimpleHome(data, OPTS),
      renderBlocked(data),
      renderFamily(data),
      renderProfile(data, { ...OPTS, demo: true, confirmSwitch: true }),
      renderFullFrame('<ul></ul>', 'x'),
    ].join('\n');
    expect(all).not.toMatch(/[\u2013\u2014]/);
    expect(all.toLowerCase()).not.toContain('calling from');
  });
});
