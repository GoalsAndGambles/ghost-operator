// The plain call summary card in the simulator and in the demo desk, at a desktop and a phone width.
// Simulated data only.
import { expect, test, type Page } from '@playwright/test';
import { BARE_PORT, CONFIGURED_PORT } from '../playwright.config';
import { showDetailed } from './phone-view';

const SIM = `http://localhost:${CONFIGURED_PORT}`;
const DESK = `http://localhost:${BARE_PORT}`;
const SIZES = [{ name: '1280', width: 1280, height: 800 }, { name: '375', width: 375, height: 812 }];
const HEADINGS = ['What we found', 'What we did', 'What you should do', 'What happens next'];

async function expectSummary(page: Page): Promise<void> {
  const summary = page.locator('.plain-summary').first();
  await expect(summary).toBeVisible();
  for (const h of HEADINGS) await expect(summary.getByRole('heading', { name: h })).toBeVisible();
  // Large type: every paragraph is at least 20 px.
  const smallest = await summary.locator('.summary-part p').evaluateAll((els) => Math.min(...els.map((e) => parseFloat(getComputedStyle(e).fontSize))));
  expect(smallest).toBeGreaterThanOrEqual(20);
  await expect(summary).not.toContainText(/calling from/i);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

for (const size of SIZES) {
  test.describe(`plain summary at ${size.name}px wide`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test('the simulator result has the summary, in plain words, labeled simulated', async ({ page }) => {
      await page.goto(`${SIM}/simulator.html`);
      await page.getByRole('button', { name: 'Hard scam (failed caller ID, gift cards, arrest threat)', exact: true }).click();
      await showDetailed(page);
      await expect(page.locator('#verdict-word')).toHaveText('Blocked');
      await expectSummary(page);
      const summary = page.locator('.plain-summary').first();
      await expect(summary).toContainText('number registered in Houston, TX');
      await expect(summary).toContainText('unverified consumer reports');
      await expect(summary).toContainText('Tap to file the report');
      await expect(summary).toContainText('Ghost Operator does not file reports');
      await expect(summary).toContainText('Simulated');
    });

    test('the simulated text result has the summary too', async ({ page }) => {
      await page.goto(`${SIM}/simulator.html`);
      await page.getByRole('button', { name: 'A scam text', exact: true }).click();
      await showDetailed(page);
      const summary = page.locator('.plain-summary').first();
      await expect(summary).toBeVisible();
      await expect(summary).toContainText('never opened');
      await expect(summary).toContainText('7726');
    });

    test('the demo desk log shows a headline, and the card shows the summary', async ({ page }) => {
      await page.goto(`${DESK}/owner.html?demo=1`);
      await expect(page.getByRole('heading', { name: 'Decision log' })).toBeVisible();
      await expect(page.locator('.headline').first()).toBeVisible();
      await page.getByRole('button', { name: 'Open card' }).first().click();
      await expectSummary(page);
      await expect(page.locator('.plain-summary').first()).toContainText('Simulated');
    });
  });
}
