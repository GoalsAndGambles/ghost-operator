// Rebuilds docs/alert-samples/*.html and *.txt from the real alert builders and the real email renderer.
// Run: npm run alert-samples
// All data is made up: the 555 test number, example.com addresses, a fixed link code and a fixed secret.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAlert, buildCodesPausedAlert, buildGuardAlert, buildPhraseAlert, type Alert } from '../src/owner/alerts.ts';
import { renderAlertEmail, type EmailLayout } from '../src/owner/alert-email.ts';
import type { AlertFacts } from '../src/owner/alert-facts.ts';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const SAMPLES_DIR = join(ROOT, 'docs', 'alert-samples');

const BASE_URL = 'https://ghost-operator.example.com';
const layout: EmailLayout = { baseUrl: BASE_URL, supportEmail: 'help@example.com', supportPhone: '(555) 010-0199' };
const common = { callId: 'c0123456789abcdef', baseUrl: BASE_URL, secret: 'x'.repeat(32), now: 1_800_000_000_000, shortLinks: { shorten: (): string => 'Kq7mT2xB' } };

const who: AlertFacts = { number: '+14045550142', name: 'J DOE', city: 'ATLANTA', state: 'GA' };
const heldFacts: AlertFacts = { ...who, callerId: 'failed', ftcCount: 4, reason: 'I am calling about your car warranty', accessCode: 'none', risk: 'high' };
const guardFacts: AlertFacts = { ...who, tactic: 'Scammers ask for gift cards because they cannot be traced or refunded.' };
const phraseFacts: AlertFacts = { ...who, reason: 'I am calling about your car warranty' };

const samples: readonly (readonly [string, Alert])[] = [
  ['held-caller', buildAlert({ ...common, facts: heldFacts })],
  ['call-guard', buildGuardAlert({ ...common, facts: guardFacts })],
  ['family-phrase', buildPhraseAlert({ ...common, why: 'failed', codeMayHaveLeaked: true, facts: phraseFacts })],
  ['codes-paused', buildCodesPausedAlert({ baseUrl: BASE_URL, pauseMs: 4 * 3_600_000 })],
];

mkdirSync(SAMPLES_DIR, { recursive: true });
for (const [name, alert] of samples) {
  const e = renderAlertEmail(alert, layout);
  writeFileSync(join(SAMPLES_DIR, name + '.html'), e.html, 'utf8');
  writeFileSync(join(SAMPLES_DIR, name + '.txt'), 'Subject: ' + e.subject + '\nPreheader: ' + e.preheader + '\n\n' + e.text + '\n', 'utf8');
}
console.log('wrote ' + String(samples.length * 2) + ' files to ' + SAMPLES_DIR);
