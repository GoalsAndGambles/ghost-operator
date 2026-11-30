import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { cleanOwnerName, consentStatement } from '../../src/decoy/consent.js';
import { checkWav, CLIP_MAX_SECONDS, CONSENT_MAX_SECONDS, encodeWav, maxWavBytes } from '../../src/decoy/wav.js';
import { fakeWebm, makeWav } from '../helpers/wav-fixtures.js';

describe('WAV check (Requirement 12.3: live recordings only, in a format Twilio can Play)', () => {
  it('accepts mono 16-bit PCM at 16 kHz and at 8 kHz', () => {
    expect(checkWav(makeWav({ rate: 16000, seconds: 2 }), 'clip')).toMatchObject({ ok: true, sampleRate: 16000 });
    expect(checkWav(makeWav({ rate: 8000, seconds: 2 }), 'clip')).toMatchObject({ ok: true, sampleRate: 8000 });
  });

  it('refuses webm, junk bytes, an empty body and a truncated header', () => {
    expect(checkWav(fakeWebm(), 'clip').ok).toBe(false);
    expect(checkWav(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]), 'clip').ok).toBe(false);
    expect(checkWav(new Uint8Array(0), 'clip').ok).toBe(false);
    expect(checkWav(makeWav().subarray(0, 30), 'clip').ok).toBe(false);
    const junk = new Uint8Array(5000).map((_, i) => (i * 37) % 251);
    expect(checkWav(junk, 'clip').ok).toBe(false);
  });

  it('refuses the wrong sample rate, stereo, 8-bit and non-PCM', () => {
    expect(checkWav(makeWav({ rate: 44100 }), 'clip').ok).toBe(false);
    expect(checkWav(makeWav({ rate: 48000 }), 'clip').ok).toBe(false);
    expect(checkWav(makeWav({ channels: 2 }), 'clip').ok).toBe(false);
    expect(checkWav(makeWav({ bits: 8 }), 'clip').ok).toBe(false);
    const float = makeWav();
    new DataView(float.buffer).setUint16(20, 3, true);
    expect(checkWav(float, 'clip').ok).toBe(false);
  });

  it('refuses a clip over 8 seconds and a consent over 20 seconds, and accepts them at the limit', () => {
    expect(checkWav(makeWav({ seconds: CLIP_MAX_SECONDS }), 'clip').ok).toBe(true);
    expect(checkWav(makeWav({ seconds: CLIP_MAX_SECONDS + 0.5 }), 'clip').ok).toBe(false);
    expect(checkWav(makeWav({ seconds: 15 }), 'clip').ok).toBe(false);
    expect(checkWav(makeWav({ seconds: 15 }), 'consent').ok).toBe(true);
    expect(checkWav(makeWav({ seconds: CONSENT_MAX_SECONDS }), 'consent').ok).toBe(true);
    expect(checkWav(makeWav({ seconds: CONSENT_MAX_SECONDS + 1 }), 'consent').ok).toBe(false);
  });

  it('refuses a file larger than the cap even if its header looks right', () => {
    const big = makeWav({ seconds: 9 });
    expect(big.length).toBeGreaterThan(maxWavBytes('clip'));
    expect(checkWav(big, 'clip').ok).toBe(false);
  });

  it('refuses a recording that is too short, silent, or has inconsistent sizes', () => {
    expect(checkWav(makeWav({ seconds: 0.05 }), 'clip').ok).toBe(false);
    expect(checkWav(makeWav({ silent: true }), 'clip').ok).toBe(false);
    const lying = makeWav();
    new DataView(lying.buffer).setUint32(40, 100, true);
    expect(checkWav(lying, 'clip').ok).toBe(false);
    const extra = new Uint8Array([...makeWav(), 1, 2, 3, 4]);
    expect(checkWav(extra, 'clip').ok).toBe(false);
  });

  it('property: arbitrary bytes are never accepted unless they are a valid WAV', () => {
    fc.assert(fc.property(fc.uint8Array({ minLength: 0, maxLength: 300 }), (bytes) => {
      expect(checkWav(bytes, 'clip').ok).toBe(false);
    }));
  });

  it('property: what the browser encoder produces always passes the server check, at any input rate', () => {
    fc.assert(
      fc.property(fc.constantFrom(8000, 16000, 22050, 44100, 48000), fc.double({ min: 0.5, max: 12, noNaN: true }), fc.constantFrom<'clip' | 'consent'>('clip', 'consent'), (rate, secs, kind) => {
        const n = Math.floor(rate * secs);
        const samples = new Float32Array(n).map((_, i) => 0.5 * Math.sin(i / 7));
        const limit = kind === 'clip' ? CLIP_MAX_SECONDS : CONSENT_MAX_SECONDS;
        const wav = encodeWav(samples, rate, limit);
        const checked = checkWav(wav, kind);
        expect(checked.ok).toBe(true);
        if (checked.ok) {
          expect(checked.sampleRate).toBe(16000);
          expect(checked.seconds).toBeLessThanOrEqual(limit);
        }
      }),
      { numRuns: 60 },
    );
  });

  it('encodes clipping input without overflow', () => {
    const wav = encodeWav(new Float32Array(16000).fill(5), 16000, 8);
    const v = new DataView(wav.buffer);
    expect(v.getInt16(44, true)).toBe(0x7fff);
    expect(checkWav(wav, 'clip').ok).toBe(true);
  });
});

describe('consent statement', () => {
  it('fills in the owner name in the exact product wording', () => {
    expect(consentStatement('Ada Lovelace')).toBe('I, Ada Lovelace, agree that Ghost Operator may use my recorded voice to answer calls for me.');
  });

  it('accepts ordinary names and refuses empty, numbers, symbols and long names', () => {
    expect(cleanOwnerName("  Mary-Anne  O'Neil ")).toBe("Mary-Anne O'Neil");
    expect(cleanOwnerName('José Núñez')).toBe('José Núñez');
    for (const bad of ['', '   ', 'A1', '<b>x</b>', 'Bob; DROP', 'x'.repeat(61), 42, undefined, null]) expect(cleanOwnerName(bad)).toBeUndefined();
  });
});
