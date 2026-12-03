// The two owner desk views (Requirement 37) at 375 and 1280 px wide, on the demo desk (fictional data, a bare server). A new
// owner sees the simple view. Both views read the same numbers. No sideways scroll, visible focus, headings in order, real
// labelled switches, the chart has its text table, and the simple view meets its size and contrast rules.
import { expect, test, type Page } from '@playwright/test';
import { DESK_PORT } from '../playwright.config';
import { ratio } from './color';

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

for (const size of SIZES) {
  test.describe(`simple view at ${size.name}px wide, as a new owner sees it`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, storageState: NEW_DEVICE });

    test('is the default: a greeting, one status line, six tiles, four bottom bar items, labelled demo data', async ({ page }) => {
      await page.goto(`${BASE}/owner.html?demo=1`);
      await expect(page.locator('.desk-simple')).toBeVisible();
      await expect(page.getByRole('heading', { name: /^Hello/ })).toBeVisible();
      const status = (await page.locator('#status-line').innerText()).trim();
      expect(status).toMatch(/^(No calls today\.|You are protected\. Today: \d+ calls? screened, (no scams|\d+ scams?) stopped\.)$/);
      for (const t of ['Recent calls', 'People who ring through', 'Make a one-time code', 'Check a link or email', 'Practice spotting scams', 'Get help']) {
        await expect(page.locator('.tiles').getByText(t, { exact: true })).toBeVisible();
      }
      await expect(page.locator('.tiles li')).toHaveCount(6);
      const bar = page.getByRole('navigation', { name: 'Main menu' });
      for (const w of ['Home', 'Calls', 'Codes', 'Help']) await expect(bar.getByRole('button', { name: w })).toBeVisible();
      await expect(page.getByText('Demo data', { exact: true }).first()).toBeVisible();
      await expect(page.getByRole('link', { name: 'Show the full view' })).toBeVisible();
      expect(await noSideways(page)).toBe(true);
      expect(await headingsInOrder(page)).toEqual([]);
      expect(await everyControlHasName(page)).toEqual([]);
      expect(await focusRingVisible(page)).toBe(true);
      expect((await page.locator('body').innerText()).toLowerCase()).not.toContain('calling from');
    });

    test('text is 20 px or more, every control is 56 px tall, body text has 7:1 contrast, and phones show 2 tiles across', async ({ page }) => {
      await page.goto(`${BASE}/owner.html?demo=1`);
      await expect(page.locator('.desk-simple')).toBeVisible();
      expect(await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.desk-simple') as Element).fontSize))).toBeGreaterThanOrEqual(20);
      const small = await page.evaluate(() =>
        Array.from(document.querySelectorAll<HTMLElement>('.desk-simple button, .desk-simple a.tile, .desk-simple .switch-view a, .desk-simple input:not([type="checkbox"]), .desk-simple select'))
          .filter((el) => el.offsetParent !== null)
          .map((el) => ({ n: (el.textContent ?? el.id).trim().slice(0, 30), h: el.getBoundingClientRect().height }))
          .filter((x) => x.h < 56),
      );
      expect(small).toEqual([]);
      const colors = await page.evaluate(() => {
        const el = document.querySelector('.tile-help') as HTMLElement;
        const desk = document.querySelector('.desk-simple') as HTMLElement;
        const tile = document.querySelector('.tile') as HTMLElement;
        return { body: getComputedStyle(desk).color, bodyBg: getComputedStyle(desk).backgroundColor, help: getComputedStyle(el).color, tileBg: getComputedStyle(tile).backgroundColor, status: getComputedStyle(document.querySelector('.status-line') as Element).color, statusBg: getComputedStyle(document.querySelector('.status-line') as Element).backgroundColor };
      });
      expect(ratio(colors.body, colors.bodyBg)).toBeGreaterThanOrEqual(7);
      expect(ratio(colors.help, colors.tileBg)).toBeGreaterThanOrEqual(7);
      expect(ratio(colors.status, colors.statusBg)).toBeGreaterThanOrEqual(7);
      const tops = await page.locator('.tiles li').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
      const across = tops.filter((t) => t === tops[0]).length;
      if (size.width <= 480) expect(across).toBe(2);
      else expect(across).toBeGreaterThanOrEqual(2);
    });

    test('every tile opens the feature that already exists, with a way back and a bottom bar', async ({ page }) => {
      await page.goto(`${BASE}/owner.html?demo=1`);
      await page.getByRole('button', { name: /Recent calls/ }).first().click();
      await expect(page.getByRole('heading', { name: 'Decision log' })).toBeVisible();
      await expect(page.locator('#tab-body li').first()).toBeVisible();
      expect(await noSideways(page)).toBe(true);
      expect(await headingsInOrder(page)).toEqual([]);
      await page.getByRole('button', { name: 'Back to home' }).click();
      await expect(page.locator('.tiles')).toBeVisible();

      await page.getByRole('button', { name: /People who ring through/ }).click();
      await expect(page.getByRole('heading', { name: 'Allow and block lists' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Access codes' })).toBeVisible();
      await expect(page.getByText('Neighbors (demo)')).toBeVisible();
      await page.getByRole('navigation', { name: 'Main menu' }).getByRole('button', { name: 'Home' }).click();

      await page.getByRole('button', { name: /Make a one-time code/ }).first().click();
      await page.locator('#otc-name').fill('Roofer');
      await page.getByRole('button', { name: 'Make a one-time code' }).last().click();
      await expect(page.locator('#otc-line')).toContainText('and type');
      await expect(page.locator('#tab-body li', { hasText: 'Roofer' })).toContainText('Not used yet');
      await page.getByRole('navigation', { name: 'Main menu' }).getByRole('button', { name: 'Home' }).click();

      await page.getByRole('button', { name: /Check a link or email/ }).click();
      await expect(page.locator('#link-form')).toBeVisible();
      await expect(page.locator('#email-form')).toBeVisible();
      await page.getByRole('navigation', { name: 'Main menu' }).getByRole('button', { name: 'Home' }).click();

      await expect(page.getByRole('link', { name: /Practice spotting scams/ })).toHaveAttribute('href', '/practice.html');

      await page.getByRole('button', { name: /Get help/ }).click();
      await expect(page.getByText('No family helper is saved yet.')).toBeVisible();
      await expect(page.getByText(/open the full view, choose Safety settings/)).toBeVisible();
      expect(await noSideways(page)).toBe(true);
      expect(await headingsInOrder(page)).toEqual([]);
    });

    test('Get help names the trusted contact the owner saved', async ({ page }) => {
      await page.goto(`${BASE}/owner.html?demo=1`);
      await page.getByRole('link', { name: 'Show the full view' }).click();
      await page.getByRole('button', { name: 'Safety settings' }).click();
      await page.locator('#trusted-name').fill('Sam Rivera');
      await page.locator('#trusted-email').fill('sam@example.com');
      await page.getByRole('button', { name: 'Add trusted contact' }).click();
      await expect(page.locator('#trusted-state')).toBeVisible();
      await page.getByRole('link', { name: 'Show the simple view' }).click();
      await page.getByRole('button', { name: /Get help/ }).click();
      await expect(page.getByText('Your family helper is Sam Rivera.')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Email Sam Rivera' })).toHaveAttribute('href', 'mailto:sam@example.com');
    });

    test('the text size control is saved on the device', async ({ page }) => {
      await page.goto(`${BASE}/owner.html?demo=1`);
      await page.getByRole('button', { name: 'Extra large' }).click();
      expect(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))).toBe(24);
      await expect(page.getByRole('button', { name: 'Extra large' })).toHaveAttribute('aria-pressed', 'true');
      expect(await noSideways(page)).toBe(true);
      await page.reload();
      expect(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))).toBe(24);
      await page.getByRole('button', { name: 'Large', exact: true }).click();
      expect(await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize))).toBe(20);
    });
  });

  test.describe(`full view at ${size.name}px wide`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, storageState: NEW_DEVICE });

    async function openFull(page: Page): Promise<void> {
      await page.goto(`${BASE}/owner.html?demo=1`);
      await page.getByRole('link', { name: 'Show the full view' }).click();
      await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
    }

    test('the switch is saved on the device and in the owner settings, and survives a reload', async ({ page }) => {
      await openFull(page);
      expect(await page.evaluate(() => localStorage.getItem('ghost-desk-view'))).toBe('full');
      expect((await demoSettings(page))['deskView']).toBe('full');
      await page.reload();
      await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
      await page.getByRole('link', { name: 'Show the simple view' }).click();
      await expect(page.locator('.desk-simple')).toBeVisible();
      expect((await demoSettings(page))['deskView']).toBe('simple');
      expect(await page.evaluate(() => localStorage.getItem('ghost-desk-view'))).toBe('simple');
    });

    test('shows 8 number tiles, a protection level, the chart with its text table, where calls came from, and the panels', async ({ page }) => {
      await openFull(page);
      await expect(page.getByText('Demo data', { exact: true }).first()).toBeVisible();
      await expect(page.locator('.stats li')).toHaveCount(8);
      for (const t of ['Calls screened', 'Rang through', 'Sent to voicemail', 'Scams stopped', 'Texts flagged', 'Links checked', 'Wrong code entries', 'Code pauses']) {
        await expect(page.locator('.stats').getByText(t, { exact: true })).toBeVisible();
      }
      await page.getByRole('button', { name: '30 days' }).click();
      const calls = Number(await page.locator('[data-stat="callsScreened"] .stat-num').innerText());
      expect(calls).toBeGreaterThan(0);
      // The chart: an image with a name, and a hidden table that adds up to the same number.
      await expect(page.locator('svg.chart-svg')).toHaveAttribute('role', 'img');
      const total = await page.locator('.chart table tbody tr').evaluateAll((rows) =>
        rows.reduce((sum, r) => sum + Array.from(r.querySelectorAll('td')).reduce((s, td) => s + Number(td.textContent), 0), 0),
      );
      expect(total).toBe(calls);
      await expect(page.locator('.chart table caption')).toBeAttached();
      const card = page.locator('.protect');
      await expect(card.getByRole('heading', { name: 'Protection level' })).toBeVisible();
      await expect(card.locator('.grade-letter')).toHaveText(/^Grade [A-F]$/);
      await expect(card).toContainText('only reads your own settings');
      await expect(card).toContainText('To raise it:');
      const where = page.locator('.where');
      await expect(where.getByRole('heading', { name: 'Where calls came from' })).toBeVisible();
      await expect(where).toContainText('City and state Twilio reports for each number');
      await expect(where).toContainText('unknown');
      await expect(where).toContainText('Atlanta, GA');
      for (const h of ['Recent decisions', 'Notes from calls', 'Reports', 'Links reviewed']) await expect(page.getByRole('heading', { name: h })).toBeVisible();
      await expect(page.locator('#links-h').locator('..')).toContainText('demo-clinic.example');
      expect((await page.locator('body').innerText()).toLowerCase()).not.toContain('calling from');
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
    });

    test('both views show the same numbers for today', async ({ page }) => {
      await page.goto(`${BASE}/owner.html?demo=1`);
      const status = (await page.locator('#status-line').innerText()).trim();
      await page.getByRole('link', { name: 'Show the full view' }).click();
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
      // The protection grade moves when a setting moves, and the Overview says what changed.
      await page.getByRole('navigation', { name: 'Dashboard' }).getByRole('button', { name: 'Overview' }).click();
      await expect(page.locator('.protect')).toContainText('Every link goes to the check page first');
      expect(await noSideways(page)).toBe(true);
      expect(await headingsInOrder(page)).toEqual([]);
      expect(await everyControlHasName(page)).toEqual([]);
    });

    test('with access codes switched off, the Overview says codes are not in place', async ({ page }) => {
      await openFull(page);
      await page.getByRole('button', { name: 'Safety settings' }).click();
      await page.getByRole('switch', { name: 'Access codes' }).click();
      await expect(page.locator('#sw-codesOn-status')).toHaveText('Saved');
      await page.getByRole('navigation', { name: 'Dashboard' }).getByRole('button', { name: 'Overview' }).click();
      await expect(page.locator('.check-todo', { hasText: 'Access codes are on and have 6 digits' })).toBeVisible();
    });
  });
}
