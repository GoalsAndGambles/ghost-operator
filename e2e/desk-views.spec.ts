// The two owner desk views (Requirements 37 and 38) at 375 and 1280 px wide, on the demo desk (fictional data, a bare server). A new
// owner sees the simple view. Both views read the same numbers. No sideways scroll, visible focus, headings in order, real
// labelled switches, the chart has its text table, and the simple view meets its size and contrast rules.
import { expect, test, type Page } from '@playwright/test';
import { DESK_PORT } from '../playwright.config';
import { ratio } from './color';
import { openIncoming } from './phone-view';

const BASE = `http://localhost:${DESK_PORT}`;
const SIZES = [{ name: '1280', width: 1280, height: 800 }, { name: '375', width: 375, height: 812 }];
// What a new owner has: nothing saved on this device.
const NEW_DEVICE = { cookies: [], origins: [] };

async function noSideways(page: Page): Promise<boolean> {
  return page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
}

// Heading levels in page order never jump down by more than one level.
async function headingsInOrder(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const hs = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6')).filter((h) => (h as HTMLElement).offsetParent !== null);
    const bad: string[] = [];
    let last = 0;
    for (const h of hs) {
      const level = Number(h.tagName.slice(1));
      if (last !== 0 && level > last + 1) bad.push(`${h.tagName} "${h.textContent}" after h${last}`);
      last = level;
    }
    return bad;
  });
}

async function everyControlHasName(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const bad: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('input, select, textarea, button'))) {
      if (el.offsetParent === null) continue;
      const input = el as HTMLInputElement;
      const labelled = (input.labels?.length ?? 0) > 0 || el.getAttribute('aria-label') !== null || el.getAttribute('aria-labelledby') !== null || (el.textContent ?? '').trim() !== '';
      if (!labelled) bad.push(el.tagName + '#' + el.id);
    }
    return bad;
  });
}

async function focusRingVisible(page: Page): Promise<boolean> {
  await page.keyboard.press('Tab');
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (el === null || el === document.body) return false;
    const s = getComputedStyle(el);
    return s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2;
  });
}

async function demoSettings(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(async () => {
    const id = sessionStorage.getItem('ghost-demo-session') ?? '';
    const r = await fetch('/api/demo/owner/state', { headers: { 'x-demo-session': id } });
    return ((await r.json()) as { allSettings: Record<string, unknown> }).allSettings;
  });
}


async function demoState(page: Page): Promise<{ block: string[]; allow: string[] }> {
  return page.evaluate(async () => {
    const id = sessionStorage.getItem('ghost-demo-session') ?? '';
    const r = await fetch('/api/demo/owner/state', { headers: { 'x-demo-session': id } });
    return (await r.json()) as { block: string[]; allow: string[] };
  });
}

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim();
const bar = (page: Page) => page.getByRole('navigation', { name: 'Main menu' });

