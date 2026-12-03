// Requirement 38.12 to 38.20: the compact owner desk, measured in Chrome at the sizes the owner named. The simple home at 390 by 844
// (Large text) must show the greeting, the status banner, all 7 tiles and the bottom bar without scrolling, in the demo desk and
// in the real desk. The full view Overview at 1440 by 900 must be at most 1350 px tall. Simulated data only.
import { expect, test, type Page } from '@playwright/test';
import { COMPACT_PORT, DESK_PORT, E2E_OWNER_KEY } from '../playwright.config';
import { callAndHold } from './voice-caller';

const DEMO = `http://localhost:${DESK_PORT}/owner.html?demo=1`;
const COMPACT_BASE = `http://localhost:${COMPACT_PORT}`;
const REAL = `${COMPACT_BASE}/owner.html`;
const NEW_DEVICE = { cookies: [], origins: [] };
const SEVEN = ['Recent calls', 'Verified family', 'Blocked calls', 'Make a one-time code', 'Check a link', 'Practice spotting a scam', 'Get help'];

async function openReal(page: Page): Promise<void> {
  await page.addInitScript((key) => sessionStorage.setItem('ghost-owner-key', key), E2E_OWNER_KEY);
  await page.goto(REAL);
  await expect(page.locator('.desk-simple')).toBeVisible();
}

// Everything the owner named must be inside the first screen: the top bar, the banner, every tile and the bottom bar.
async function expectFirstScreen(page: Page, height: number): Promise<void> {
  const m = await page.evaluate(() => {
    const bottom = (sel: string): number => Math.round(document.querySelector(sel)?.getBoundingClientRect().bottom ?? 99999);
    const tiles = Array.from(document.querySelectorAll('.tiles li')).map((e) => Math.round(e.getBoundingClientRect().bottom));
    return { scrollY: window.scrollY, topbar: bottom('.topbar'), banner: bottom('.banner'), tiles, bar: bottom('.bottom-bar'), barTop: Math.round(document.querySelector('.bottom-bar')?.getBoundingClientRect().top ?? 0), count: tiles.length };
  });
  expect(m.count).toBe(7);
  expect(m.scrollY).toBe(0);
  expect(Math.max(...m.tiles), 'last tile bottom').toBeLessThanOrEqual(height);
  expect(m.barTop, 'the bar is under the last tile').toBeGreaterThanOrEqual(Math.max(...m.tiles));
  expect(m.bar, 'bottom bar bottom').toBeLessThanOrEqual(height);
  expect(m.topbar).toBeLessThan(m.banner);
}

