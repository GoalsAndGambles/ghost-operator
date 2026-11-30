// Scam Exchange: the shared hub that installs send signals to and ask about
// callers (Requirements 15 and 17). Routes live under /exchange/.
//
//   POST /exchange/signals        signed signal from an install (install key)
//   POST /exchange/reports        signed owner-filed report (install key)
//   GET  /exchange/numbers/:n     flag, install count, categories, area code
//   GET  /exchange/signals/recent number, category and area code only
//   GET  /exchange/hotspots       7 and 28 day tables (counts only)
//   GET  /exchange/watchlist      the Scam Watch feed, in the feed reader's shape
//   POST /exchange/watchlist      publish the watch list (EXCHANGE_PUBLISH_KEY)
//   GET  /exchange/evidence/:n    evidence pack (owner key)
//
// Reading follows the sharing limits: a public reader sees the number, the
// category and the area code, never an install id, a carrier per number, a
// time or a rating. Publishing the watch list needs the publish key. Signals and
// reports need a known install key. With no keys set, nothing can be written.

import { createHmac } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { StirVerstat, LineType } from '../engine/types.js';
import { normalizeDigits } from '../engine/spoof.js';
import { buildEvidencePack, type EvidencePack, type FiledReport } from '../network/evidence.js';
import { buildHotspots, DAY_MS, type Hotspots } from '../network/hotspots.js';
import { simulatedExchangeSeed, isSimulatedInstall } from '../network/seed.js';
import { scoreNumber, SIGNAL_DROP_MS } from '../network/score.js';
import { SHARE_CATEGORIES, areaCodeOf, toCommunityShare } from '../network/share.js';
import {
  SIGNAL_FIELDS,
  verifySignal,
  type Signal,
  type SignalDecision,
  type SignedSignal,
} from '../network/signal.js';
import { parseFeed } from '../lookup/scam-watch.js';
import type { NumberView } from '../lookup/network.js';
import type { RateLimiter } from './rate-limit.js';
import { bearerToken, clientKey, keyMatches, readJsonBody, sendJson } from './http-util.js';

export const SIGNAL_MAX_AGE_MS = 5 * 60 * 1000;
export const SIGNAL_CLOCK_SKEW_MS = 60 * 1000;
export const MAX_SIGNALS_PER_INSTALL_PER_DAY = 50;
export const MAX_STORED_SIGNALS = 50_000;
export const MAX_STORED_REPORTS_PER_NUMBER = 200;
export const RECENT_DEFAULT = 50;
export const RECENT_MAX = 200;
const RECENT_WINDOW_MS = 14 * DAY_MS;
const MAX_ASKED_FOR = 8;
const MAX_ASKED_CHARS = 80;
const MAX_WATCH_ENTRIES = 5000;

export interface WatchEntry {
  readonly number: string;
  readonly reason: string;
}

export interface ExchangeState {
  readonly signals: readonly Signal[];
  // Nonce to the time it was accepted, kept long enough to reject replays.
  readonly nonces: Readonly<Record<string, number>>;
  // Install id to the time the Exchange first heard from it.
  readonly registrations: Readonly<Record<string, number>>;
  readonly reports: Readonly<Record<string, readonly FiledReport[]>>;
  readonly watch: { readonly publishedAt: number; readonly entries: readonly WatchEntry[] } | null;
}

export const emptyExchangeState: ExchangeState = {
  signals: [],
  nonces: {},
  registrations: {},
  reports: {},
  watch: null,
};

export interface ExchangeStore {
  get(): ExchangeState;
  set(state: ExchangeState): void;
}

function isState(v: unknown): v is ExchangeState {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    Array.isArray(r['signals']) &&
    typeof r['nonces'] === 'object' && r['nonces'] !== null &&
    typeof r['registrations'] === 'object' && r['registrations'] !== null &&
    typeof r['reports'] === 'object' && r['reports'] !== null
  );
}

