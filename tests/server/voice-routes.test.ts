import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadStallBank } from '../../src/decoy/stall-load.js';
import { CLIP_URL_TTL_MS, createMimicClipUrl, signClipPath, verifyClipLink } from '../../src/server/clip-url.js';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createFileVoiceStore, createMemoryVoiceStore, type VoiceStore } from '../../src/server/voice-store.js';
import { fakeWebm, makeWav } from '../helpers/wav-fixtures.js';

const KEY = 'owner-key-for-voice-tests';
const SECRET = 'voice-link-secret-for-tests-0001';
const T0 = Date.parse('2026-11-30T15:00:00Z');
const bankResult = loadStallBank();
const bank = bankResult.ok ? bankResult.bank : { lines: [] };
const CLIP = bank.lines[0]?.clip ?? 'none';
const SESSION = 'session-for-tests-0001';
const CONFIRMED = { sessionId: SESSION, confirmedAt: T0 };
const OTHER = bank.lines[1]?.clip ?? 'none';

let running: StartedServer | undefined;
let tmp: string | undefined;
afterEach(async () => {
  if (running) await running.close();
  running = undefined;
  if (tmp !== undefined) rmSync(tmp, { recursive: true, force: true });
  tmp = undefined;
});

async function boot(opts: { store?: VoiceStore; ownerKey?: string | null; mimicOn?: boolean } = {}) {
  const clock = { now: T0 };
  const voiceStore = opts.store ?? createMemoryVoiceStore();
  running = await startServer(0, {
    linkSecret: SECRET,
    ownerKey: opts.ownerKey === null ? undefined : (opts.ownerKey ?? KEY),
    now: () => clock.now,
    stallBank: bank,
    voiceStore,
    mimicOn: opts.mimicOn ?? true,
    publicBaseUrl: 'https://ghost.example.test',
    twilioAuthToken: 'token-for-tests',
  });
  return { base: 'http://localhost:' + running.port, clock, voiceStore };
}

const auth = (key = KEY): Record<string, string> => ({ 'x-owner-key': key, 'content-type': 'audio/wav' });
const put = (base: string, path: string, body: Uint8Array, key = KEY) => fetch(base + path, { method: 'POST', headers: auth(key), body: body as unknown as BodyInit });
const consent = (base: string, body: Uint8Array = makeWav({ seconds: 3 }), name = 'Ada Lovelace') => put(base, '/api/owner/voice/consent?name=' + encodeURIComponent(name), body);
const sessionOf = async (base: string) => (await status(base)).consent?.sessionId ?? 'none';
const clipPath = (id: string, session: string, confirmed = true) => '/api/owner/voice/clip/' + id + '?session=' + encodeURIComponent(session) + (confirmed ? '&confirmed=yes' : '');
// Saves a clip the way the page does: in the current session, after the owner confirmed it.
const clip = async (base: string, id: string, body: Uint8Array) => put(base, clipPath(id, await sessionOf(base)), body);
const status = async (base: string) => (await (await fetch(base + '/api/owner/voice', { headers: auth() })).json()) as { consent: { name: string; recordedAt: number; sessionId: string } | null; lines: { clip: string; recorded: boolean }[]; mimicMode: boolean };

describe('Your voice routes need the owner key (Requirement 12.1)', () => {
  it('refuse every route without the key, with a wrong key, and when the dashboard is off', async () => {
    const { base } = await boot();
    const wav = makeWav();
    const calls: [string, string][] = [['GET', '/api/owner/voice'], ['POST', '/api/owner/voice/consent?name=Ada'], ['POST', clipPath(CLIP, 'x')], ['POST', '/api/owner/voice/delete-all']];
    for (const [method, path] of calls) {
      const none = await fetch(base + path, { method, body: method === 'POST' ? (wav as unknown as BodyInit) : undefined });
      expect(none.status, path).toBe(401);
      const wrong = await fetch(base + path, { method, headers: auth('wrong'), body: method === 'POST' ? (wav as unknown as BodyInit) : undefined });
      expect(wrong.status, path).toBe(401);
    }
  });

  it('the dashboard being off (no OWNER_KEY) refuses the voice routes too', async () => {
    const { base } = await boot({ ownerKey: null });
    expect((await fetch(base + '/api/owner/voice', { headers: auth() })).status).toBe(503);
    expect((await consent(base)).status).toBe(503);
  });

  it('a refused request stores nothing', async () => {
    const { base, voiceStore } = await boot();
    await consent(base, makeWav(), 'Ada');
    await fetch(base + '/api/owner/voice/delete-all', { method: 'POST', headers: auth('wrong') });
    expect(voiceStore.consent()?.name).toBe('Ada');
  });
});

