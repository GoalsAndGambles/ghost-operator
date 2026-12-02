// The cloned family voice scenario: typed words stand in for a cloned voice (simulated text, no audio).
// The caller has no access code and asks for wire or gift cards, so it does not connect. A pointer
// plays the valid-code scenario so a judge sees both sides. Simulated data only.
import { expect, test } from '@playwright/test';
import { CONFIGURED_PORT } from '../playwright.config';
import { showDetailed } from './phone-view';

const BASE = `http://localhost:${CONFIGURED_PORT}`;
const TITLE = 'Cloned family voice (no code)';

for (const size of [{ width: 1280, height: 800 }, { width: 375, height: 812 }]) {
  test(`voice-clone card exists, plays, and the pointer plays the valid-code caller (${size.width}px wide)`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(`${BASE}/simulator.html`);
    const card = page.getByRole('button', { name: TITLE, exact: true });
    await expect(card).toBeVisible();
    await expect(card).toContainText("Sounds like your grandson. Doesn't know the code.");
    await card.click();
    await showDetailed(page);

    const word = page.locator('#verdict-word');
    await expect(word).toHaveText('Voicemail');
    if (size.width === 1280) await expect(word).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.guide-line')).toContainText('Sounds like family. No code, no ring.');
    const note = page.locator('.clone-note');
    await expect(note).toContainText('No access code was given.');
    await expect(note).toContainText('Pressure tactics found: gift cards, wire.');
    await expect(note).toContainText('Simulated text.');
    await expect(page.locator('.transcript')).toContainText('typed words standing in for a cloned voice');
    await expect(page.getByRole('heading', { name: /Engine decision: Voicemail/ })).toBeVisible();
    expect((await page.locator('#output').innerText()).toLowerCase()).not.toContain('calling from');

    const pointer = page.getByRole('button', { name: 'See the real grandson get through' });
    const box = await pointer.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    await pointer.click();
    await showDetailed(page);
    await expect(page.locator('#verdict-word')).toHaveText('Connected');
    await expect(page.getByRole('heading', { name: /Engine decision: Connect/ })).toBeVisible();
    await expect(page.locator('.clone-note')).toHaveCount(0);
    await expect(page.locator('.scenario-card[data-scenario="valid-code"]')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width);
  });
}

test('home page: the cloned voice link is a small link, does not overflow at 375 px and plays the scenario', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`${BASE}/`);
  const main = await page.getByRole('link', { name: 'Play a scam call' }).boundingBox();
  const link = page.getByRole('link', { name: 'Cloned family voice' });
  const small = await link.boundingBox();
  expect(small?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(main?.height ?? 0).toBeGreaterThan(small?.height ?? 0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await link.click();
  await showDetailed(page);
  await expect(page.locator('#verdict-word')).toHaveText('Voicemail');
  await expect(page.locator('.clone-note')).toBeVisible();
});
