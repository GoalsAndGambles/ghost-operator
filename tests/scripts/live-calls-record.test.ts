// Tests for the --record flag of scripts/live-calls.ts (Requirement 44). The script runs for real against a local fetch
// stub that plays Twilio and the owner API. Nothing here calls the network. All phone numbers are 555 test numbers.
import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { checkRecordDir, parseArgs, runLive, type Deps } from '../../scripts/live-calls.js';

const GHOST = '+14045550100';
const FROM = '+14045550142';
// Built at run time so this file holds no key-shaped string for the secrets scan.
const SID = 'AC' + 'f'.repeat(32);
const TOKEN = 'token-' + 'q'.repeat(26);
const OWNER_KEY = 'owner-key-' + 'z'.repeat(20);
const REC_SID = 'RE' + 'e'.repeat(32);
const CALL_SID = 'CA' + '1'.repeat(32);
const NOW = 1_800_000_000_000;
const DAY = new Date(NOW).toISOString().slice(0, 10);
const MP3 = new Uint8Array([73, 68, 51, 4, 0, 1, 2, 3]);

interface Req {
  method: string;
  url: string;
  body: string;
  auth: string | undefined;
}
interface StubOptions {
  readonly pendingPolls?: number;
  readonly neverReady?: boolean;
  readonly failDownload?: boolean;
  readonly failDelete?: boolean;
}

function makeStub(opts: StubOptions = {}) {
  const requests: Req[] = [];
  let polls = 0;
  const log: Record<string, unknown>[] = [];
  const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const state = () => ({
    ok: true, log, waiting: [], codes: [], allow: [], block: [],
    allSettings: { codesOn: true, familyPhraseOn: false, emailAlerts: true, pushAlerts: false, confirmedRingThrough: false },
    familyPhrase: { set: false },
    settingsPanel: { emailAlerts: { on: true, available: true }, pushAlerts: { on: false, available: false } },
    desk: { periods: { d7: { tiles: { wrongCodeEntries: 0, codePauses: 0 } } } },
  });
  const fetchImpl = (async (input: unknown, init?: { method?: string; body?: unknown; headers?: Record<string, string> }): Promise<Response> => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? init.body : '';
    requests.push({ method, url, body, auth: init?.headers?.['authorization'] });
    if (url.startsWith('https://api.twilio.com/')) {
      if (method === 'DELETE') return opts.failDelete === true ? json({ code: 20404, message: 'gone' }, 404) : new Response(null, { status: 204 });
      if (url.endsWith('/Recordings.json')) {
        polls += 1;
        const ready = opts.neverReady !== true && polls > (opts.pendingPolls ?? 0);
        return json({ recordings: [{ sid: REC_SID, status: ready ? 'completed' : 'processing', duration: ready ? '37' : null }] });
      }
      if (url.endsWith('.mp3')) return opts.failDownload === true ? json({ code: 20500, message: 'down' }, 500) : new Response(MP3, { status: 200, headers: { 'content-type': 'audio/mpeg' } });
      if (/Calls\/CA\w+\.json/.test(url)) return json({ status: 'completed', duration: '41' });
      if (method === 'POST') {
        log.push({ callId: 'c0000000000000001', number: FROM, receivedAt: 1, decidedAt: 2, action: 'voicemail', decidedBy: 'timeout', recommended: 'voicemail', risk: 'high', reasons: [] });
        return json({ sid: CALL_SID, status: 'queued' }, 201);
      }
      return json({ calls: [] });
    }
    if (url.startsWith('https://ghost.example.test/api/owner/') && method === 'GET') return json(state());
    return json({ ok: false, error: 'not found' }, 404);
  }) as unknown as typeof fetch;
  return { fetchImpl, requests };
}

const made: string[] = [];
function tempDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'ghost-rec-'));
  made.push(d);
  return d;
}
afterEach(() => {
  for (const d of made.splice(0)) rmSync(d, { recursive: true, force: true });
});

function makeDeps(stub: ReturnType<typeof makeStub>, env: Record<string, string> = {}) {
  const lines: string[] = [];
  let t = NOW;
  const deps: Deps = {
    env: {
      TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: TOKEN, OWNER_KEY, GHOST_OPERATOR_NUMBER: GHOST,
      PUBLIC_BASE_URL: 'https://ghost.example.test', LIVE_TEST_FROM: FROM, ...env,
    },
    fetch: stub.fetchImpl,
    sleep: async (ms: number) => { t += ms; },
    now: () => t,
    print: (line: string) => { lines.push(line); },
  };
  return { deps, lines };
}

const callBodies = (stub: ReturnType<typeof makeStub>): URLSearchParams[] =>
  stub.requests.filter((r) => r.method === 'POST' && r.url.endsWith('/Calls.json')).map((r) => new URLSearchParams(r.body));
