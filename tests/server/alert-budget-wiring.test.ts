// Requirement 43.7 through the real email provider: a local HTTP server stands in for the Resend API, and the server's own
// builders (buildAlerterFromEnv, createMailSender) are given the same counters, so one count covers every email.
import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buildAlerterFromEnv, createMailSender } from '../../src/server/alert-providers.js';
import { createOwnerStore } from '../../src/server/store.js';
import { createSafetyMeters, DEFAULT_ABUSE_LIMITS } from '../../src/server/abuse-limits.js';
import { buildCodesPausedAlert } from '../../src/owner/alerts.js';
import { createManualTimers } from '../helpers/voice-sim.js';

let server: Server | undefined;
afterEach(async () => {
  const s = server;
  server = undefined;
  if (s) await new Promise<void>((r) => s.close(() => r()));
});

async function resend(): Promise<{ bodies: { subject: string; text: string }[]; url: string }> {
  const bodies: { subject: string; text: string }[] = [];
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      bodies.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as { subject: string; text: string });
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"id":"test"}');
    });
  });
  await new Promise<void>((r) => server?.listen(0, '127.0.0.1', r));
  return { bodies, url: 'http://127.0.0.1:' + String((server.address() as AddressInfo).port) + '/emails' };
}

const ENV = { ALERT_EMAIL_TO: 'owner@example.test', ALERT_EMAIL_API_KEY: 'test-email-key-not-real', ALERT_EMAIL_FROM: 'Ghost Operator <alerts@ghost.example.test>', PUBLIC_BASE_URL: 'https://ghost.example.test' };

describe('the email alert limit end to end (43.7)', () => {
  it('sends the first alerts, holds the rest, then one summary email an hour later; the mail sender shares the count', async () => {
    const { bodies, url } = await resend();
    const meters = createSafetyMeters({ ...DEFAULT_ABUSE_LIMITS, alertEmailsPerHour: 3 });
    const timers = createManualTimers();
    const clock = { now: Date.parse('2026-12-07T10:00:00Z') };
    const budget = { meters, now: () => clock.now, schedule: timers.schedule };
    const alerter = buildAlerterFromEnv(ENV, createOwnerStore(), { emailApiUrl: url, budget });
    const mail = createMailSender(ENV, { apiUrl: url, budget });
    if (alerter === undefined || mail === undefined) throw new Error('not built');

    const results = [];
    for (let i = 0; i < 4; i += 1) results.push((await alerter.alert(buildCodesPausedAlert({ baseUrl: 'https://ghost.example.test' }))).delivered);
    // Three alerts use the hour's 3 emails, so the 4th is held and a trusted contact email is refused too.
    expect(results).toEqual([true, true, true, false]);
    await expect(mail.send('x@example.test', { subject: 's', text: 't' })).rejects.toThrow('email limit');
    expect(bodies).toHaveLength(3);
    await timers.fire();
    await new Promise((r) => setTimeout(r, 30));
    expect(bodies).toHaveLength(4);
    expect(bodies[3]?.text).toContain('1 more call was screened; open your desk.');
  });
});
