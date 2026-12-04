// Signed scenarios of scripts/live-calls.ts (Requirement 42): requests posted to the live webhooks the way Twilio does, with no
// Twilio call. The unit parts (signature, number picker, TwiML reader, classifiers, arguments) are tested alone. The scenarios
// are then run for real against the real server code on localhost, with only the mail channel as a recorder. All numbers are
// 555 test numbers.
import { createServer } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ALL_ORDER,
  actionPath,
  classifyCallsPerHour,
  classifyGlobalPause,
  classifyTextCommand,
  classifyTextScam,
  parseArgs,
  pickSignedNumber,
  runLive,
  signRequest,
  type Deps,
  type LogView,
} from '../../scripts/live-calls.js';
import { computeTwilioSignature, isValidTwilioSignature } from '../../src/server/twilio-signature.js';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';
import { createLookupsFromEnv } from '../../src/lookup/index.js';
import { createAlerter, createRecorderProvider } from '../../src/owner/alerts.js';
import type { MailSender } from '../../src/server/alert-providers.js';

const TOKEN = 'signed-test-token-' + 'k'.repeat(16);
const OWNER_PHONE = '+12125550177';
const GHOST = '+14045550100';
const OWNER_KEY = 'owner-key-' + 'z'.repeat(20);

describe('signing', () => {
  it('builds the signature the way Twilio does, so the server accepts it and refuses a change', () => {
    const url = 'https://ghost.example.test/sms/incoming';
    const fields = { MessageSid: 'SM' + 'a'.repeat(32), From: '+14045550123', To: GHOST, Body: 'hello & goodbye' };
    const sig = signRequest(TOKEN, url, fields);
    expect(sig).toBe(computeTwilioSignature(TOKEN, url, fields));
    expect(isValidTwilioSignature(TOKEN, url, fields, sig)).toBe(true);
    expect(isValidTwilioSignature(TOKEN, url, { ...fields, Body: 'changed' }, sig)).toBe(false);
    expect(isValidTwilioSignature(TOKEN, url + '?x=1', fields, sig)).toBe(false);
    expect(isValidTwilioSignature('other-token', url, fields, sig)).toBe(false);
  });

  it('matches the example in the Twilio docs', () => {
    const params = { CallSid: 'CA1234567890ABCDE', Caller: '+14158675310', Digits: '1234', From: '+14158675310', To: '+18005551212' };
    expect(signRequest('12345', 'https://mycompany.com/myapp.php?foo=1&bar=2', params)).toBe('GvWf1cFY/Q7PnoempGyD5oXAezc=');
  });
});

describe('pickSignedNumber', () => {
  it('only makes 555-01xx test numbers, and different draws differ', () => {
    const seen = new Set<string>();
    let n = 7;
    const random = (max: number): number => {
      n = (n * 1103515245 + 12345) % 2147483648;
      return n % max;
    };
    for (let i = 0; i < 40; i += 1) {
      const num = pickSignedNumber(random, seen);
      expect(num).toMatch(/^\+1[2-9]\d\d55501\d\d$/);
      expect(seen.has(num)).toBe(false);
      seen.add(num);
    }
    expect(seen.size).toBe(40);
  });
});

describe('actionPath', () => {
  const xml = '<?xml version="1.0" encoding="UTF-8"?><Response><Say>Hi</Say><Gather input="dtmf speech" action="https://ghost.example.test/voice/code?callId=c0123456789abcdef&amp;x=1" timeout="6"><Say>Name?</Say></Gather></Response>';
  it('returns the path and query of the first action, with the xml escapes undone', () => {
    expect(actionPath(xml)).toBe('/voice/code?callId=c0123456789abcdef&x=1');
  });
  it('is undefined when there is no action', () => {
    expect(actionPath('<Response><Say>Bye</Say><Hangup/></Response>')).toBeUndefined();
  });
});