describe('consent (Requirement 12.1)', () => {
  it('mimic has no consent until one is saved, then keeps the name, statement and date', async () => {
    const { base, clock } = await boot();
    expect((await status(base)).consent).toBeNull();
    clock.now = T0 + 5000;
    const r = await consent(base);
    expect(r.status).toBe(200);
    const s = await status(base);
    expect(s.consent).toMatchObject({ name: 'Ada Lovelace', recordedAt: T0 + 5000 });
    expect(JSON.stringify(s)).toContain('agree that Ghost Operator may use my recorded voice to answer calls for me');
  });

  it('refuses a missing or odd name, and a bad recording, and saves nothing', async () => {
    const { base, voiceStore } = await boot();
    expect((await consent(base, makeWav(), '')).status).toBe(400);
    expect((await consent(base, makeWav(), 'A1<script>')).status).toBe(400);
    expect((await consent(base, fakeWebm())).status).toBe(400);
    expect((await consent(base, makeWav({ seconds: 21 }))).status).toBe(413);
    expect(voiceStore.consent()).toBeUndefined();
  });

  it('a clip cannot be saved before consent', async () => {
    const { base, voiceStore } = await boot();
    const r = await clip(base, CLIP, makeWav());
    expect(r.status).toBe(409);
    expect(voiceStore.hasClip(CLIP)).toBe(false);
  });
});

describe('clips (Requirement 12.3)', () => {
  it('saves a valid clip for a stall bank clip id and lists it as recorded', async () => {
    const { base } = await boot();
    await consent(base);
    expect((await clip(base, CLIP, makeWav({ seconds: 2 }))).status).toBe(200);
    const s = await status(base);
    expect(s.lines.find((l) => l.clip === CLIP)?.recorded).toBe(true);
    expect(s.lines.find((l) => l.clip === OTHER)?.recorded).toBe(false);
    expect(s.lines.length).toBe(bank.lines.length);
  });

  it('refuses webm, junk, an oversize body, a wrong rate and a clip over 8 seconds, and stores nothing', async () => {
    const { base, voiceStore } = await boot();
    await consent(base);
    const path = clipPath(CLIP, await sessionOf(base));
    expect((await put(base, path, fakeWebm())).status).toBe(400);
    expect((await put(base, path, new Uint8Array(3000).map((_, i) => i % 256))).status).toBe(400);
    expect((await put(base, path, makeWav({ rate: 44100 }))).status).toBe(400);
    expect((await put(base, path, makeWav({ seconds: 8.5 }))).status).toBe(413);
    expect((await put(base, path, new Uint8Array(2_000_000))).status).toBe(413);
    expect((await put(base, path, new Uint8Array(0))).status).toBe(400);
    expect(voiceStore.hasClip(CLIP)).toBe(false);
  });

  it('refuses clip ids that are not in the stall bank, including path tricks', async () => {
    const { base, voiceStore } = await boot();
    await consent(base);
    for (const id of ['nope', 'clip-unknown', '..%2F..%2Fconsent', '..', 'consent', CLIP + 'x', CLIP.toUpperCase()]) {
      const r = await clip(base, id, makeWav());
      expect([404, 400], id).toContain(r.status);
    }
    expect(voiceStore.clipIds()).toEqual([]);
  });

  it('has no file upload form: a multipart body is just bytes and is refused', async () => {
    const { base } = await boot();
    await consent(base);
    const form = new FormData();
    form.append('file', new Blob([makeWav() as unknown as BlobPart]), 'clip.wav');
    const r = await fetch(base + clipPath(CLIP, await sessionOf(base)), { method: 'POST', headers: { 'x-owner-key': KEY }, body: form });
    expect(r.status).toBe(400);
  });
});

