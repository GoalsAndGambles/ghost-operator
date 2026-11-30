import { expect, test } from '@playwright/test';
import { BARE_PORT, CONFIGURED_PORT, E2E_OWNER_KEY } from '../playwright.config';

test('setup page with no number set says what is missing and shows no codes', async ({ page }) => {
  await page.goto(`http://localhost:${BARE_PORT}/setup.html`);
  await expect(page.getByRole('heading', { name: 'Ghost Operator number not set' })).toBeVisible();
  await expect(page.locator('code.big-code')).toHaveCount(0);
});

test('setup page shows the forwarding code, the undo code and the honest limits', async ({ page }) => {
  await page.goto(`http://localhost:${CONFIGURED_PORT}/setup.html`);
  await expect(page.locator('code.big-code', { hasText: '*61*4045550199#' })).toBeVisible();
  await expect(page.locator('code.big-code', { hasText: '#61#' })).toBeVisible();
  await expect(page.getByText('This wizard cannot check your phone.')).toBeVisible();
  await expect(page.getByText('Every unknown caller is screened before the phone rings.')).toBeVisible();
});

test('setup page copy button copies the code and the test box is remembered', async ({ page }) => {
  await page.goto(`http://localhost:${CONFIGURED_PORT}/setup.html`);
  const copy = page.locator('[data-copy="*61*4045550199#"]');
  await copy.click();
  await expect(copy).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('*61*4045550199#');
  const box = page.locator('#test-heard');
  await box.check();
  await page.reload();
  await expect(page.locator('#test-heard')).toBeChecked();
});

test('owner page: wrong key is refused, right key opens the scam network tab with simulated hotspots', async ({ page }) => {
  await page.goto(`http://localhost:${CONFIGURED_PORT}/owner.html`);
  await page.locator('#owner-key').fill('not-the-key');
  await page.getByRole('button', { name: 'Open dashboard' }).click();
  await expect(page.getByText('The owner key is not right.')).toBeVisible();
  await page.locator('#owner-key').fill(E2E_OWNER_KEY);
  await page.getByRole('button', { name: 'Open dashboard' }).click();
  await page.getByRole('button', { name: 'Scam network' }).click();
  await expect(page.getByRole('heading', { name: 'Last 7 days' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Last 28 days' })).toBeVisible();
  await expect(page.getByText('Simulated.').first()).toBeVisible();
  await expect(page.getByText('carriers, the FCC and the FTC').first()).toBeVisible();
});

test('owner page: evidence pack for a simulated number can be copied', async ({ page }) => {
  await page.goto(`http://localhost:${CONFIGURED_PORT}/owner.html`);
  await page.locator('#owner-key').fill(E2E_OWNER_KEY);
  await page.getByRole('button', { name: 'Open dashboard' }).click();
  await page.getByRole('button', { name: 'Scam network' }).click();
  await page.locator('#evidence-number').fill('+14045550301');
  await page.getByRole('button', { name: 'Build evidence pack' }).click();
  await expect(page.locator('#evidence-text')).toContainText('Evidence pack for number +14045550301');
  await page.getByRole('button', { name: 'Copy evidence pack' }).click();
  await expect(page.getByText('Evidence pack copied.')).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Evidence pack for number +14045550301');
});

test('owner page: a number with fewer than 2 filed reports has no evidence pack', async ({ page }) => {
  await page.goto(`http://localhost:${CONFIGURED_PORT}/owner.html`);
  await page.locator('#owner-key').fill(E2E_OWNER_KEY);
  await page.getByRole('button', { name: 'Open dashboard' }).click();
  await page.getByRole('button', { name: 'Scam network' }).click();
  await page.locator('#evidence-number').fill('+13055550305');
  await page.getByRole('button', { name: 'Build evidence pack' }).click();
  await expect(page.locator('#evidence-error')).toContainText('fewer than 2 owner-filed reports');
});

test('the health route answers on a server with no environment variables', async ({ request }) => {
  const r = await request.get(`http://localhost:${BARE_PORT}/health`);
  expect(r.status()).toBe(200);
  expect((await r.json()).ok).toBe(true);
});
