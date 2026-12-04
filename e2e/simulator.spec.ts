import { expect, test, type Page } from '@playwright/test';
import { BARE_PORT } from '../playwright.config';
import { showDetailed } from './phone-view';

const BASE = `http://localhost:${BARE_PORT}`;
const NOTICE = 'This call is screened by an automated assistant and may be recorded.';

// Every request a page makes must go to the local server. Nothing may reach a
// scam link, a lookup service or the FTC.
function watchRequests(page: Page): { external: string[]; errors: string[] } {
  const seen = { external: [] as string[], errors: [] as string[] };
  page.on('request', (r) => {
    if (!r.url().startsWith(BASE) && !r.url().startsWith('data:')) seen.external.push(r.url());
  });
  page.on('pageerror', (e) => seen.errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') seen.errors.push(m.text());
  });
  return seen;
}

async function play(page: Page, title: string): Promise<void> {
  await page.getByRole('button', { name: title, exact: true }).click();
  await showDetailed(page);
}

async function openOwnCaller(page: Page): Promise<void> {
  await expect(page.locator('#own-caller')).toBeHidden();
  await page.getByRole('button', { name: 'Make your own caller' }).click();
  await expect(page.locator('#own-caller')).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await page.goto(`${BASE}/simulator.html`);
  await expect(page.getByRole('button', { name: 'Caller with a valid access code' })).toBeVisible();
});

test('the simulator loads with no environment variables and lists every scenario', async ({ page }) => {
  const seen = watchRequests(page);
  await page.reload();
  await expect(page.locator('#scenario-buttons button')).toHaveCount(12);
  await expect(page.locator('#demo-code')).not.toBeEmpty();
  await expect(page.getByText('Everything here is simulated')).toBeVisible();
  expect(seen.errors).toEqual([]);
  expect(seen.external).toEqual([]);
});

test('valid access code: connects at once and says the recording notice first', async ({ page }) => {
  await play(page, 'Caller with a valid access code');
  await expect(page.getByRole('heading', { name: /Engine decision: Connect/ })).toBeVisible();
  await expect(page.locator('#chat li.operator-line').first()).toContainText(NOTICE);
  await expect(page.getByText('Simulated call.').first()).toBeVisible();
});

test('no code (three wrong codes): still screened, held for the owner, wrong codes never shown', async ({ page }) => {
  await play(page, 'Caller without a code (three wrong codes)');
  await expect(page.getByRole('heading', { name: /Engine decision: Hold for the owner/ })).toBeVisible();
  const out = await page.locator('#output').innerText();
  expect(out).toContain(NOTICE);
  for (const wrong of ['1111', '2222', '3333']) expect(out).not.toContain(wrong);
  await expect(page.locator('button[data-decision]')).toHaveCount(4);
});

test('real-sounding caller: held for the owner, who can connect with the cord', async ({ page }) => {
  await play(page, 'Real-sounding caller (doctor office)');
  await expect(page.getByRole('heading', { name: /Engine decision: Hold for the owner/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Decoy mode: would not engage' })).toBeVisible();
  await page.locator('button[data-decision="connect"]').click();
  await expect(page.locator('.cord-bay svg')).toBeVisible();
  await expect(page.locator('button[data-decision="connect"]')).toBeDisabled();
});

test('soft scam: no decoy and no report, left to the owner', async ({ page }) => {
  await play(page, 'Soft scam (charity pitch, no pressure words)');
  await expect(page.getByRole('heading', { name: /Engine decision: Hold for the owner/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Decoy mode: would not engage' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Report ready, tap to file' })).toHaveCount(0);
});

test('hard scam: block, decoy note, and a report that is never filed for the owner', async ({ page }) => {
  const seen = watchRequests(page);
  await play(page, 'Hard scam (failed caller ID, gift cards, arrest threat)');
  await expect(page.getByRole('heading', { name: /Engine decision: Block \(risk high\)/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Decoy mode: would engage' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Report ready, tap to file' })).toBeVisible();
  await expect(page.getByText('Made-up call. Do not file this.')).toBeVisible();
  await expect(page.locator('a[href*="ftc.gov"], a[href*="donotcall.gov"]')).toHaveCount(0);
  await expect(page.getByText('nothing is sent for you')).toBeVisible();
  expect(seen.external).toEqual([]);
  expect(seen.errors).toEqual([]);
  expect((await page.locator('#output').innerText()).toLowerCase()).not.toContain('calling from');
});

test('a scam text: red flags, the link domain is plain text and is never requested', async ({ page }) => {
  const seen = watchRequests(page);
  await play(page, 'A scam text');
  await expect(page.getByRole('heading', { name: 'Red flags found' })).toBeVisible();
  await expect(page.locator('#output code', { hasText: 'bit.ly' })).toBeVisible();
  await expect(page.getByText('Nothing was sent, opened or fetched.')).toBeVisible();
  // A guarded link (Requirement 29) is a same-origin check page link. No live link to the raw address exists.
  await expect(page.locator('#output a[href^="http"]')).toHaveCount(0);
  expect(seen.external).toEqual([]);
});

test('a lookalike delivery text: flags the lookalike domain and opens nothing', async ({ page }) => {
  const seen = watchRequests(page);
  await play(page, 'A lookalike delivery text');
  await expect(page.getByRole('heading', { name: 'Red flags found' })).toBeVisible();
  await expect(page.locator('#output code', { hasText: 'fedex-redelivery.top' })).toBeVisible();
  // A guarded link (Requirement 29) is a same-origin check page link. No live link to the raw address exists.
  await expect(page.locator('#output a[href^="http"]')).toHaveCount(0);
  expect(seen.external).toEqual([]);
  expect(seen.errors).toEqual([]);
});

test('a typed text is reviewed too', async ({ page }) => {
  await openOwnCaller(page);
  await page.locator('#f-text').fill('Hi, it is Sam from the dentist. See you Tuesday at 3.');
  await page.getByRole('button', { name: 'Review the text' }).click();
  await showDetailed(page);
  await expect(page.locator('#output [aria-label="Text review"]')).toBeVisible();
  await expect(page.getByText('No red flags matched.')).toBeVisible();
  await expect(page.getByText('Simulated.').first()).toBeVisible();
});

test('a typed caller with lookups off falls back to the rules and says what is missing', async ({ page }) => {
  await openOwnCaller(page);
  await page.locator('#f-number').fill('+14045550177');
  await page.locator('#f-lookups').uncheck();
  await page.locator('#a-reason').fill('I am calling about your appointment next week');
  await page.getByRole('button', { name: 'Play the call' }).click();
  await showDetailed(page);
  await expect(page.getByRole('heading', { name: /Engine decision/ })).toBeVisible();
  await expect(page.getByText('Missing signals:')).toBeVisible();
});

test('an empty text shows a clear error, not a crash', async ({ page }) => {
  await openOwnCaller(page);
  await page.getByRole('button', { name: 'Review the text' }).click();
  await expect(page.locator('#output .error, #output [role="alert"]')).toBeVisible();
});
