// Spend alarm setup (Requirement 43.11). Run by the owner in their own terminal:
//
//   npm run usage-trigger -- [--dry-run | --list]
//
// It creates a Twilio Usage Trigger: when the account's spend for the day passes USAGE_ALERT_DOLLARS (default 10), Twilio
// posts to PUBLIC_BASE_URL/twilio/usage-alert, which emails the owner once a day (src/server/usage-alert-route.ts).
//
// Settings come from the environment: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, PUBLIC_BASE_URL and, optionally,
// USAGE_ALERT_DOLLARS. Nothing is read from a file and nothing is written. No secret is ever printed: the account id and the
// token are replaced in every line, and an error shows only its status number.
//
//   --dry-run   print the request that would be made and call nothing
//   --list      print the triggers the account already has, and create nothing
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

type Env = Readonly<Record<string, string | undefined>>;

export interface UsageResponse {
  readonly status: number;
  json(): Promise<unknown>;
}
export type UsageFetcher = (url: string, init: { readonly method: 'GET' | 'POST'; readonly headers: Readonly<Record<string, string>>; readonly body?: string }) => Promise<UsageResponse>;

export interface UsageArgs {
  readonly dryRun: boolean;
  readonly list: boolean;
}

export function parseArgs(argv: readonly string[]): { readonly ok: true; readonly args: UsageArgs } | { readonly ok: false; readonly error: string } {
  const known = new Set(['--dry-run', '--list']);
  const bad = argv.find((a) => !known.has(a));
  if (bad !== undefined) return { ok: false, error: 'Unknown option. Use --dry-run or --list.' };
  return { ok: true, args: { dryRun: argv.includes('--dry-run'), list: argv.includes('--list') } };
}

// A plain positive number up to 100000, with at most 2 decimals. Blank means the default of 10.
export function dollarsFromEnv(raw: string | undefined): { readonly ok: true; readonly value: string } | { readonly ok: false; readonly error: string } {
  const v = (raw ?? '').trim();
  if (v === '') return { ok: true, value: '10' };
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(v) || Number(v) <= 0 || Number(v) > 100_000) {
    return { ok: false, error: 'USAGE_ALERT_DOLLARS must be a number above 0, such as 10 or 25.5.' };
  }
  return { ok: true, value: v };
}

export type TriggerRequest =
  | { readonly ok: true; readonly url: string; readonly sid: string; readonly token: string; readonly form: Readonly<Record<string, string>> }
  | { readonly ok: false; readonly error: string };

export function buildTriggerRequest(env: Env): TriggerRequest {
  const sid = (env['TWILIO_ACCOUNT_SID'] ?? '').trim();
  const token = (env['TWILIO_AUTH_TOKEN'] ?? '').trim();
  const base = (env['PUBLIC_BASE_URL'] ?? '').trim();
  const missing = [sid === '' ? 'TWILIO_ACCOUNT_SID' : '', token === '' ? 'TWILIO_AUTH_TOKEN' : '', base === '' ? 'PUBLIC_BASE_URL' : ''].filter((x) => x !== '');
  if (missing.length > 0) return { ok: false, error: 'Set ' + missing.join(', ') + ' in this terminal first.' };
  if (!/^[A-Za-z0-9]{6,64}$/.test(sid)) return { ok: false, error: 'TWILIO_ACCOUNT_SID has characters that are not allowed.' };
  let callbackBase: string;
  try {
    const u = new URL(base);
    if (u.protocol !== 'https:') return { ok: false, error: 'PUBLIC_BASE_URL must be an https address.' };
    callbackBase = u.origin;
  } catch {
    return { ok: false, error: 'PUBLIC_BASE_URL is not a web address.' };
  }
  const dollars = dollarsFromEnv(env['USAGE_ALERT_DOLLARS']);
  if (!dollars.ok) return dollars;
  return {
    ok: true,
    sid,
    token,
    url: 'https://api.twilio.com/2010-04-01/Accounts/' + sid + '/Usage/Triggers.json',
    form: {
      UsageCategory: 'totalprice',
      Recurring: 'daily',
      TriggerBy: 'price',
      TriggerValue: dollars.value,
      CallbackUrl: callbackBase + '/twilio/usage-alert',
      CallbackMethod: 'POST',
      FriendlyName: 'Ghost Operator daily spend',
    },
  };
}

