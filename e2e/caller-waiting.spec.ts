import { expect, test, type Page } from '@playwright/test';
import { E2E_GHOST_NUMBER, E2E_OWNER_KEY, E2E_TWILIO_TOKEN, VOICE_PORT } from '../playwright.config';
import { computeTwilioSignature } from '../src/server/twilio-signature';
import { readFileSync } from 'node:fs';

// A signed test caller posts to the voice webhooks the way Twilio does. No Twilio
// account, no phone and no real call: it is the same signed request the server
// checks on a real call.
const BASE = `http://localhost:${VOICE_PORT}`;
const CALLER = '+14045550142';
// The approved question bank, read as a file (the test runner cannot import JSON modules).
const BANK = (JSON.parse(readFileSync('config/questions.json', 'utf8')) as { questions: { slot: string; text: string }[] }).questions;
const ANSWERS: Record<string, string> = {
  target: 'The owner, about my appointment',
  reason: 'I am calling from the dentist office to confirm a cleaning on Friday',
  source: 'You gave this number to our front desk',
  callback: 'four oh four five five five zero one four two',
};

async function signedPost(pathAndQuery: string, fields: Record<string, string>): Promise<string> {
  const res = await fetch(BASE + pathAndQuery, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'x-twilio-signature': computeTwilioSignature(E2E_TWILIO_TOKEN, BASE + pathAndQuery, fields),
    },
    body: new URLSearchParams(fields).toString(),
  });
  expect(res.status).toBe(200);
  return res.text();
}

// Ring, give a name, answer the screening questions, and end on hold.
async function callAndHold(callSid: string): Promise<string> {
  let xml = await signedPost('/voice/incoming', { CallSid: callSid, From: CALLER, To: E2E_GHOST_NUMBER });
  const callId = /callId=(c[0-9a-f]{16})/.exec(xml)?.[1] ?? '';
  expect(callId).not.toBe('');
  xml = await signedPost(`/voice/code?callId=${callId}`, { CallSid: callSid, From: CALLER, SpeechResult: 'Dana from the dentist office' });
  for (let i = 0; i < 30 && xml.includes('/voice/answer'); i += 1) {
    const question = /<Say>([^<]*)<\/Say>/.exec(xml)?.[1]?.replace(/&amp;/g, '&').replace(/&apos;/g, "'") ?? '';
    const slot = BANK.find((q) => question.endsWith(q.text))?.slot;
    const said = slot === undefined ? undefined : ANSWERS[slot];
    xml = said === undefined
      ? await signedPost(`/voice/answer?callId=${callId}&silent=1`, { CallSid: callSid, From: CALLER })
      : await signedPost(`/voice/answer?callId=${callId}`, { CallSid: callSid, From: CALLER, SpeechResult: said });
  }
  expect(xml).toContain('<Enqueue');
  return callId;
}

async function openOwnerPage(page: Page): Promise<void> {
  await page.goto(`${BASE}/owner.html`);
  await page.locator('#owner-key').fill(E2E_OWNER_KEY);
  await page.getByRole('button', { name: 'Open dashboard' }).click();
  await expect(page.getByRole('button', { name: 'Decision log' })).toBeVisible();
}

test('owner page shows a Caller waiting banner and the review card when a call is on hold, and the owner can decide', async ({ page }) => {
  await openOwnerPage(page);
  await expect(page.locator('.waiting-banner')).toHaveCount(0);

  const callId = await callAndHold('CA' + 'a'.repeat(32));

  // The page polls every 3 seconds, so the banner appears without a reload.
  await expect(page.locator('.waiting-banner')).toContainText('Caller waiting', { timeout: 10_000 });
  // The call screen comes first now (Requirement 28). The banner and the review card are under See the details.
  await page.locator('#waiting .cs-details summary').click();
  const card = page.locator('#waiting article.card');
  await expect(card).toBeVisible();
  await expect(card).toContainText('(404) 555-0142');
  await expect(card.getByRole('button')).toHaveCount(4);

  await card.getByRole('button', { name: /voicemail/i }).click();
  await expect(page.locator('#waiting')).toContainText('Decision recorded.');
  await expect(page.locator('.waiting-banner')).toHaveCount(0);
  const state = await (await fetch(`${BASE}/api/owner/state`, { headers: { 'x-owner-key': E2E_OWNER_KEY } })).json();
  expect(state.waiting.map((w: { id: string }) => w.id)).not.toContain(callId);
});

test('owner page does not ask the server for waiting calls while the tab is hidden', async ({ page }) => {
  await openOwnerPage(page);
  const polls: number[] = [];
  page.on('request', (r) => {
    if (r.url().endsWith('/api/owner/state')) polls.push(Date.now());
  });
  // Pretend the tab is hidden, as a browser does when the owner switches away.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(500);
  const afterHide = polls.length;
  await page.waitForTimeout(7_000);
  expect(polls.length).toBe(afterHide);
  // Back in view: polling starts again at once.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(() => polls.length, { timeout: 5_000 }).toBeGreaterThan(afterHide);
});
