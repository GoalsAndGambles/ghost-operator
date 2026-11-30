// Signed, expiring links to the owner's voice clips (task 13.1 and 13.2).
// Twilio fetches a clip with a plain GET and no login, so the link itself is the
// key: /clips/<id>.wav?exp=<ms>&sig=<HMAC>. There is no listing, and a link
// stops working at its expiry, when it is changed, or when the clip is deleted.

import { createHmac } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { keyMatches, sendJson } from './http-util.js';
import { CLIP_ID, type VoiceStore } from './voice-store.js';

export const CLIP_PREFIX = '/clips/';
// Long enough for Twilio to fetch it for the line being spoken, short enough that a leaked link is useless soon.
export const CLIP_URL_TTL_MS = 10 * 60 * 1000;

function sign(secret: string, id: string, exp: number): string {
  return createHmac('sha256', secret).update('owner-clip|' + id + '|' + String(exp)).digest('base64url');
}

export function signClipPath(secret: string, id: string, now: number, ttlMs = CLIP_URL_TTL_MS): string {
  const exp = now + ttlMs;
  return CLIP_PREFIX + id + '.wav?exp=' + String(exp) + '&sig=' + sign(secret, id, exp);
}

export type ClipLinkCheck = { readonly ok: true; readonly id: string } | { readonly ok: false };

export function verifyClipLink(secret: string, pathname: string, params: URLSearchParams, now: number): ClipLinkCheck {
  if (!pathname.startsWith(CLIP_PREFIX) || !pathname.endsWith('.wav')) return { ok: false };
  const id = pathname.slice(CLIP_PREFIX.length, -4);
  const expRaw = params.get('exp') ?? '';
  const sig = params.get('sig') ?? '';
  if (!CLIP_ID.test(id) || !/^\d{1,16}$/.test(expRaw)) return { ok: false };
  const exp = Number(expRaw);
  if (exp <= now) return { ok: false };
  return keyMatches(sig, sign(secret, id, exp)) ? { ok: true, id } : { ok: false };
}

export interface MimicDeps {
  // MIMIC_MODE=on
  readonly on: boolean;
  readonly store: VoiceStore;
  readonly secret: string;
  // PUBLIC_BASE_URL, so Twilio can reach the link. With none, no clip is ever used.
  readonly publicBaseUrl?: string;
  readonly now: () => number;
}

// The one gate for playing an owner clip (Requirement 12.2 and 12.5): mimic mode
// on, a consent record on file, and the clip for this line recorded. Anything
// less returns undefined, and the decoy speaks in the plain voice instead.
export function createMimicClipUrl(deps: MimicDeps): (clipId: string) => string | undefined {
  return (clipId) => {
    if (!deps.on || deps.publicBaseUrl === undefined || deps.publicBaseUrl === '') return undefined;
    if (deps.store.consent() === undefined || !deps.store.hasClip(clipId)) return undefined;
    return deps.publicBaseUrl.replace(/\/+$/, '') + signClipPath(deps.secret, clipId, deps.now());
  };
}

export function createClipRoute(deps: { store: VoiceStore; secret: string; now: () => number }) {
  return (req: IncomingMessage, res: ServerResponse, path: string): boolean => {
    if (!path.startsWith(CLIP_PREFIX)) return false;
    const params = new URL(req.url ?? '/', 'http://localhost').searchParams;
    const link = req.method === 'GET' ? verifyClipLink(deps.secret, path, params, deps.now()) : ({ ok: false } as const);
    const bytes = link.ok ? deps.store.clip(link.id) : undefined;
    if (bytes === undefined) {
      // One answer for a bad link, an expired link and a deleted clip.
      sendJson(res, 404, { ok: false, error: 'not found' });
      return true;
    }
    res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': bytes.length, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(Buffer.from(bytes));
    return true;
  };
}
