// The judge demo desk: the owner dashboard with fictional data, no owner key, on a server with
// no environment variables at all. Run at a desktop and a phone width. Simulated data only.
import { expect, test, type Page } from '@playwright/test';
import { BARE_PORT, VOICE_PORT } from '../playwright.config';
import { showDetailed } from './phone-view';

const BASE = `http://localhost:${BARE_PORT}`;
// Playing a simulator call uses the voice-port server, so the bare server's simulator rate limit (30 a minute)
// stays free for simulator.spec.ts.
const SIM_BASE = `http://localhost:${VOICE_PORT}`;
const SIZES = [{ name: '1280', width: 1280, height: 800 }, { name: '375', width: 375, height: 812 }];

// The demo must never send the owner key, and must stay on the demo API.
function watch(page: Page): { ownerKeyHeaders: string[]; realOwnerCalls: string[]; errors: string[] } {
  const seen = { ownerKeyHeaders: [] as string[], realOwnerCalls: [] as string[], errors: [] as string[] };
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (r.headers()['x-owner-key'] !== undefined) seen.ownerKeyHeaders.push(url.pathname);
    if (url.pathname.startsWith('/api/owner/') || url.pathname.startsWith('/exchange/')) seen.realOwnerCalls.push(url.pathname);
  });
  page.on('pageerror', (e) => seen.errors.push(e.message));
  page.on('console', (m) => {
    // The 404 and 4xx answers some tests provoke on purpose are logged by the browser; ignore only those.
    if (m.type() === 'error' && !/status of 40\d/.test(m.text())) seen.errors.push(m.text());
  });
  return seen;
}

