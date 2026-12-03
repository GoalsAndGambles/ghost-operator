// A signed test caller that posts to the voice webhooks the way Twilio does, and ends on hold.
// No Twilio account, no phone and no real call. Same steps as e2e/caller-waiting.spec.ts.
import { expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { E2E_GHOST_NUMBER, E2E_TWILIO_TOKEN, VOICE_PORT } from '../playwright.config';
import { computeTwilioSignature } from '../src/server/twilio-signature';

export const VOICE_BASE = `http://localhost:${VOICE_PORT}`;

const BANK = (JSON.parse(readFileSync('config/questions.json', 'utf8')) as { questions: { slot: string; text: string }[] }).questions;
const ANSWERS: Record<string, string> = {
  target: 'The owner, about my appointment',
  reason: 'I am calling from the dentist office to confirm a cleaning on Friday',
  source: 'You gave this number to our front desk',
  callback: 'four oh four five five five zero one four two',
};

async function signedPost(pathAndQuery: string, fields: Record<string, string>, base: string = VOICE_BASE): Promise<string> {
  const res = await fetch(base + pathAndQuery, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      'x-twilio-signature': computeTwilioSignature(E2E_TWILIO_TOKEN, base + pathAndQuery, fields),
    },
    body: new URLSearchParams(fields).toString(),
  });
  expect(res.status).toBe(200);
  return res.text();
}

// Ring, give a name, answer the screening questions, and end on hold. Returns the call id.
export async function callAndHold(callSid: string, caller: string, base: string = VOICE_BASE): Promise<string> {
  let xml = await signedPost('/voice/incoming', { CallSid: callSid, From: caller, To: E2E_GHOST_NUMBER }, base);
  const callId = /callId=(c[0-9a-f]{16})/.exec(xml)?.[1] ?? '';
  expect(callId).not.toBe('');
  xml = await signedPost(`/voice/code?callId=${callId}`, { CallSid: callSid, From: caller, SpeechResult: 'Dana from the dentist office' }, base);
  for (let i = 0; i < 30 && xml.includes('/voice/answer'); i += 1) {
    const question = /<Say>([^<]*)<\/Say>/.exec(xml)?.[1]?.replace(/&amp;/g, '&').replace(/&apos;/g, "'") ?? '';
    const slot = BANK.find((q) => question.endsWith(q.text))?.slot;
    const said = slot === undefined ? undefined : ANSWERS[slot];
    xml = said === undefined
      ? await signedPost(`/voice/answer?callId=${callId}&silent=1`, { CallSid: callSid, From: caller }, base)
      : await signedPost(`/voice/answer?callId=${callId}`, { CallSid: callSid, From: caller, SpeechResult: said }, base);
  }
  expect(xml).toContain('<Enqueue');
  return callId;
}