// In memory when no file is given. A damaged file starts empty.
export function createExchangeStore(file?: string): ExchangeStore {
  let state: ExchangeState = emptyExchangeState;
  if (file !== undefined && existsSync(file)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
      if (isState(parsed)) state = { ...parsed, watch: (parsed as Partial<ExchangeState>).watch ?? null };
    } catch {
      state = emptyExchangeState;
    }
  }
  return {
    get: () => state,
    set(next) {
      state = next;
      if (file === undefined) return;
      mkdirSync(dirname(file), { recursive: true });
      const tmp = file + '.tmp';
      writeFileSync(tmp, JSON.stringify(next), 'utf8');
      renameSync(tmp, file);
    },
  };
}

// Load the simulated demo data into an empty store. Does nothing when the store
// already holds anything, so real signals are never mixed into the demo.
export function seedSimulated(store: ExchangeStore, now: number): boolean {
  const s = store.get();
  if (s.signals.length > 0 || Object.keys(s.reports).length > 0) return false;
  const seed = simulatedExchangeSeed(now);
  store.set({
    ...s,
    signals: seed.signals,
    registrations: { ...s.registrations, ...seed.registrations },
    reports: seed.reports,
  });
  return true;
}

// Parse "id:key,id2:key2" (the EXCHANGE_INSTALL_KEYS variable). Bad pieces are skipped.
export function parseInstallKeys(raw: string | undefined): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const piece of (raw ?? '').split(',')) {
    const m = /^\s*([A-Za-z0-9_-]{1,64}):([A-Za-z0-9._~+/=-]{8,200})\s*$/.exec(piece);
    if (m?.[1] !== undefined && m[2] !== undefined) out.set(m[1], m[2]);
  }
  return out;
}

// --- Request shape checks (a trust boundary) ---

const DECISIONS: readonly SignalDecision[] = ['block', 'voicemail', 'decoy', 'connect-real'];
const RATINGS: readonly StirVerstat[] = ['A', 'B', 'C', 'failed', 'not_available'];
const LINES: readonly LineType[] = ['mobile', 'landline', 'voip', 'other'];

export function parseSignal(raw: unknown): { ok: true; signal: Signal } | { ok: false; error: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, error: 'signal must be an object' };
  const r = raw as Record<string, unknown>;
  for (const k of Object.keys(r)) {
    if (!SIGNAL_FIELDS.includes(k)) return { ok: false, error: 'a signal may not carry the field "' + k.slice(0, 30) + '"' };
  }
  const str = (k: string): string | undefined => (typeof r[k] === 'string' ? (r[k] as string) : undefined);
  const number = str('number');
  const category = str('category');
  const decision = str('decision');
  const rating = str('callerIdRating');
  const area = str('issuedAreaCode');
  const installId = str('installId');
  const nonce = str('nonce');
  if (number === undefined || !/^\+1[2-9]\d{2}[2-9]\d{6}$/.test(number)) return { ok: false, error: 'number must look like +14045550100' };
  if (category === undefined || !SHARE_CATEGORIES.includes(category)) return { ok: false, error: 'category is not on the shared list' };
  if (decision === undefined || !(DECISIONS as readonly string[]).includes(decision)) return { ok: false, error: 'decision is not allowed' };
  if (rating === undefined || !(RATINGS as readonly string[]).includes(rating)) return { ok: false, error: 'callerIdRating is not allowed' };
  if (area === undefined || area !== areaCodeOf(number)) return { ok: false, error: 'issuedAreaCode must match the number' };
  if (installId === undefined || !/^[A-Za-z0-9_-]{1,64}$/.test(installId)) return { ok: false, error: 'installId is not valid' };
  if (nonce === undefined || !/^[A-Za-z0-9_-]{8,64}$/.test(nonce)) return { ok: false, error: 'nonce is not valid' };
  const hour = r['hourBucket'];
  if (typeof hour !== 'number' || !Number.isInteger(hour) || hour < 0 || hour > 23) return { ok: false, error: 'hourBucket must be 0 to 23' };
  const ts = r['timestamp'];
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return { ok: false, error: 'timestamp must be a number' };
  const carrier = r['carrier'];
  if (carrier !== undefined && (typeof carrier !== 'string' || carrier.length > 60)) return { ok: false, error: 'carrier is not valid' };
  const lineType = r['lineType'];
  if (lineType !== undefined && (typeof lineType !== 'string' || !(LINES as readonly string[]).includes(lineType))) return { ok: false, error: 'lineType is not allowed' };
  const counter = r['counter'];
  if (counter !== undefined && typeof counter !== 'boolean') return { ok: false, error: 'counter must be true or false' };
  if ((counter === true) !== (decision === 'connect-real')) return { ok: false, error: 'a counter-signal has decision connect-real and no other signal does' };
  return {
    ok: true,
    signal: {
      number,
      category,
      decision: decision as SignalDecision,
      callerIdRating: rating as StirVerstat,
      issuedAreaCode: area,
      ...(carrier !== undefined ? { carrier: carrier as string } : {}),
      ...(lineType !== undefined ? { lineType: lineType as LineType } : {}),
      hourBucket: hour,
      installId,
      ...(counter !== undefined ? { counter } : {}),
      timestamp: ts,
      nonce,
    },
  };
}

