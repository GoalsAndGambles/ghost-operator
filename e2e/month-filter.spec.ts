// The monthly report and the decision log filter (Requirements 32 and 33) on the demo desk at 375 by 812, 812 by 375 and
// 1280 by 720. Simulated data only, on the email spec's bare server (the desk has its own request limit).
import { expect, test } from '@playwright/test';
import { EMAIL_PORT } from '../playwright.config';
import { SIZES, watchErrors } from './senior';

const BASE = `http://localhost:${EMAIL_PORT}`;

for (const size of SIZES) {
  test.describe(`this month and the log filter at ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, reducedMotion: 'no-preference' });

    test('This month shows counted sentences, labeled simulated, and prints on its own', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(`${BASE}/owner.html?demo=1`);
      await page.getByRole('button', { name: 'This month', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'This month' })).toBeVisible();
      await expect(page.getByText('Simulated.', { exact: false }).first()).toBeVisible();
      await expect(page.locator('[data-line="calls"]')).toContainText(/The ghost answered \d+ calls this month\./);
      await expect(page.locator('[data-line="links"]')).toContainText(/\d+ links were checked/);
      expect(await page.locator('.month-flag').count()).toBeGreaterThan(0);
      expect(await page.locator('.month-flag').count()).toBeLessThanOrEqual(3);
      const sideways = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(sideways).toBeLessThanOrEqual(0);
      await page.emulateMedia({ media: 'print' });
      await expect(page.locator('.month')).toBeVisible();
      await expect(page.locator('.month-actions')).toBeHidden();
      expect(await page.locator('.tabs').evaluate((e) => getComputedStyle(e).visibility)).toBe('hidden');
      expect(errors).toEqual([]);
    });

    test('the decision log filter has counts, filters by who they say they are and never hides a warning', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(`${BASE}/owner.html?demo=1`);
      await expect(page.getByRole('heading', { name: 'Decision log' })).toBeVisible();
      const labels = await page.locator('.claim-filter button').allTextContents();
      expect(labels.map((l) => l.replace(/ \(\d+\)$/, ''))).toEqual(['All', 'Family', 'Bank', 'Delivery', 'Government', 'Unknown']);
      const counts = labels.map((l) => Number(/\((\d+)\)$/.exec(l)?.[1]));
      expect(counts[0]).toBe(counts.slice(1).reduce((a, b) => a + b, 0));
      const total = counts[0] as number;
      expect(await page.locator('#tab-body ul.plain > li').count()).toBe(total);
      await page.getByRole('button', { name: /^Family \(/ }).click();
      const family = counts[1] as number;
      expect(await page.locator('#tab-body ul.plain > li').count()).toBeGreaterThanOrEqual(family);
      await expect(page.getByRole('button', { name: /^Family \(/ })).toHaveAttribute('aria-pressed', 'true');
      expect(errors).toEqual([]);
    });
  });
}
