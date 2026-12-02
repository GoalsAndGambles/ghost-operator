// The family phrase (Requirement 27) at a desktop and a phone width: the simulator scenario "Cloned voice with a
// leaked code" and its "real grandson" button, and the setting in the demo desk. Simulated data only: typed words
// stand in for a voice, the phrase is fictional, and the demo desk keeps everything in a sandbox.
import { expect, test } from '@playwright/test';
import { BARE_PORT, CONFIGURED_PORT } from '../playwright.config';
import { showDetailed } from './phone-view';

const SIM = `http://localhost:${CONFIGURED_PORT}`;
const DESK = `http://localhost:${BARE_PORT}`;
const TITLE = 'Cloned voice with a leaked code';
const SIZES = [{ name: '1280', width: 1280, height: 800 }, { name: '375', width: 375, height: 812 }];

for (const size of SIZES) {
  test.describe(`family phrase at ${size.name}px wide`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test('the leaked code scenario: asked, wrong twice, voicemail with the reason, then the real grandson connects', async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`${SIM}/simulator.html`);
      const card = page.getByRole('button', { name: TITLE, exact: true });
      await expect(card).toBeVisible();
      await card.click();
      await showDetailed(page);

      await expect(page.locator('#verdict-word')).toHaveText('Voicemail');
      const transcript = page.locator('.transcript');
      await expect(transcript).toContainText('What was the name of our first dog, in this demo?');
      await expect(transcript).toContainText('typed words standing in for a cloned voice');
      await expect(page.locator('.clone-note')).toContainText('Simulated text.');
      await expect(page.locator('#output')).toContainText('Gave a valid code and asked for money, but did not know the family phrase');
      await expect(page.getByRole('heading', { name: /Engine decision: Voicemail \(risk high\)/ })).toBeVisible();
      expect((await page.locator('#output').innerText()).toLowerCase()).not.toContain('calling from');
      expect((await page.locator('body').innerText()).toLowerCase()).not.toContain('biscuit');

      const button = page.getByRole('button', { name: 'See the real grandson answer it' });
      expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      await button.click();
      await expect(page.locator('#verdict-word')).toHaveText('Connected');
      await expect(page.locator('.clone-note')).toContainText('Hang up and call them on the number you already have.');
      await expect(page.locator('.plain-summary').first()).toContainText('Hang up and call them on the number you already have.');
      await expect(page.locator('.plain-summary').first()).toContainText('knew the family phrase');
      expect((await page.locator('body').innerText()).toLowerCase()).not.toContain('biscuit');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
      expect(errors).toEqual([]);
    });

    test('the demo desk: set, see the answer once, change, revoke the code from the card, remove', async ({ page }) => {
      const external: string[] = [];
      page.on('request', (r) => {
        if (!r.url().startsWith(DESK)) external.push(r.url());
      });
      await page.goto(`${DESK}/owner.html?demo=1`);
      await page.getByRole('button', { name: 'Safety settings', exact: true }).click();
      const section = page.getByRole('region', { name: 'Family phrase' });
      await expect(section).toContainText('Off. Nobody is asked a family question.');
      await expect(section).toContainText('Demo: this stays in your demo tab.');
      await page.getByLabel('Question only your family can answer').fill('What was the name of our first dog?');
      await page.getByLabel('The answer', { exact: true }).fill('Biscuit!');
      await page.getByRole('button', { name: 'Save family phrase' }).click();
      await expect(page.locator('#phrase-shown')).toContainText('"biscuit"');
      await expect(page.locator('#phrase-state')).toContainText('What was the name of our first dog?');
      // Shown once: after leaving and coming back, the answer is gone.
      await page.getByRole('button', { name: 'Decision log', exact: true }).click();
      await page.getByRole('button', { name: 'Safety settings', exact: true }).click();
      await expect(page.locator('#phrase-shown')).toHaveCount(0);
      expect((await page.locator('body').innerText()).toLowerCase()).not.toContain('biscuit');
      await expect(page.getByRole('button', { name: 'Change family phrase' })).toBeVisible();
      const remove = page.getByRole('button', { name: 'Remove family phrase' });
      expect((await remove.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);

      // The card of the leaked-code call offers one tap to revoke the code.
      await page.getByRole('button', { name: 'Decision log', exact: true }).click();
      await page.locator('[data-open-card="demo-leaked-code"]').click();
      const revoke = page.getByRole('button', { name: 'Revoke this code' });
      await expect(revoke).toBeVisible();
      expect((await revoke.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
      await revoke.click();
      await expect(page.locator('#card-view').getByText('The code is revoked')).toBeVisible();

      await page.getByRole('button', { name: 'Safety settings', exact: true }).click();
      await page.getByRole('button', { name: 'Remove family phrase' }).click();
      await expect(page.locator('#phrase-state')).toContainText('Off.');
      await page.getByLabel('Question only your family can answer').fill('Dog?');
      await page.getByLabel('The answer', { exact: true }).fill('ab');
      await page.getByRole('button', { name: 'Save family phrase' }).click();
      await expect(page.locator('#phrase-error')).toContainText('8 to 120');
      expect(external).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    });
  });
}