const forbidden = [SID, TOKEN, OWNER_KEY, REC_SID];
const noSecrets = (lines: string[]): void => {
  const text = lines.join('\n');
  for (const s of forbidden) expect(text).not.toContain(s);
  expect(text).not.toMatch(/\b(AC|RE)[0-9a-f]{32}\b/);
};

describe('parseArgs --record', () => {
  it('sets record only when the flag is given', () => {
    expect(parseArgs(['scam-caller', '--record'])).toEqual({ ok: true, names: ['scam-caller'], dryRun: false, record: true });
    const plain = parseArgs(['scam-caller']);
    expect(plain).toEqual({ ok: true, names: ['scam-caller'], dryRun: false });
    expect('record' in plain).toBe(false);
  });
});

describe('checkRecordDir', () => {
  const repo = resolve('some', 'repo');
  it('accepts a folder outside the repository', () => {
    const outside = resolve(tmpdir(), 'demo-audio');
    expect(checkRecordDir(outside, repo)).toEqual({ ok: true, dir: outside });
  });
  it('refuses the repository folder, a folder inside it and a relative path that lands inside it', () => {
    expect(checkRecordDir(repo, repo).ok).toBe(false);
    expect(checkRecordDir(join(repo, 'recordings'), repo).ok).toBe(false);
    expect(checkRecordDir(join(repo, 'a', '..', 'b'), repo).ok).toBe(false);
    expect(checkRecordDir(join(repo, '..', 'repo-other'), repo).ok).toBe(true);
  });
  it('refuses an empty value', () => {
    expect(checkRecordDir('', repo).ok).toBe(false);
    expect(checkRecordDir('   ', repo).ok).toBe(false);
  });
});

