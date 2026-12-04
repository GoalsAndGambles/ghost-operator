// The call screen on the owner page and on the review link page (Requirement 28.1, 28.4, 28.5, 28.6, 28.14, 28.19).
// A signed test caller waits on hold (no Twilio, no phone). The owner page polls and shows the call screen.
// Fixture key and secret only. Nothing real is called.
import { expect, test, type Page } from '@playwright/test';
import { E2E_LINK_SECRET, E2E_OWNER_KEY } from '../playwright.config';
import { signReviewToken } from '../src/owner/links';
import { VOICE_BASE, callAndHold } from './voice-caller';

test.use({ viewport: { width: 375, height: 812 } });

let sid = 0;
const nextSid = (): string => 'CA' + 'c'.repeat(28) + String(1000 + (sid += 1));

async function openOwnerPage(page: Page): Promise<void> {
  await page.goto(`${VOICE_BASE}/owner.html`);
  await page.locator('#owner-key').fill(E2E_OWNER_KEY);
  await page.getByRole('button', { name: 'Open dashboard' }).click();
  await expect(page.getByRole('button', { name: 'Decision log' })).toBeVisible();
}

async function decisionOf(callId: string): Promise<string | undefined> {
  const r = await fetch(`${VOICE_BASE}/api/owner/card?id=${callId}`, { headers: { 'x-owner-key': E2E_OWNER_KEY } });
  const body = (await r.json()) as { card?: { decision?: { action: string } } };
  return body.card?.decision?.action;
}

const screen = (page: Page, stage: string) => page.locator(`#waiting [data-stage="${stage}"]`);

test('a waiting call shows Your turn with the plain timer, the details card, and Answer leads to You are talking', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openOwnerPage(page);
  const callId = await callAndHold(nextSid(), '+14045550161');

  await expect(screen(page, 'your_turn')).toBeVisible({ timeout: 10_000 });
  await expect(screen(page, 'your_turn').locator('.cs-verdict-word')).toHaveText(/Looks real|Not sure|Likely a scam/);
  await expect(screen(page, 'your_turn').locator('.cs-timer')).toHaveText(/^If you do nothing, the call goes to voicemail in \d+ seconds?\.$/);
  await expect(screen(page, 'your_turn')).toContainText('(404) 555-0161');

  // The existing review card is in See the details, with its four buttons.
  await screen(page, 'your_turn').locator('summary').click();
  const card = page.locator('#waiting .cs-details article.card');
  await expect(card).toBeVisible();
  await expect(card.locator('button[data-decision]')).toHaveCount(4);

  await screen(page, 'your_turn').getByRole('button', { name: 'Answer the call' }).click();
  await expect(screen(page, 'talking')).toBeVisible({ timeout: 10_000 });
  await expect(screen(page, 'talking')).toContainText('Nobody is listening for scam signs on this call');
  expect(await decisionOf(callId)).toBe('connect');
  await screen(page, 'talking').getByRole('button', { name: 'The call is over' }).click();
  await expect(screen(page, 'after')).toBeVisible();
  await screen(page, 'after').getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('#waiting .cs')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Block asks once, then records block; Send to voicemail records voicemail with no extra step', async ({ page }) => {
  await openOwnerPage(page);
  const blockId = await callAndHold(nextSid(), '+14045550162');
  await expect(screen(page, 'your_turn')).toBeVisible({ timeout: 10_000 });
  await screen(page, 'your_turn').getByRole('button', { name: 'Block this number' }).click();
  await expect(screen(page, 'your_turn').getByRole('button', { name: 'Yes, block' })).toBeVisible();
  expect(await decisionOf(blockId)).toBeUndefined();
  await screen(page, 'your_turn').getByRole('button', { name: 'Yes, block' }).click();
  await expect(screen(page, 'after')).toBeVisible({ timeout: 10_000 });
  expect(await decisionOf(blockId)).toBe('block');
  await screen(page, 'after').getByRole('button', { name: 'Done' }).click();

  const vmId = await callAndHold(nextSid(), '+14045550163');
  await expect(screen(page, 'your_turn')).toBeVisible({ timeout: 10_000 });
  await screen(page, 'your_turn').getByRole('button', { name: 'Send to voicemail' }).click();
  await expect(screen(page, 'after')).toBeVisible({ timeout: 10_000 });
  expect(await decisionOf(vmId)).toBe('voicemail');
});

test('the review link from an alert opens the same call screen and its choices work', async ({ page }) => {
  const callId = await callAndHold(nextSid(), '+14045550164');
  const token = signReviewToken(callId, E2E_LINK_SECRET, Date.now());
  await page.goto(`${VOICE_BASE}/owner.html#review=${token}`);
  const rs = (stage: string) => page.locator(`#review-screen [data-stage="${stage}"]`);
  await expect(rs('your_turn')).toBeVisible({ timeout: 10_000 });
  await expect(rs('your_turn').locator('.cs-timer')).toContainText('If you do nothing, the call goes to voicemail in');
  // The old review card is still there, under See the details.
  await rs('your_turn').locator('summary').click();
  await expect(page.locator('#review-screen .cs-details article.card button[data-decision]')).toHaveCount(4);
  await rs('your_turn').getByRole('button', { name: 'Send to voicemail' }).click();
  await expect(rs('after')).toBeVisible({ timeout: 10_000 });
  expect(await decisionOf(callId)).toBe('voicemail');
});
