import { existsSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { CONFIGURED_PORT, E2E_OWNER_KEY, E2E_VOICE_DIR } from '../playwright.config';

// Chrome's own fake microphone: no real microphone and no permission prompt.
test.use({
  permissions: ['microphone'],
  launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
});

const base = `http://localhost:${CONFIGURED_PORT}`;

test('Your voice: record consent and one clip with the microphone, then delete everything', async ({ page, request }) => {
  await page.goto(`${base}/owner.html`);
  await page.locator('#owner-key').fill(E2E_OWNER_KEY);
  await page.getByRole('button', { name: 'Open dashboard' }).click();
  await page.getByRole('button', { name: 'Your voice' }).click();
  await expect(page.getByRole('heading', { name: 'Your voice', level: 2 })).toBeVisible();

  // Live recording only: there is no file picker anywhere on the tab.
  await expect(page.locator('input[type=file]')).toHaveCount(0);
  // Mimic stays off until a consent is saved, and clips cannot be recorded yet.
  await expect(page.getByText('Save your consent first. Clips can be recorded only after that.')).toBeVisible();
  await expect(page.locator('li[data-clip]')).toHaveCount(0);

  // Step 1: the statement shows the typed name, then record, stop, save.
  await page.locator('#voice-name').fill('Ada Lovelace');
  await expect(page.locator('#consent-text')).toHaveText('I, Ada Lovelace, agree that Ghost Operator may use my recorded voice to answer calls for me.');
  await page.getByRole('button', { name: 'Record' }).click();
  await expect(page.getByText('Recording, up to 20 seconds.')).toBeVisible();
  await page.waitForTimeout(2200);
  await page.getByRole('button', { name: 'Stop' }).click();
  await expect(page.getByText('Recorded, not saved yet.')).toBeVisible();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Consent saved for Ada Lovelace')).toBeVisible();

  const keyHeader = { 'x-owner-key': E2E_OWNER_KEY };
  const afterConsent = (await (await request.get(`${base}/api/owner/voice`, { headers: keyHeader })).json()) as { consent: { name: string; recordedAt: number } | null };
  expect(afterConsent.consent?.name).toBe('Ada Lovelace');
  expect(afterConsent.consent?.recordedAt).toBeGreaterThan(0);

  // Step 2: one clip, with its line text shown.
  const row = page.locator('li[data-clip="clip-hello"]');
  await expect(row).toContainText('Hello? Who is this?');
  await expect(row).toContainText('Not recorded.');
  await row.getByRole('button', { name: 'Record' }).click();
  await expect(row.getByText('Recording, up to 8 seconds.')).toBeVisible();
  await page.waitForTimeout(2200);
  await row.getByRole('button', { name: 'Stop' }).click();
  // Not saved until the owner plays it back and confirms.
  await expect(row.getByRole('button', { name: 'Yes, that is my voice' })).toHaveCount(0);
  await row.getByRole('button', { name: 'Listen' }).click();
  await row.getByRole('button', { name: 'Yes, that is my voice' }).click();
  await expect(row).toContainText('Recorded.');
  await expect(row.getByRole('button', { name: 'Record again' })).toBeVisible();
  expect(existsSync(E2E_VOICE_DIR)).toBe(true);

  const afterClip = (await (await request.get(`${base}/api/owner/voice`, { headers: keyHeader })).json()) as { lines: { clip: string; recorded: boolean }[] };
  expect(afterClip.lines.filter((l) => l.recorded).map((l) => l.clip)).toEqual(['clip-hello']);

  // Delete everything: asks first, then removes the consent and the clip at once.
  await page.getByRole('button', { name: 'Delete my voice and consent' }).click();
  await expect(page.getByText('This deletes your consent recording and every clip')).toBeVisible();
  await page.getByRole('button', { name: 'Yes, delete everything' }).click();
  await expect(page.getByText('Your voice and consent are deleted. Mimic is off.')).toBeVisible();
  await expect(page.locator('li[data-clip]')).toHaveCount(0);
  const afterDelete = (await (await request.get(`${base}/api/owner/voice`, { headers: keyHeader })).json()) as { consent: unknown; lines: { recorded: boolean }[] };
  expect(afterDelete.consent).toBeNull();
  expect(afterDelete.lines.some((l) => l.recorded)).toBe(false);
  expect(existsSync(E2E_VOICE_DIR)).toBe(false);
});
