import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { loadStallBank } from '../../src/decoy/stall-load.js';
import { CLIP_URL_TTL_MS } from '../../src/server/clip-url.js';
import { createMemoryVoiceStore, type VoiceStore } from '../../src/server/voice-store.js';
import { OWNER, Phone, find, runInterview, spoken, startHarness, type Harness, type HarnessOptions } from '../helpers/voice-sim.js';
import { makeWav } from '../helpers/wav-fixtures.js';

let h: Harness | undefined;
afterEach(async () => {
  if (h !== undefined) await h.close();
  h = undefined;
});

const SCAMMER = '+14155550123';
const PRESSURE = { target: 'The owner', reason: 'You must pay with gift cards today or you will be arrested', source: 'Our records', callback: 'no' };
const CALM = { ...PRESSURE, reason: 'I am calling about a dentist appointment on Friday' };
const flagged = async (n: string) => ({ number: n, flagged: true, installs: 4, categories: ['simulated'], areaCode: '415', simulated: true });
const bankResult = loadStallBank();
const bank = bankResult.ok ? bankResult.bank : { lines: [] };
const WAV = makeWav({ seconds: 1 });

function voiceWith(opts: { consent: boolean; clips: readonly string[] }): VoiceStore {
  const store = createMemoryVoiceStore();
  if (opts.consent) store.saveConsent({ name: 'Ada Lovelace', statement: 'consent', recordedAt: 1, seconds: 3, sessionId: 'sess-1' }, makeWav({ seconds: 3 }));
  for (const c of opts.clips) store.saveClip(c, WAV, { sessionId: 'sess-1', confirmedAt: 2 });
  return store;
}
const allClips = bank.lines.map((l) => l.clip);

function opts(extra: HarnessOptions): HarnessOptions {
  return { networkSource: flagged, telephony: { ownerNumber: OWNER, decoyOn: true }, ...extra };
}

async function decoyCall(extra: HarnessOptions, answers = PRESSURE) {
  h = await startHarness(opts(extra));
  const phone = new Phone(h, SCAMMER);
  const run = await runInterview(phone, answers);
  return { phone, run, harness: h };
}

const playUrls = (xml: string): string[] => find(xml, 'Play').map((n) => n.text);

