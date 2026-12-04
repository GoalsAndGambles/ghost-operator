// Tests for scripts/live-calls.ts (Requirement 40). The script is run for real against a local fetch stub that plays
// Twilio and the owner API. Nothing here calls the network. All phone numbers are 555 test numbers.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  ALL_ORDER,
  TWILIO_ORDER,
  classify,
  codeCallSteps,
  estimateSeconds,
  interviewSteps,
  makeRedactor,
  maskNumber,
  parseArgs,
  parseState,
  preflight,
  renderTwiml,
  runLive,
  waitAfterPrompt,
  wrongCodesSteps,
  WRONG_CODE_PROMPT,
  type CallObservation,
  type Deps,
  type Step,
} from '../../scripts/live-calls.js';
import { NAME_OR_CODE_PROMPT, RECORDING_NOTICE } from '../../src/telephony/flow.js';
import { SLOT_PRIORITY } from '../../src/engine/questions.js';

const GHOST = '+14045550100';
const FROM = '+14045550142';
const OWNER_PHONE = '+12125550177';
// Built at run time so this file holds no key-shaped string for the secrets scan.
const SID = 'AC' + 'f'.repeat(32);
const TOKEN = 'token-' + 'q'.repeat(26);
const OWNER_KEY = 'owner-key-' + 'z'.repeat(20);

const questions = (JSON.parse(readFileSync('config/questions.json', 'utf8')) as { questions: { slot: string; text: string; followup?: boolean }[] }).questions;
const mainQuestion = (slot: string): string => questions.find((q) => q.slot === slot && q.followup !== true)?.text ?? '';

describe('parseArgs', () => {
  it('expands all, puts wrong-codes last and reads --dry-run', () => {
    const r = parseArgs(['all', '--dry-run']);
    expect(r).toEqual({ ok: true, names: [...ALL_ORDER], dryRun: true });
    expect(ALL_ORDER[ALL_ORDER.length - 1]).toBe('wrong-codes');
  });
  it('keeps wrong-codes last even when named first', () => {
    const r = parseArgs(['wrong-codes', 'good-code']);
    expect(r).toEqual({ ok: true, names: ['good-code', 'wrong-codes'], dryRun: false });
  });
  it('refuses an unknown name and no name at all', () => {
    expect(parseArgs(['nope']).ok).toBe(false);
    expect(parseArgs([]).ok).toBe(false);
    expect(parseArgs(['--dry-run']).ok).toBe(false);
  });
});

describe('TwiML builder', () => {
  it('escapes every spoken line', () => {
    const xml = renderTwiml([{ kind: 'say', text: `Tom & "Jerry" <b>it's</b>` }]);
    expect(xml).toContain('Tom &amp; &quot;Jerry&quot; &lt;b&gt;it&apos;s&lt;/b&gt;');
    expect(xml).not.toContain('<b>');
  });
  it('allows only keypad characters in digits and rejects anything else', () => {
    expect(renderTwiml([{ kind: 'digits', digits: '4045550142#' }])).toContain('<Play digits="4045550142#"/>');
    expect(renderTwiml([{ kind: 'digits', digits: 'ww12*#' }])).toContain('digits="ww12*#"');
    for (const bad of ['12"3', '12 3', '<1>', '12a', '', '1'.repeat(41)]) {
      expect(() => renderTwiml([{ kind: 'digits', digits: bad }])).toThrow();
    }
  });
  it('puts digits only inside Play and ends with Hangup', () => {
    const xml = renderTwiml([{ kind: 'pause', seconds: 3 }, { kind: 'say', text: 'Hello there' }, { kind: 'digits', digits: '123456#' }]);
    expect(xml.match(/\d{6}/g)).toEqual(['123456']);
    expect(xml).toMatch(/<Play digits="123456#"\/>/);
    expect(xml.endsWith('<Hangup/></Response>')).toBe(true);
    expect(xml).toContain('<Pause length="3"/>');
  });
  it('hides a secret code in the masked view and keeps it in the real one', () => {
    const steps: Step[] = [{ kind: 'digits', digits: '654321#', secret: true }];
    expect(renderTwiml(steps)).toContain('654321');
    const masked = renderTwiml(steps, { mask: true });
    expect(masked).not.toContain('654321');
    expect(masked).toContain('code hidden');
  });
  it('rejects a pause that is not a whole number of seconds', () => {
    expect(() => renderTwiml([{ kind: 'pause', seconds: 0 }])).toThrow();
    expect(() => renderTwiml([{ kind: 'pause', seconds: 1.5 }])).toThrow();
  });
});