describe('arguments', () => {
  it('keeps the new scenarios in all, after held-caller and before wrong-codes, and leaves global-pause out', () => {
    expect(ALL_ORDER.slice(0, 7)).toEqual(['good-code', 'one-time-code', 'scam-caller', 'held-caller', 'text-scam', 'text-command', 'calls-per-hour']);
    expect(ALL_ORDER[ALL_ORDER.length - 1]).toBe('wrong-codes');
    const all = parseArgs(['all']);
    expect(all).toEqual({ ok: true, names: [...ALL_ORDER], dryRun: false });
    if (all.ok) expect(all.names).not.toContain('global-pause');
  });

  it('runs global-pause only with --include-global-pause, last, in all or by name', () => {
    expect(parseArgs(['global-pause']).ok).toBe(false);
    const named = parseArgs(['global-pause', '--include-global-pause']);
    expect(named).toEqual({ ok: true, names: ['global-pause'], dryRun: false });
    const all = parseArgs(['all', '--include-global-pause']);
    expect(all.ok && all.names[all.names.length - 1]).toBe('global-pause');
    expect(all.ok && all.names.includes('wrong-codes')).toBe(true);
    // The flag alone does not pick anything, and an unknown option is still refused.
    expect(parseArgs(['--include-global-pause']).ok).toBe(false);
    expect(parseArgs(['all', '--include-everything']).ok).toBe(false);
  });

  it('puts wrong-codes before global-pause when both are named', () => {
    const r = parseArgs(['global-pause', 'wrong-codes', 'text-scam', '--include-global-pause']);
    expect(r.ok && r.names).toEqual(['text-scam', 'wrong-codes', 'global-pause']);
  });
});

const entry = (over: Partial<LogView> = {}): LogView => ({
  callId: 'c1', number: '+14045550123', action: 'voicemail', decidedBy: 'rules', recommended: 'voicemail', risk: 'low',
  reasons: [], note: 'This number called more than 10 times in an hour, so the caller went straight to voicemail.', ...over,
});

describe('classifyTextScam', () => {
  it('PASS when stored and flagged, FAIL when not flagged, not stored, or refused', () => {
    expect(classifyTextScam({ status: 200, stored: { suspicious: true, domains: ['usps-redelivery.example.test'] } }).verdict).toBe('PASS');
    expect(classifyTextScam({ status: 200, stored: { suspicious: false, domains: [] } }).verdict).toBe('FAIL');
    expect(classifyTextScam({ status: 200 }).verdict).toBe('FAIL');
    const refused = classifyTextScam({ status: 403 });
    expect(refused.verdict).toBe('FAIL');
    expect(refused.evidence).toContain('TWILIO_AUTH_TOKEN');
  });
  it('says what it cannot see about the link', () => {
    const r = classifyTextScam({ status: 200, stored: { suspicious: true, domains: [] } });
    expect(r.evidence).toMatch(/never opened|not opened/i);
    expect(r.evidence).toMatch(/cannot be seen|not observable/i);
  });
});

describe('classifyTextCommand', () => {
  const good = {
    held: true, hasRef: true, statuses: [200, 200, 200],
    wrongRef: { blocked: false, byText: false }, otherNumber: { blocked: false, byText: false }, owner: { blocked: true, byText: true },
  };
  it('PASS only when the wrong reference and the other number changed nothing and the owner text blocked it by text', () => {
    expect(classifyTextCommand(good).verdict).toBe('PASS');
    expect(classifyTextCommand({ ...good, wrongRef: { blocked: true, byText: false } }).verdict).toBe('FAIL');
    expect(classifyTextCommand({ ...good, wrongRef: { blocked: false, byText: true } }).verdict).toBe('FAIL');
    expect(classifyTextCommand({ ...good, otherNumber: { blocked: true, byText: true } }).verdict).toBe('FAIL');
    expect(classifyTextCommand({ ...good, owner: { blocked: false, byText: false } }).verdict).toBe('FAIL');
    expect(classifyTextCommand({ ...good, owner: { blocked: true, byText: false } }).verdict).toBe('FAIL');
    expect(classifyTextCommand({ ...good, statuses: [200, 403, 200] }).verdict).toBe('FAIL');
  });
  it('no held call is FAIL, a held call with no reference (no alert channel) is NOT VERIFIED', () => {
    expect(classifyTextCommand({ ...good, held: false, hasRef: false }).verdict).toBe('FAIL');
    expect(classifyTextCommand({ ...good, hasRef: false }).verdict).toBe('NOT VERIFIED');
  });
  it('names the result email as unseen', () => {
    expect(classifyTextCommand(good).evidence).toMatch(/email/i);
  });
});

