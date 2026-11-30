// Owner routes for "Your voice" (task 13.1). They are reached only through the
// dashboard handler, which has already checked the owner key.
//
//   GET  /api/owner/voice               status: consent, the lines and which clips are recorded
//   POST /api/owner/voice/consent?name= the live-recorded consent, a raw WAV body
//   POST /api/owner/voice/clip/<id>     one live-recorded clip, a raw WAV body
//   POST /api/owner/voice/delete-all    removes the consent and every clip at once
//
// There is no file upload form: the body is the WAV the page just encoded from
// the microphone, and the server checks it byte by byte (src/decoy/wav.ts).

import type { IncomingMessage, ServerResponse } from 'node:http';
import { checkWav, CLIP_MAX_SECONDS, CONSENT_MAX_SECONDS, maxWavBytes, type WavKind } from '../decoy/wav.js';
import { cleanOwnerName, consentStatement } from '../decoy/consent.js';
import type { StallBank } from '../decoy/stall.js';
import { readRawBody, sendJson } from './http-util.js';
import type { VoiceStore } from './voice-store.js';

export interface VoiceRouteDeps {
  readonly voice: VoiceStore;
  readonly stallBank?: StallBank;
  readonly mimicOn: boolean;
  readonly now: () => number;
}

export const VOICE_API = '/api/owner/voice';

export function voiceStatus(deps: VoiceRouteDeps) {
  const consent = deps.voice.consent();
  const recorded = new Set(deps.voice.clipIds());
  // One entry per clip id (several lines never share one in the bank, but stay safe).
  const seen = new Set<string>();
  const lines = (deps.stallBank?.lines ?? [])
    .filter((l) => (seen.has(l.clip) ? false : (seen.add(l.clip), true)))
    .map((l) => ({ clip: l.clip, intent: l.intent, text: l.text, recorded: recorded.has(l.clip) }));
  return {
    ok: true,
    mimicMode: deps.mimicOn,
    consent: consent === undefined ? null : { name: consent.name, statement: consent.statement, recordedAt: consent.recordedAt, seconds: consent.seconds },
    lines,
    limits: { clipSeconds: CLIP_MAX_SECONDS, consentSeconds: CONSENT_MAX_SECONDS },
  };
}

async function readWav(req: IncomingMessage, res: ServerResponse, kind: WavKind): Promise<{ bytes: Uint8Array; seconds: number } | undefined> {
  const body = await readRawBody(req, maxWavBytes(kind));
  if (!body.ok) {
    sendJson(res, body.status, { ok: false, error: body.error });
    return undefined;
  }
  const checked = checkWav(body.bytes, kind);
  if (!checked.ok) {
    sendJson(res, 400, { ok: false, error: checked.error });
    return undefined;
  }
  return { bytes: body.bytes, seconds: checked.seconds };
}

export async function handleVoice(deps: VoiceRouteDeps, req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
  if (path !== VOICE_API && !path.startsWith(VOICE_API + '/')) return false;
  const sub = path.slice(VOICE_API.length);

  if (sub === '' && req.method === 'GET') {
    sendJson(res, 200, voiceStatus(deps));
    return true;
  }

  if (sub === '/delete-all' && req.method === 'POST') {
    deps.voice.deleteAll();
    sendJson(res, 200, voiceStatus(deps));
    return true;
  }

  if (sub === '/consent' && req.method === 'POST') {
    const name = cleanOwnerName(new URL(req.url ?? '/', 'http://localhost').searchParams.get('name'));
    if (name === undefined) {
      sendJson(res, 400, { ok: false, error: 'Type your name first (letters only, up to 60 characters).' });
      return true;
    }
    const wav = await readWav(req, res, 'consent');
    if (wav === undefined) return true;
    deps.voice.saveConsent({ name, statement: consentStatement(name), recordedAt: deps.now(), seconds: wav.seconds }, wav.bytes);
    sendJson(res, 200, voiceStatus(deps));
    return true;
  }

  if (sub.startsWith('/clip/') && req.method === 'POST') {
    const id = sub.slice('/clip/'.length);
    // Only a clip id from the stall bank is accepted.
    if (!(deps.stallBank?.lines ?? []).some((l) => l.clip === id)) {
      sendJson(res, 404, { ok: false, error: 'That is not one of the lines to record.' });
      return true;
    }
    if (deps.voice.consent() === undefined) {
      sendJson(res, 409, { ok: false, error: 'Record your consent first.' });
      return true;
    }
    const wav = await readWav(req, res, 'clip');
    if (wav === undefined) return true;
    if (!deps.voice.saveClip(id, wav.bytes)) {
      sendJson(res, 409, { ok: false, error: 'Record your consent first.' });
      return true;
    }
    sendJson(res, 200, voiceStatus(deps));
    return true;
  }

  sendJson(res, 404, { ok: false, error: 'not found' });
  return true;
}