describe('delete-all (Requirement 12.4)', () => {
  it('removes the consent and every clip on disk at once and leaves no file behind', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'ghost-voice-'));
    const dir = join(tmp, 'voice');
    const store = createFileVoiceStore(dir);
    const { base } = await boot({ store });
    await consent(base);
    for (const l of bank.lines.slice(0, 4)) expect((await clip(base, l.clip, makeWav())).status).toBe(200);
    expect(existsSync(join(dir, 'consent.wav'))).toBe(true);
    expect(readdirSync(join(dir, 'clips')).filter((f) => f.endsWith('.wav')).length).toBe(4);

    const r = await fetch(base + '/api/owner/voice/delete-all', { method: 'POST', headers: auth() });
    expect(r.status).toBe(200);
    // Immediately, with no waiting: nothing on disk, nothing in status.
    expect(existsSync(dir)).toBe(false);
    const s = await status(base);
    expect(s.consent).toBeNull();
    expect(s.lines.every((l) => !l.recorded)).toBe(true);
    expect(store.consent()).toBeUndefined();
    expect(store.clipIds()).toEqual([]);
  });

  it('turns mimic off at once: no clip link is made and an old link stops working', async () => {
    const { base, voiceStore, clock } = await boot();
    await consent(base);
    await clip(base, CLIP, makeWav());
    const link = signClipPath(SECRET, CLIP, clock.now);
    expect((await fetch(base + link)).status).toBe(200);
    const mimic = createMimicClipUrl({ on: true, store: voiceStore, secret: SECRET, publicBaseUrl: 'https://ghost.example.test', now: () => clock.now });
    expect(mimic(CLIP)).toBeDefined();

    await fetch(base + '/api/owner/voice/delete-all', { method: 'POST', headers: auth() });
    expect(mimic(CLIP)).toBeUndefined();
    expect((await fetch(base + link)).status).toBe(404);
  });

  it('clips recorded again after a delete need a new consent first', async () => {
    const { base } = await boot();
    await consent(base);
    await clip(base, CLIP, makeWav());
    await fetch(base + '/api/owner/voice/delete-all', { method: 'POST', headers: auth() });
    expect((await clip(base, CLIP, makeWav())).status).toBe(409);
  });

  it('a file store whose consent file is removed counts as no consent, even with clips left', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'ghost-voice-'));
    const dir = join(tmp, 'voice');
    const store = createFileVoiceStore(dir);
    store.saveConsent({ name: 'Ada', statement: 's', recordedAt: T0, seconds: 1, sessionId: SESSION }, makeWav());
    expect(store.saveClip(CLIP, makeWav(), CONFIRMED)).toBe('ok');
    rmSync(join(dir, 'consent.json'));
    expect(store.consent()).toBeUndefined();
    expect(store.hasClip(CLIP)).toBe(false);
    expect(store.clip(CLIP)).toBeUndefined();
  });
});

