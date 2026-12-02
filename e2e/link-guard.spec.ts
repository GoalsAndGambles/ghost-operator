// The link guard (Requirement 29) in the browser at 375 by 812, 812 by 375 and 1280 by 720: tap a lookalike link in the
// simulator and see the check page, approve a safe site on the demo desk and see the next link go straight through.
// The approved site is the reserved name demo-clinic.example, and every request to a link target is answered by the test
// itself, so the browser never leaves the site. Simulated data only, on its own bare server.
import { expect, test, type Page } from '@playwright/test';
import { LINK_PORT } from '../playwright.config';
import { expectSenior, measure, SIZES, watchErrors } from './senior';
import { showPhone } from './phone-view';

const BASE = `http://localhost:${LINK_PORT}`;

// Everything outside this site is answered here. The list of requests that tried to leave is what the test checks.
async function sealOff(page: Page): Promise<string[]> {
  const left: string[] = [];
  await page.route(/^https?:\/\/(?!localhost)/, async (route) => {
    left.push(new URL(route.request().url()).hostname);
    await route.fulfill({ status: 200, contentType: 'text/html', body: '<title>FAKE TARGET</title><p>fake</p>' });
  });
  return left;
}

for (const size of SIZES) {
  test.describe(`link guard at ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, reducedMotion: 'no-preference' });

    test('tapping a lookalike link in a text shows the check page, which never opens the link and cannot approve it', async ({ page }) => {
      const errors = watchErrors(page);
      const left = await sealOff(page);
      await page.goto(`${BASE}/simulator.html`);
      await page.locator('.scenario-card[data-scenario="text-tap-lookalike"]').click();
      await showPhone(page);
      const link = page.locator('#phone-view a', { hasText: 'Check first: amazon-secure-login.com' });
      await expect(link).toBeVisible();
      expect(await link.getAttribute('href')).toMatch(/^\/check\.html\?t=[\w.-]+&demo=[a-f0-9]{32}$/);
      await link.click();

      await expect(page).toHaveURL(/\/check\.html\?t=/);
      await expect(page.getByRole('heading', { name: 'The ghost is checking this link first' })).toBeVisible();
      await expect(page.locator('.ck-reg')).toHaveText('amazon-secure-login.com');
      await expect(page.locator('.cs-verdict-word')).toHaveText('Likely a scam');
      await expect(page.locator('.cs-flags li').first()).toBeVisible();
      await expect(page.getByText('We did not open this link.')).toBeVisible();
      await expect(page.getByText('cannot catch a tap in another app')).toBeVisible();
      await expect(page.locator('.ck-why-not')).toContainText('can never be approved');
      expect(await page.locator('.cs-actions .cs-btn').allTextContents()).toEqual(['Do not open', 'I still want to open it']);
      expectSenior(await measure(page, '.cs'), 'check page, likely a scam');
      // The domain is large and plain: the registrable part is bigger than the 20 px body.
      expect(await page.locator('.ck-reg').evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThan(30);

      // One more question before a likely scam opens.
      await page.getByRole('button', { name: 'I still want to open it' }).click();
      await expect(page.getByRole('heading', { name: 'Are you sure?' })).toBeVisible();
      expectSenior(await measure(page, '.cs'), 'check page, are you sure');
      await page.getByRole('button', { name: 'No, go back' }).click();
      await page.getByRole('button', { name: 'Do not open' }).click();
      await expect(page.getByText('We did not open it.')).toBeVisible();
      expect(left, 'nothing left this site').toEqual([]);
      expect(errors).toEqual([]);
    });

    test('on the demo desk: check a safe link, approve it, and the next link to it goes straight through', async ({ page }) => {
      const errors = watchErrors(page);
      const left = await sealOff(page);
      await page.goto(`${BASE}/owner.html?demo=1`);
      await page.getByRole('button', { name: 'Links', exact: true }).click();
      await expect(page.locator('#approved-count')).toHaveText('1');
      await page.getByLabel('Link', { exact: true }).fill('https://shop.example.com/offer?id=7');
      await page.getByRole('button', { name: 'Check this link' }).click();
      const guarded = page.locator('#link-result a', { hasText: 'Check first: shop.example.com' });
      await expect(guarded).toBeVisible();
      const href = (await guarded.getAttribute('href')) ?? '';
      await guarded.click();

      await expect(page.locator('.cs-verdict-word')).toHaveText('Looks safe so far');
      expect(await page.locator('.cs-actions .cs-btn').allTextContents()).toEqual(['Open the link', 'Approve this site from now on']);
      expectSenior(await measure(page, '.cs'), 'check page, safe');
      await page.getByRole('button', { name: 'Approve this site from now on' }).click();
      await expect(page.getByText('Done. This site is approved.')).toBeVisible();
      expect(left).toEqual([]);

      // The same guarded link now goes straight there with no check page.
      const hit = page.waitForRequest((r) => new URL(r.url()).hostname === 'shop.example.com');
      await page.evaluate((h) => window.location.assign(h), href);
      expect((await hit).url()).toBe('https://shop.example.com/offer?id=7');
      await expect(page).toHaveTitle('FAKE TARGET');

      // The owner desk now lists it, with a Remove button and a count of 2.
      await page.goto(`${BASE}/owner.html?demo=1`);
      await page.getByRole('button', { name: 'Links', exact: true }).click();
      await expect(page.locator('#approved-count')).toHaveText('2');
      await page.getByRole('button', { name: 'Remove example.com from the approved sites' }).click();
      await expect(page.locator('#approved-count')).toHaveText('1');
      expect(errors).toEqual([]);
    });

    test('a link to an approved site in a text goes straight through without the check page', async ({ page }) => {
      const errors = watchErrors(page);
      const left = await sealOff(page);
      await page.goto(`${BASE}/simulator.html`);
      await page.locator('.scenario-card[data-scenario="text-approved-link"]').click();
      await showPhone(page);
      const hit = page.waitForRequest((r) => new URL(r.url()).hostname === 'demo-clinic.example');
      await page.locator('#phone-view a', { hasText: 'Check first: demo-clinic.example' }).click();
      expect((await hit).url()).toBe('https://demo-clinic.example/visit');
      await expect(page).toHaveTitle('FAKE TARGET');
      expect(left).toEqual(['demo-clinic.example']);
      expect(errors).toEqual([]);
    });

    test('a tampered token gives a plain error page and no redirect', async ({ page }) => {
      const errors = watchErrors(page);
      const left = await sealOff(page);
      const res = await page.goto(`${BASE}/check.html?t=abc.def&demo=${'a'.repeat(32)}`);
      expect(res?.status()).toBe(400);
      await expect(page.getByRole('heading', { name: 'The ghost could not check this link' })).toBeVisible();
      await expect(page.getByText('We did not open anything.')).toBeVisible();
      expectSenior(await measure(page, 'main'), 'error page', { buttons: false });
      expect(left).toEqual([]);
      expect(errors.filter((e) => !e.includes('400'))).toEqual([]);
    });
  });
}