describe('classifyCallsPerHour', () => {
  const ok = { statuses: Array.from({ length: 11 }, () => 200), codePrompts: 11, entries: [entry()] };
  it('PASS when all 11 were answered and the 11th went to voicemail with the flow reason', () => {
    expect(classifyCallsPerHour(ok).verdict).toBe('PASS');
  });
  it('FAIL when the 11th was held or connected, when no call was recorded, or when a request was refused', () => {
    expect(classifyCallsPerHour({ ...ok, entries: [entry({ action: 'connect' })] }).verdict).toBe('FAIL');
    expect(classifyCallsPerHour({ ...ok, entries: [entry({ note: undefined })] }).verdict).toBe('FAIL');
    expect(classifyCallsPerHour({ ...ok, entries: [entry({ decidedBy: 'timeout' })] }).verdict).toBe('FAIL');
    expect(classifyCallsPerHour({ ...ok, entries: [] }).verdict).toBe('FAIL');
    expect(classifyCallsPerHour({ ...ok, statuses: [...ok.statuses.slice(0, 10), 403] }).verdict).toBe('FAIL');
  });
  it('FAIL when one of the first 10 was not given the code prompt (it went to voicemail early)', () => {
    expect(classifyCallsPerHour({ ...ok, codePrompts: 9 }).verdict).toBe('FAIL');
  });
});

describe('classifyGlobalPause', () => {
  const ok = { statuses: Array.from({ length: 10 }, () => 200), wrongDelta: 10, pauseDelta: 1, priorPauses: 0 };
  it('a pause seen is NOT VERIFIED because the alert cannot be seen, and says how long and that it cannot be ended early', () => {
    const r = classifyGlobalPause(ok);
    expect(r.verdict).toBe('NOT VERIFIED');
    expect(r.evidence).toContain('1 hour');
    expect(r.evidence).toMatch(/no way to end|cannot be ended/i);
    expect(r.evidence).toMatch(/alert/i);
  });
  it('the pause grows with earlier pauses in the last 7 days: 4 hours, then 24 hours', () => {
    expect(classifyGlobalPause({ ...ok, priorPauses: 1 }).evidence).toContain('4 hours');
    expect(classifyGlobalPause({ ...ok, priorPauses: 2 }).evidence).toContain('24 hours');
    expect(classifyGlobalPause({ ...ok, priorPauses: 9 }).evidence).toContain('24 hours');
  });
  it('FAIL when ten wrong entries were counted and no pause started', () => {
    expect(classifyGlobalPause({ ...ok, pauseDelta: 0 }).verdict).toBe('FAIL');
  });
  it('NOT VERIFIED when fewer entries were counted (already paused or codes off), FAIL when refused', () => {
    expect(classifyGlobalPause({ ...ok, wrongDelta: 0, pauseDelta: 0 }).verdict).toBe('NOT VERIFIED');
    expect(classifyGlobalPause({ ...ok, statuses: [403, ...ok.statuses.slice(1)] }).verdict).toBe('FAIL');
  });
});