for (const size of SIZES) {
  test.describe(`demo desk at ${size.name}px wide`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test('a judge opens the demo desk from the owner page with no key, and the page says it is demo data', async ({ page }) => {
      const seen = watch(page);
      await page.goto(`${BASE}/owner.html`);
      await expect(page.locator('#owner-key')).toBeVisible();
      await page.getByRole('link', { name: 'Try the owner desk with demo data' }).click();
      await expect(page).toHaveURL(/owner\.html\?demo=1$/);
      await expect(page.getByText('Demo data: fictional numbers, nothing is saved.')).toBeVisible();
      await expect(page.locator('#owner-key')).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Decision log' })).toBeVisible();
      await expect(page.locator('#tab-body li').first()).toBeVisible();
      expect(await page.evaluate(() => sessionStorage.getItem('ghost-owner-key'))).toBeNull();
      expect(seen.ownerKeyHeaders).toEqual([]);
      expect(seen.realOwnerCalls).toEqual([]);
      expect(seen.errors).toEqual([]);
      // No horizontal scroll.
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });

    test('every tab opens: log with a report draft, texts, lists, callbacks, codes, scam network, own voice', async ({ page }) => {
      const seen = watch(page);
      await page.goto(`${BASE}/owner.html?demo=1`);
      // Decision log, with a report draft that is labeled simulated and can be marked as filed.
      await expect(page.getByRole('heading', { name: 'Decision log' })).toBeVisible();
      await page.getByRole('button', { name: /Report ready, tap to file/ }).first().click();
      await expect(page.getByText('Made-up call. Do not file this.')).toBeVisible();
      await page.getByRole('button', { name: 'I filed this report myself' }).first().click();
      await expect(page.getByText(/You marked this report as filed/).first()).toBeVisible();
      await page.getByRole('button', { name: 'Open card' }).first().click();
      await expect(page.getByText('Simulated call.').first()).toBeVisible();

      await page.getByRole('button', { name: 'Texts' }).click();
      await expect(page.getByRole('heading', { name: /Texts/ }).first()).toBeVisible();

      await page.getByRole('button', { name: 'Allow and block' }).click();
      await expect(page.getByRole('heading', { name: 'Allow and block lists' })).toBeVisible();
      await expect(page.locator('#tab-body').getByText('+14045550111')).toBeVisible();

      await page.getByRole('button', { name: 'Callbacks' }).click();
      await expect(page.getByRole('heading', { name: 'Callback list' })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Mark done' }).first()).toBeVisible();

      await page.getByRole('button', { name: 'Access codes' }).click();
      await expect(page.getByRole('heading', { name: 'Access codes' })).toBeVisible();
      await expect(page.getByText('Neighbors (demo)')).toBeVisible();

      await page.getByRole('button', { name: 'Scam network' }).click();
      await expect(page.getByRole('heading', { name: 'Last 7 days' })).toBeVisible();
      await expect(page.getByText('Simulated.').first()).toBeVisible();

      await page.getByRole('button', { name: 'Your voice' }).click();
      await expect(page.getByRole('heading', { name: 'Step 1. Consent' })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Step 2. Your phrases' })).toBeVisible();
      await expect(page.getByText('Recording is off in the demo.').first()).toBeVisible();
      await expect(page.locator('[data-voice-act="record"]')).toHaveCount(0);
      await expect(page.locator('input[type="file"]')).toHaveCount(0);

      expect(seen.ownerKeyHeaders).toEqual([]);
      expect(seen.realOwnerCalls).toEqual([]);
      expect(seen.errors).toEqual([]);
    });

    test('a judge adds a number to the allow list, blocks one, and creates and revokes an access code', async ({ page }) => {
      await page.goto(`${BASE}/owner.html?demo=1`);
      await page.getByRole('button', { name: 'Allow and block' }).click();
      await page.locator('#list-number').fill('404 555 0123');
      await page.locator('#list-which').selectOption('allow');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(page.locator('#tab-body').getByText('+14045550123')).toBeVisible();
      await page.locator('#list-number').fill('404 555 0124');
      await page.locator('#list-which').selectOption('block');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(page.locator('#tab-body').getByText('+14045550124')).toBeVisible();
      await page.locator('#list-number').fill('not a number');
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      await expect(page.locator('#list-error')).toContainText('not a phone number');

      await page.getByRole('button', { name: 'Access codes' }).click();
      await page.locator('#code-name').fill('Dentist');
      await page.locator('#code-value').fill('246802');
      await page.getByRole('button', { name: 'Create code' }).click();
      const row = page.locator('#tab-body li', { hasText: 'Dentist' });
      await expect(row).toContainText('Active');
      // Shown once: after saving, only the name and expiry are on the page, never the value.
      expect(await page.locator('body').innerText()).not.toContain('246802');
      await row.getByRole('button', { name: 'Revoke' }).click();
      await expect(page.locator('#tab-body li', { hasText: 'Dentist' })).toContainText('Revoked');

      // The sandbox survives a reload in the same tab, and is not the real desk.
      await page.reload();
      await page.getByRole('button', { name: 'Allow and block' }).click();
      await expect(page.locator('#tab-body').getByText('+14045550123')).toBeVisible();
    });

    test('a judge makes a one-time code: shown once with a line to copy, then only its name and state', async ({ page }) => {
      await page.goto(`${BASE}/owner.html?demo=1`);
      await page.getByRole('button', { name: 'Access codes' }).click();
      // The demo seed has older codes of unknown length, so the desk suggests a 6 digit code.
      await expect(page.locator('.code-note')).toContainText('6 digit code');
      await page.locator('#otc-name').fill('Roofer');
      await page.locator('#otc-expiry').selectOption('1h');
      await page.getByRole('button', { name: 'Make a one-time code' }).click();
      const line = page.locator('#otc-line');
      await expect(line).toContainText('and type');
      const shown = (await line.innerText()).match(/type (\d{6}) when asked\./);
      expect(shown, 'a 6 digit value is in the share line').not.toBeNull();
      const value = shown?.[1] ?? '';
      await expect(page.locator('#tab-body li', { hasText: 'Roofer' })).toContainText('Not used yet');
      expect(await page.locator('#tab-body li', { hasText: 'Roofer' }).innerText()).not.toContain(value);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      await page.getByRole('button', { name: 'I have copied it, hide it' }).click();
      await expect(page.locator('#otc-line')).toHaveCount(0);
      expect(await page.locator('body').innerText()).not.toContain(value);
      await page.reload();
      await page.getByRole('button', { name: 'Access codes' }).click();
      expect(await page.locator('body').innerText()).not.toContain(value);
      await expect(page.locator('#tab-body li', { hasText: 'Roofer' })).toContainText('One-time');
    });

    test('the home page and the simulator result link to the demo desk', async ({ page }) => {
      await page.goto(`${BASE}/`);
      await page.getByRole('link', { name: 'Owner desk with demo data' }).click();
      await expect(page.getByText('Demo data: fictional numbers, nothing is saved.')).toBeVisible();
      await page.goto(`${SIM_BASE}/simulator.html`);
      await page.getByRole('button', { name: 'Caller with a valid access code', exact: true }).click();
      await showDetailed(page);
      await expect(page.getByRole('heading', { name: /Engine decision: Connect/ })).toBeVisible();
      await page.getByRole('link', { name: 'Try the owner desk with demo data' }).click();
      await expect(page.getByText('Demo data: fictional numbers, nothing is saved.')).toBeVisible();
    });
  });
}

test('a new tab gets its own sandbox', async ({ browser }) => {
  const a = await browser.newContext();
  const b = await browser.newContext();
  const pa = await a.newPage();
  const pb = await b.newPage();
  await pa.goto(`${BASE}/owner.html?demo=1`);
  await pa.getByRole('button', { name: 'Allow and block' }).click();
  await pa.locator('#list-number').fill('404 555 0150');
  await pa.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(pa.locator('#tab-body').getByText('+14045550150')).toBeVisible();
  await pb.goto(`${BASE}/owner.html?demo=1`);
  await pb.getByRole('button', { name: 'Allow and block' }).click();
  await expect(pb.getByRole('heading', { name: 'Allow and block lists' })).toBeVisible();
  await expect(pb.locator('#tab-body').getByText('+14045550150')).toHaveCount(0);
  await a.close();
  await b.close();
});
