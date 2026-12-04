// Judge test fixes for the simulator page (axe: scrollable-region-focusable, and WCAG 2.5.8 target size).
// Simulated data only.
import { expect, test } from '@playwright/test';
// The voice-port server is the same built server. Using it keeps these checks off the bare server's
// simulator rate limit (30 a minute) that simulator.spec.ts relies on.
import { VOICE_PORT } from '../playwright.config';

const BASE = `http://localhost:${VOICE_PORT}`;

test('the transcript list is keyboard reachable, has a visible focus ring and does not take focus while it plays', async ({ page }) => {
  await page.goto(`${BASE}/simulator.html`);
  const card = page.getByRole('button', { name: 'Caller with a valid access code', exact: true });
  await card.click();
  await expect(page.locator('#decision .verdict-word')).toBeVisible();
  const chat = page.locator('#chat');
  await expect(chat).toHaveAttribute('tabindex', '0');
  await expect(chat).toHaveAttribute('aria-label', 'Call transcript');
  // Playing the call must leave focus where the judge put it.
  await expect(page.locator('#decision .verdict-word')).toBeVisible();
  expect(await page.evaluate(() => document.activeElement?.getAttribute('data-scenario'))).toBe('valid-code');
  // The transcript sits behind See the details (Requirement 45.5).
  await page.locator('#see-details > summary').click();
  await expect(page.locator('#chat li').first()).toBeVisible();
  // Keyboard focus shows a ring of at least 2px.
  await chat.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(chat).toBeFocused();
  const ring = await chat.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { style: cs.outlineStyle, width: parseFloat(cs.outlineWidth) };
  });
  expect(ring.style).not.toBe('none');
  expect(ring.width).toBeGreaterThanOrEqual(2);
});

for (const size of [{ width: 1280, height: 800 }, { width: 375, height: 812 }]) {
  test(`simulator checkboxes are at least 24x24 px and the whole label is clickable (${size.width}px wide)`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(`${BASE}/simulator.html`);
    await page.getByRole('button', { name: 'Make your own caller' }).click();
    for (const id of ['#f-lookups', '#f-network']) {
      const box = await page.locator(id).boundingBox();
      expect(box?.width, id).toBeGreaterThanOrEqual(24);
      expect(box?.height, id).toBeGreaterThanOrEqual(24);
    }
    const net = page.locator('#f-network');
    await expect(net).not.toBeChecked();
    await page.locator('label.check', { hasText: 'Scam network flagged' }).click({ position: { x: 200, y: 10 } });
    await expect(net).toBeChecked();
    await page.locator('label.check', { hasText: 'Lookups available' }).click({ position: { x: 150, y: 10 } });
    await expect(page.locator('#f-lookups')).not.toBeChecked();
  });
}