describe('signed clip links (Requirement 12.2)', () => {
  it('serve the WAV with a good link, and are not a public listing', async () => {
    const { base, clock } = await boot();
    await consent(base);
    const wav = makeWav({ seconds: 1.5 });
    await clip(base, CLIP, wav);
    const r = await fetch(base + signClipPath(SECRET, CLIP, clock.now));
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('audio/wav');
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(wav);
    for (const p of ['/clips/', '/clips', '/clips/index.json', '/clips/' + CLIP + '.wav', '/clips/' + CLIP]) {
      expect((await fetch(base + p)).status, p).toBe(404);
    }
    expect(JSON.stringify(await status(base))).not.toContain('sig=');
  });

  it('expire', async () => {
    const { base, clock } = await boot();
    await consent(base);
    await clip(base, CLIP, makeWav());
    const link = signClipPath(SECRET, CLIP, clock.now);
    clock.now += CLIP_URL_TTL_MS - 1;
    expect((await fetch(base + link)).status).toBe(200);
    clock.now += 1;
    expect((await fetch(base + link)).status).toBe(404);
  });

  it('fail when any part is changed, or signed with another secret, or for another clip', async () => {
    const { base, clock } = await boot();
    await consent(base);
    await clip(base, CLIP, makeWav());
    await clip(base, OTHER, makeWav());
    const good = signClipPath(SECRET, CLIP, clock.now);
    const u = new URL(base + good);
    const exp = Number(u.searchParams.get('exp'));
    const sig = u.searchParams.get('sig') ?? '';
    const variants = [
      good.replace(CLIP, OTHER),
      good.replace('exp=' + String(exp), 'exp=' + String(exp + 100000)),
      good.replace('sig=' + sig, 'sig=' + sig.slice(0, -2) + (sig.endsWith('AA') ? 'BB' : 'AA')),
      good.replace(/&sig=.*/, ''),
      good.replace(/\?.*/, ''),
      signClipPath('another-secret', CLIP, clock.now),
    ];
    for (const v of variants) expect((await fetch(base + v)).status, v).toBe(404);
    expect((await fetch(base + good)).status).toBe(200);
  });

  it('verifyClipLink is strict about the id, the expiry and the signature', () => {
    const link = signClipPath(SECRET, CLIP, T0);
    const url = new URL('https://x.test' + link);
    expect(verifyClipLink(SECRET, url.pathname, url.searchParams, T0)).toEqual({ ok: true, id: CLIP });
    expect(verifyClipLink(SECRET, url.pathname, url.searchParams, T0 + CLIP_URL_TTL_MS).ok).toBe(false);
    expect(verifyClipLink(SECRET, '/clips/../x.wav', url.searchParams, T0).ok).toBe(false);
    expect(verifyClipLink(SECRET, '/other/' + CLIP + '.wav', url.searchParams, T0).ok).toBe(false);
    expect(verifyClipLink(SECRET, url.pathname, new URLSearchParams({ exp: 'abc', sig: 'x' }), T0).ok).toBe(false);
  });

  it('the same clip gets a different link each time it is asked for after the clock moves', () => {
    const store = createMemoryVoiceStore();
    store.saveConsent({ name: 'Ada', statement: 's', recordedAt: T0, seconds: 1, sessionId: SESSION }, makeWav());
    store.saveClip(CLIP, makeWav(), CONFIRMED);
    const mimic = (now: number) => createMimicClipUrl({ on: true, store, secret: SECRET, publicBaseUrl: 'https://ghost.example.test/', now: () => now })(CLIP);
    const a = mimic(T0);
    const b = mimic(T0 + 1000);
    expect(a).toMatch(/^https:\/\/ghost\.example\.test\/clips\/clip-[a-z-]+\.wav\?exp=\d+&sig=[A-Za-z0-9_-]+$/);
    expect(a).not.toBe(b);
  });
});

describe('the mimic gate (Requirement 12.2 and 12.5)', () => {
  it('gives a link only with mimic on, consent, the clip, and a public base URL', () => {
    const store = createMemoryVoiceStore();
    const make = (on: boolean, base: string | undefined) => createMimicClipUrl({ on, store, secret: SECRET, publicBaseUrl: base, now: () => T0 });
    const base = 'https://ghost.example.test';
    expect(make(true, base)(CLIP)).toBeUndefined();
    store.saveConsent({ name: 'Ada', statement: 's', recordedAt: T0, seconds: 1, sessionId: SESSION }, makeWav());
    expect(make(true, base)(CLIP)).toBeUndefined();
    store.saveClip(CLIP, makeWav(), CONFIRMED);
    expect(make(false, base)(CLIP)).toBeUndefined();
    expect(make(true, undefined)(CLIP)).toBeUndefined();
    expect(make(true, '')(CLIP)).toBeUndefined();
    expect(make(true, base)(OTHER)).toBeUndefined();
    expect(make(true, base)(CLIP)).toBeDefined();
  });
});

