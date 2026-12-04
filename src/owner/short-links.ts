// Short review links (Requirement 39.7 to 39.10): /r/<code> instead of a 200 character signed link.
//
// A code is 8 characters from a URL-safe alphabet without look-alike characters, made with node:crypto randomInt (uniform, no
// modulo bias). It maps to a call id and the expiry of the signed review link it stands for. The signed link itself is not
// stored: the route signs a fresh token that ends at the same time, so a code never outlives the 15 minutes and holds no bearer
// token. The codes live in the owner state, which the server saves to its file, so a restart keeps a live link.
//
// The state functions are pure apart from the random source, which is passed in.

import { randomInt } from 'node:crypto';
import type { OwnerState } from './state.js';
import { makeCommandRef } from './command-refs.js';

export const SHORT_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
export const SHORT_CODE_LENGTH = 8;
export const MAX_SHORT_LINKS = 200;
export const SHORT_LINK_PREFIX = '/r/';

export interface ShortLinkRecord {
  readonly code: string;
  readonly callId: string;
  readonly expiresAt: number;
}

// What the alert builders need: make a code for a call, valid until expiresAt.
export interface ShortLinker {
  shorten(callId: string, expiresAt: number): string;
  // The text command reference of the call (Requirement 41.3). Absent on a linker that cannot make one, so no reference is shown.
  reference?(callId: string, expiresAt: number): string;
}

export type RandomInt = (max: number) => number;

const SHAPE = new RegExp('^[' + SHORT_CODE_ALPHABET + ']{' + String(SHORT_CODE_LENGTH) + '}$');

export function isShortCode(value: string): boolean {
  return typeof value === 'string' && SHAPE.test(value);
}

export function newShortCode(random: RandomInt = (max) => randomInt(max)): string {
  let out = '';
  for (let i = 0; i < SHORT_CODE_LENGTH; i++) out += SHORT_CODE_ALPHABET.charAt(random(SHORT_CODE_ALPHABET.length));
  return out;
}

export function shortUrl(baseUrl: string, code: string): string {
  return baseUrl.replace(/\/+$/, '') + SHORT_LINK_PREFIX + code;
}

// Add a code. Expired codes are dropped first, a clash picks another code, and only the newest MAX_SHORT_LINKS are kept.
export function makeShortLink(
  state: OwnerState,
  callId: string,
  expiresAt: number,
  now: number,
  random: RandomInt = (max) => randomInt(max),
): { readonly state: OwnerState; readonly code: string } {
  const live = (state.shortLinks ?? []).filter((l) => l.expiresAt > now);
  let code = newShortCode(random);
  // 55^8 codes and at most 200 in use: a clash is very rare. The loop is bounded so a broken random source cannot hang.
  for (let tries = 0; tries < 20 && live.some((l) => l.code === code); tries++) code = newShortCode(random);
  if (live.some((l) => l.code === code)) throw new Error('Could not make a unique short link code.');
  const next = [...live, { code, callId, expiresAt }].slice(-MAX_SHORT_LINKS);
  return { state: { ...state, shortLinks: next }, code };
}

export function resolveShortLink(state: OwnerState, code: string, now: number): { readonly callId: string; readonly expiresAt: number } | undefined {
  if (!isShortCode(code)) return undefined;
  const hit = (state.shortLinks ?? []).find((l) => l.code === code);
  if (hit === undefined || hit.expiresAt <= now) return undefined;
  return { callId: hit.callId, expiresAt: hit.expiresAt };
}

export function createShortLinker(store: { get(): OwnerState; set(state: OwnerState): void }, now: () => number, random?: RandomInt): ShortLinker {
  return {
    shorten(callId, expiresAt) {
      const r = makeShortLink(store.get(), callId, expiresAt, now(), random);
      store.set(r.state);
      return r.code;
    },
    reference(callId, expiresAt) {
      const r = makeCommandRef(store.get(), callId, expiresAt, now(), random);
      store.set(r.state);
      return r.ref;
    },
  };
}
