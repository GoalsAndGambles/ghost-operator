// Call screen follow-up (task 51): unique landmarks at every stage (F1), and the call screen comes into view with
// its heading focused after a tap (F2). Simulated calls only, on the call screen's own bare servers.
import { expect, test, type Page } from '@playwright/test';
import { CALL_PHONE_PORT } from '../playwright.config';
import { duplicateLandmarks } from './landmarks';
import { showPhone, openIncoming } from './phone-view';

const base = `http://localhost:${CALL_PHONE_PORT}`;

async function expectUnique(page: Page, where: string): Promise<void> {
  expect(await duplicateLandmarks(page), where).toEqual([]);
}

test.describe('no two landmarks share a role and a name at any call screen stage', () => {
  test.use({ viewport: { width: 375, height: 812 }, reducedMotion: 'no-preference' });

  test('in the simulator', async ({ page }) => {
    const st = (name: string) => page.locator(`#phone-view [data-stage="${name}"]`);
    const dialog = page.locator('#phone-view [role="alertdialog"]');
    await page.goto(`${base}/simulator.html`);

    await page.locator('.scenario-card[data-scenario="real-sounding"]').click();
    await showPhone(page);
    await expect(st('ghost')).toBeVisible();
    await expectUnique(page, 'ghost');
    await expect(st('your_turn')).toBeVisible({ timeout: 15_000 });
    await expectUnique(page, 'your turn');
    await st('your_turn').locator('summary').click();
    await expectUnique(page, 'your turn, details open');
    await st('your_turn').getByRole('button', { name: 'Send to voicemail' }).first().click();
    await expect(st('after')).toBeVisible();
    await expectUnique(page, 'after');

    await page.locator('.scenario-card[data-scenario="friendly-then-gift-cards"]').click();
    await expect(st('talking')).toBeVisible({ timeout: 20_000 });
    await expectUnique(page, 'talking');
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await expectUnique(page, 'guard warning');
    await dialog.getByRole('button', { name: 'I know this caller' }).click();

    // The finding: the leaked code call at the After the call stage.
    await page.locator('.scenario-card[data-scenario="leaked-code"]').click();
    await expect(dialog).toBeVisible({ timeout: 20_000 });
    await expectUnique(page, 'phrase warning');
    await dialog.getByRole('button', { name: 'I know this caller' }).click();
    await expect(st('after')).toBeVisible();
    await expectUnique(page, 'leaked code, after');
    await st('after').locator('summary').click();
    await expectUnique(page, 'leaked code, after, details open');
    // The visitor switches to the detailed view and back: both views are in the document the whole time.
    await page.locator('#view-toggle').click();
    await expectUnique(page, 'leaked code, detailed view');
    await page.locator('#view-toggle').click();

    await page.locator('.scenario-card[data-scenario="text-scam"]').click();
    await expect(st('text')).toBeVisible();
    await expectUnique(page, 'text');
  });

  test('on the demo desk, with a review card open in the log', async ({ page }) => {
    const st = (name: string) => page.locator(`#desk-phone [data-stage="${name}"]`);
    await page.goto(`${base}/owner.html?demo=1`);
    await expect(page.getByRole('heading', { name: 'Decision log' })).toBeVisible();
    await page.locator('.call-row').first().click();
    await expect(page.getByText('Simulated call.').first()).toBeVisible();
    await openIncoming(page);
    const see = page.getByRole('button', { name: 'See an incoming call' });

    await see.click();
    await expect(st('ghost')).toBeVisible();
    await expectUnique(page, 'desk ghost');
    await expect(st('your_turn')).toBeVisible({ timeout: 15_000 });
    await st('your_turn').locator('summary').click();
    await expectUnique(page, 'desk your turn, details open');
    await st('your_turn').getByRole('button', { name: 'Send to voicemail' }).first().click();
    await expect(st('after')).toBeVisible();
    await expectUnique(page, 'desk after');

    await see.click();
    await expect(page.locator('#desk-phone [role="alertdialog"]')).toBeVisible({ timeout: 25_000 });
    await expectUnique(page, 'desk guard warning');
    await page.locator('#desk-phone [role="alertdialog"]').getByRole('button', { name: 'I know this caller' }).click();
    await expect(st('talking')).toBeVisible();
    await expectUnique(page, 'desk talking');

    await see.click();
    await expect(page.locator('#desk-phone [role="alertdialog"]')).toContainText('family phrase', { timeout: 20_000 });
    await page.locator('#desk-phone [role="alertdialog"]').getByRole('button', { name: 'See the details' }).click();
    await expect(st('after')).toBeVisible();
    await expectUnique(page, 'desk leaked code, after, details open');

    await openIncoming(page);
    await page.getByRole('button', { name: 'See an incoming text' }).click();
    await expect(st('text')).toBeVisible();
    await expectUnique(page, 'desk text');
  });
});

for (const size of [{ width: 375, height: 812 }, { width: 812, height: 375 }]) {
  test.describe(`the call screen comes into view with its heading focused at ${size.width} by ${size.height}`, () => {
    test.use({ viewport: size, reducedMotion: 'no-preference' });

    test('on the demo desk, after See an incoming call and See an incoming text', async ({ page }) => {
      await page.goto(`${base}/owner.html?demo=1`);
      await expect(page.getByRole('heading', { name: 'Decision log' })).toBeVisible();
      await openIncoming(page);
      await page.getByRole('button', { name: 'See an incoming call' }).click();
      const heading = page.locator('#desk-phone #cs-heading');
      await expect(heading).toBeInViewport();
      await expect(heading).toBeFocused();
      // Back at the top, then the text button.
      await page.evaluate(() => window.scrollTo(0, 0));
      await openIncoming(page);
      await page.getByRole('button', { name: 'See an incoming text' }).click();
      await expect(page.locator('#desk-phone [data-stage="text"]')).toBeVisible();
      await expect(heading).toBeInViewport();
      await expect(heading).toBeFocused();
    });

    test('on the demo desk with reduced motion, the jump is instant', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto(`${base}/owner.html?demo=1`);
      await expect(page.getByRole('heading', { name: 'Decision log' })).toBeVisible();
      await openIncoming(page);
      await page.getByRole('button', { name: 'See an incoming call' }).click();
      await expect(page.locator('#desk-phone #cs-heading')).toBeVisible();
      // No smooth scroll: the heading is in view on the first check after it is drawn, with no waiting.
      await expect(page.locator('#desk-phone #cs-heading')).toBeInViewport({ timeout: 200 });
    });

    test('in the simulator, after picking a scenario', async ({ page }) => {
      await page.goto(`${base}/simulator.html`);
      await page.locator('.scenario-card[data-scenario="real-sounding"]').click();
      await showPhone(page);
      const heading = page.locator('#phone-view #cs-heading');
      await expect(heading).toBeInViewport();
      await expect(heading).toBeFocused();
      // A second caller picked from further down the page.
      await page.locator('.scenario-card[data-scenario="text-scam"]').scrollIntoViewIfNeeded();
      await page.locator('.scenario-card[data-scenario="text-scam"]').click();
      await expect(page.locator('#phone-view [data-stage="text"]')).toBeVisible();
      await expect(heading).toBeInViewport();
      await expect(heading).toBeFocused();
    });
  });
}
