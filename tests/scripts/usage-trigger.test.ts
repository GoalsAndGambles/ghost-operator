// Requirement 43.11: scripts/usage-trigger.ts makes the Twilio Usage Trigger behind the spend alarm.
import { describe, expect, it } from 'vitest';
import { buildTriggerRequest, dollarsFromEnv, parseArgs, run, type UsageFetcher } from '../../scripts/usage-trigger.js';

const SID = 'ACtestaccount0000000000000000000000';
const TOKEN = 'usage-test-auth-token-secret';
const ENV = { TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: TOKEN, PUBLIC_BASE_URL: 'https://ghost.example.test/' };

interface Seen { url: string; method: string; headers: Record<string, string>; body?: string }
function stub(status = 201, body: unknown = { sid: 'UT0123456789abcdef0123456789abcdef' }): { fetcher: UsageFetcher; seen: Seen[] } {
  const seen: Seen[] = [];
  return {
    seen,
    fetcher: async (url, init) => {
      seen.push({ url, method: init.method, headers: { ...init.headers }, ...(init.body === undefined ? {} : { body: init.body }) });
      return { status, json: async () => body };
    },
  };
}

describe('arguments and the dollar value', () => {
  it('reads --dry-run and --list, and refuses anything else', () => {
    expect(parseArgs([])).toEqual({ ok: true, args: { dryRun: false, list: false } });
    expect(parseArgs(['--dry-run'])).toEqual({ ok: true, args: { dryRun: true, list: false } });
    expect(parseArgs(['--list'])).toEqual({ ok: true, args: { dryRun: false, list: true } });
    expect(parseArgs(['--delete']).ok).toBe(false);
  });

  it('USAGE_ALERT_DOLLARS defaults to 10 and must be a plain positive number', () => {
    expect(dollarsFromEnv(undefined)).toEqual({ ok: true, value: '10' });
    expect(dollarsFromEnv('')).toEqual({ ok: true, value: '10' });
    expect(dollarsFromEnv(' 25.5 ')).toEqual({ ok: true, value: '25.5' });
    for (const bad of ['0', '-3', 'ten', '1e3', '10; drop', '100001']) expect(dollarsFromEnv(bad).ok).toBe(false);
  });
});

describe('the request (43.11)', () => {
  it('uses the totalprice category, daily, by price, the value and the callback address', () => {
    const r = buildTriggerRequest({ ...ENV, USAGE_ALERT_DOLLARS: '12' });
    if (!r.ok) throw new Error(r.error);
    expect(r.url).toBe('https://api.twilio.com/2010-04-01/Accounts/' + SID + '/Usage/Triggers.json');
    expect(r.form).toMatchObject({
      UsageCategory: 'totalprice',
      Recurring: 'daily',
      TriggerBy: 'price',
      TriggerValue: '12',
      CallbackUrl: 'https://ghost.example.test/twilio/usage-alert',
      CallbackMethod: 'POST',
    });
  });

  it('defaults the value to 10, and refuses a missing variable or a callback that is not https', () => {
    const r = buildTriggerRequest(ENV);
    expect(r.ok && r.form['TriggerValue']).toBe('10');
    expect(buildTriggerRequest({ ...ENV, TWILIO_AUTH_TOKEN: '' }).ok).toBe(false);
    expect(buildTriggerRequest({ ...ENV, TWILIO_ACCOUNT_SID: undefined }).ok).toBe(false);
    expect(buildTriggerRequest({ ...ENV, PUBLIC_BASE_URL: 'http://ghost.example.test' }).ok).toBe(false);
    expect(buildTriggerRequest({ ...ENV, PUBLIC_BASE_URL: undefined }).ok).toBe(false);
    expect(buildTriggerRequest({ ...ENV, TWILIO_ACCOUNT_SID: 'AC/../x' }).ok).toBe(false);
  });
});

describe('running it', () => {
  it('--dry-run prints the request and calls nothing', async () => {
    const { fetcher, seen } = stub();
    const lines: string[] = [];
    const code = await run(ENV, ['--dry-run'], fetcher, (l) => lines.push(l));
    expect(code).toBe(0);
    expect(seen).toHaveLength(0);
    const out = lines.join('\n');
    expect(out).toContain('totalprice');
    expect(out).toContain('https://ghost.example.test/twilio/usage-alert');
    expect(out).toContain('dry run');
  });

  it('creates the trigger with the account credentials in the header and prints no secret', async () => {
    const { fetcher, seen } = stub();
    const lines: string[] = [];
    expect(await run(ENV, [], fetcher, (l) => lines.push(l))).toBe(0);
    expect(seen).toHaveLength(1);
    expect(seen[0]?.method).toBe('POST');
    expect(seen[0]?.headers['authorization']).toBe('Basic ' + Buffer.from(SID + ':' + TOKEN).toString('base64'));
    expect(new URLSearchParams(seen[0]?.body).get('TriggerValue')).toBe('10');
    const out = lines.join('\n');
    expect(out).not.toContain(TOKEN);
    expect(out).not.toContain(SID);
    expect(out).toContain('created');
  });

  it('--list reads the triggers and prints them without secrets', async () => {
    const { fetcher, seen } = stub(200, { usage_triggers: [{ sid: 'UT0123456789abcdef0123456789abcdef', usage_category: 'totalprice', trigger_value: '10.00', recurring: 'daily', callback_url: 'https://ghost.example.test/twilio/usage-alert', friendly_name: 'Ghost Operator daily spend' }] });
    const lines: string[] = [];
    expect(await run(ENV, ['--list'], fetcher, (l) => lines.push(l))).toBe(0);
    expect(seen[0]?.method).toBe('GET');
    expect(seen[0]?.body).toBeUndefined();
    const out = lines.join('\n');
    expect(out).toContain('totalprice');
    expect(out).toContain('daily');
    expect(out).not.toContain(TOKEN);
    expect(out).not.toContain(SID);
  });

  it('a Twilio error exits 1 with the status only, never the token', async () => {
    const { fetcher } = stub(401, { message: 'Authenticate ' + TOKEN });
    const lines: string[] = [];
    expect(await run(ENV, [], fetcher, (l) => lines.push(l))).toBe(1);
    const out = lines.join('\n');
    expect(out).toContain('401');
    expect(out).not.toContain(TOKEN);
  });

  it('missing settings exit 1 with a plain message and no call', async () => {
    const { fetcher, seen } = stub();
    const lines: string[] = [];
    expect(await run({ PUBLIC_BASE_URL: ENV.PUBLIC_BASE_URL }, [], fetcher, (l) => lines.push(l))).toBe(1);
    expect(seen).toHaveLength(0);
    expect(lines.join('\n')).toContain('TWILIO_ACCOUNT_SID');
  });
});