describe('13.2 owner clips play in decoy mode only with consent (Requirements 12.2 and 12.5)', () => {
  it('with mimic on, consent and the clips, every decoy line is a Play of a signed clip, and the end line too', async () => {
    const { phone, run, harness } = await decoyCall({ mimicOn: true, voiceStore: voiceWith({ consent: true, clips: allClips }) });
    const turns = [run.final, await phone.step('decoy-turn', { SpeechResult: 'hello?' }), await phone.step('decoy-turn', { SpeechResult: 'send money' })];
    for (const xml of turns) {
      const urls = playUrls(xml);
      expect(urls).toHaveLength(1);
      expect(urls[0]).toMatch(/^https:\/\/ghost\.example\.test\/clips\/clip-[a-z-]+\.wav\?exp=\d+&sig=[A-Za-z0-9_-]+$/);
      // The line is spoken by the owner's clip, not also read by the plain voice.
      expect(spoken(xml)).toEqual([]);
    }
    const end = await phone.step('decoy-turn', {}, { stop: 'time_limit' });
    expect(playUrls(end)).toHaveLength(1);
    expect(end).toContain('<Hangup/>');

    // Twilio can fetch the link and gets the WAV the owner recorded.
    const u = new URL(playUrls(turns[0] ?? '')[0] ?? '');
    const r = await fetch('http://127.0.0.1:' + String(harness.server.port) + u.pathname + u.search);
    expect(r.status).toBe(200);
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(WAV);
    // The link stops working after it expires.
    harness.clock.now += CLIP_URL_TTL_MS + 1;
    expect((await fetch('http://127.0.0.1:' + String(harness.server.port) + u.pathname + u.search)).status).toBe(404);
  });

  it('with no consent record, the decoy speaks in the plain voice (Say)', async () => {
    const { phone, run } = await decoyCall({ mimicOn: true, voiceStore: voiceWith({ consent: false, clips: allClips }) });
    for (const xml of [run.final, await phone.step('decoy-turn', { SpeechResult: 'hello?' })]) {
      expect(playUrls(xml)).toEqual([]);
      expect(spoken(xml).length).toBe(1);
    }
  });

  it('with MIMIC_MODE off, consent and clips are not used', async () => {
    const { phone, run } = await decoyCall({ mimicOn: false, voiceStore: voiceWith({ consent: true, clips: allClips }) });
    for (const xml of [run.final, await phone.step('decoy-turn', { SpeechResult: 'hello?' })]) {
      expect(playUrls(xml)).toEqual([]);
      expect(spoken(xml).length).toBe(1);
    }
  });

  it('a line with no recorded clip is read in the plain voice, and a line with a clip is played', async () => {
    const first = bank.lines.filter((l) => l.intent === 'stall').map((l) => l.clip);
    const { phone, run } = await decoyCall({ mimicOn: true, voiceStore: voiceWith({ consent: true, clips: first }) });
    expect(playUrls(run.final)).toHaveLength(1);
    const second = await phone.step('decoy-turn', { SpeechResult: 'hello?' });
    expect(playUrls(second)).toEqual([]);
    expect(spoken(second).length).toBe(1);
  });

  it('deleting the voice mid-call stops every Play at once', async () => {
    const store = voiceWith({ consent: true, clips: allClips });
    const { phone, run } = await decoyCall({ mimicOn: true, voiceStore: store });
    expect(playUrls(run.final)).toHaveLength(1);
    store.deleteAll();
    for (let i = 0; i < 4; i += 1) {
      const xml = await phone.step('decoy-turn', { SpeechResult: 'still there?' });
      expect(playUrls(xml)).toEqual([]);
      expect(spoken(xml).length).toBe(1);
    }
  });

  it('an unconfirmed clip never produces a Play on a live decoy call, in any line', async () => {
    const store = createMemoryVoiceStore();
    store.saveConsent({ name: 'Ada Lovelace', statement: 'consent', recordedAt: 1, seconds: 3, sessionId: 'sess-1' }, makeWav({ seconds: 3 }));
    for (const c of allClips) store.saveClip(c, WAV, { sessionId: 'sess-1' });
    const { phone, run } = await decoyCall({ mimicOn: true, voiceStore: store });
    for (const xml of [run.final, await phone.step('decoy-turn', { SpeechResult: 'hello?' }), await phone.step('decoy-turn', {}, { stop: 'time_limit' })]) {
      expect(playUrls(xml)).toEqual([]);
      expect(xml).not.toContain('/clips/');
    }
  });

  it('a confirmed clip in the consent session plays, and after a new consent the old clips do not', async () => {
    const store = voiceWith({ consent: true, clips: allClips });
    const { phone, run } = await decoyCall({ mimicOn: true, voiceStore: store });
    expect(playUrls(run.final)).toHaveLength(1);
    store.saveConsent({ name: 'Ada Lovelace', statement: 'consent', recordedAt: 5, seconds: 3, sessionId: 'sess-2' }, makeWav({ seconds: 3 }));
    const xml = await phone.step('decoy-turn', { SpeechResult: 'still there?' });
    expect(playUrls(xml)).toEqual([]);
    expect(spoken(xml).length).toBe(1);
  });
  it('with no PUBLIC_BASE_URL a clip link cannot be made, so there is no Play', async () => {
    // The voice webhooks need the base URL, so this is covered by the gate function itself.
    const { createMimicClipUrl } = await import('../../src/server/clip-url.js');
    const store = voiceWith({ consent: true, clips: allClips });
    expect(createMimicClipUrl({ on: true, store, secret: 's', publicBaseUrl: undefined, now: () => 1 })(allClips[0] ?? '')).toBeUndefined();
  });

  it('property: with no consent record, no decoy call ever gets a Play, whatever else is set or said', async () => {
    await fc.assert(
      fc.asyncProperty(fc.boolean(), fc.subarray(allClips), fc.array(fc.string({ maxLength: 40 }), { minLength: 1, maxLength: 5 }), async (mimicOn, clips, said) => {
        const store = voiceWith({ consent: false, clips });
        const { phone, run } = await decoyCall({ mimicOn, voiceStore: store });
        const xmls = [run.final];
        for (const s of said) xmls.push(await phone.step('decoy-turn', { SpeechResult: s }));
        xmls.push(await phone.step('decoy-turn', {}, { stop: 'time_limit' }));
        for (const xml of xmls) {
          expect(playUrls(xml)).toEqual([]);
          expect(xml).not.toContain('/clips/');
        }
        expect(store.clipIds()).toEqual([]);
        await h?.close();
        h = undefined;
      }),
      { numRuns: 12 },
    );
  });

  it('property: with consent but mimic mode off, no decoy call ever gets a Play', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.string({ maxLength: 40 }), { minLength: 1, maxLength: 4 }), async (said) => {
        const { phone, run } = await decoyCall({ mimicOn: false, voiceStore: voiceWith({ consent: true, clips: allClips }) });
        const xmls = [run.final];
        for (const s of said) xmls.push(await phone.step('decoy-turn', { SpeechResult: s }));
        for (const xml of xmls) expect(playUrls(xml)).toEqual([]);
        await h?.close();
        h = undefined;
      }),
      { numRuns: 8 },
    );
  });
});