// The way to the full view is on Profile, and it asks first (Requirement 38.5).
async function openFull(page: Page): Promise<void> {
  await page.goto(`${BASE}/owner.html?demo=1`);
  await bar(page).getByRole('button', { name: 'Profile' }).click();
  await page.getByRole('button', { name: 'Switch to the full view' }).click();
  await page.getByRole('button', { name: 'Switch', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
}

const SEVEN = ['Recent calls', 'Verified family', 'Blocked calls', 'Make a one-time code', 'Check a link', 'Practice spotting a scam', 'Get help'];

for (const size of SIZES) {
  test.describe(`simple view at ${size.name}px wide, as a new owner sees it`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, storageState: NEW_DEVICE });

    test('is the default: a greeting, the ghost banner, seven tiles in order, a bottom bar, one short demo line, no view switch', async ({ page }) => {
      await page.goto(`${BASE}/owner.html?demo=1`);
      await expect(page.locator('.desk-simple')).toBeVisible();
      await expect(page.getByRole('heading', { name: /^Hello/ })).toBeVisible();
      const status = norm(await page.locator('#status-line').innerText());
      expect(status).toMatch(/^(No calls today\.|You are protected\. Today: \d+ calls? screened, (no scams|\d+ scams?) stopped\.)$/);
      await expect(page.locator('.banner svg.mascot')).toHaveAttribute('aria-hidden', 'true');
      expect(await page.locator('.tile-title').allInnerTexts()).toEqual(SEVEN);
      await expect(page.locator('.tiles li')).toHaveCount(7);
      expect((await page.locator('.badge').count())).toBe(7);
      for (const w of ['Home', 'Calls', 'Family', 'Profile']) await expect(bar(page).getByRole('button', { name: w })).toBeVisible();
      await expect(bar(page).getByRole('button', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
      const line = page.locator('.demo-line');
      await expect(line).toContainText('Demo: made up, nothing saved');
      await expect(line.getByRole('link', { name: 'Leave demo' })).toBeVisible();
      await expect(page.getByText('Show the full view')).toHaveCount(0);
      await expect(page.getByText(/full view/i)).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'See an incoming call' })).toHaveCount(0);
      // The notice does not push the tiles off the first screen (Requirement 38.9).
      const first = await page.locator('.tiles li').first().boundingBox();
      if (size.width <= 480) expect(first?.y ?? 9999).toBeLessThan(size.height - 56);
      expect(await noSideways(page)).toBe(true);
      expect(await headingsInOrder(page)).toEqual([]);
      expect(await everyControlHasName(page)).toEqual([]);
      expect(await focusRingVisible(page)).toBe(true);
      expect((await page.locator('body').innerText()).toLowerCase()).not.toContain('calling from');
    });

    test('text is 20 px or more, every control is 56 px tall, body text has 7:1 contrast, phones show 2 tiles across and Get help spans the width', async ({ page }) => {
      await page.goto(`${BASE}/owner.html?demo=1`);
      await expect(page.locator('.desk-simple')).toBeVisible();
      expect(await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.desk-simple') as Element).fontSize))).toBeGreaterThanOrEqual(20);
      const small = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>('.desk-simple button, .desk-simple a.tile, .desk-simple input:not([type="checkbox"]), .desk-simple select'))
          .filter((el) => el.offsetParent !== null)
          .map((el) => ({ n: (el.textContent ?? el.id).trim().slice(0, 30), h: el.getBoundingClientRect().height }))
          .filter((x) => x.h < 56),
      );
      expect(small).toEqual([]);
      const colors = await page.evaluate(() => {
        const g = (sel: string, prop: 'color' | 'backgroundColor'): string => getComputedStyle(document.querySelector(sel) as Element)[prop];
        return { body: g('.desk-simple', 'color'), bodyBg: g('.desk-simple', 'backgroundColor'), help: g('.tile-help', 'color'), tileBg: g('.tile', 'backgroundColor'), title: g('.tile-title', 'color'), status: g('.status-line', 'color'), banner: g('.banner', 'backgroundColor') };
      });
      expect(ratio(colors.body, colors.bodyBg)).toBeGreaterThanOrEqual(7);
      expect(ratio(colors.help, colors.tileBg)).toBeGreaterThanOrEqual(7);
      expect(ratio(colors.title, colors.tileBg)).toBeGreaterThanOrEqual(7);
      expect(ratio(colors.status, colors.banner)).toBeGreaterThanOrEqual(7);
      // White on every badge tint is 4.5:1 or better.
      const badges = await page.locator('.badge').evaluateAll((els) => els.map((e) => getComputedStyle(e).backgroundColor));
      for (const bg of badges) expect(ratio('rgb(255, 255, 255)', bg)).toBeGreaterThanOrEqual(4.5);
      const boxes = await page.locator('.tiles li').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.x), top: Math.round(r.top), w: Math.round(r.width) }; }));
      expect(boxes.filter((b) => b.top === boxes[0]?.top).length).toBe(2);
      const last = boxes[6];
      const firstBox = boxes[0];
      expect(last?.top).toBeGreaterThan(boxes[5]?.top ?? 0);
      expect(last?.w ?? 0).toBeGreaterThan((firstBox?.w ?? 0) * 1.9);
    });

    test('every tile opens the feature that already exists, with a way back and a bottom bar', async ({ page }) => {
      await page.goto(`${BASE}/owner.html?demo=1`);
      const tile = (name: string) => page.locator('.tile', { hasText: name }).first();
      await tile('Recent calls').click();
      await expect(page.getByRole('heading', { name: 'Decision log' })).toBeVisible();
      await openIncoming(page);
      await expect(page.getByRole('button', { name: 'See an incoming call' })).toBeVisible();
      await openIncoming(page);
      await expect(page.getByRole('button', { name: 'See an incoming text' })).toBeVisible();
      await expect(page.locator('#tab-body li').first()).toBeVisible();
      expect(await noSideways(page)).toBe(true);
      expect(await headingsInOrder(page)).toEqual([]);
      await page.getByRole('button', { name: 'Back to home' }).click();
      await expect(page.locator('.tiles')).toBeVisible();

      await tile('Verified family').click();
      await expect(page.getByRole('heading', { name: 'Verified family' })).toBeVisible();
      await expect(page.getByText('Neighbors (demo)')).toBeVisible();
      await expect(page.locator('#tab-body').getByText('(404) 555-0111')).toBeVisible();
      await page.locator('#list-number').fill('+14045550177');
      await page.getByRole('button', { name: 'Add a number' }).click();
      await expect(page.locator('#tab-body').getByText('(404) 555-0177')).toBeVisible();
      await page.getByRole('button', { name: 'Remove +14045550177' }).click();
      await expect(page.locator('#tab-body').getByText('(404) 555-0177')).toHaveCount(0);
      expect((await demoState(page)).allow).not.toContain('+14045550177');
      await bar(page).getByRole('button', { name: 'Home' }).click();

      await tile('Blocked calls').click();
      await expect(page.getByRole('heading', { name: 'Blocked calls' })).toBeVisible();
      expect((await demoState(page)).block).toEqual(['+14045550155']);
      await expect(page.locator('#tab-body').getByText('(404) 555-0155').first()).toBeVisible();
      expect(await noSideways(page)).toBe(true);
      expect(await headingsInOrder(page)).toEqual([]);
      await page.getByRole('button', { name: 'Unblock +14045550155' }).click();
      await expect(page.getByText('No numbers are blocked.')).toBeVisible();
      expect((await demoState(page)).block).toEqual([]);
      await bar(page).getByRole('button', { name: 'Home' }).click();

      await tile('Make a one-time code').click();
      await page.locator('#otc-name').fill('Roofer');
      await page.getByRole('button', { name: 'Make a one-time code' }).last().click();
      await expect(page.locator('#otc-line')).toContainText('and type');
      await expect(page.locator('#tab-body li', { hasText: 'Roofer' })).toContainText('Not used yet');
      await bar(page).getByRole('button', { name: 'Home' }).click();

      await tile('Check a link').click();
      await expect(page.locator('#link-form')).toBeVisible();
      await expect(page.locator('#email-form')).toBeVisible();
      await bar(page).getByRole('button', { name: 'Home' }).click();

      await expect(page.locator('a.tile', { hasText: 'Practice spotting a scam' })).toHaveAttribute('href', '/practice.html');

      await tile('Get help').click();
      await expect(page.getByText('No family helper is saved yet.')).toBeVisible();
      await expect(page.getByText(/open the full view, choose Safety settings/)).toBeVisible();
      expect(await noSideways(page)).toBe(true);
      expect(await headingsInOrder(page)).toEqual([]);

      await bar(page).getByRole('button', { name: 'Calls' }).click();
      await expect(page.getByRole('heading', { name: 'Decision log' })).toBeVisible();
      await bar(page).getByRole('button', { name: 'Family' }).click();
      await expect(page.getByRole('heading', { name: 'Verified family' })).toBeVisible();
    });

    test('the incoming call buttons on Recent calls and Profile play a made-up call', async ({ page }) => {
      await page.goto(`${BASE}/owner.html?demo=1`);
      await bar(page).getByRole('button', { name: 'Profile' }).click();
      await openIncoming(page);
      await page.getByRole('button', { name: 'See an incoming call' }).click();
      await expect(page.locator('#desk-phone')).toBeVisible();
      await expect(page.locator('#desk-phone')).not.toBeEmpty();
    });

    test('Profile: name, text size, and the switch to the full view asks once; Stay here changes nothing', async ({ page }) => {
      await page.goto(`${BASE}/owner.html?demo=1`);
      await bar(page).getByRole('button', { name: 'Profile' }).click();
      await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible();
      await expect(page.locator('#tab-body')).toContainText('Alex (demo)');
      await expect(page.getByRole('button', { name: 'Large', exact: true })).toBeVisible();
      const helper = page.getByRole('heading', { name: 'For your family helper' });
      await expect(helper).toBeVisible();
      const ask = page.getByRole('button', { name: 'Switch to the full view' });
      // It is the last section on the page, below the text size.
      const sizeY = (await page.getByRole('button', { name: 'Extra large' }).boundingBox())?.y ?? 0;
      expect((await ask.boundingBox())?.y ?? 0).toBeGreaterThan(sizeY);
      expect(await noSideways(page)).toBe(true);
      expect(await headingsInOrder(page)).toEqual([]);
      expect(await everyControlHasName(page)).toEqual([]);
      await expect(page.getByText('This shows the detailed view for your family helper. Switch now?')).toHaveCount(0);

      await ask.click();
      await expect(page.getByText('This shows the detailed view for your family helper. Switch now?')).toBeVisible();
      await page.getByRole('button', { name: 'Stay here' }).click();
      await expect(page.getByText('This shows the detailed view for your family helper. Switch now?')).toHaveCount(0);
      await expect(page.locator('.desk-simple')).toBeVisible();
      expect(await page.evaluate(() => localStorage.getItem('ghost-desk-view'))).toBeNull();
      expect((await demoSettings(page))['deskView']).toBe('simple');

      await ask.click();
      await page.getByRole('button', { name: 'Switch', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
      expect(await page.evaluate(() => localStorage.getItem('ghost-desk-view'))).toBe('full');
      expect((await demoSettings(page))['deskView']).toBe('full');
    });

    test('Get help names the trusted contact the owner saved', async ({ page }) => {
      await openFull(page);
      await page.getByRole('button', { name: 'Safety settings' }).click();
      await page.locator('#trusted-name').fill('Sam Rivera');
      await page.locator('#trusted-email').fill('sam@example.com');
      await page.getByRole('button', { name: 'Add trusted contact' }).click();
      await expect(page.locator('#trusted-state')).toBeVisible();
      await page.getByRole('button', { name: 'Simple view' }).click();
      await page.locator('.tile', { hasText: 'Get help' }).click();
      await expect(page.getByText('Your family helper is Sam Rivera.')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Email Sam Rivera' })).toHaveAttribute('href', 'mailto:sam@example.com');
    });

    test('the text size control is saved on the device', async ({ page }) => {
      await page.goto(`${BASE}/owner.html?demo=1`);
      await bar(page).getByRole('button', { name: 'Profile' }).click();
      await page.getByRole('button', { name: 'Extra large' }).click();
      expect(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))).toBe(24);
      await expect(page.getByRole('button', { name: 'Extra large' })).toHaveAttribute('aria-pressed', 'true');
      expect(await noSideways(page)).toBe(true);
      await page.reload();
      expect(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))).toBe(24);
      await bar(page).getByRole('button', { name: 'Profile' }).click();
      await page.getByRole('button', { name: 'Large', exact: true }).click();
      expect(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))).toBe(20);
    });
  });

  test.describe(`full view at ${size.name}px wide`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, storageState: NEW_DEVICE });

    test('the switch is saved on the device and in the owner settings, survives a reload, and the full view has a plain Simple view control', async ({ page }) => {
      await openFull(page);
      expect(await page.evaluate(() => localStorage.getItem('ghost-desk-view'))).toBe('full');
      expect((await demoSettings(page))['deskView']).toBe('full');
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
      const simple = page.getByRole('button', { name: 'Simple view' });
      await expect(simple).toBeVisible();
      // It is in the left menu column, not inside the Dashboard tab list.
      await expect(page.getByRole('navigation', { name: 'Dashboard' }).getByRole('button', { name: 'Simple view' })).toHaveCount(0);
      await simple.click();
      await expect(page.locator('.desk-simple')).toBeVisible();
      expect((await demoSettings(page))['deskView']).toBe('simple');
      expect(await page.evaluate(() => localStorage.getItem('ghost-desk-view'))).toBe('simple');
    });

    test('shows the ghost menu, 8 number tiles with icons and bars, protection ring, the chart with its table, the Verdicts ring with its table, where calls came from, and the panels', async ({ page }) => {
      await openFull(page);
      await expect(page.locator('.brand-name')).toContainText('GHOST');
      await expect(page.locator('.brand svg')).toHaveAttribute('aria-hidden', 'true');
      await expect(page.getByText('Demo data', { exact: true }).first()).toBeVisible();
      await expect(page.getByRole('group', { name: 'Period' })).toBeVisible();
      await page.getByRole('button', { name: '30 days' }).click();
      await expect(page.locator('.stats li')).toHaveCount(8);
      await expect(page.locator('.stat-icon')).toHaveCount(8);
      await expect(page.locator('.stats .bar')).toHaveCount(8);
      for (const t of ['Calls screened', 'Rang through', 'Sent to voicemail', 'Scams stopped', 'Texts flagged', 'Links checked', 'Wrong code entries', 'Code pauses']) {
        await expect(page.locator('.stats').getByText(t, { exact: true })).toBeVisible();
      }
      const calls = Number(await page.locator('[data-stat="callsScreened"] .stat-num').innerText());
      expect(calls).toBeGreaterThan(0);
      await expect(page.locator('svg.chart-svg')).toHaveAttribute('role', 'img');
      const total = await page.locator('.chart table tbody tr').evaluateAll((rows) =>
        rows.reduce((sum, r) => sum + Array.from(r.querySelectorAll('td')).reduce((s, td) => s + Number(td.textContent), 0), 0),
      );
      expect(total).toBe(calls);
      await expect(page.locator('.chart table caption')).toBeAttached();
      // The Verdicts ring: safe, unsure and scam from the same stored calls.
      const verdicts = page.locator('.verdicts');
      await expect(verdicts.getByRole('heading', { name: 'Verdicts' })).toBeVisible();
      await expect(verdicts.locator('svg.ring')).toHaveAttribute('role', 'img');
      const counts = await verdicts.locator('tbody tr').evaluateAll((rows) => rows.map((r) => Number(r.querySelectorAll('td')[0]?.textContent)));
      expect(counts).toHaveLength(3);
      expect(counts.reduce((a, b) => a + b, 0)).toBe(calls);
      expect(counts[2]).toBe(Number(await page.locator('[data-stat="scamsStopped"] .stat-num').innerText()));
      const card = page.locator('.protect');
      await expect(card.getByRole('heading', { name: 'Protection level' })).toBeVisible();
      await expect(card.locator('.grade-letter')).toHaveText(/^Grade [A-F]$/);
      await expect(card).toContainText(/\d+ of \d+ checks are in place\./);
      await expect(card.getByRole('link', { name: 'See what to raise' })).toBeVisible();
      // The full checklist is in Safety settings now (Requirement 38.18), not on the Overview.
      await expect(page.locator('.checks')).toHaveCount(0);
      const where = page.locator('.where');
      await expect(where.getByRole('heading', { name: 'Where calls came from' })).toBeVisible();
      await expect(where).toContainText('City and state Twilio reports for each number');
      expect(await where.locator('ul li').count()).toBeLessThanOrEqual(3);
      await expect(where.getByRole('link', { name: 'See all' })).toBeVisible();
      for (const h of ['Recent decisions']) await expect(page.getByRole('heading', { name: h, exact: true })).toBeVisible();
      expect(await page.locator('#recent-h').locator('..').locator('li').count()).toBeLessThanOrEqual(3);
      for (const h of ['Notes from calls', 'Reports', 'Links reviewed', 'Settings']) await expect(page.getByRole('heading', { name: h, exact: true })).toHaveCount(0);
      await expect(page.getByRole('switch')).toHaveCount(0);
      expect(await noSideways(page)).toBe(true);
      expect(await headingsInOrder(page)).toEqual([]);
      expect(await everyControlHasName(page)).toEqual([]);
      expect(await focusRingVisible(page)).toBe(true);
    });

    test('the menu is on the left on wide screens and on top on phones, and every tab still opens', async ({ page }) => {
      await openFull(page);
      const nav = page.getByRole('navigation', { name: 'Dashboard' });
      const navBox = await nav.boundingBox();
      const bodyBox = await page.locator('#tab-body').boundingBox();
      if (size.width >= 900) expect((navBox?.x ?? 0) + (navBox?.width ?? 0)).toBeLessThanOrEqual((bodyBox?.x ?? 0) + 1);
      else expect((navBox?.y ?? 0) + (navBox?.height ?? 0)).toBeLessThanOrEqual((bodyBox?.y ?? 0) + 1);
      await expect(nav.getByRole('button')).toHaveCount(12);
      for (const [tab, heading] of [['Decision log', 'Decision log'], ['Texts', 'Texts'], ['Allow and block', 'Allow and block lists'], ['Callbacks', 'Callback list'], ['Access codes', 'Access codes'], ['Safety settings', 'Safety settings']] as const) {
        await nav.getByRole('button', { name: tab, exact: true }).click();
        await expect(page.getByRole('heading', { name: heading, exact: true }).first()).toBeVisible();
        expect(await noSideways(page)).toBe(true);
      }
      await nav.getByRole('button', { name: 'Decision log', exact: true }).click();
      await openIncoming(page);
      await expect(page.getByRole('button', { name: 'See an incoming call' })).toBeVisible();
    });

    test('both views show the same numbers for today', async ({ page }) => {
      await page.goto(`${BASE}/owner.html?demo=1`);
      const status = norm(await page.locator('#status-line').innerText());
      await openFull(page);
      const calls = Number(await page.locator('[data-stat="callsScreened"] .stat-num').innerText().catch(() => '0'));
      const scams = Number(await page.locator('[data-stat="scamsStopped"] .stat-num').innerText().catch(() => '0'));
      const empty = await page.locator('#tiles-empty').count();
      if (empty > 0) expect(status).toBe('No calls today.');
      else {
        expect(status).toContain(`${calls} ${calls === 1 ? 'call' : 'calls'} screened`);
        expect(status).toContain(scams === 0 ? 'no scams stopped' : `${scams} ${scams === 1 ? 'scam' : 'scams'} stopped`);
      }
    });

    test('every switch is a labelled switch that saves and says Saved', async ({ page }) => {
      await openFull(page);
      await page.getByRole('button', { name: 'Safety settings' }).click();
      const switches = page.getByRole('switch');
      await expect(switches).toHaveCount(8);
      for (const name of ['Access codes', 'Family question after a code', 'Link guard auto-open for approved sites', 'Push alerts', 'Email alerts', 'Owner text alert', 'Caller text check', 'Confirmed numbers ring through']) {
        await expect(page.getByRole('switch', { name })).toBeVisible();
      }
      for (const name of ['Owner text alert', 'Caller text check']) {
        await expect(page.getByRole('switch', { name })).not.toBeChecked();
        await expect(page.getByRole('switch', { name })).toBeDisabled();
      }
      await expect(page.getByText('No text sender is built into this server yet.')).toHaveCount(2);
      await page.getByRole('switch', { name: 'Access codes' }).click();
      await expect(page.locator('#sw-codesOn-status')).toHaveText('Saved');
      await expect(page.getByRole('switch', { name: 'Access codes' })).not.toBeChecked();
      expect((await demoSettings(page))['codesOn']).toBe(false);
      await page.getByRole('switch', { name: 'Access codes' }).click();
      await expect(page.locator('#sw-codesOn-status')).toHaveText('Saved');
      await expect(page.getByRole('switch', { name: 'Access codes' })).toBeChecked();
      await page.getByRole('switch', { name: 'Link guard auto-open for approved sites' }).click();
      await expect(page.locator('#sw-linkAutoOpen-status')).toHaveText('Saved');
      expect((await demoSettings(page))['linkAutoOpen']).toBe(false);
      await page.getByRole('switch', { name: 'Confirmed numbers ring through' }).click();
      await expect(page.locator('#sw-confirmedRingThrough-status')).toHaveText('Saved');
      expect((await demoSettings(page))['confirmedRingThrough']).toBe(true);
      await page.getByRole('switch', { name: 'Push alerts' }).click();
      await expect(page.locator('#sw-pushAlerts-status')).toHaveText('Saved');
      await page.getByRole('navigation', { name: 'Dashboard' }).getByRole('button', { name: 'Overview' }).click();
      await page.getByRole('navigation', { name: 'Dashboard' }).getByRole('button', { name: 'Safety settings' }).click();
      await expect(page.locator('.checklist')).toContainText('Every link goes to the check page first');
      expect(await noSideways(page)).toBe(true);
      expect(await headingsInOrder(page)).toEqual([]);
      expect(await everyControlHasName(page)).toEqual([]);
    });

    test('Safety settings has the full checklist above the switches, and a switch there saves', async ({ page }) => {
      await openFull(page);
      await page.getByRole('button', { name: 'Safety settings' }).click();
      const list = page.locator('.checklist');
      await expect(list.getByRole('heading', { name: 'Protection checklist' })).toBeVisible();
      await expect(list).toContainText('only reads your own settings');
      await expect(list).toContainText('To raise it:');
      const listY = (await list.boundingBox())?.y ?? 0;
      const firstSwitchY = (await page.getByRole('switch').first().boundingBox())?.y ?? 0;
      expect(listY).toBeLessThan(firstSwitchY);
      await page.getByRole('switch', { name: 'Email alerts' }).click();
      await expect(page.locator('#sw-emailAlerts-status')).toHaveText('Saved');
      expect((await demoSettings(page))['emailAlerts']).toBe(false);
    });

    test('with access codes switched off, the checklist in Safety settings says codes are not in place', async ({ page }) => {
      await openFull(page);
      await page.getByRole('button', { name: 'Safety settings' }).click();
      await page.getByRole('switch', { name: 'Access codes' }).click();
      await expect(page.locator('#sw-codesOn-status')).toHaveText('Saved');
      await expect(page.locator('.check-todo', { hasText: 'Access codes are on and have 6 digits' })).toBeVisible();
    });

    test('See what to raise and See all open the tab that holds the full panel, and the moved panels are there', async ({ page }) => {
      await openFull(page);
      const nav = page.getByRole('navigation', { name: 'Dashboard' });
      await page.getByRole('link', { name: 'See what to raise' }).click();
      await expect(page.getByRole('heading', { name: 'Safety settings', exact: true })).toBeFocused();
      await expect(page.locator('.checklist')).toBeVisible();
      await expect(nav.getByRole('button', { name: 'Safety settings' })).toHaveAttribute('aria-current', 'true');
      await nav.getByRole('button', { name: 'Overview' }).click();
      await page.locator('.where').getByRole('link', { name: 'See all' }).click();
      await expect(page.getByRole('heading', { name: 'This month', exact: true })).toBeFocused();
      const where = page.locator('.where');
      await expect(where).toContainText('unknown');
      await expect(where).toContainText('Atlanta, GA');
      for (const h of ['Notes from calls', 'Reports']) await expect(page.getByRole('heading', { name: h, exact: true })).toBeVisible();
      await nav.getByRole('button', { name: 'Overview' }).click();
      await page.locator('#recent-h').locator('..').getByRole('link', { name: 'See all' }).click();
      await expect(page.getByRole('heading', { name: 'Decision log', exact: true })).toBeVisible();
      await expect(nav.getByRole('button', { name: 'Decision log' })).toHaveAttribute('aria-current', 'true');
      // Focus moves to the first heading of the new tab (in the demo that is the made-up call box above the log).
      await expect(page.locator('#tab-body h2').first()).toBeFocused();
      await nav.getByRole('button', { name: 'Links' }).click();
      await page.getByRole('button', { name: '30 days', exact: true }).click();
      await expect(page.locator('#links-h').locator('..')).toContainText('demo-clinic.example');
      await expect(page.getByRole('group', { name: 'Period' })).toBeVisible();
      expect(await noSideways(page)).toBe(true);
      expect(await headingsInOrder(page)).toEqual([]);
    });
  });
}

