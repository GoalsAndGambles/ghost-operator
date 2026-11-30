// WAV encoding and checking for the owner's recorded voice (task 13.1,
// Requirements 12.1 and 12.3). Pure: no I/O, no Node imports, so the owner page
// in the browser and the server use the same code.
//
// Twilio Play does not accept webm or opus, so the page encodes what the
// microphone heard as mono 16-bit PCM WAV at 16 kHz. The server accepts only
// that exact shape (the plain 44 byte header, 8 or 16 kHz), so a file of any
// other kind, and any extra chunk, is refused.

export const WAV_HEADER_BYTES = 44;
export const OUTPUT_RATE = 16000;
export const ALLOWED_RATES: readonly number[] = [8000, 16000];
export const CLIP_MAX_SECONDS = 8;
export const CONSENT_MAX_SECONDS = 20;
// Shorter than this is a click or a mistake, not a phrase.
export const MIN_SECONDS = 0.2;

export type WavKind = 'clip' | 'consent';

export function maxSeconds(kind: WavKind): number {
  return kind === 'clip' ? CLIP_MAX_SECONDS : CONSENT_MAX_SECONDS;
}

// The largest file the server will read for this kind (header plus audio at 16 kHz).
export function maxWavBytes(kind: WavKind): number {
  return WAV_HEADER_BYTES + maxSeconds(kind) * OUTPUT_RATE * 2;
}

export type WavCheck =
  | { readonly ok: true; readonly sampleRate: number; readonly seconds: number }
  | { readonly ok: false; readonly error: string };

const bad = (error: string): WavCheck => ({ ok: false, error });

function tag(b: Uint8Array, at: number): string {
  return String.fromCharCode(b[at] ?? 0, b[at + 1] ?? 0, b[at + 2] ?? 0, b[at + 3] ?? 0);
}

export function checkWav(bytes: Uint8Array, kind: WavKind): WavCheck {
  if (bytes.length < WAV_HEADER_BYTES) return bad('That is not a WAV recording.');
  if (bytes.length > maxWavBytes(kind)) return bad('That recording is too long. The limit is ' + String(maxSeconds(kind)) + ' seconds.');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (tag(bytes, 0) !== 'RIFF' || tag(bytes, 8) !== 'WAVE' || tag(bytes, 12) !== 'fmt ' || tag(bytes, 36) !== 'data') {
    return bad('That is not a WAV recording.');
  }
  if (v.getUint32(4, true) !== bytes.length - 8) return bad('That WAV recording is damaged.');
  if (v.getUint32(16, true) !== 16 || v.getUint16(20, true) !== 1) return bad('The recording must be plain 16-bit PCM.');
  if (v.getUint16(22, true) !== 1) return bad('The recording must be mono.');
  const rate = v.getUint32(24, true);
  if (!ALLOWED_RATES.includes(rate)) return bad('The recording must be 8 kHz or 16 kHz.');
  if (v.getUint16(34, true) !== 16 || v.getUint16(32, true) !== 2 || v.getUint32(28, true) !== rate * 2) {
    return bad('The recording must be 16-bit.');
  }
  const dataBytes = v.getUint32(40, true);
  if (dataBytes !== bytes.length - WAV_HEADER_BYTES || dataBytes % 2 !== 0) return bad('That WAV recording is damaged.');
  const seconds = dataBytes / 2 / rate;
  if (seconds < MIN_SECONDS) return bad('That recording is too short.');
  if (seconds > maxSeconds(kind) + 1e-9) return bad('That recording is too long. The limit is ' + String(maxSeconds(kind)) + ' seconds.');
  let loud = false;
  for (let i = WAV_HEADER_BYTES; i + 1 < bytes.length; i += 2) {
    if (v.getInt16(i, true) !== 0) {
      loud = true;
      break;
    }
  }
  if (!loud) return bad('That recording is silent. Check the microphone.');
  return { ok: true, sampleRate: rate, seconds };
}

// Turn microphone samples (floats from -1 to 1 at inputRate) into a 16 kHz mono
// 16-bit WAV. Going down in rate averages the source samples under each output
// sample, which is a plain low-pass and avoids harsh aliasing.
export function encodeWav(samples: Float32Array, inputRate: number, maxSecs: number): Uint8Array {
  const ratio = inputRate / OUTPUT_RATE;
  const wanted = Math.floor(samples.length / ratio);
  const count = Math.max(0, Math.min(wanted, Math.floor(maxSecs * OUTPUT_RATE)));
  const out = new Uint8Array(WAV_HEADER_BYTES + count * 2);
  const v = new DataView(out.buffer);
  const put = (at: number, s: string): void => {
    for (let i = 0; i < 4; i += 1) out[at + i] = s.charCodeAt(i);
  };
  put(0, 'RIFF');
  v.setUint32(4, out.length - 8, true);
  put(8, 'WAVE');
  put(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, OUTPUT_RATE, true);
  v.setUint32(28, OUTPUT_RATE * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  put(36, 'data');
  v.setUint32(40, count * 2, true);
  for (let i = 0; i < count; i += 1) {
    const from = Math.floor(i * ratio);
    const to = Math.max(from + 1, Math.min(samples.length, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = from; j < to; j += 1) sum += samples[j] ?? 0;
    const f = Math.max(-1, Math.min(1, sum / (to - from)));
    v.setInt16(WAV_HEADER_BYTES + i * 2, Math.round(f < 0 ? f * 0x8000 : f * 0x7fff), true);
  }
  return out;
}
