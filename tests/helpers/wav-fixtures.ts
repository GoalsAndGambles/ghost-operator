// Hand-built WAV bytes for the voice tests. Written separately from src/decoy/wav.ts
// so the encoder and the checker are not only tested against each other.

export interface WavOptions {
  readonly rate?: number;
  readonly seconds?: number;
  readonly channels?: number;
  readonly bits?: number;
  readonly silent?: boolean;
}

export function makeWav(opts: WavOptions = {}): Uint8Array {
  const rate = opts.rate ?? 16000;
  const seconds = opts.seconds ?? 1;
  const channels = opts.channels ?? 1;
  const bits = opts.bits ?? 16;
  const frames = Math.round(rate * seconds);
  const dataBytes = frames * channels * (bits / 8);
  const out = new Uint8Array(44 + dataBytes);
  const v = new DataView(out.buffer);
  const tag = (at: number, s: string): void => {
    for (let i = 0; i < 4; i += 1) out[at + i] = s.charCodeAt(i);
  };
  tag(0, 'RIFF');
  v.setUint32(4, 36 + dataBytes, true);
  tag(8, 'WAVE');
  tag(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, channels, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * channels * (bits / 8), true);
  v.setUint16(32, channels * (bits / 8), true);
  v.setUint16(34, bits, true);
  tag(36, 'data');
  v.setUint32(40, dataBytes, true);
  if (opts.silent !== true && bits === 16) {
    for (let i = 0; i < frames * channels; i += 1) v.setInt16(44 + i * 2, Math.round(8000 * Math.sin(i / 20)), true);
  }
  return out;
}

// The first bytes of a real webm file (EBML header), then filler.
export function fakeWebm(): Uint8Array {
  const out = new Uint8Array(4000);
  out.set([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]);
  return out;
}
