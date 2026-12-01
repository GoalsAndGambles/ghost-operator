// Walks every page and state the judge can reach, calling a check in each. Shared by the
// contrast and target-size specs so both cover the same screens. Simulated data only.
import { expect, type Page } from '@playwright/test';
import { PITCH_STATES_PORT, STATES_PORT } from '../playwright.config';
import { SCENES } from '../src/web/pitch/scenes';

export const BASE = `http://localhost:${STATES_PORT}`;

export async function forEachState(page: Page, check: (where: string) => Promise<void>): Promise<number> {
  let n = 0;
  const at = async (where: string): Promise<void> => { n += 1; await check(where); };

  await page.goto(`${BASE}/`);
  await expect(page.getByRole('heading', { name: 'Ghost Operator' })).toBeVisible();
  await at('home');

  await page.goto(`${BASE}/simulator.html`);
  await expect(page.locator('.scenario-card')).toHaveCount(10);
  await at('simulator-before');
  await page.getByRole('button', { name: 'Make your own caller' }).click();
  await expect(page.locator('#own-caller')).toBeVisible();
  await at('simulator-own-caller');
  await page.getByRole('button', { name: 'Hard scam (failed caller ID, gift cards, arrest threat)', exact: true }).click();
  await expect(page.getByText('Made-up call. Do not file this.')).toBeVisible();
  await expect(page.locator('#lost-money')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Try the owner desk with demo data' })).toBeVisible();
  await at('simulator-after-call');
  await expect(page.locator('.plain-summary').first()).toBeVisible();
  await at('simulator-summary');
  await page.getByRole('button', { name: 'Cloned family voice (no code)', exact: true }).click();
  await expect(page.locator('.clone-note')).toBeVisible();
  await expect(page.locator('#verdict-word')).toHaveText('Voicemail');
  await at('simulator-voice-clone');
  await page.getByRole('button', { name: 'See the real grandson get through' }).click();
  await expect(page.locator('#verdict-word')).toHaveText('Connected');
  await at('simulator-voice-clone-pointer');

  await page.getByRole('button', { name: 'Cloned voice with a leaked code', exact: true }).click();
  await expect(page.locator('#verdict-word')).toHaveText('Voicemail');
  await expect(page.locator('.clone-note')).toBeVisible();
  await at('simulator-leaked-code');
  await page.getByRole('button', { name: 'See the real grandson answer it' }).click();
  await expect(page.locator('#verdict-word')).toHaveText('Connected');
  await at('simulator-leaked-code-real-grandson');

  await page.getByRole('button', { name: 'Friendly at first, then asks for gift cards', exact: true }).click();
  await expect(page.locator('#guard-sim .guard-buttons')).toBeVisible();
  await at('simulator-live-guard');
  await page.getByRole('button', { name: 'End the call' }).click();
  await expect(page.locator('#guard-sim .guard-msg')).toContainText('Simulated');
  await at('simulator-live-guard-answered');

  // The pitch page: the poster, then every scene (a jump shows all of a scene's pieces at once). It has its own
  // server so its 7 simulator requests never count against the one the simulator states above use.
  const PITCH = `http://localhost:${PITCH_STATES_PORT}`;
  await page.goto(`${PITCH}/pitch.html`);
  await expect(page.locator('#poster-play')).toBeVisible();
  await at('pitch-poster');
  for (const scene of SCENES) {
    await page.getByRole('button', { name: `Scene ${scene.number}: ${scene.title}` }).click();
    await expect(page.locator('#scene-title')).toHaveText(`${scene.number}. ${scene.title}`);
    await expect(page.locator('.loading')).toHaveCount(0);
    await expect(page.locator('.scene-fail')).toHaveCount(0);
    await at(`pitch-scene-${scene.number}`);
  }

  await page.goto(`${BASE}/setup.html`);
  await expect(page.locator('h1').first()).toBeVisible();
  await at('setup');

  await page.goto(`${BASE}/owner.html`);
  await expect(page.locator('h1').first()).toBeVisible();
  await at('owner-entry');

  await page.goto(`${BASE}/owner.html?demo=1`);
  await expect(page.getByRole('heading', { name: 'Decision log' })).toBeVisible();
  await at('desk-log');
  await page.getByRole('button', { name: /Report ready, tap to file/ }).first().click();
  await expect(page.getByText('Made-up call. Do not file this.')).toBeVisible();
  await page.getByRole('button', { name: 'Open card' }).first().click();
  await expect(page.getByText('Simulated call.').first()).toBeVisible();
  await at('desk-log-open');
  await expect(page.locator('.plain-summary').first()).toBeVisible();
  await at('desk-summary');
  for (const [name, ready] of [
    ['Texts', 'Texts'], ['Allow and block', 'Allow and block lists'], ['Callbacks', 'Callback list'],
    ['Access codes', 'Access codes'], ['Scam network', 'Last 7 days'], ['Your voice', 'Step 1. Consent'],
  ] as const) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name: ready }).first()).toBeVisible();
    await at(`desk-${name}`);
  }
  await page.getByRole('button', { name: 'Safety settings', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Live call guard' })).toBeVisible();
  await at('desk-safety-settings');
  await page.getByLabel('Their name').fill('Maria');
  await page.getByLabel('Their email').fill('maria@example.test');
  await page.getByRole('button', { name: 'Add trusted contact' }).click();
  await expect(page.locator('#trusted-state')).toContainText('Waiting for them to confirm');
  await at('desk-trusted-pending');
  await page.getByRole('button', { name: 'Pretend they confirmed (demo only)' }).click();
  await expect(page.locator('#trusted-state')).toContainText('Confirmed');
  await at('desk-trusted-confirmed');
  await expect(page.getByRole('region', { name: 'Family phrase' })).toBeVisible();
  await at('desk-family-phrase-off');
  await page.getByLabel('Question only your family can answer').fill('What was the name of our first dog?');
  await page.getByLabel('The answer', { exact: true }).fill('Biscuit');
  await page.getByRole('button', { name: 'Save family phrase' }).click();
  await expect(page.locator('#phrase-shown')).toBeVisible();
  await at('desk-family-phrase-saved');
  await page.getByRole('button', { name: 'Decision log', exact: true }).click();
  await page.locator('[data-open-card="demo-leaked-code"]').click();
  await expect(page.getByRole('button', { name: 'Revoke this code' })).toBeVisible();
  await at('desk-card-revoke-code');

  await page.goto(`${BASE}/privacy.html`);
  await expect(page.locator('h1').first()).toBeVisible();
  await at('privacy');

  await page.goto(`${BASE}/no-such-page.html`);
  await expect(page.locator('body')).toBeVisible();
  await at('404');
  return n;
}
