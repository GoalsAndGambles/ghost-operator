// Spot the scam practice (Requirement 30) at 375 by 812, 812 by 375 and 1280 by 720: eight rounds, the real engine's
// verdict after each answer, a plain score at the end, no timers and no sound. Simulated data only, on its own bare server.
import { expect, test } from '@playwright/test';
import { PRACTICE_PORT } from '../playwright.config';
import { expectSenior, measure, SIZES, watchErrors } from './senior';

const BASE = `http://localhost:${PRACTICE_PORT}`;

for (const size of SIZES) {
  test.describe(`practice at ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, reducedMotion: 'no-preference' });

    test('plays 8 rounds, shows the verdict and what to do after each, and ends with a plain score', async ({ page }) => {
      const errors = watchErrors(page);
      let audio = 0;
      page.on('request', (r) => {
        if (/\.(mp3|wav|ogg|m4a)(\?|$)/.test(r.url())) audio += 1;
      });
      await page.goto(`${BASE}/practice.html`);
      for (let round = 1; round <= 8; round++) {
        await expect(page.getByRole('heading', { name: `Round ${round} of 8` })).toBeVisible();
        expect(await page.locator('.cs-actions .cs-btn').allTextContents()).toEqual(['Real', 'Scam']);
        if (round === 1 || round === 8) expectSenior(await measure(page, '.cs'), `round ${round} question`);
        await page.getByRole('button', { name: 'Real', exact: true }).click();
        await expect(page.getByText(/You said Real\. That is (not )?right\./)).toBeVisible();
        await expect(page.getByText(/The ghost says: /)).toBeVisible();
        await expect(page.getByText(/What to do:/)).toBeVisible();
        if (round === 1 || round === 8) expectSenior(await measure(page, '.cs'), `round ${round} answer`);
        await page.getByRole('button', { name: round === 8 ? 'See my score' : 'Next round' }).click();
      }
      // Always answering Real is right for the 4 real items, which the page always includes.
      await expect(page.getByRole('heading', { name: 'You spotted 4 of 8' })).toBeVisible();
      await expect(page.getByText('Nothing was saved')).toBeVisible();
      expectSenior(await measure(page, '.cs'), 'score');
      expect(audio, 'no sound files').toBe(0);
      expect(await page.locator('audio, video').count()).toBe(0);

      await page.getByRole('button', { name: 'Play again' }).click();
      await expect(page.getByRole('heading', { name: 'Round 1 of 8' })).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('saves nothing in the browser either', async ({ page }) => {
      await page.goto(`${BASE}/practice.html`);
      await expect(page.getByRole('heading', { name: 'Round 1 of 8' })).toBeVisible();
      await page.getByRole('button', { name: 'Scam', exact: true }).click();
      const stored = await page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage), cookie: document.cookie }));
      expect(stored).toEqual({ local: [], session: [], cookie: '' });
    });
  });
}