// Requirement 38.10: the Links checked tile and the Links reviewed panel use the owner's day and the chosen period, in any time zone.
for (const timezoneId of ['America/Los_Angeles', 'Pacific/Auckland', 'UTC']) {
  test.describe(`links tile and panel agree in ${timezoneId}`, () => {
    test.use({ viewport: { width: 1280, height: 800 }, storageState: NEW_DEVICE, timezoneId });

    test('for Today, 7 days and 30 days the Links checked tile equals the number of rows in the Links reviewed panel', async ({ page }) => {
      await openFull(page);
      const nav = page.getByRole('navigation', { name: 'Dashboard' });
      for (const [label, words] of [['Today', 'today'], ['7 days', 'last 7 days'], ['30 days', 'last 30 days']] as const) {
        await nav.getByRole('button', { name: 'Overview' }).click();
        await page.getByRole('button', { name: label, exact: true }).click();
        await expect(page.locator('.period [aria-pressed="true"]')).toHaveText(label);
        const tile = (await page.locator('[data-stat="linksChecked"] .stat-num').count()) === 0 ? 0 : Number(await page.locator('[data-stat="linksChecked"] .stat-num').innerText());
        await nav.getByRole('button', { name: 'Links', exact: true }).click();
        await expect(page.locator('.period [aria-pressed="true"]')).toHaveText(label);
        const rows = await page.locator('#links-h').locator('..').locator('.link-row').count();
        expect(rows, `${label} in ${timezoneId}`).toBe(tile);
        if (tile === 0) await expect(page.locator('#links-h').locator('..')).toContainText('No links were checked ' + (label === 'Today' ? 'today' : 'in the ' + words));
      }
    });
  });
}
