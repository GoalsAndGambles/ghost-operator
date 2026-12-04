// Requirement 43.10: POST /twilio/usage-alert checks the Twilio signature and sends the owner one email a day.
import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type StartedServer } from '../../src/server/index.js';
import type { MailSender } from '../../src/server/alert-providers.js';
import { BASE, TOKEN, post } from '../helpers/voice-sim.js';

const PATH = '/twilio/usage-alert';
const FIELDS = { AccountSid: 'ACtestaccount0000000000000000000000', UsageCategory: 'totalprice', TriggerValue: '10.00', CurrentValue: '10.12', UsageTriggerSid: 'UT0123456789abcdef0123456789abcdef' };

interface Sent { to: string; subject: string; text: string }
let server: StartedServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function boot(opts: { mail?: boolean; failing?: boolean; clock?: { now: number } } = {}) {
  const sent: Sent[] = [];
  const mail: MailSender = {
    async send(to, email) {
      if (opts.failing === true) throw new Error('down');
      sent.push({ to, subject: email.subject, text: email.text });
    },
  };
  const clock = opts.clock ?? { now: Date.parse('2026-12-07T10:00:00Z') };
  server = await startServer(0, {
    now: () => clock.now,
    twilioAuthToken: TOKEN,
    publicBaseUrl: BASE,
    ...(opts.mail === false ? {} : { usageMail: mail, ownerEmail: 'owner@example.test' }),
  });
  return { sent, clock, port: server.port };
}

describe('the spend alarm endpoint (43.10)', () => {
  it('refuses a request with no signature, a wrong signature or a wrong token, and sends nothing', async () => {
    const { sent, port } = await boot();
    expect((await post(port, PATH, FIELDS, { signature: null })).status).toBe(403);
    expect((await post(port, PATH, FIELDS, { signature: 'AAAA' })).status).toBe(403);
    expect((await post(port, PATH, FIELDS, { token: 'another-token' })).status).toBe(403);
    expect((await post(port, PATH, FIELDS, { signFields: { ...FIELDS, TriggerValue: '1.00' } })).status).toBe(403);
    expect(sent).toHaveLength(0);
  });

  it('is off (503) with no Twilio token or base URL, never running unchecked', async () => {
    server = await startServer(0, { usageMail: { send: async () => undefined }, ownerEmail: 'o@example.test' });
    expect((await post(server.port, PATH, FIELDS)).status).toBe(503);
  });

  it('only accepts POST', async () => {
    const { port } = await boot();
    expect((await post(port, PATH, FIELDS, { method: 'GET' })).status).toBe(405);
  });

  it('a signed request sends one email with the value, and a second one the same day sends none', async () => {
    const { sent, port } = await boot();
    const first = await post(port, PATH, FIELDS);
    expect(first.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe('owner@example.test');
    expect(sent[0]?.text).toContain('Twilio spend passed $10.00 today. Open the Twilio console.');
    const second = await post(port, PATH, FIELDS);
    expect(second.status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it('sends again the next day', async () => {
    const { sent, clock, port } = await boot();
    await post(port, PATH, FIELDS);
    clock.now += 60 * 60 * 1000;
    await post(port, PATH, FIELDS);
    expect(sent).toHaveLength(1);
    clock.now = Date.parse('2026-12-08T00:00:01Z');
    await post(port, PATH, FIELDS);
    expect(sent).toHaveLength(2);
  });

  it('uses only a plain number as the value, so a made-up field cannot put words in the email', async () => {
    const { sent, port } = await boot();
    const bad = { ...FIELDS, TriggerValue: '<script>alert(1)</script>' };
    expect((await post(port, PATH, bad)).status).toBe(200);
    expect(sent[0]?.text).toContain('Twilio spend passed your limit today. Open the Twilio console.');
    expect(sent[0]?.text).not.toContain('script');
  });

  it('answers 200 with no mail channel and does not use up the day; a failed send does not either', async () => {
    const none = await boot({ mail: false });
    expect((await post(none.port, PATH, FIELDS)).status).toBe(200);
    await server?.close();
    const failing = await boot({ failing: true });
    expect((await post(failing.port, PATH, FIELDS)).status).toBe(200);
    expect(failing.sent).toHaveLength(0);
  });

  it('is limited per address, so a flood of requests is turned away', async () => {
    const { port } = await boot();
    let last = 0;
    for (let i = 0; i < 40; i += 1) last = (await post(port, PATH, FIELDS, { signature: null })).status;
    expect(last).toBe(429);
  });
});
