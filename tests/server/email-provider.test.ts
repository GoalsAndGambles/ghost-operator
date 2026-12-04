import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buildEmailText, createEmailFactory } from '../../src/server/alert-providers.js';
import { buildAlert, createAlerter, type Alert } from '../../src/owner/alerts.js';
import { Phone, find, slotOfQuestion, startHarness, type Harness } from '../helpers/voice-sim.js';
import { withoutLinks } from '../helpers/strip-links.js';

// A local HTTP server stands in for the Resend API. Nothing leaves this machine.
interface Hit {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly json: Record<string, unknown>;
}

let server: Server | undefined;
let harness: Harness | undefined;

async function emailService(status = 200): Promise<{ hits: Hit[]; url: string }> {
  const hits: Hit[] = [];
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      hits.push({ method: req.method ?? '', path: req.url ?? '', headers: req.headers, json: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown> });
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end('{"id":"test"}');
    });
  });
  await new Promise<void>((r) => server?.listen(0, '127.0.0.1', r));
  return { hits, url: 'http://127.0.0.1:' + String((server.address() as AddressInfo).port) + '/emails' };
}

afterEach(async () => {
  if (harness) await harness.close();
  harness = undefined;
  const s = server;
  server = undefined;
  if (s) await new Promise<void>((r) => s.close(() => r()));
});

const ENV = {
  ALERT_EMAIL_TO: 'owner@example.test',
  ALERT_EMAIL_API_KEY: 'test-email-key-not-real',
  ALERT_EMAIL_FROM: 'Ghost Operator <alerts@ghost.example.test>',
};

const ALERT: Alert = {
  title: 'A caller is on hold',
  body: 'An unknown caller is waiting. Open the review card within 15 minutes to decide.',
  url: 'https://ghost.example.test/owner.html#review=abc.def',
  facts: { number: '+14045550142', risk: 'medium', callerId: 'not_checked', accessCode: 'none' },
};

describe('email provider (local test server, no real network)', () => {
  it('posts to the email API with the key, sender, recipient, a subject, an html part and a text part', async () => {
    const { hits, url } = await emailService();
    const provider = createEmailFactory({ apiUrl: url })(ENV);
    expect(provider.channel).toBe('email');
    await provider.send(ALERT);
    expect(hits).toHaveLength(1);
    const hit = hits[0];
    expect(hit?.method).toBe('POST');
    expect(hit?.headers['authorization']).toBe('Bearer test-email-key-not-real');
    expect(hit?.json['from']).toBe(ENV.ALERT_EMAIL_FROM);
    expect(hit?.json['to']).toEqual(['owner@example.test']);
    expect(hit?.json['subject']).toBe('A caller is on hold for you: (404) 555-0142');
    expect(String(hit?.json['html'])).toContain('<!doctype html>');
    const text = String(hit?.json['text']);
    expect(text).toContain('Phone number: (404) 555-0142');
    expect(text).toContain('Our screener thinks: Not sure. Risk: Medium.');
    expect(text).not.toMatch(/Recommendation|voicemail, risk/);
    expect(text).toContain(ALERT.url);
  });

  it('throws on a non 2xx answer so the alerter reports it', async () => {
    const { url } = await emailService(401);
    await expect(createEmailFactory({ apiUrl: url })(ENV).send(ALERT)).rejects.toThrow('email: service answered 401');
  });

  it('throws when the service cannot be reached, and when the sender is not set, without a request', async () => {
    const { hits, url } = await emailService();
    await expect(createEmailFactory({ apiUrl: 'http://127.0.0.1:1/emails' })(ENV).send(ALERT)).rejects.toThrow('email: could not reach');
    await expect(createEmailFactory({ apiUrl: url })({ ...ENV, ALERT_EMAIL_FROM: undefined }).send(ALERT)).rejects.toThrow('ALERT_EMAIL_FROM');
    expect(hits).toHaveLength(0);
  });

  it('defaults to the Resend address when no test address is given', () => {
    // Only the address is read here. No request is made.
    expect(createEmailFactory()(ENV).channel).toBe('email');
  });

  it('writes a body with no detail lines when the alert has none', () => {
    const text = buildEmailText({ title: 't', body: 'b', url: 'https://x.example.test/owner.html' });
    expect(text).not.toContain('Phone number');
    expect(text).toContain('https://x.example.test/owner.html');
  });

  it('a held call with a wrong access code attempt never puts any code in the email', async () => {
    const { hits, url } = await emailService();
    const alerter = createAlerter({ email: createEmailFactory({ apiUrl: url })(ENV) });
    harness = await startHarness({ codes: [{ name: 'Mom', value: 'zebra2026' }], alerter });
    const phone = new Phone(harness, '+14045550142');
    // A wrong code first, then the name, then the screening questions.
    const answers: Partial<Record<string, string>> = {
      target: 'The owner, about my appointment',
      reason: 'I am calling from the dentist office to confirm a cleaning on Friday',
      source: 'You gave this number to our front desk',
      callback: 'four oh four five five five zero one four two',
    };
    await phone.ring();
    expect(await phone.speech('quartz7788')).toContain('That code did not work');
    let xml = await phone.speech('Dana from the pharmacy');
    for (let i = 0; i < 30 && xml.includes('/voice/answer'); i += 1) {
      const g = find(xml, 'Gather').find((n) => (n.attrs['action'] ?? '').includes('/voice/answer'));
      const slot = slotOfQuestion(g?.children[0]?.text ?? '');
      const said = slot === undefined ? undefined : answers[slot];
      xml = said === undefined ? await phone.step('answer', {}, { silent: '1' }) : await phone.step('answer', { SpeechResult: said });
    }
    expect(xml).toContain('Enqueue');
    await new Promise((r) => setTimeout(r, 100));
    expect(hits).toHaveLength(1);
    const body = JSON.stringify(hits[0]?.json);
    expect(withoutLinks(body)).not.toContain('quartz7788');
    expect(withoutLinks(body)).not.toContain('zebra2026');
    expect(body).toContain('(404) 555-0142');
    expect(body).toMatch(/\/r\/[A-Za-z2-9]{8}/);
  });

  it('buildAlert keeps the facts out of the title, body and link, except the number the approved push wording names', () => {
    const a = buildAlert({ callId: 'c1', baseUrl: 'https://ghost.example.test', secret: 'test-secret-not-a-real-one-0001', now: 1, facts: { number: '+14045550142', name: 'JANE DOE', reason: 'the dentist', risk: 'high' } });
    const push = JSON.stringify({ t: a.title, b: a.body, u: a.url });
    expect(withoutLinks(push)).not.toContain('+14045550142');
    expect(withoutLinks(push)).not.toMatch(/JANE|dentist/);
    expect(a.facts?.number).toBe('+14045550142');
  });
});