// --- The scenarios, for real, against the real server code ---

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.listen(0, '127.0.0.1', () => {
      const addr = s.address();
      s.close(() => (typeof addr === 'object' && addr !== null ? resolve(addr.port) : reject(new Error('no port'))));
    });
    s.on('error', reject);
  });
}

describe('the signed scenarios against the real server', () => {
  let server: StartedServer | undefined;
  afterEach(async () => {
    await server?.close();
    server = undefined;
  });

  async function boot(over: { token?: string; withAlerter?: boolean; ownerPhone?: string } = {}) {
    const port = await freePort();
    const base = 'http://127.0.0.1:' + String(port);
    const store = createOwnerStore();
    const mails: { to: string; subject: string; text: string }[] = [];
    const mailSender: MailSender = { async send(to, email) { mails.push({ to, ...email }); } };
    const email = createRecorderProvider('email');
    server = await startServer(port, {
      store, ownerKey: OWNER_KEY, staticDir: 'none', twilioAuthToken: over.token ?? TOKEN, publicBaseUrl: base,
      lookups: createLookupsFromEnv({}), ghostNumber: GHOST, mailSender, ownerEmail: 'owner@example.test',
      telephony: { ownerNumber: over.ownerPhone ?? OWNER_PHONE },
      alerter: over.withAlerter === false ? undefined : createAlerter({ email }),
      // No 45 second timer: the held call stays held while the script reads it.
      schedule: () => () => undefined,
    });
    const lines: string[] = [];
    const deps: Deps = {
      env: { TWILIO_AUTH_TOKEN: TOKEN, OWNER_KEY, GHOST_OPERATOR_NUMBER: GHOST, PUBLIC_BASE_URL: base, OWNER_PHONE_NUMBER: OWNER_PHONE },
      fetch: globalThis.fetch,
      sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 5))),
      now: () => Date.now(),
      print: (l) => lines.push(l),
    };
    return { store, deps, lines, mails };
  }

  // No secret, owner number, 555 number in full, reference, or six digit code in anything printed.
  const clean = (lines: readonly string[]): void => {
    const all = lines.join('\n');
    expect(all).not.toContain(TOKEN);
    expect(all).not.toContain(OWNER_KEY);
    expect(all).not.toContain(OWNER_PHONE);
    expect(all).not.toMatch(/\+?1?\D?\(?\d{3}\)?[\s.-]?555[\s.-]?\d{4}/);
    expect(all).not.toMatch(/\b\d{6}\b/);
  };

  it('text-scam: a scam text from a 555 number is stored and flagged', async () => {
    const t = await boot();
    const r = await runLive(t.deps, { names: ['text-scam'], dryRun: false });
    expect(r.results[0]).toMatchObject({ name: 'text-scam', verdict: 'PASS', calls: 0 });
    expect(r.exitCode).toBe(0);
    const stored = Object.values(t.store.get().texts);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.suspicious).toBe(true);
    expect(stored[0]?.from).toMatch(/^\+1[2-9]\d\d55501\d\d$/);
    clean(t.lines);
  });

  it('a wrong token is refused by the server and reported as FAIL with the cause', async () => {
    const t = await boot({ token: 'a-different-token-' + 'm'.repeat(16) });
    const r = await runLive(t.deps, { names: ['text-scam'], dryRun: false });
    expect(r.results[0]?.verdict).toBe('FAIL');
    expect(r.results[0]?.evidence).toContain('TWILIO_AUTH_TOKEN');
    expect(r.exitCode).toBe(1);
    expect(Object.keys(t.store.get().texts)).toHaveLength(0);
  });

  it('text-command: the owner text with the right reference blocks the held caller by text; the other cases change nothing', async () => {
    const t = await boot();
    const r = await runLive(t.deps, { names: ['text-command'], dryRun: false });
    expect(r.results[0]).toMatchObject({ name: 'text-command', verdict: 'PASS', calls: 0 });
    const calls = Object.values(t.store.get().calls);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.decided).toMatchObject({ action: 'block', viaText: true });
    // The number the script blocked is taken off the block list again.
    expect(t.store.get().block).toEqual([]);
    // The result email went to the owner, once for the one command that did something and once for the wrong reference.
    expect(t.mails.some((m) => m.subject.startsWith('Done: blocked'))).toBe(true);
    clean(t.lines);
    const printedRefs = t.store.get().commandRefs ?? [];
    for (const ref of printedRefs) expect(t.lines.join('\n')).not.toContain(ref.ref);
  });

  it('text-command is NOT VERIFIED without OWNER_PHONE_NUMBER, and sends nothing', async () => {
    const t = await boot();
    const env = { ...t.deps.env, OWNER_PHONE_NUMBER: undefined };
    const r = await runLive({ ...t.deps, env }, { names: ['text-command'], dryRun: false });
    expect(r.results[0]?.verdict).toBe('NOT VERIFIED');
    expect(r.results[0]?.evidence).toContain('OWNER_PHONE_NUMBER');
    expect(Object.keys(t.store.get().calls)).toHaveLength(0);
  });

  it('text-command is NOT VERIFIED when there is no alert channel, so no reference exists', async () => {
    const t = await boot({ withAlerter: false });
    const r = await runLive(t.deps, { names: ['text-command'], dryRun: false });
    expect(r.results[0]?.verdict === 'NOT VERIFIED' || r.results[0]?.verdict === 'FAIL').toBe(true);
    expect(t.store.get().block).toEqual([]);
  });

  it('calls-per-hour: the 11th call from one 555 number goes to voicemail with the flow reason', async () => {
    const t = await boot();
    const r = await runLive(t.deps, { names: ['calls-per-hour'], dryRun: false });
    expect(r.results[0]).toMatchObject({ name: 'calls-per-hour', verdict: 'PASS', calls: 0 });
    const log = Object.values(t.store.get().calls).filter((c) => c.decided !== undefined);
    expect(log).toHaveLength(1);
    expect(log[0]?.decided).toMatchObject({ action: 'voicemail', source: 'rules' });
    clean(t.lines);
  });

  it('global-pause: ten wrong codes from ten 555 numbers pause code entry for everyone', async () => {
    const t = await boot();
    const r = await runLive(t.deps, { names: ['global-pause'], dryRun: false });
    expect(r.results[0]?.name).toBe('global-pause');
    expect(r.results[0]?.verdict).toBe('NOT VERIFIED');
    expect(r.results[0]?.evidence).toContain('1 hour');
    expect(t.store.get().codeGuard?.pausedUntil).toBeGreaterThan(Date.now());
    expect(t.store.get().codeEvents?.pauses).toHaveLength(1);
    expect(t.lines.join('\n')).toMatch(/paused for everyone/i);
    clean(t.lines);
  });

  it('the dry run lists the new scenarios, signs nothing and prints no number in full', async () => {
    const lines: string[] = [];
    const r = await runLive(
      { env: { GHOST_OPERATOR_NUMBER: GHOST, OWNER_PHONE_NUMBER: OWNER_PHONE }, fetch: (() => { throw new Error('fetch was called'); }) as typeof fetch, sleep: async () => undefined, now: () => 0, print: (l) => lines.push(l) },
      { names: ['text-scam', 'text-command', 'calls-per-hour', 'global-pause'], dryRun: true },
    );
    expect(r.exitCode).toBe(0);
    const all = lines.join('\n');
    for (const name of ['text-scam', 'text-command', 'calls-per-hour', 'global-pause']) expect(all).toContain('== ' + name);
    expect(all).toContain('/sms/incoming');
    expect(all).toContain('/voice/incoming');
    expect(all).toContain('X-Twilio-Signature');
    expect(all).not.toContain(OWNER_PHONE);
    expect(all).not.toContain(GHOST);
  });
});
