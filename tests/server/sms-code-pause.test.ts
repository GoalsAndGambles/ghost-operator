// Requirement 35.3 and 35.6 through the real /sms/incoming route: ten wrong codes in texts pause code entry and the owner is told once.
import { request } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { computeTwilioSignature } from '../../src/server/twilio-signature.js';
import { createLookupsFromEnv } from '../../src/lookup/index.js';
import { createAlerter, createRecorderProvider } from '../../src/owner/alerts.js';
import { addAccessCode } from '../../src/owner/lists.js';
import { emptyOwnerState } from '../../src/owner/state.js';

const TOKEN = 'fixture-auth-token';
const BASE = 'https://ghost.example.test';
const NOW = Date.parse('2026-12-02T15:00:00Z');

function post(port: number, form: Record<string, string>): Promise<number> {
  const data = new URLSearchParams(form).toString();
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1', port, method: 'POST', path: '/sms/incoming',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'content-length': Buffer.byteLength(data),
          'x-twilio-signature': computeTwilioSignature(TOKEN, BASE + '/sms/incoming', form),
        },
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode ?? 0));
      },
    );
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

let server: StartedServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

describe('wrong codes sent by text', () => {
  it('pause code entry after 10 and send one alert with no number or code in it', async () => {
    const store = createOwnerStore();
    const added = addAccessCode(emptyOwnerState, { name: 'Family', value: '493827' }, NOW);
    if (!added.ok) throw new Error('setup');
    store.set(added.state);
    const email = createRecorderProvider('email');
    server = await startServer(0, {
      store, ownerKey: 'owner-key-fixture', now: () => NOW, staticDir: 'none', twilioAuthToken: TOKEN, publicBaseUrl: BASE,
      lookups: createLookupsFromEnv({}), alerter: createAlerter({ email }),
    });
    for (let i = 0; i < 12; i += 1) {
      const form = { MessageSid: 'SM' + String(i).padStart(32, '0'), From: '+1415555' + String(1000 + i), To: '+14045550199', Body: 'code 000000 hello' };
      expect(await post(server.port, form)).toBe(200);
    }
    const codes = email.sent.filter((a) => a.kind === 'codes');
    expect(codes).toHaveLength(1);
    expect(JSON.stringify(codes[0])).not.toMatch(/\+1415|000000|493827/);
    expect(store.get().codeGuard?.pausedUntil).toBeGreaterThan(NOW);
  });
});