describe('13.2 owner clips are never played outside decoy mode', () => {
  const full = (): HarnessOptions => ({ mimicOn: true, voiceStore: voiceWith({ consent: true, clips: allClips }) });

  it('a calm unknown caller with a network flag is screened and held, with no clip anywhere', async () => {
    h = await startHarness(opts(full()));
    const phone = new Phone(h, SCAMMER);
    const run = await runInterview(phone, CALM);
    for (const xml of [...run.xmls, run.final]) {
      expect(playUrls(xml)).toEqual([]);
      expect(xml).not.toContain('/clips/');
    }
  });

  it('a scam call with decoy mode off is not decoyed and hears no clip', async () => {
    h = await startHarness({ ...opts(full()), telephony: { ownerNumber: OWNER, decoyOn: false } });
    const phone = new Phone(h, SCAMMER);
    const run = await runInterview(phone, PRESSURE);
    for (const xml of [...run.xmls, run.final]) expect(xml).not.toContain('/clips/');
    expect(h.store.get().calls[phone.callId]?.decoy).toBeUndefined();
  });

  it('an allow-listed caller, and a blocked caller, hear no clip', async () => {
    h = await startHarness({ ...opts(full()), allow: [SCAMMER] });
    const a = new Phone(h, SCAMMER);
    expect(await a.ring()).not.toContain('/clips/');
    await h.close();
    h = await startHarness({ ...opts(full()), block: [SCAMMER] });
    const b = new Phone(h, SCAMMER);
    expect(await b.ring()).not.toContain('/clips/');
  });

  it('the clip route is the only place clips are built: the flow uses it only for decoy lines', async () => {
    const { readFileSync } = await import('node:fs');
    const flow = readFileSync('src/telephony/flow.ts', 'utf8');
    expect([...flow.matchAll(/mimicClipUrl\??\.\(/g)]).toHaveLength(1);
    expect([...flow.matchAll(/speakLine\(/g)].length).toBe(3);
    const fn = flow.slice(flow.indexOf('function decoyLineVerbs'), flow.indexOf('function saveDecoy'));
    expect(fn).toContain('speakLine(line)');
    const end = flow.slice(flow.indexOf('function endDecoy'), flow.indexOf('function decoyTurn'));
    expect(end).toContain('speakLine(line)');
  });
});