describe('voice session and confirmation (Requirement 12)', () => {
  it('refuses a clip with a missing, wrong or old session id, and stores nothing', async () => {
    const { base, voiceStore } = await boot();
    await consent(base);
    const real = await sessionOf(base);
    expect(real).not.toBe('none');
    for (const path of ['/api/owner/voice/clip/' + CLIP + '?confirmed=yes', clipPath(CLIP, ''), clipPath(CLIP, 'wrong-session'), clipPath(CLIP, real + 'x'), clipPath(CLIP, real.slice(1))]) {
      expect((await put(base, path, makeWav())).status, path).toBe(409);
    }
    expect(voiceStore.clipIds()).toEqual([]);
    await consent(base);
    expect(await sessionOf(base)).not.toBe(real);
    expect((await put(base, clipPath(CLIP, real), makeWav())).status).toBe(409);
    expect(voiceStore.clipIds()).toEqual([]);
  });

  it('refuses a clip the owner did not confirm', async () => {
    const { base, voiceStore } = await boot();
    await consent(base);
    const session = await sessionOf(base);
    expect((await put(base, clipPath(CLIP, session, false), makeWav())).status).toBe(400);
    expect((await put(base, clipPath(CLIP, session) .replace('yes', 'no'), makeWav())).status).toBe(400);
    expect(voiceStore.clipIds()).toEqual([]);
  });

  it('stores the confirmation time with the clip, and the session id is new for every consent', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'ghost-voice-'));
    const dir = join(tmp, 'voice');
    const { base, clock } = await boot({ store: createFileVoiceStore(dir) });
    await consent(base);
    clock.now = T0 + 7000;
    expect((await clip(base, CLIP, makeWav())).status).toBe(200);
    const meta = JSON.parse(readFileSync(join(dir, 'clips', CLIP + '.json'), 'utf8')) as { sessionId: string; confirmedAt: number };
    expect(meta.confirmedAt).toBe(T0 + 7000);
    expect(meta.sessionId).toBe(await sessionOf(base));
    const ids = new Set<string>();
    for (let i = 0; i < 5; i++) {
      await consent(base);
      ids.add(await sessionOf(base));
    }
    expect(ids.size).toBe(5);
  });

  it('a new consent removes every clip of the old session, in memory and on disk', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'ghost-voice-'));
    const dir = join(tmp, 'voice');
    const store = createFileVoiceStore(dir);
    const { base, clock } = await boot({ store });
    await consent(base);
    for (const l of bank.lines.slice(0, 3)) await clip(base, l.clip, makeWav());
    const link = signClipPath(SECRET, CLIP, clock.now);
    expect((await fetch(base + link)).status).toBe(200);
    expect(store.clipIds().length).toBe(3);

    expect((await consent(base, makeWav(), 'Grace Hopper')).status).toBe(200);
    expect(store.clipIds()).toEqual([]);
    expect(existsSync(join(dir, 'clips'))).toBe(false);
    expect((await status(base)).lines.every((l) => !l.recorded)).toBe(true);
    expect((await fetch(base + link)).status).toBe(404);
  });

  it('a clip in the right session that was never confirmed is not playable, and a clip file with no session record is not either', async () => {
    tmp = mkdtempSync(join(tmpdir(), 'ghost-voice-'));
    const dir = join(tmp, 'voice');
    const store = createFileVoiceStore(dir);
    store.saveConsent({ name: 'Ada', statement: 's', recordedAt: T0, seconds: 1, sessionId: SESSION }, makeWav());
    expect(store.saveClip(CLIP, makeWav(), { sessionId: SESSION })).toBe('ok');
    expect(store.hasClip(CLIP)).toBe(false);
    expect(store.clip(CLIP)).toBeUndefined();
    expect(store.clipIds()).toEqual([]);
    writeFileSync(join(dir, 'clips', OTHER + '.wav'), makeWav());
    expect(store.hasClip(OTHER)).toBe(false);
    expect(store.saveClip(OTHER, makeWav(), { sessionId: 'another', confirmedAt: T0 })).toBe('wrong-session');
    expect(store.saveClip(CLIP, makeWav(), CONFIRMED)).toBe('ok');
    expect(store.hasClip(CLIP)).toBe(true);
  });

  it('a consent saved before sessions existed counts as no consent', () => {
    tmp = mkdtempSync(join(tmpdir(), 'ghost-voice-'));
    const dir = join(tmp, 'voice');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'consent.json'), JSON.stringify({ name: 'Ada', statement: 's', recordedAt: T0, seconds: 1 }));
    writeFileSync(join(dir, 'consent.wav'), makeWav());
    expect(createFileVoiceStore(dir).consent()).toBeUndefined();
  });

  it('the mimic gate gives no link for an unconfirmed or old-session clip, and a link for a confirmed one', () => {
    const store = createMemoryVoiceStore();
    const gate = createMimicClipUrl({ on: true, store, secret: SECRET, publicBaseUrl: 'https://ghost.example.test', now: () => T0 });
    store.saveConsent({ name: 'Ada', statement: 's', recordedAt: T0, seconds: 1, sessionId: SESSION }, makeWav());
    store.saveClip(CLIP, makeWav(), { sessionId: SESSION });
    expect(gate(CLIP)).toBeUndefined();
    store.saveClip(CLIP, makeWav(), CONFIRMED);
    expect(gate(CLIP)).toMatch(/\/clips\/.+\.wav\?exp=\d+&sig=/);
    store.saveConsent({ name: 'Ada', statement: 's', recordedAt: T0, seconds: 1, sessionId: 'newer' }, makeWav());
    expect(gate(CLIP)).toBeUndefined();
  });
});