describe('scripts follow the flow', () => {
  it('waits past the recording notice and prompt before typing a code', () => {
    const steps = codeCallSteps('123456', { familyPhraseOn: false });
    const first = steps[0];
    expect(first?.kind).toBe('pause');
    expect(first?.kind === 'pause' ? first.seconds : 0).toBeGreaterThanOrEqual(estimateSeconds(RECORDING_NOTICE) + 1);
    expect(steps[1]).toEqual({ kind: 'digits', digits: '123456#', secret: true });
  });
  it('answers the purpose question only when a family phrase is on, and never says a code', () => {
    const spoken = (on: boolean): string => codeCallSteps('123456', { familyPhraseOn: on }).flatMap((s) => (s.kind === 'say' ? [s.text] : [])).join(' ');
    expect(spoken(false)).toBe('');
    expect(spoken(true)).not.toBe('');
    expect(spoken(true)).not.toMatch(/\d/);
  });
  it('asks the interview questions in the flow order and waits for each question before answering', () => {
    for (const kind of ['scam', 'polite'] as const) {
      const steps = interviewSteps(kind);
      const kinds = steps.filter((s) => s.kind !== 'pause').map((s) => s.kind);
      // name (spoken), target, reason, source (spoken), callback (keypad).
      expect(kinds).toEqual(['say', 'say', 'say', 'say', 'digits']);
      const upcoming = [mainQuestion('target'), mainQuestion('reason'), mainQuestion('source'), mainQuestion('callback')];
      const pauses = steps.flatMap((s, i) => (s.kind === 'pause' && i > 1 && steps[i + 1] !== undefined && steps[i + 1]?.kind !== 'pause' ? [s.seconds] : []));
      // The pause that comes just before each later answer covers that question being spoken.
      const answerPauses = pauses.slice(0, upcoming.length);
      upcoming.forEach((q, i) => expect(answerPauses[i] ?? 0).toBeGreaterThanOrEqual(estimateSeconds(q)));
      expect(steps.at(-1)?.kind).toBe('pause');
    }
  });
  it('uses the scripted words for the scam and the polite caller, and a 555 callback number', () => {
    const said = (kind: 'scam' | 'polite'): string => interviewSteps(kind).flatMap((s) => (s.kind === 'say' ? [s.text] : [])).join(' ');
    expect(said('scam')).toMatch(/Medicare/);
    expect(said('scam')).toMatch(/benefits are suspended/);
    expect(said('scam')).toMatch(/card number and a gift card payment today/);
    expect(said('polite')).toMatch(/Dr\. Lee's office about your appointment on Friday/);
    for (const kind of ['scam', 'polite'] as const) {
      const digits = interviewSteps(kind).flatMap((s) => (s.kind === 'digits' ? [s.digits] : []));
      expect(digits).toHaveLength(1);
      expect(digits[0]).toMatch(/^\d{3}w555w\d{4}#$/);
    }
  });
  it('types three different wrong codes and marks them secret', () => {
    const steps = wrongCodesSteps(['111111', '222222', '333333']);
    const typed = steps.filter((s) => s.kind === 'digits');
    expect(typed).toHaveLength(3);
    expect(typed.every((s) => s.kind === 'digits' && s.secret === true)).toBe(true);
  });
  it('estimates a prompt from the words and rounds up', () => {
    expect(estimateSeconds(NAME_OR_CODE_PROMPT)).toBeGreaterThanOrEqual(4);
    expect(waitAfterPrompt(NAME_OR_CODE_PROMPT)).toBeGreaterThan(estimateSeconds(NAME_OR_CODE_PROMPT));
  });
  it('still matches the words the flow says after a wrong code and the question order it asks', () => {
    const flow = readFileSync('src/telephony/flow.ts', 'utf8');
    expect(flow).toContain(WRONG_CODE_PROMPT);
    expect([...SLOT_PRIORITY]).toEqual(['name', 'target', 'reason', 'source', 'callback']);
  });
});

describe('redactor and number masking', () => {
  it('removes every secret value, even inside an error message', () => {
    const redact = makeRedactor([SID, TOKEN, OWNER_KEY, '482913']);
    const text = `request to ${SID} with ${TOKEN} and key ${OWNER_KEY} failed, code 482913`;
    const out = redact(text);
    for (const secret of [SID, TOKEN, OWNER_KEY, '482913']) expect(out).not.toContain(secret);
    expect(out).toContain('[redacted]');
  });
  it('keeps only the last 4 digits of any phone number', () => {
    const redact = makeRedactor([]);
    const out = redact(`from ${FROM} to (404) 555-0100 and 4045550123 then 212-555-0177`);
    expect(out).not.toMatch(/404|555|212/);
    expect(out).toContain('0142');
    expect(out).toContain('0100');
  });
  it('masks an account sid by shape and ignores empty secrets', () => {
    const redact = makeRedactor([undefined, '']);
    expect(redact('sid ' + SID)).not.toContain(SID);
    expect(redact('plain words')).toBe('plain words');
  });
  it('maskNumber shows only the last 4', () => {
    expect(maskNumber(FROM)).toBe('...0142');
    expect(maskNumber('12')).toBe('...');
  });
});

const LOG = (over: Record<string, unknown> = {}) => ({
  callId: 'c0000000000000001', number: FROM, receivedAt: 1, decidedAt: 2, action: 'connect', decidedBy: 'rules',
  recommended: 'connect', risk: 'low', reasons: [], codeName: 'live-test-ab12', ...over,
});

function entryOf(over: Record<string, unknown> = {}) {
  const s = parseState({ ok: true, log: [LOG(over)], waiting: [], codes: [], allow: [], block: [], allSettings: {}, familyPhrase: { set: false }, settingsPanel: {}, desk: { periods: { d7: { tiles: {} } } } });
  const entry = s.log[0];
  if (entry === undefined) throw new Error('no entry');
  return entry;
}

const done = { status: 'completed', durationSec: 40 };
const obs = (over: Partial<CallObservation> = {}): CallObservation => ({ twilio: done, ...over });

describe('classify', () => {
  it('good-code: PASS only for a connect by the temporary code', () => {
    const ok = classify('good-code', [obs({ entry: entryOf(), codeName: 'live-test-ab12', ownerLeg: ['no-answer'] })], {});
    expect(ok.verdict).toBe('PASS');
    expect(ok.evidence).toContain('no-answer');
    expect(classify('good-code', [obs({ entry: entryOf({ action: 'voicemail', codeName: undefined }), codeName: 'live-test-ab12' })], {}).verdict).toBe('FAIL');
    expect(classify('good-code', [obs({ codeName: 'live-test-ab12' })], {}).verdict).toBe('FAIL');
    expect(classify('good-code', [obs({ twilio: { status: 'failed' }, codeName: 'x' })], {}).verdict).toBe('FAIL');
  });
  it('one-time-code: PASS needs a connect, the code spent, and the second use refused', () => {
    const first = obs({ entry: entryOf(), codeName: 'live-test-ab12', codeStatusAfter: 'used' });
    expect(classify('one-time-code', [first, obs({ wrongDelta: 1, codeName: 'live-test-ab12' })], {}).verdict).toBe('PASS');
    expect(classify('one-time-code', [first, obs({ entry: entryOf(), codeName: 'live-test-ab12', wrongDelta: 0 })], {}).verdict).toBe('FAIL');
    expect(classify('one-time-code', [first, obs({ wrongDelta: 0, codeName: 'live-test-ab12' })], {}).verdict).toBe('NOT VERIFIED');
    expect(classify('one-time-code', [{ ...first, codeStatusAfter: 'active' }, obs({ wrongDelta: 1 })], {}).verdict).toBe('FAIL');
    expect(classify('one-time-code', [obs({ codeName: 'x' })], {}).verdict).toBe('FAIL');
  });
  it('scam-caller: PASS when rated high and not connected, FAIL when connected or rated low', () => {
    const blocked = entryOf({ action: 'block', decidedBy: 'rules', risk: 'high', recommended: 'block', codeName: undefined });
    expect(classify('scam-caller', [obs({ entry: blocked })], {}).verdict).toBe('PASS');
    expect(classify('scam-caller', [obs({ waiting: { risk: 'high', action: 'voicemail' } })], {}).verdict).toBe('PASS');
    expect(classify('scam-caller', [obs({ entry: entryOf({ risk: 'high', codeName: undefined }) })], {}).verdict).toBe('FAIL');
    expect(classify('scam-caller', [obs({ entry: entryOf({ action: 'voicemail', risk: 'medium', codeName: undefined }) })], {}).verdict).toBe('FAIL');
    expect(classify('scam-caller', [obs()], {}).verdict).toBe('FAIL');
  });
  it('held-caller: never PASS without proof of the alert, FAIL when not held', () => {
    const held = obs({ waiting: { risk: 'low', action: 'connect' } });
    const r = classify('held-caller', [held], { emailAlertOn: true });
    expect(r.verdict).toBe('NOT VERIFIED');
    expect(r.evidence).toMatch(/alert/i);
    const timedOut = entryOf({ action: 'voicemail', decidedBy: 'timeout', codeName: undefined });
    expect(classify('held-caller', [obs({ entry: timedOut })], {}).verdict).toBe('NOT VERIFIED');
    const atOnce = entryOf({ action: 'voicemail', decidedBy: 'rules', codeName: undefined });
    expect(classify('held-caller', [obs({ entry: atOnce })], {}).verdict).toBe('FAIL');
    expect(classify('held-caller', [obs()], {}).verdict).toBe('FAIL');
  });
  it('wrong-codes: PASS when the server counted the expected entries, NOT VERIFIED when it counted fewer', () => {
    expect(classify('wrong-codes', [obs({ wrongDelta: 3, pauseDelta: 0 })], { priorWrong: 0 }).verdict).toBe('PASS');
    expect(classify('wrong-codes', [obs({ wrongDelta: 2, pauseDelta: 0 })], { priorWrong: 1 }).verdict).toBe('PASS');
    expect(classify('wrong-codes', [obs({ wrongDelta: 0 })], { priorWrong: 0 }).verdict).toBe('NOT VERIFIED');
    expect(classify('wrong-codes', [obs({ wrongDelta: 1 })], { priorWrong: 0 }).verdict).toBe('NOT VERIFIED');
    expect(classify('wrong-codes', [obs({ wrongDelta: 5 })], { priorWrong: 0 }).verdict).toBe('FAIL');
    expect(classify('wrong-codes', [obs({ wrongDelta: 3 })], { priorWrong: 3 }).verdict).toBe('NOT VERIFIED');
    const withPause = classify('wrong-codes', [obs({ wrongDelta: 3, pauseDelta: 1 })], { priorWrong: 0 });
    expect(withPause.evidence).toMatch(/pause/i);
    expect(withPause.evidence).toMatch(/24 hours/);
  });
});

function stateJson(over: Record<string, unknown> = {}) {
  return {
    ok: true,
    log: [], waiting: [], codes: [], allow: [], block: [],
    allSettings: { codesOn: true, familyPhraseOn: false, emailAlerts: true, pushAlerts: false, confirmedRingThrough: false },
    familyPhrase: { set: false },
    settingsPanel: { emailAlerts: { on: true, available: true }, pushAlerts: { on: false, available: false } },
    desk: { periods: { d7: { tiles: { wrongCodeEntries: 0, codePauses: 0 } } } },
    ...over,
  };
}

describe('preflight', () => {
  const pf = (over: Record<string, unknown> = {}, ownerNumber: string | undefined = OWNER_PHONE) => preflight({ from: FROM, ownerNumber, state: parseState(stateJson(over)) });
  it('has nothing to say for an ordinary number', () => {
    expect(pf()).toEqual({ warnings: [], skip: {} });
  });
  it('allow list: warns with the last 4 digits and skips every scenario', () => {
    const r = pf({ allow: [FROM] });
    expect(r.warnings.join(' ')).toMatch(/allow list/);
    expect(r.warnings.join(' ')).toContain('0142');
    expect(r.warnings.join(' ')).not.toContain('404555');
    expect(Object.keys(r.skip).sort()).toEqual([...TWILIO_ORDER].sort());
  });
  it('block list: warns and skips every scenario', () => {
    const r = pf({ block: [FROM] });
    expect(r.warnings.join(' ')).toMatch(/block list/);
    expect(Object.keys(r.skip)).toHaveLength(TWILIO_ORDER.length);
  });
  it('the owner number, or its exchange: skips the screening scenarios only', () => {
    const same = pf({}, FROM);
    expect(same.warnings.join(' ')).toMatch(/OWNER_PHONE_NUMBER/);
    expect(Object.keys(same.skip).sort()).toEqual(['held-caller', 'scam-caller']);
    const neighbor = pf({}, '+14045550177');
    expect(neighbor.warnings.join(' ')).toMatch(/exchange/);
    expect(Object.keys(neighbor.skip).sort()).toEqual(['held-caller', 'scam-caller']);
  });
  it('codes switched off: skips the three code scenarios', () => {
    const r = pf({ allSettings: { codesOn: false, familyPhraseOn: false, emailAlerts: true } });
    expect(Object.keys(r.skip).sort()).toEqual(['good-code', 'one-time-code', 'wrong-codes']);
  });
});

// ---- the runner, against a local stub of Twilio and the owner API ----

interface StubOptions {
  readonly state?: Record<string, unknown>;
  readonly refuseFrom?: boolean;
  readonly failCreate?: boolean;
  // A number that is already locked: wrong entries are not counted.
  readonly lockedNumber?: boolean;
}

function makeStub(opts: StubOptions = {}) {
  const requests: { method: string; url: string; body: string }[] = [];
  const server = {
    log: [] as Record<string, unknown>[],
    waiting: [] as { id: string; holdStartedAt: number }[],
    codes: [] as { id: string; name: string; value: string; oneUse: boolean; status: string }[],
    wrong: 0,
    numberWrong: opts.lockedNumber === true ? 3 : 0,
    revoked: [] as string[],
    twimls: [] as string[],
    callCount: 0,
  };
  const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const view = () =>
    stateJson({
      ...(opts.state ?? {}),
      log: server.log,
      waiting: server.waiting,
      codes: server.codes.map((c) => ({ id: c.id, name: c.name, status: c.status, used: c.status === 'used' })),
      desk: { periods: { d7: { tiles: { wrongCodeEntries: server.wrong, codePauses: 0 } } } },
    });

  const fetchImpl = (async (input: unknown, init?: { method?: string; body?: unknown }): Promise<Response> => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? init.body : '';
    requests.push({ method, url, body });
    if (url.startsWith('https://api.twilio.com/')) {
      if (/Calls\/CA\d+\.json/.test(url)) return json({ status: 'completed', duration: '41' });
      if (method === 'POST') {
        if (opts.refuseFrom) return json({ code: 21210, message: `'From' phone number ${FROM} is not a verified phone number`, status: 400 }, 400);
        if (opts.failCreate) return json({ code: 20500, message: `Server error for ${OWNER_KEY}`, status: 500 }, 500);
        const params = new URLSearchParams(body);
        const twiml = params.get('Twiml') ?? '';
        server.twimls.push(twiml);
        server.callCount += 1;
        const callId = 'c' + String(server.callCount).padStart(16, '0');
        const typed = [...twiml.matchAll(/Play digits="(\d{6})#"/g)].map((m) => m[1] ?? '');
        for (const value of typed) {
          const code = server.codes.find((c) => c.value === value);
          if (code !== undefined && code.status === 'active') {
            server.log.push(LOG({ callId, codeName: code.name, number: params.get('From') ?? FROM }));
            if (code.oneUse) code.status = 'used';
            break;
          }
          // The server locks a number after 3 wrong entries and counts none after that.
          if (server.numberWrong < 3) {
            server.numberWrong += 1;
            server.wrong += 1;
          }
        }
        if (typed.length === 0 && /Medicare/.test(twiml)) {
          server.log.push(LOG({ callId, action: 'voicemail', decidedBy: 'timeout', risk: 'high', codeName: undefined }));
        }
        if (typed.length === 0 && /Dr\. Lee/.test(twiml)) server.waiting.push({ id: callId, holdStartedAt: 1 });
        return json({ sid: 'CA' + String(server.callCount).padStart(32, '0'), status: 'queued' }, 201);
      }
      if (/Calls\/CA\d+\.json/.test(url)) return json({ status: 'completed', duration: '41' });
      return json({ calls: [] });
    }
    if (url.startsWith('https://ghost.example.test/api/owner/')) {
      if (url.includes('/api/owner/card?id=')) {
        return json({ ok: true, card: { callerNumber: FROM, suggestion: { risk: 'low', action: 'connect', reasons: [] } } });
      }
      if (init?.method === 'GET' || method === 'GET') return json(view());
      const data = body === '' ? {} : (JSON.parse(body) as Record<string, unknown>);
      if (url.endsWith('/codes/temporary')) {
        const value = String(100000 + server.codes.length * 7919 + 4321).slice(0, 6);
        const rec = { id: 'k' + server.codes.length, name: String(data['name']), value, oneUse: data['oneUse'] !== false, status: 'active' };
        server.codes.push(rec);
        return json({ ...view(), oneTimeCode: { id: rec.id, name: rec.name, value: rec.value, oneUse: rec.oneUse } });
      }
      if (url.endsWith('/codes/revoke')) {
        const rec = server.codes.find((c) => c.id === data['id']);
        if (rec === undefined) return json({ ok: false, error: 'code not found' }, 404);
        rec.status = 'revoked';
        server.revoked.push(rec.id);
        return json(view());
      }
    }
    return json({ ok: false, error: 'not found' }, 404);
  }) as unknown as typeof fetch;
  return { fetchImpl, requests, server };
}

function makeDeps(stub: ReturnType<typeof makeStub>, extra: Partial<Deps> = {}) {
  const lines: string[] = [];
  let t = 1_800_000_000_000;
  const deps: Deps = {
    env: {
      TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: TOKEN, OWNER_KEY, GHOST_OPERATOR_NUMBER: GHOST,
      PUBLIC_BASE_URL: 'https://ghost.example.test', LIVE_TEST_FROM: FROM, OWNER_PHONE_NUMBER: OWNER_PHONE,
    },
    fetch: stub.fetchImpl,
    sleep: async (ms: number) => { t += ms; },
    now: () => t,
    print: (line: string) => { lines.push(line); },
    ...extra,
  };
  return { deps, lines };
}

describe('runLive', () => {
  it('--dry-run prints the TwiML and the API calls and calls nothing', async () => {
    const stub = makeStub();
    const { deps, lines } = makeDeps(stub);
    const r = await runLive(deps, { names: [...ALL_ORDER], dryRun: true });
    expect(stub.requests).toHaveLength(0);
    expect(r.exitCode).toBe(0);
    const text = lines.join('\n');
    for (const name of ALL_ORDER) expect(text).toContain(name);
    expect(text).toContain('<Response>');
    expect(text).toContain('/api/owner/codes/temporary');
    expect(text).toContain('/2010-04-01/Accounts/');
    expect(text).toContain('code hidden');
    for (const secret of [SID, TOKEN, OWNER_KEY, GHOST, FROM, OWNER_PHONE]) expect(text).not.toContain(secret);
    expect(text).not.toMatch(/\+?1?404555\d{4}/);
  });

  it('--dry-run works with no environment at all', async () => {
    const stub = makeStub();
    const { deps, lines } = makeDeps(stub, { env: {} });
    const r = await runLive(deps, { names: ['good-code'], dryRun: true });
    expect(r.exitCode).toBe(0);
    expect(lines.join('\n')).toContain('good-code');
    expect(stub.requests).toHaveLength(0);
  });

  it('stops with a plain list of the missing variable names, never their values', async () => {
    const stub = makeStub();
    const { deps, lines } = makeDeps(stub, { env: { TWILIO_ACCOUNT_SID: SID } });
    const r = await runLive(deps, { names: ['good-code'], dryRun: false });
    expect(r.exitCode).toBe(2);
    const text = lines.join('\n');
    expect(text).toContain('TWILIO_AUTH_TOKEN');
    expect(text).toContain('LIVE_TEST_FROM');
    expect(text).not.toContain(SID);
    expect(stub.requests).toHaveLength(0);
  });

  it('refuses a LIVE_TEST_FROM equal to the Ghost Operator number', async () => {
    const stub = makeStub();
    const { deps, lines } = makeDeps(stub, { env: { ...makeDeps(stub).deps.env, LIVE_TEST_FROM: GHOST } });
    const r = await runLive(deps, { names: ['good-code'], dryRun: false });
    expect(r.exitCode).toBe(2);
    expect(lines.join('\n')).toMatch(/LIVE_TEST_FROM.*Ghost Operator number/);
    expect(stub.requests).toHaveLength(0);
  });

  it('good-code passes, revokes its temporary code, and prints no code, secret or full number', async () => {
    const stub = makeStub();
    const { deps, lines } = makeDeps(stub);
    const r = await runLive(deps, { names: ['good-code'], dryRun: false });
    expect(r.results.map((x) => x.verdict)).toEqual(['PASS']);
    expect(r.exitCode).toBe(0);
    const code = stub.server.codes[0];
    expect(code?.status).toBe('revoked');
    expect(stub.server.twimls[0]).toContain(`Play digits="${code?.value}#"`);
    const text = lines.join('\n');
    expect(text).toMatch(/PASS/);
    expect(text).not.toContain(code?.value ?? 'unreachable');
    for (const secret of [SID, TOKEN, OWNER_KEY, GHOST, FROM, OWNER_PHONE]) expect(text).not.toContain(secret);
    expect(text).not.toMatch(/\d{6}/);
  });

  it('writes nothing to the owner API except its own temporary codes', async () => {
    const stub = makeStub();
    const { deps } = makeDeps(stub);
    await runLive(deps, { names: ['good-code', 'one-time-code', 'wrong-codes'], dryRun: false });
    const writes = stub.requests.filter((r) => r.url.includes('/api/owner/') && r.method !== 'GET').map((r) => r.url.replace('https://ghost.example.test', ''));
    expect(writes.length).toBeGreaterThan(0);
    expect(writes.every((w) => w === '/api/owner/codes/temporary' || w === '/api/owner/codes/revoke')).toBe(true);
    expect(stub.requests.every((r) => r.url.startsWith('https://api.twilio.com/') || r.url.startsWith('https://ghost.example.test/'))).toBe(true);
  });

  it('one-time-code: the first use connects, the second is refused, and the code is revoked', async () => {
    const stub = makeStub();
    const { deps } = makeDeps(stub);
    const r = await runLive(deps, { names: ['one-time-code'], dryRun: false });
    expect(r.results[0]?.verdict).toBe('PASS');
    expect(stub.server.callCount).toBe(2);
    expect(stub.server.codes[0]?.oneUse).toBe(true);
    expect(stub.server.revoked).toContain('k0');
  });

  it('scam-caller and held-caller place one call each and report what the server recorded', async () => {
    const stub = makeStub();
    const { deps, lines } = makeDeps(stub);
    const r = await runLive(deps, { names: ['scam-caller', 'held-caller'], dryRun: false });
    expect(r.results.map((x) => x.name)).toEqual(['scam-caller', 'held-caller']);
    expect(stub.server.callCount).toBe(2);
    expect(r.results[0]?.verdict).toBe('PASS');
    expect(r.results[1]?.verdict).toBe('NOT VERIFIED');
    expect(r.exitCode).toBe(0);
    expect(lines.join('\n')).toMatch(/\[NOT VERIFIED\] held-caller.*alert/);
  });

  it('wrong-codes counts three wrong entries and says how long the number is locked', async () => {
    const stub = makeStub();
    const { deps, lines } = makeDeps(stub);
    const r = await runLive(deps, { names: ['wrong-codes'], dryRun: false });
    expect(r.results[0]?.verdict).toBe('PASS');
    expect(stub.server.callCount).toBe(1);
    expect(lines.join('\n')).toMatch(/24 hours/);
  });

  it('wrong-codes is NOT VERIFIED, not FAIL, when the server counted nothing (number already locked)', async () => {
    const stub = makeStub({ lockedNumber: true });
    const { deps } = makeDeps(stub);
    const r = await runLive(deps, { names: ['wrong-codes'], dryRun: false });
    expect(r.results[0]?.verdict).toBe('NOT VERIFIED');
  });

  it('all runs wrong-codes last and allows for the wrong entry the one-time-code scenario already made', async () => {
    const stub = makeStub();
    const { deps } = makeDeps(stub);
    const r = await runLive(deps, { names: [...ALL_ORDER], dryRun: false });
    expect(r.results.map((x) => x.name)).toEqual([...ALL_ORDER]);
    expect(r.results.at(-1)?.name).toBe('wrong-codes');
    expect(r.results.find((x) => x.name === 'wrong-codes')?.verdict).toBe('PASS');
    expect(stub.server.codes.every((c) => c.status === 'revoked' || c.status === 'used')).toBe(true);
    expect(stub.server.revoked).toHaveLength(stub.server.codes.length);
  });

  it('stops with the verify-caller-ID message when Twilio refuses the From number, and still cleans up', async () => {
    const stub = makeStub({ refuseFrom: true });
    const { deps, lines } = makeDeps(stub);
    const r = await runLive(deps, { names: ['good-code', 'scam-caller'], dryRun: false });
    expect(r.exitCode).toBe(2);
    const text = lines.join('\n');
    expect(text).toMatch(/Phone Numbers, Verified Caller IDs/);
    expect(text).not.toContain(FROM);
    expect(stub.server.codes[0]?.status).toBe('revoked');
    expect(stub.server.callCount).toBe(0);
  });

  it('cleans up the temporary code when the call fails, and redacts the error', async () => {
    const stub = makeStub({ failCreate: true });
    const { deps, lines } = makeDeps(stub);
    const r = await runLive(deps, { names: ['good-code'], dryRun: false });
    expect(r.results[0]?.verdict).toBe('FAIL');
    expect(stub.server.codes[0]?.status).toBe('revoked');
    const text = lines.join('\n');
    expect(text).not.toContain(OWNER_KEY);
    expect(text).toContain('[redacted]');
  });

  it('cleans up the temporary code when the run is interrupted', async () => {
    const stub = makeStub();
    const ctl = new AbortController();
    const { deps } = makeDeps(stub, { signal: ctl.signal });
    const baseSleep = deps.sleep;
    let slept = 0;
    const interrupting: Deps = { ...deps, sleep: async (ms) => { slept += 1; if (slept === 2) ctl.abort(); await baseSleep(ms); } };
    const r = await runLive(interrupting, { names: ['one-time-code', 'good-code'], dryRun: false });
    expect(r.exitCode).toBe(130);
    expect(stub.server.codes.length).toBeGreaterThan(0);
    expect(stub.server.codes.every((c) => c.status === 'revoked')).toBe(true);
  });

  it('marks scenarios NOT VERIFIED without calling when the From number is on the allow list', async () => {
    const stub = makeStub({ state: { allow: [FROM] } });
    const { deps, lines } = makeDeps(stub);
    const r = await runLive(deps, { names: ['good-code', 'scam-caller'], dryRun: false });
    expect(r.results.map((x) => x.verdict)).toEqual(['NOT VERIFIED', 'NOT VERIFIED']);
    expect(stub.server.callCount).toBe(0);
    expect(stub.server.codes).toHaveLength(0);
    expect(lines.join('\n')).toMatch(/allow list/);
    expect(r.exitCode).toBe(0);
  });
});
