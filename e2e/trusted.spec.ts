// The trusted contact setting in the judge demo desk, at a desktop and a phone width. Simulated data
// only. The demo has no mail sender, so no email can be sent, and the page says so.
import { expect, test } from '@playwright/test';
import { BARE_PORT } from '../playwright.config';

const DESK = `http://localhost:${BARE_PORT}`;
const SIZES = [{ name: '1280', width: 1280, height: 800 }, { name: '375', width: 375, height: 812 }];

for (const size of SIZES) {
  test.describe(`trusted contact at ${size.name}px wide`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test('add, confirm in the sandbox, and remove, with nothing emailed', async ({ page }) => {
      const external: string[] = [];
      page.on('request', (r) => {
        if (!r.url().startsWith(DESK)) external.push(r.url());
      });
      await page.goto(`${DESK}/owner.html?demo=1`);
      await page.getByRole('button', { name: 'Safety settings', exact: true }).click();
      const section = page.getByRole('region', { name: 'Trusted contact' });
      await expect(section).toContainText('Demo: no email is sent.');
      await page.getByLabel('Their name').fill('Maria');
      await page.getByLabel('Their email').fill('maria@example.test');
      await page.getByRole('button', { name: 'Add trusted contact' }).click();
      await expect(page.locator('#trusted-state')).toContainText('Waiting for them to confirm');
      await page.getByRole('button', { name: 'Pretend they confirmed (demo only)' }).click();
      await expect(page.locator('#trusted-state')).toContainText('Confirmed');
      const remove = page.getByRole('button', { name: 'Remove trusted contact' });
      expect((await remove.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(48);
      await remove.click();
      await expect(page.getByLabel('Their name')).toBeVisible();
      expect(external).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });

    test('a bad email shows a plain error', async ({ page }) => {
      await page.goto(`${DESK}/owner.html?demo=1`);
      await page.getByRole('button', { name: 'Safety settings', exact: true }).click();
      await page.getByLabel('Their name').fill('Maria');
      await page.getByLabel('Their email').fill('Maria <m@x.test>');
      await page.getByRole('button', { name: 'Add trusted contact' }).click();
      await expect(page.locator('#trusted-error')).toContainText('does not look right');
    });
  });
}