// An owner-filed report, signed by the install that filed it.
export interface ReportBody {
  readonly installId: string;
  readonly number: string;
  readonly filedAt: number;
  readonly askedFor: readonly string[];
  readonly nonce: string;
}

export function canonicalReport(r: ReportBody): string {
  return JSON.stringify([r.installId, r.number, r.filedAt, r.askedFor, r.nonce]);
}

export function signReport(r: ReportBody, installKey: string): string {
  return createHmac('sha256', installKey).update(canonicalReport(r)).digest('hex');
}

function parseReport(raw: unknown): ReportBody | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const keys = Object.keys(r);
  if (keys.some((k) => !['installId', 'number', 'filedAt', 'askedFor', 'nonce'].includes(k))) return null;
  if (typeof r['installId'] !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(r['installId'])) return null;
  if (typeof r['number'] !== 'string' || !/^\+1[2-9]\d{2}[2-9]\d{6}$/.test(r['number'])) return null;
  if (typeof r['filedAt'] !== 'number' || !Number.isFinite(r['filedAt'])) return null;
  if (typeof r['nonce'] !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(r['nonce'])) return null;
  const asked = r['askedFor'];
  if (!Array.isArray(asked) || asked.length > MAX_ASKED_FOR) return null;
  if (!asked.every((a) => typeof a === 'string' && a.length >= 1 && a.length <= MAX_ASKED_CHARS)) return null;
  return {
    installId: r['installId'],
    number: r['number'],
    filedAt: r['filedAt'],
    askedFor: (asked as string[]).map((a) => a.replace(/[\u2014\u2013]/g, ' ')),
    nonce: r['nonce'],
  };
}

// --- The Exchange ---

export interface RecentSignal {
  readonly number: string;
  readonly category: string;
  readonly areaCode: string;
  readonly simulated: boolean;
}

export type Accepted = { readonly ok: true } | { readonly ok: false; readonly status: 400 | 401 | 409 | 429; readonly error: string };

export interface ExchangeOptions {
  readonly store: ExchangeStore;
  readonly now: () => number;
  // Install id to install key. Empty means nothing can be written.
  readonly installKeys?: ReadonlyMap<string, string>;
  // The Scam Watch agent's key. Unset means publishing is off.
  readonly publishKey?: string;
  // Opens the evidence route. Unset means it is off.
  readonly ownerKey?: string;
  readonly readLimiter?: RateLimiter;
  readonly writeLimiter?: RateLimiter;
}

