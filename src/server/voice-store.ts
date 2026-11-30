// Storage for the owner's consent recording and voice clips (task 13.1).
// With no directory the store lives in memory (tests and the simulator). With a
// directory (VOICE_DATA_DIR, default data/voice) it keeps plain files there:
//
//   consent.json   who agreed, the statement, and the date
//   consent.wav    the spoken consent
//   clips/<id>.wav one file per clip id
//   clips/<id>.json the voice session id and the time the owner confirmed the clip
//
// Each consent starts a voice session (a random id kept in consent.json). A clip
// belongs to the session it was saved in and counts only when the owner also
// confirmed it after listening back. Saving a new consent removes every clip.
// This ties clips to the consent and to the owner's confirmation. It is not
// speaker verification and does not prove who is speaking.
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
  // Random id of the voice session this consent started.
  readonly sessionId: string;
}

export interface ClipMeta {
  readonly sessionId: string;
  // When the owner confirmed the clip after listening back. Missing means unconfirmed.
  readonly confirmedAt?: number;
}

export type SaveClipResult = 'ok' | 'no-consent' | 'wrong-session';

export const CLIP_ID = /^[a-z0-9-]{1,40}$/;

export interface VoiceStore {
  consent(): ConsentRecord | undefined;
  saveConsent(record: ConsentRecord, wav: Uint8Array): void;
  // hasClip, clip and clipIds list only playable clips: consent on file, the clip
  // in the consent's session, and confirmed by the owner.
  hasClip(id: string): boolean;
  clip(id: string): Uint8Array | undefined;
  // Refused when there is no consent or the session id is not the consent's.
  saveClip(id: string, wav: Uint8Array, meta: ClipMeta): SaveClipResult;
  clipIds(): string[];
  deleteAll(): void;
}

function isConsent(v: unknown): v is ConsentRecord {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return typeof r['name'] === 'string' && typeof r['statement'] === 'string' && typeof r['recordedAt'] === 'number' && typeof r['seconds'] === 'number' && typeof r['sessionId'] === 'string' && r['sessionId'] !== '';
}

function playable(consent: ConsentRecord | undefined, meta: ClipMeta | undefined): boolean {
  return consent !== undefined && meta !== undefined && meta.sessionId === consent.sessionId && typeof meta.confirmedAt === 'number';
}

function isMeta(v: unknown): v is ClipMeta {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return typeof r['sessionId'] === 'string' && (r['confirmedAt'] === undefined || typeof r['confirmedAt'] === 'number');
}

export function createMemoryVoiceStore(): VoiceStore {
  let consent: ConsentRecord | undefined;
  const clips = new Map<string, { wav: Uint8Array; meta: ClipMeta }>();
  const ok = (id: string): boolean => playable(consent, clips.get(id)?.meta);
  return {
    consent: () => consent,
    saveConsent(record) {
      clips.clear();
      consent = record;
    },
    hasClip: ok,
    clip: (id) => (ok(id) ? clips.get(id)?.wav : undefined),
    saveClip(id, wav, meta) {
      if (consent === undefined || !CLIP_ID.test(id)) return 'no-consent';
      if (meta.sessionId !== consent.sessionId) return 'wrong-session';
      clips.set(id, { wav: new Uint8Array(wav), meta });
      return 'ok';
    },
    clipIds: () => [...clips.keys()].filter(ok),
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

  const metaFile = (id: string): string => join(clipsDir, id + '.json');
  function meta(id: string): ClipMeta | undefined {
    try {
      const parsed: unknown = JSON.parse(readFileSync(metaFile(id), 'utf8'));
      return isMeta(parsed) ? parsed : undefined;
    } catch {
      return undefined;
    }
  }
  const ok = (id: string): boolean => CLIP_ID.test(id) && existsSync(clipFile(id)) && playable(consent(), meta(id));

  return {
    consent,
    saveConsent(record, wav) {
      // A new consent starts a new session: every clip of the old one goes first.
      rmSync(clipsDir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });
      writeAtomic(consentWav, wav);
      writeAtomic(consentJson, JSON.stringify(record));
    },
    hasClip: ok,
    clip: (id) => (ok(id) ? new Uint8Array(readFileSync(clipFile(id))) : undefined),
    saveClip(id, wav, m) {
      const c = consent();
      if (!CLIP_ID.test(id) || c === undefined) return 'no-consent';
      if (m.sessionId !== c.sessionId) return 'wrong-session';
      mkdirSync(clipsDir, { recursive: true });
      // The meta file is written first, so a clip file never exists without it.
      writeAtomic(metaFile(id), JSON.stringify(m));
      writeAtomic(clipFile(id), wav);
      return 'ok';
    },
    clipIds() {
      if (!existsSync(clipsDir)) return [];
      return readdirSync(clipsDir).filter((f) => f.endsWith('.wav')).map((f) => f.slice(0, -4)).filter(ok);
    },
    deleteAll() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}