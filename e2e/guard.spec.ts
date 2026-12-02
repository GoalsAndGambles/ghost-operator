// The live call guard in the simulator and the safety setting in the demo desk, at a desktop and a
// phone width. Simulated data only: no call is placed and no audio is used.
import { expect, test } from '@playwright/test';
import { BARE_PORT, CONFIGURED_PORT } from '../playwright.config';
import { showDetailed } from './phone-view';

const SIM = `http://localhost:${CONFIGURED_PORT}`;
const DESK = `http://localhost:${BARE_PORT}`;
const SIZES = [{ name: '1280', width: 1280, height: 800 }, { name: '375', width: 375, height: 812 }];
const SCENARIO = 'Friendly at first, then asks for gift cards';

for (const size of SIZES) {
  test.describe(`live call guard at ${size.name}px wide`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test('friendly at first, then asks for gift cards: warning on the timeline, two buttons, then the summary', async ({ page }) => {
      await page.goto(`${SIM}/simulator.html`);
      await page.getByRole('button', { name: SCENARIO, exact: true }).click();
      await showDetailed(page);
      const timeline = page.locator('#guard-sim');
      await expect(timeline).toBeVisible();
      await expect(timeline).toContainText('Simulated');
      await expect(timeline.locator('.timeline-warn')).toContainText('gift cards');
      const end = timeline.getByRole('button', { name: 'End the call' });
      const known = timeline.getByRole('button', { name: 'I know this caller' });
      await expect(end).toBeVisible();
      await expect(known).toBeVisible();
      for (const b of [end, known]) expect((await b.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(48);
      // The plain summary names the warning and the one action.
      const summary = page.locator('.plain-summary').first();
      await expect(summary).toContainText('live call guard warned you 1 time');
      await expect(summary).toContainText('If you are still on the call, end it');
      await expect(page.locator('#output')).not.toContainText(/calling from/i);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      // The button changes the page only, and says so.
      await end.click();
      await expect(timeline.locator('.guard-msg')).toContainText('Nothing was placed here');
      await expect(page.locator('#guard-sim .guard-buttons')).toHaveCount(0);
    });

    test('"I know this caller" says no more warnings', async ({ page }) => {
      await page.goto(`${SIM}/simulator.html`);
      await page.getByRole('button', { name: SCENARIO, exact: true }).click();
      await showDetailed(page);
      await page.locator('#guard-sim').getByRole('button', { name: 'I know this caller' }).click();
      await expect(page.locator('#guard-sim .guard-msg')).toContainText('no more warnings');
    });

    test('the demo desk has the live call guard setting, off by default, and it works in the sandbox', async ({ page }) => {
      await page.goto(`${DESK}/owner.html?demo=1`);
      await page.getByRole('button', { name: 'Safety settings', exact: true }).click();
      const box = page.getByLabel('Keep listening during calls I accept');
      await expect(box).not.toBeChecked();
      await expect(page.locator('#guard-state')).toContainText('Off');
      await box.check();
      await expect(page.getByLabel('Keep listening during calls I accept')).toBeChecked();
      await expect(page.locator('#guard-state')).toContainText('On');
    });
  });
}