export interface Exchange {
  numberView(number: string): NumberView;
  recent(limit: number): readonly RecentSignal[];
  hotspots(): Hotspots & { readonly simulated: boolean };
  evidence(number: string): EvidencePack | null;
  acceptSignal(signed: SignedSignal): Accepted;
  acceptReport(body: ReportBody, signature: string): Accepted;
  handle(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean>;
}

function recentSignals(all: readonly Signal[], now: number): Signal[] {
  return all.filter((s) => s.counter !== true && now - s.timestamp <= RECENT_WINDOW_MS && s.timestamp <= now + SIGNAL_CLOCK_SKEW_MS);
}

export function createExchange(options: ExchangeOptions): Exchange {
  const { store, now } = options;
  const keys = options.installKeys ?? new Map<string, string>();

  function numberView(number: string): NumberView {
    const state = store.get();
    const about = state.signals.filter((s) => s.number === number);
    const t = now();
    const score = scoreNumber({ signals: about, installRegistrations: state.registrations, now: t });
    const live = about.filter((s) => s.counter !== true && t - s.timestamp <= SIGNAL_DROP_MS);
    return {
      number,
      flagged: score.flagged,
      installs: score.installs,
      categories: score.categories,
      areaCode: areaCodeOf(number),
      simulated: live.length > 0 && live.every((s) => isSimulatedInstall(s.installId)),
    };
  }

  function recent(limit: number): readonly RecentSignal[] {
    const t = now();
    const n = Math.max(1, Math.min(RECENT_MAX, Math.floor(limit)));
    const out: RecentSignal[] = [];
    const sorted = [...recentSignals(store.get().signals, t)].sort((a, b) => b.timestamp - a.timestamp);
    for (const s of sorted) {
      // Only block, voicemail and decoy are shared, and only these three fields.
      const share = toCommunityShare({ number: s.number, category: s.category, decision: s.decision as 'block' | 'voicemail' | 'decoy' }, true);
      if (share === null) continue;
      out.push({ number: share.number, category: share.category, areaCode: share.areaCode, simulated: isSimulatedInstall(s.installId) });
      if (out.length >= n) break;
    }
    return out;
  }

  function hotspots(): Hotspots & { readonly simulated: boolean } {
    const t = now();
    const sigs = store.get().signals.filter((s) => s.counter !== true && t - s.timestamp <= 28 * DAY_MS);
    return { ...buildHotspots(store.get().signals, t), simulated: sigs.length > 0 && sigs.every((s) => isSimulatedInstall(s.installId)) };
  }

  function evidence(number: string): EvidencePack | null {
    const state = store.get();
    return buildEvidencePack(number, state.signals, state.reports[number] ?? []);
  }

  function prune(state: ExchangeState, t: number): ExchangeState {
    const signals = state.signals.filter((s) => t - s.timestamp <= SIGNAL_DROP_MS).slice(-MAX_STORED_SIGNALS);
    const nonces: Record<string, number> = {};
    for (const [n, at] of Object.entries(state.nonces)) if (t - at <= SIGNAL_MAX_AGE_MS * 2) nonces[n] = at;
    return { ...state, signals, nonces };
  }

  function acceptSignal(signed: SignedSignal): Accepted {
    const t = now();
    const key = keys.get(signed.signal.installId);
    if (key === undefined) return { ok: false, status: 401, error: 'unknown install' };
    const state = store.get();
    const verified = verifySignal(signed, key, t, {
      maxAgeMs: SIGNAL_MAX_AGE_MS,
      clockSkewMs: SIGNAL_CLOCK_SKEW_MS,
      seenNonces: new Set(Object.keys(state.nonces)),
    });
    if (!verified.ok) return { ok: false, status: verified.reason.startsWith('replayed') ? 409 : 401, error: verified.reason };
    const sent = state.signals.filter((s) => s.installId === signed.signal.installId && t - s.timestamp < DAY_MS).length;
    if (sent >= MAX_SIGNALS_PER_INSTALL_PER_DAY) return { ok: false, status: 429, error: 'daily signal limit for this install' };
    // At most one signal per install per number: a newer one replaces the older.
    const kept = state.signals.filter(
      (s) => !(s.installId === signed.signal.installId && s.number === signed.signal.number && (s.counter === true) === (signed.signal.counter === true)),
    );
    store.set(
      prune(
        {
          ...state,
          signals: [...kept, signed.signal],
          nonces: { ...state.nonces, [signed.signal.nonce]: t },
          registrations: state.registrations[signed.signal.installId] === undefined
            ? { ...state.registrations, [signed.signal.installId]: t }
            : state.registrations,
        },
        t,
      ),
    );
    return { ok: true };
  }

  function acceptReport(body: ReportBody, signature: string): Accepted {
    const t = now();
    const key = keys.get(body.installId);
    if (key === undefined) return { ok: false, status: 401, error: 'unknown install' };
    const expected = signReport(body, key);
    if (!keyMatches(signature, expected)) return { ok: false, status: 401, error: 'bad signature' };
    if (body.filedAt > t + SIGNAL_CLOCK_SKEW_MS || t - body.filedAt > SIGNAL_MAX_AGE_MS) return { ok: false, status: 401, error: 'report time is outside the window' };
    const state = store.get();
    if (state.nonces[body.nonce] !== undefined) return { ok: false, status: 409, error: 'replayed report nonce' };
    const existing = state.reports[body.number] ?? [];
    // One filed report per install per number.
    const without = existing.filter((r) => r.installId !== body.installId);
    const next = [...without, { installId: body.installId, filedAt: body.filedAt, askedFor: body.askedFor }].slice(-MAX_STORED_REPORTS_PER_NUMBER);
    store.set(prune({ ...state, reports: { ...state.reports, [body.number]: next }, nonces: { ...state.nonces, [body.nonce]: t } }, t));
    return { ok: true };
  }

  function numberFromPath(path: string, prefix: string): string | null {
    let raw: string;
    try {
      raw = decodeURIComponent(path.slice(prefix.length));
    } catch {
      return null;
    }
    const n = normalizeDigits(raw);
    return /^\+1[2-9]\d{2}[2-9]\d{6}$/.test(n) ? n : null;
  }

  async function handle(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    if (!path.startsWith('/exchange/')) return false;
    const t = now();
    const write = req.method === 'POST';
    const limiter = write ? options.writeLimiter : options.readLimiter;
    if (limiter !== undefined && !limiter.take((write ? 'xw:' : 'xr:') + clientKey(req), t)) {
      sendJson(res, 429, { ok: false, error: 'too many requests' });
      return true;
    }

    if (req.method === 'GET' && path.startsWith('/exchange/numbers/')) {
      const n = numberFromPath(path, '/exchange/numbers/');
      if (n === null) sendJson(res, 400, { ok: false, error: 'number must look like +14045550100' });
      else sendJson(res, 200, { ok: true, ...numberView(n) });
      return true;
    }
    if (req.method === 'GET' && path === '/exchange/signals/recent') {
      const lim = Number(new URL(req.url ?? '/', 'http://localhost').searchParams.get('limit') ?? RECENT_DEFAULT);
      sendJson(res, 200, { ok: true, signals: recent(Number.isFinite(lim) ? lim : RECENT_DEFAULT) });
      return true;
    }
    if (req.method === 'GET' && path === '/exchange/hotspots') {
      sendJson(res, 200, { ok: true, ...hotspots() });
      return true;
    }
    if (req.method === 'GET' && path === '/exchange/watchlist') {
      const w = store.get().watch;
      sendJson(res, 200, {
        generatedAt: w === null ? undefined : new Date(w.publishedAt).toISOString(),
        numbers: w === null ? [] : w.entries,
      });
      return true;
    }
    if (req.method === 'GET' && path.startsWith('/exchange/evidence/')) {
      if (options.ownerKey === undefined || options.ownerKey.length === 0) {
        sendJson(res, 503, { ok: false, error: 'Evidence packs are off. Set OWNER_KEY to turn them on.' });
        return true;
      }
      const given = req.headers['x-owner-key'];
      if (!keyMatches(typeof given === 'string' ? given : undefined, options.ownerKey)) {
        sendJson(res, 401, { ok: false, error: 'The owner key is not right.' });
        return true;
      }
      const n = numberFromPath(path, '/exchange/evidence/');
      if (n === null) {
        sendJson(res, 400, { ok: false, error: 'number must look like +14045550100' });
        return true;
      }
      const pack = evidence(n);
      if (pack === null) sendJson(res, 404, { ok: false, error: 'This number has fewer than 2 owner-filed reports, so there is no evidence pack yet.' });
      else sendJson(res, 200, { ok: true, pack, simulated: isSimulatedNumber(n) });
      return true;
    }

    if (req.method === 'POST' && path === '/exchange/signals') {
      const body = await readJsonBody(req);
      if (!body.ok) {
        sendJson(res, body.status, { ok: false, error: body.error });
        return true;
      }
      const sig = parseSignal(body.value['signal']);
      const signature = body.value['signature'];
      if (!sig.ok || typeof signature !== 'string') {
        sendJson(res, 400, { ok: false, error: sig.ok ? 'signature is required' : sig.error });
        return true;
      }
      const r = acceptSignal({ signal: sig.signal, signature });
      sendJson(res, r.ok ? 200 : r.status, r.ok ? { ok: true } : { ok: false, error: r.error });
      return true;
    }
    if (req.method === 'POST' && path === '/exchange/reports') {
      const body = await readJsonBody(req);
      if (!body.ok) {
        sendJson(res, body.status, { ok: false, error: body.error });
        return true;
      }
      const report = parseReport(body.value['report']);
      const signature = body.value['signature'];
      if (report === null || typeof signature !== 'string') {
        sendJson(res, 400, { ok: false, error: 'report or signature is not valid' });
        return true;
      }
      const r = acceptReport(report, signature);
      sendJson(res, r.ok ? 200 : r.status, r.ok ? { ok: true } : { ok: false, error: r.error });
      return true;
    }
    if (req.method === 'POST' && path === '/exchange/watchlist') {
      if (options.publishKey === undefined || options.publishKey.length === 0) {
        sendJson(res, 503, { ok: false, error: 'Publishing is off. Set EXCHANGE_PUBLISH_KEY to turn it on.' });
        return true;
      }
      if (!keyMatches(bearerToken(req), options.publishKey)) {
        sendJson(res, 401, { ok: false, error: 'The publish key is not right.' });
        return true;
      }
      const body = await readJsonBody(req);
      if (!body.ok) {
        sendJson(res, body.status, { ok: false, error: body.error });
        return true;
      }
      let entries: WatchEntry[];
      try {
        const feed = parseFeed(body.value);
        entries = [...feed.entries].slice(0, MAX_WATCH_ENTRIES).map(([number, reason]) => ({ number, reason }));
      } catch {
        sendJson(res, 400, { ok: false, error: 'body must be { "numbers": [ { "number": "+14155550100", "reason": "..." } ] }' });
        return true;
      }
      store.set({ ...store.get(), watch: { publishedAt: t, entries } });
      sendJson(res, 200, { ok: true, published: entries.length });
      return true;
    }
    sendJson(res, 404, { ok: false, error: 'not found' });
    return true;
  }

  function isSimulatedNumber(number: string): boolean {
    const about = store.get().signals.filter((s) => s.number === number && s.counter !== true);
    return about.length > 0 && about.every((s) => isSimulatedInstall(s.installId));
  }

  return { numberView, recent, hotspots, evidence, acceptSignal, acceptReport, handle };
}