function redactor(secrets: readonly string[]): (text: string) => string {
  const list = secrets.filter((s) => s.length >= 6);
  return (text) => list.reduce((t, s) => t.split(s).join('(hidden)'), text);
}

export const realUsageFetcher: UsageFetcher = async (url, init) => {
  const res = await fetch(url, { method: init.method, headers: { ...init.headers }, ...(init.body === undefined ? {} : { body: init.body }), signal: AbortSignal.timeout(15_000) });
  return { status: res.status, json: () => res.json() as Promise<unknown> };
};

export async function run(env: Env, argv: readonly string[], fetcher: UsageFetcher, out: (line: string) => void): Promise<number> {
  const parsed = parseArgs(argv);
  if (!parsed.ok) {
    out(parsed.error);
    return 1;
  }
  const req = buildTriggerRequest(env);
  if (!req.ok) {
    out(req.error);
    return 1;
  }
  const hide = redactor([req.sid, req.token]);
  const say = (line: string): void => out(hide(line));
  const headers = { authorization: 'Basic ' + Buffer.from(req.sid + ':' + req.token, 'utf8').toString('base64') };

  if (parsed.args.dryRun) {
    say('This is a dry run. Nothing was sent to Twilio.');
    say('Would POST ' + req.url);
    for (const [k, v] of Object.entries(req.form)) say('  ' + k + ' = ' + v);
    say('Twilio would then post to the callback address when the day\'s spend passes $' + (req.form['TriggerValue'] ?? '') + '.');
    return 0;
  }

  try {
    if (parsed.args.list) {
      const res = await fetcher(req.url + '?PageSize=50', { method: 'GET', headers });
      if (res.status < 200 || res.status > 299) {
        say('Twilio answered ' + String(res.status) + ' when listing triggers.');
        return 1;
      }
      const body = (await res.json()) as { usage_triggers?: readonly Record<string, unknown>[] };
      const triggers = body.usage_triggers ?? [];
      say(String(triggers.length) + ' usage trigger' + (triggers.length === 1 ? '' : 's') + ' on this account.');
      for (const t of triggers) {
        say('  ' + String(t['sid'] ?? '') + ' ' + String(t['usage_category'] ?? '') + ' ' + String(t['trigger_value'] ?? '') + ' ' + String(t['recurring'] ?? '') + ' ' + String(t['callback_url'] ?? ''));
      }
      return 0;
    }
    const res = await fetcher(req.url, { method: 'POST', headers: { ...headers, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(req.form).toString() });
    if (res.status < 200 || res.status > 299) {
      say('Twilio answered ' + String(res.status) + ' and no trigger was created.');
      return 1;
    }
    say('Trigger created: Twilio will post to ' + (req.form['CallbackUrl'] ?? '') + ' when a day\'s spend passes $' + (req.form['TriggerValue'] ?? '') + '.');
    say('Run with --list to see it. Remove it in the Twilio console if you want to stop the alarm.');
    return 0;
  } catch {
    say('Could not reach Twilio.');
    return 1;
  }
}

const invoked = process.argv[1];
if (invoked !== undefined && import.meta.url === pathToFileURL(resolve(invoked)).href) {
  run(process.env, process.argv.slice(2), realUsageFetcher, (l) => console.log(l)).then(
    (code) => {
      process.exitCode = code;
    },
    () => {
      console.log('The script stopped on an error.');
      process.exitCode = 1;
    },
  );
}
