// Web push subscriptions (Requirement 6.1). Pure: a subscription is validated
// here and added to or removed from the owner's stored data. The sending is in
// src/server/alert-providers.ts. A subscription is the browser's address for
// this owner's pushes; it holds no caller data.

import type { OwnerState } from './state.js';

export interface PushSubscriptionRecord {
  readonly endpoint: string;
  readonly keys: { readonly p256dh: string; readonly auth: string };
  readonly addedAt: number;
}

export const MAX_PUSH_SUBSCRIPTIONS = 10;
const MAX_ENDPOINT_LENGTH = 2048;
const KEY_PATTERN = /^[A-Za-z0-9_-]{16,200}$/;

export type SubscriptionCheck =
  | { readonly ok: true; readonly endpoint: string; readonly keys: { readonly p256dh: string; readonly auth: string } }
  | { readonly ok: false; readonly reason: string };

function looksLikeIp(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':');
}

// A push endpoint is an https address on a named host. The server will post to
// it, so addresses that point at this machine or a private network are refused.
export function checkSubscription(value: unknown): SubscriptionCheck {
  if (typeof value !== 'object' || value === null) return { ok: false, reason: 'subscription must be an object' };
  const r = value as Record<string, unknown>;
  const endpoint = r['endpoint'];
  const keys = r['keys'];
  if (typeof endpoint !== 'string' || endpoint.length === 0 || endpoint.length > MAX_ENDPOINT_LENGTH) {
    return { ok: false, reason: 'endpoint is missing or too long' };
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return { ok: false, reason: 'endpoint is not a web address' };
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') {
    return { ok: false, reason: 'endpoint must be an https address' };
  }
  if (!host.includes('.') || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || looksLikeIp(host)) {
    return { ok: false, reason: 'endpoint must be a public host name' };
  }
  if (typeof keys !== 'object' || keys === null) return { ok: false, reason: 'keys are missing' };
  const k = keys as Record<string, unknown>;
  const p256dh = k['p256dh'];
  const auth = k['auth'];
  if (typeof p256dh !== 'string' || typeof auth !== 'string' || !KEY_PATTERN.test(p256dh) || !KEY_PATTERN.test(auth)) {
    return { ok: false, reason: 'keys are not valid' };
  }
  return { ok: true, endpoint, keys: { p256dh, auth } };
}

export function listSubscriptions(state: OwnerState): readonly PushSubscriptionRecord[] {
  return state.pushSubscriptions;
}

// One entry per endpoint: subscribing again replaces the keys. The oldest entry
// drops when the limit is passed.
export function addSubscription(
  state: OwnerState,
  sub: { readonly endpoint: string; readonly keys: { readonly p256dh: string; readonly auth: string } },
  now: number,
): OwnerState {
  const others = state.pushSubscriptions.filter((s) => s.endpoint !== sub.endpoint);
  const next = [...others, { endpoint: sub.endpoint, keys: sub.keys, addedAt: now }];
  return { ...state, pushSubscriptions: next.slice(-MAX_PUSH_SUBSCRIPTIONS) };
}

export function removeSubscription(state: OwnerState, endpoint: string): OwnerState {
  return { ...state, pushSubscriptions: state.pushSubscriptions.filter((s) => s.endpoint !== endpoint) };
}