test.describe('simple home on a 390 by 844 phone, Large text', () => {
  test.use({ viewport: { width: 390, height: 844 }, storageState: NEW_DEVICE });

  test('demo desk (with its demo line): greeting, status, 7 tiles and the bottom bar are in the first screen', async ({ page }) => {
    await page.goto(DEMO);
    await expect(page.locator('.desk-simple')).toBeVisible();
    await expect(page.locator('.demo-line')).toContainText('Demo: made up, nothing saved');
    await expect(page.locator('.demo-line').getByRole('link', { name: 'Leave the demo' })).toBeVisible();
    await expectFirstScreen(page, 844);
  });

  // Serial and in this order on a server only this file uses (port 3214): the first test runs with no call at all, the second
  // starts a call. No other spec's call can be on this desk, so the result does not depend on spec order.
  test.describe.configure({ mode: 'serial' });

  async function order(page: Page): Promise<{ desk: number; entry: number; review: number; alerts: number; waiting: number; waitingShown: boolean }> {
    return page.evaluate(() => {
      const top = (sel: string): number => document.querySelector(sel)?.getBoundingClientRect().top ?? -1;
      const w = document.querySelector<HTMLElement>('#waiting');
      return { desk: top('.desk-simple'), entry: top('#demo-entry'), review: top('#review'), alerts: top('#alerts'), waiting: top('#waiting'), waitingShown: w !== null && w.offsetParent !== null };
    });
  }

  test('real desk, no call: greeting, status, 7 tiles and the bottom bar are in the first screen, and the other panels come after', async ({ page }) => {
    await openReal(page);
    await expectFirstScreen(page, 844);
    await expect(page.getByRole('heading', { name: /^Hello/ })).toBeVisible();
    const o = await order(page);
    expect(o.waitingShown).toBe(false);
    expect(o.entry).toBeGreaterThan(o.desk);
    expect(o.review).toBeGreaterThan(o.desk);
    expect(o.alerts).toBeGreaterThan(o.desk);
    // The page has one heading level 1 in view, and the page header card is gone.
    expect(await page.locator('h1:visible').count()).toBe(1);
    await expect(page.locator('.topbar-name')).toHaveText('Ghost Operator');
  });

  test('real desk, call active: the call card is above the desk, and Just looking, No call to review and Call alerts are still below it', async ({ page }) => {
    await openReal(page);
    await callAndHold('CA' + 'd'.repeat(28) + '3001', '+14045550163', COMPACT_BASE);
    await expect(page.locator('#waiting [data-stage]').first()).toBeVisible({ timeout: 10_000 });
    const o = await order(page);
    expect(o.waitingShown).toBe(true);
    expect(o.waiting, 'the call card is above the desk').toBeLessThan(o.desk);
    expect(o.entry, 'Just looking? is below the desk').toBeGreaterThan(o.desk);
    expect(o.review, 'No call to review is below the desk').toBeGreaterThan(o.desk);
    expect(o.alerts, 'Call alerts is below the desk').toBeGreaterThan(o.desk);
    // The same order holds in the accessibility tree, the order a screen reader reads.
    const names = await page.evaluate(() => Array.from(document.querySelectorAll('#owner-app > *')).filter((e) => (e as HTMLElement).offsetParent !== null).map((e) => e.id || e.className));
    const at = (id: string): number => names.indexOf(id);
    expect(at('waiting')).toBeLessThan(at('dashboard'));
    for (const id of ['demo-entry', 'review', 'alerts']) expect(at(id), id).toBeGreaterThan(at('dashboard'));
  });
  test('the face of a tile is the icon and the title; the help line is its accessible description and is visually hidden', async ({ page }) => {
    await page.goto(DEMO);
    await expect(page.locator('.tiles li')).toHaveCount(7);
    expect(await page.locator('.tile-title').allInnerTexts()).toEqual(SEVEN);
    const sizes = await page.locator('.tile-help').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return Math.max(r.width, r.height); }));
    expect(sizes).toHaveLength(7);
    for (const s of sizes) expect(s).toBeLessThanOrEqual(1);
    await expect(page.getByRole('button', { name: 'Recent calls' })).toHaveAccessibleDescription('Who called and what the ghost did.');
    await expect(page.getByRole('link', { name: 'Practice spotting a scam' })).toHaveAccessibleDescription('Made-up messages, no risk.');
    // Senior rules stay: titles 20 px or more, every control 56 px or taller.
    const titles = await page.locator('.tile-title').evaluateAll((els) => els.map((e) => parseFloat(getComputedStyle(e).fontSize)));
    for (const s of titles) expect(s).toBeGreaterThanOrEqual(20);
    const small = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('.desk-simple button, .desk-simple a.tile')).filter((e) => e.offsetParent !== null).map((e) => e.getBoundingClientRect().height).filter((h) => h < 56),
    );
    expect(small).toEqual([]);
    const demoLink = await page.locator('.demo-line a').boundingBox();
    expect(demoLink?.height ?? 0).toBeGreaterThanOrEqual(56);
  });

  test('at Extra large the page may scroll, and nothing goes sideways', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('ghost-desk-size', 'xl'));
    await page.goto(DEMO);
    await expect(page.locator('.desk-simple')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expect(page.locator('.tiles li')).toHaveCount(7);
  });
});

