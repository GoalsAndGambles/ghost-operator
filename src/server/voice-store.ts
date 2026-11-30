// Storage for the owner's consent recording and voice clips (task 13.1).
// With no directory the store lives in memory (tests and the simulator). With a
// directory (VOICE_DATA_DIR, default data/voice) it keeps plain files there:
//
//   consent.json   who agreed, the statement, and the date
//   consent.wav    the spoken consent
//   clips/<id>.wav one file per clip id
//
// The directory is outside the repo's tracked files (data/voice is ignored).
// Delete-all is synchronous: when it returns, no consent and no clip is left,
// so mimic mode is off at once (Requirement 12.4).

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface ConsentRecord {
  readonly name: string;
  readonly statement: string;
  readonly recordedAt: number;
  readonly seconds: number;
}

export const CLIP_ID = /^[a-z0-9-]{1,40}$/;

export interface VoiceStore {
  consent(): ConsentRecord | undefined;
  saveConsent(record: ConsentRecord, wav: Uint8Array): void;
  hasClip(id: string): boolean;
  clip(id: string): Uint8Array | undefined;
  // Refused (false) when there is no consent record.
  saveClip(id: string, wav: Uint8Array): boolean;
  clipIds(): string[];
  deleteAll(): void;
}

function isConsent(v: unknown): v is ConsentRecord {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return typeof r['name'] === 'string' && typeof r['statement'] === 'string' && typeof r['recordedAt'] === 'number' && typeof r['seconds'] === 'number';
}

export function createMemoryVoiceStore(): VoiceStore {
  let consent: ConsentRecord | undefined;
  const clips = new Map<string, Uint8Array>();
  return {
    consent: () => consent,
    saveConsent(record) {
      consent = record;
    },
    hasClip: (id) => consent !== undefined && clips.has(id),
    clip: (id) => (consent === undefined ? undefined : clips.get(id)),
    saveClip(id, wav) {
      if (consent === undefined || !CLIP_ID.test(id)) return false;
      clips.set(id, new Uint8Array(wav));
      return true;
    },
    clipIds: () => (consent === undefined ? [] : [...clips.keys()]),
    deleteAll() {
      consent = undefined;
      clips.clear();
    },
  };
}

function writeAtomic(file: string, data: Uint8Array | string): void {
  const tmp = file + '.tmp';
  writeFileSync(tmp, data);
  renameSync(tmp, file);
}

export function createFileVoiceStore(dir: string): VoiceStore {
  const clipsDir = join(dir, 'clips');
  const consentJson = join(dir, 'consent.json');
  const consentWav = join(dir, 'consent.wav');
  const clipFile = (id: string): string => join(clipsDir, id + '.wav');

  function consent(): ConsentRecord | undefined {
    // Consent counts only when both its record and its recording are on disk.
    if (!existsSync(consentJson) || !existsSync(consentWav)) return undefined;
    try {
      const parsed: unknown = JSON.parse(readFileSync(consentJson, 'utf8'));
      return isConsent(parsed) ? parsed : undefined;
    } catch {
      return undefined;
    }
  }

  return {
    consent,
    saveConsent(record, wav) {
      mkdirSync(dir, { recursive: true });
      writeAtomic(consentWav, wav);
      writeAtomic(consentJson, JSON.stringify(record));
    },
    hasClip: (id) => CLIP_ID.test(id) && consent() !== undefined && existsSync(clipFile(id)),
    clip(id) {
      if (!CLIP_ID.test(id) || consent() === undefined || !existsSync(clipFile(id))) return undefined;
      return new Uint8Array(readFileSync(clipFile(id)));
    },
    saveClip(id, wav) {
      if (!CLIP_ID.test(id) || consent() === undefined) return false;
      mkdirSync(clipsDir, { recursive: true });
      writeAtomic(clipFile(id), wav);
      return true;
    },
    clipIds() {
      if (consent() === undefined || !existsSync(clipsDir)) return [];
      return readdirSync(clipsDir).filter((f) => f.endsWith('.wav')).map((f) => f.slice(0, -4)).filter((id) => CLIP_ID.test(id));
    },
    deleteAll() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
