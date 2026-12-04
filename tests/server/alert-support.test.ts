// The email provider sends an html part and a text part, and reads the two support settings (Requirement 39.1, 39.13).
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buildAlert, buildCodesPausedAlert, buildGuardAlert, buildPhraseAlert, type Alert } from '../../src/owner/alerts.js';
import { buildEmailText, createEmailFactory, supportFromEnv } from '../../src/server/alert-providers.js';

interface Sent {
  readonly auth: string | undefined;
  readonly body: Record<string, unknown>;
}

let server: Server | undefined;
afterEach(() => {
  server?.close();
  server = undefined;
});

async function listen(): Promise<{ url: string; sent: Sent[] }> {
  const sent: Sent[] = [];
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      sent.push({ auth: req.headers.authorization, body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown> });
      res.writeHead(200).end('{}');
    });
  });
  await new Promise<void>((r) => server?.listen(0, r));
  return { url: 'http://127.0.0.1:' + String((server?.address() as AddressInfo).port) + '/emails', sent };
}

const base = { callId: 'c0123456789abcdef', baseUrl: 'https://ghost.example.test', secret: 'x'.repeat(32), now: 1_800_000_000_000 };
const linker = { shorten: (): string => 'Abcd2345' };
const facts = { number: '+14045550142', risk: 'low' as const, name: 'JANE DOE', city: 'ATLANTA', state: 'GA' };
const ENV = {
  ALERT_EMAIL_TO: 'owner@example.test',
  ALERT_EMAIL_API_KEY: 're_test_key',
  ALERT_EMAIL_FROM: 'Ghost Operator <alerts@example.test>',
  PUBLIC_BASE_URL: 'https://ghost.example.test',
};
const kinds: [string, Alert][] = [
  ['held', buildAlert({ ...base, facts, shortLinks: linker })],
  ['guard', buildGuardAlert({ ...base, facts: { ...facts, tactic: 'Scammers say you must act right now.' }, shortLinks: linker })],
  ['phrase', buildPhraseAlert({ ...base, why: 'failed', codeMayHaveLeaked: false, facts, shortLinks: linker })],
  ['codes', buildCodesPausedAlert({ baseUrl: base.baseUrl, pauseMs: 3_600_000 })],
];

describe('email provider', () => {
  for (const [name, alert] of kinds) {
    it('sends subject, html and text for the ' + name + ' alert', async () => {
      const { url, sent } = await listen();
      await createEmailFactory({ apiUrl: url })(ENV).send(alert);
      expect(sent).toHaveLength(1);
      const b = sent[0]?.body ?? {};
      expect(sent[0]?.auth).toBe('Bearer re_test_key');
      expect(b['from']).toBe(ENV.ALERT_EMAIL_FROM);
      expect(b['to']).toEqual(['owner@example.test']);
      expect(typeof b['subject']).toBe('string');
      expect(String(b['html'])).toContain('<!doctype html>');
      expect(String(b['html'])).toContain('https://ghost.example.test/icons/ghost-mascot-96.png');
      expect(String(b['text']).startsWith('GHOST OPERATOR\n')).toBe(true);
      expect(String(b['text'])).toContain(alert.url);
    });
  }

  it('puts both support lines in the email when both are set', async () => {
    const { url, sent } = await listen();
    await createEmailFactory({ apiUrl: url })({ ...ENV, ALERT_SUPPORT_EMAIL: 'help@example.test', ALERT_SUPPORT_PHONE: '(555) 010-0199' }).send(kinds[0]![1]);
    expect(String(sent[0]?.body['text'])).toContain('Questions? Email help@example.test or call (555) 010-0199.');
    expect(String(sent[0]?.body['html'])).toContain('href="mailto:help@example.test"');
    expect(String(sent[0]?.body['html'])).toContain('href="tel:5550100199"');
  });

  it('puts only the email when only the email is set, and no line when neither is set or a value is blank', async () => {
    const { url, sent } = await listen();
    const f = createEmailFactory({ apiUrl: url });
    await f({ ...ENV, ALERT_SUPPORT_EMAIL: 'help@example.test', ALERT_SUPPORT_PHONE: '   ' }).send(kinds[0]![1]);
    await f({ ...ENV, ALERT_SUPPORT_EMAIL: '  ', ALERT_SUPPORT_PHONE: '(555) 010-0199' }).send(kinds[0]![1]);
    await f(ENV).send(kinds[0]![1]);
    expect(String(sent[0]?.body['text'])).toContain('Questions? Email help@example.test.');
    expect(String(sent[0]?.body['text'])).not.toContain('call (');
    expect(String(sent[1]?.body['text'])).not.toContain('Questions?');
    expect(String(sent[2]?.body['text'])).not.toContain('Questions?');
  });

  it('supportFromEnv reads with the blank-means-unset rule', () => {
    expect(supportFromEnv({})).toEqual({});
    expect(supportFromEnv({ ALERT_SUPPORT_EMAIL: ' a@b.test ', ALERT_SUPPORT_PHONE: '' })).toEqual({ supportEmail: 'a@b.test' });
  });

  it('a failed send still throws, so the alerter can move on', async () => {
    const f = createEmailFactory({ apiUrl: 'http://127.0.0.1:1/emails' });
    await expect(f(ENV).send(kinds[0]![1])).rejects.toThrow(/email:/);
  });

  it('buildEmailText still gives the text part alone', () => {
    expect(buildEmailText(kinds[0]![1])).toContain('GHOST OPERATOR');
  });
});

describe('.env.example', () => {
  it('lists both support settings with a comment', () => {
    const text = readFileSync(new URL('../../.env.example', import.meta.url), 'utf8');
    expect(text).toMatch(/^ALERT_SUPPORT_EMAIL=/m);
    expect(text).toMatch(/^ALERT_SUPPORT_PHONE=/m);
    expect(text).toMatch(/#[^\n]*support[^\n]*\n(#[^\n]*\n)*ALERT_SUPPORT_EMAIL=/i);
  });
});