test.describe('simple home on a wide screen', () => {
  test.use({ viewport: { width: 1280, height: 800 }, storageState: NEW_DEVICE });

  test('the help line shows again above 600 px', async ({ page }) => {
    await page.goto(DEMO);
    await expect(page.locator('#tile-help-calls')).toBeVisible();
    await expect(page.locator('#tile-help-calls')).toHaveText('Who called and what the ghost did.');
  });
});

test.describe('full view Overview at 1440 by 900', () => {
  test.use({ viewport: { width: 1440, height: 900 }, storageState: NEW_DEVICE });

  async function openFullOverview(page: Page): Promise<void> {
    await page.goto(DEMO);
    await page.getByRole('navigation', { name: 'Main menu' }).getByRole('button', { name: 'Profile' }).click();
    await page.getByRole('button', { name: 'Switch to the full view' }).click();
    await page.getByRole('button', { name: 'Switch', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
  }

  for (const period of ['Today', '7 days', '30 days']) {
    test(`is at most 1350 px tall (${period}), with the 8 tiles in a 4 by 2 grid`, async ({ page }) => {
      await openFullOverview(page);
      await page.getByRole('button', { name: period, exact: true }).click();
      await expect(page.locator('.period [aria-pressed="true"]')).toHaveText(period);
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(1350);
      const rows = await page.locator('.stats li').evaluateAll((els) => {
        const tops = els.map((e) => Math.round(e.getBoundingClientRect().top));
        return Array.from(new Set(tops)).map((t) => tops.filter((x) => x === t).length);
      });
      if (period !== 'Today' || rows.length > 0) expect(rows).toEqual([4, 4]);
      // The protection card is beside the tiles, and the chart is beside Verdicts.
      const box = async (sel: string) => (await page.locator(sel).first().boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
      const protect = await box('.protect');
      const stats = await box('.stats');
      expect(Math.abs(protect.y - stats.y)).toBeLessThan(40);
      expect(stats.x).toBeGreaterThan(protect.x + protect.width - 1);
      const chart = await box('.chart');
      const verdicts = await box('.verdicts');
      expect(Math.abs(chart.y - verdicts.y)).toBeLessThan(2);
      expect(verdicts.x).toBeGreaterThan(chart.x + chart.width - 1);
      const where = await box('.where');
      expect(where.y).toBeGreaterThan(chart.y + chart.height - 1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });
  }

  test('does not hold the full checklist, the switches, the links, the notes or the reports', async ({ page }) => {
    await openFullOverview(page);
    await expect(page.locator('.checks')).toHaveCount(0);
    await expect(page.getByRole('switch')).toHaveCount(0);
    for (const id of ['#links-h', '#notes-h', '#reports-h']) await expect(page.locator(id)).toHaveCount(0);
  });
});

test.describe('full view on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 }, storageState: NEW_DEVICE });

  test('keeps the same order in one column and does not scroll sideways, on every tab that changed', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('ghost-desk-view', 'full'));
    await page.goto(DEMO);
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
    const y = async (sel: string): Promise<number> => (await page.locator(sel).first().boundingBox())?.y ?? -1;
    const order = [await y('.protect'), await y('.stats'), await y('.chart'), await y('.verdicts'), await y('.where'), await y('#recent-h')];
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    const xs = await page.evaluate(() => ['.protect', '.chart', '.where'].map((s) => Math.round(document.querySelector(s)?.getBoundingClientRect().x ?? -1)));
    expect(new Set(xs).size).toBe(1);
    for (const tab of ['Overview', 'This month', 'Links', 'Safety settings']) {
      await page.getByRole('navigation', { name: 'Dashboard' }).getByRole('button', { name: tab, exact: true }).click();
      await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), tab).toBe(true);
    }
  });
});