describe('runLive with --record', () => {
  it('sends no Record parameters and touches no recording without the flag', async () => {
    const stub = makeStub();
    const dir = tempDir();
    const { deps } = makeDeps(stub, { LIVE_RECORD_DIR: dir });
    await runLive(deps, { names: ['scam-caller'], dryRun: false });
    const bodies = callBodies(stub);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.has('Record')).toBe(false);
    expect(bodies[0]?.has('RecordingChannels')).toBe(false);
    expect(stub.requests.some((r) => r.url.includes('/Recordings'))).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('sets Record=true and RecordingChannels=dual, saves the mp3 and prints the path and length', async () => {
    const stub = makeStub({ pendingPolls: 2 });
    const dir = tempDir();
    const { deps, lines } = makeDeps(stub, { LIVE_RECORD_DIR: dir });
    const r = await runLive(deps, { names: ['scam-caller'], dryRun: false, record: true });
    const bodies = callBodies(stub);
    expect(bodies[0]?.get('Record')).toBe('true');
    expect(bodies[0]?.get('RecordingChannels')).toBe('dual');
    const file = join(dir, `scam-caller-${DAY}.mp3`);
    expect(readdirSync(dir)).toEqual([`scam-caller-${DAY}.mp3`]);
    expect([...readFileSync(file)]).toEqual([...MP3]);
    const text = lines.join('\n');
    expect(text).toContain(file);
    expect(text).toContain('duration 37 seconds');
    expect(r.results[0]?.name).toBe('scam-caller');
    const polls = stub.requests.filter((q) => q.url.endsWith('/Recordings.json'));
    expect(polls).toHaveLength(3);
    const download = stub.requests.find((q) => q.url.endsWith('.mp3'));
    expect(download?.auth).toBe('Basic ' + Buffer.from(SID + ':' + TOKEN).toString('base64'));
    noSecrets(lines);
  });

  it('deletes the recording from Twilio only after the file is saved', async () => {
    const stub = makeStub();
    const dir = tempDir();
    const { deps, lines } = makeDeps(stub, { LIVE_RECORD_DIR: dir });
    await runLive(deps, { names: ['scam-caller'], dryRun: false, record: true });
    const urls = stub.requests.map((q) => q.method + ' ' + q.url);
    const dl = urls.findIndex((u) => u.endsWith('.mp3'));
    const del = urls.findIndex((u) => u.startsWith('DELETE ') && u.includes('/Recordings/' + REC_SID));
    expect(dl).toBeGreaterThan(-1);
    expect(del).toBeGreaterThan(dl);
    expect(urls.filter((u) => u.startsWith('DELETE '))).toHaveLength(1);
    expect(lines.join('\n')).toContain('Recording deleted from Twilio.');
    expect(existsSync(join(dir, `scam-caller-${DAY}.mp3`))).toBe(true);
    noSecrets(lines);
  });

  it('keeps the recording in Twilio when the download fails, and says so without the recording id', async () => {
    const stub = makeStub({ failDownload: true });
    const dir = tempDir();
    const { deps, lines } = makeDeps(stub, { LIVE_RECORD_DIR: dir });
    const r = await runLive(deps, { names: ['scam-caller'], dryRun: false, record: true });
    expect(stub.requests.some((q) => q.method === 'DELETE')).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
    expect(lines.join('\n')).toContain('It is still in Twilio');
    const base = makeDeps(makeStub());
    const plain = await runLive(base.deps, { names: ['scam-caller'], dryRun: false });
    expect(r.results[0]?.verdict).toBe(plain.results[0]?.verdict);
    noSecrets(lines);
  });

  it('keeps the verdict and says so when the delete fails', async () => {
    const stub = makeStub({ failDelete: true });
    const dir = tempDir();
    const { deps, lines } = makeDeps(stub, { LIVE_RECORD_DIR: dir });
    const r = await runLive(deps, { names: ['scam-caller'], dryRun: false, record: true });
    expect(lines.join('\n')).toContain('could not be deleted from Twilio');
    expect(existsSync(join(dir, `scam-caller-${DAY}.mp3`))).toBe(true);
    const base = makeDeps(makeStub());
    const plain = await runLive(base.deps, { names: ['scam-caller'], dryRun: false });
    expect(r.results[0]?.verdict).toBe(plain.results[0]?.verdict);
    noSecrets(lines);
  });

  it('gives up waiting when the recording never completes, deletes nothing and says it is still in Twilio', async () => {
    const stub = makeStub({ neverReady: true });
    const dir = tempDir();
    const { deps, lines } = makeDeps(stub, { LIVE_RECORD_DIR: dir });
    await runLive(deps, { names: ['scam-caller'], dryRun: false, record: true });
    expect(stub.requests.some((q) => q.method === 'DELETE')).toBe(false);
    expect(stub.requests.some((q) => q.url.endsWith('.mp3'))).toBe(false);
    expect(lines.join('\n')).toContain('not ready');
    noSecrets(lines);
  });

  it('never overwrites a file: a second recording of the day gets -2', async () => {
    const stub = makeStub();
    const dir = tempDir();
    writeFileSync(join(dir, `scam-caller-${DAY}.mp3`), 'earlier take');
    const { deps } = makeDeps(stub, { LIVE_RECORD_DIR: dir });
    await runLive(deps, { names: ['scam-caller'], dryRun: false, record: true });
    expect(readFileSync(join(dir, `scam-caller-${DAY}.mp3`), 'utf8')).toBe('earlier take');
    expect([...readFileSync(join(dir, `scam-caller-${DAY}-2.mp3`))]).toEqual([...MP3]);
  });

  it('refuses a folder inside the repository before any request, and creates nothing', async () => {
    for (const bad of [join(process.cwd(), 'tmp-recordings-should-not-exist'), 'tmp-recordings-should-not-exist', process.cwd()]) {
      const stub = makeStub();
      const { deps, lines } = makeDeps(stub, { LIVE_RECORD_DIR: bad });
      const r = await runLive(deps, { names: ['scam-caller'], dryRun: false, record: true });
      expect(r.exitCode).toBe(2);
      expect(stub.requests).toHaveLength(0);
      expect(lines.join('\n')).toContain('inside the repository');
      expect(existsSync(join(process.cwd(), 'tmp-recordings-should-not-exist'))).toBe(false);
      noSecrets(lines);
    }
  });

  it('refuses --record without LIVE_RECORD_DIR before any request', async () => {
    const stub = makeStub();
    const { deps, lines } = makeDeps(stub);
    const r = await runLive(deps, { names: ['scam-caller'], dryRun: false, record: true });
    expect(r.exitCode).toBe(2);
    expect(stub.requests).toHaveLength(0);
    expect(lines.join('\n')).toContain('LIVE_RECORD_DIR');
  });

  it('dry run shows the two parameters, sends and writes nothing, and applies the same folder check', async () => {
    const stub = makeStub();
    const dir = tempDir();
    const { deps, lines } = makeDeps(stub, { LIVE_RECORD_DIR: dir });
    const r = await runLive(deps, { names: ['scam-caller'], dryRun: true, record: true });
    expect(r.exitCode).toBe(0);
    expect(stub.requests).toHaveLength(0);
    expect(lines.join('\n')).toContain('Record=true');
    expect(lines.join('\n')).toContain('RecordingChannels=dual');
    expect(readdirSync(dir)).toEqual([]);
    noSecrets(lines);
    const bad = makeDeps(makeStub(), { LIVE_RECORD_DIR: process.cwd() });
    const r2 = await runLive(bad.deps, { names: ['scam-caller'], dryRun: true, record: true });
    expect(r2.exitCode).toBe(2);
  });

  it('records nothing for a signed scenario, which places no call, and says so', async () => {
    const stub = makeStub();
    const dir = tempDir();
    const { deps, lines } = makeDeps(stub, { LIVE_RECORD_DIR: dir });
    await runLive(deps, { names: ['text-scam'], dryRun: false, record: true });
    expect(stub.requests.some((q) => q.url.includes('/Recordings') || q.url.endsWith('/Calls.json'))).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
    expect(lines.join('\n')).toContain('Nothing is recorded for text-scam');
  });
});
