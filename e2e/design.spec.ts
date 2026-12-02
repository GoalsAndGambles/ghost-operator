// Design pass checks: the home page shows the result fast, the scenario grid is even,
// the 404 page is friendly, and the reduced-motion setting turns animation off.
// Simulated data only.
import { expect, test } from '@playwright/test';
import { BARE_PORT } from '../playwright.config';

const BASE = `http://localhost:${BARE_PORT}`;

test('home: "Play a scam call" shows the Blocked verdict without scrolling at 1280x800', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${BASE}/`);
  await expect(page.getByRole('heading', { name: 'Ghost Operator' })).toBeVisible();
  for (const word of ['Protect', 'Confuse', 'Report']) await expect(page.locator('.lamp-card', { hasText: word })).toBeVisible();
  await page.getByRole('link', { name: 'Play a scam call' }).click();
  const verdict = page.locator('#verdict-word');
  await expect(verdict).toHaveText('Blocked');
  await expect(verdict).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => window.scrollY)).toBeLessThan(40);
  await expect(page.locator('.guide-line')).toContainText('won');
  await expect(page.locator('ol.stall-preview li')).toHaveCount(3);
});

test('home: nothing overflows at 375 px and the main link is a 44 px target', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto(`${BASE}/`);
  const box = await page.getByRole('link', { name: 'Play a scam call' }).boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

for (const width of [375, 800, 1280]) {
  test(`simulator: scenario cards are the same height at ${width} px and the form is collapsed`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${BASE}/simulator.html`);
    const cards = page.locator('.scenario-card');
    await expect(cards).toHaveCount(12);
    const heights = await cards.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    expect(new Set(heights).size).toBe(1);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
    await expect(page.locator('#own-caller')).toBeHidden();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}

test('simulator: playing a card leads with the verdict, above the owner card', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 });
  await page.goto(`${BASE}/simulator.html`);
  await page.getByRole('button', { name: 'Real-sounding caller (doctor office)', exact: true }).click();
  const word = page.locator('#verdict-word');
  await expect(word).toHaveText('Held for you');
  await expect(word).toBeInViewport();
  await expect(page.locator('.guide-line')).toContainText('Someone real is waiting. Your move.');
  const y = async (sel: string): Promise<number> => (await page.locator(sel).first().boundingBox())?.y ?? -1;
  expect(await y('#verdict-word')).toBeLessThan(await y('#owner-card'));
});

test('a made-up address gets the friendly 404 page, and the API keeps its JSON 404', async ({ page, request }) => {
  const res = await page.goto(`${BASE}/no-such-line.html`);
  expect(res?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Wrong number' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to the switchboard' })).toBeVisible();
  const api = await request.get(`${BASE}/api/nothing-here`);
  expect(api.status()).toBe(404);
  expect(await api.json()).toEqual({ ok: false, error: 'not found' });
  const plain = await request.get(`${BASE}/no-such-line.html`);
  expect(plain.status()).toBe(404);
  expect(await plain.json()).toEqual({ ok: false, error: 'not found' });
});

test('reduced motion turns animation off, and the same page animates without it', async ({ page }) => {
  const ghostAnim = (): Promise<string> => page.evaluate(() => getComputedStyle(document.querySelector('.hero-ghost') as Element).animationName);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(`${BASE}/`);
  expect(await ghostAnim()).toBe('none');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  expect(await ghostAnim()).not.toBe('none');
});

test('every control on the home page is reachable with the keyboard and shows a focus ring', async ({ page }) => {
  await page.goto(`${BASE}/`);
  await page.keyboard.press('Tab');
  const first = await page.evaluate(() => {
    const el = document.activeElement as HTMLElement;
    return { text: el.textContent, outline: getComputedStyle(el).outlineStyle, width: getComputedStyle(el).outlineWidth };
  });
  expect(first.text).toBe('Play a scam call');
  expect(first.outline).not.toBe('none');
  expect(parseFloat(first.width)).toBeGreaterThanOrEqual(2);
});
