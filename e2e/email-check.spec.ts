// Check an email (Requirement 31) on the demo desk at 375 by 812, 812 by 375 and 1280 by 720. The result is the call
// screen's one screen text view with "An email arrived", "Delete it" (advice only) and "It is fine", and every link is a
// guarded link. Simulated data only, on its own bare server.
import { expect, test } from '@playwright/test';
import { EMAIL_PORT } from '../playwright.config';
import { expectSenior, measure, SIZES, watchErrors } from './senior';

const BASE = `http://localhost:${EMAIL_PORT}`;

for (const size of SIZES) {
  test.describe(`email check at ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, reducedMotion: 'no-preference' });

    test('a scam email shows the red flags, a guarded link and advice only buttons', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(`${BASE}/owner.html?demo=1`);
      await page.getByRole('button', { name: 'Check an email', exact: true }).click();
      await expect(page.getByRole('heading', { name: 'Check an email' })).toBeVisible();
      await page.getByLabel('Sender (the From line)').fill('Amazon Support <support@amazon-billing-help.com>');
      await page.getByLabel('Subject').fill('Your account has been suspended');
      await page.getByLabel('Message').fill('Verify your account within 24 hours at https://amazon-billing-help.com/verify or it will be closed. See invoice.zip attached.');
      await page.getByRole('button', { name: 'Check this email' }).click();

      const screen = page.locator('#email-result .cs');
      await expect(screen.getByRole('heading', { name: 'An email arrived' })).toBeVisible();
      await expect(screen.locator('.cs-verdict-word')).toHaveText('Likely a scam');
      expect(await screen.locator('.cs-flags[aria-label="Warning signs"] li').count()).toBeGreaterThanOrEqual(3);
      const link = screen.locator('a', { hasText: 'Check first: amazon-billing-help.com' });
      await expect(link).toBeVisible();
      expect(await link.getAttribute('href')).toMatch(/^\/check\.html\?t=[\w.-]+&demo=[a-f0-9]{32}$/);
      expect(await screen.locator('.cs-actions > .cs-btn[data-text]').allTextContents()).toEqual(['Delete it', 'It is fine']);
      expectSenior(await measure(page, '#email-result .cs'), 'email, scam');

      await screen.getByRole('button', { name: 'Delete it' }).click();
      await expect(screen.getByText('Ghost Operator does not touch your mailbox.')).toBeVisible();
      expect(errors).toEqual([]);
    });

    test('an ordinary email shows no warning signs and does not call itself safe', async ({ page }) => {
      const errors = watchErrors(page);
      await page.goto(`${BASE}/owner.html?demo=1`);
      await page.getByRole('button', { name: 'Check an email', exact: true }).click();
      await page.getByLabel('Sender (the From line)').fill('Carol <carol@mailbox-example.com>');
      await page.getByLabel('Subject').fill('Block party');
      await page.getByLabel('Message').fill('We are having a block party on the 15th at noon. Bring a dish.');
      await page.getByRole('button', { name: 'Check this email' }).click();
      const screen = page.locator('#email-result .cs');
      await expect(screen.locator('.cs-verdict-word')).toHaveText('No warning signs found');
      await expect(screen.getByText('That does not mean the email is safe.')).toBeVisible();
      expectSenior(await measure(page, '#email-result .cs'), 'email, ordinary');
      await screen.getByRole('button', { name: 'It is fine' }).click();
      await expect(screen.getByText('Done. We left it as it is.')).toBeVisible();
      expect(errors).toEqual([]);
    });
  });
}
