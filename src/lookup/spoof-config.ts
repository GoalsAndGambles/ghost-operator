// Loaders for the spoof signal data (task 15.1). Each parser takes parsed JSON
// and returns a typed value or a plain error; each loader reads one saved file.
// Nothing here uses the network. The NANPA table is read from a saved file only.
//
// Files (see the README of each for the shape):
//   config/spoof-watchlist.json        owner-editable watch list
//   config/carrier-tags.json           approved carrier tags (FCC orders, RMD removals)
//   data/seed/nanpa-co-codes.fixture.json   FIXTURE table, not real NANPA data
// NANPA_TABLE_FILE points the loader at a real saved table in the same shape.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { CarrierTag, CarrierTags, NanpaTable, SpoofWatchList, WatchEntry } from '../engine/spoof.js';
import { normalizeDigits } from '../engine/spoof.js';

export type LoadResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: string };

const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

export function parseSpoofWatchList(raw: unknown, source = 'spoof watch list (config/spoof-watchlist.json)'): LoadResult<SpoofWatchList> {
  if (!isObj(raw) || !Array.isArray(raw['entries'])) return fail('The spoof watch list needs an "entries" list.');
  const entries: WatchEntry[] = [];
  for (const e of raw['entries']) {
    if (!isObj(e) || typeof e['number'] !== 'string' || typeof e['label'] !== 'string') {
      return fail('Each watch list entry needs a "number" and a "label".');
    }
    const digits = normalizeDigits(e['number']);
    if (digits === '') return fail('A watch list entry has a number with no digits.');
    entries.push({
      number: digits,
      label: e['label'].replace(/[\u2014\u2013]/g, ' '),
      category: typeof e['category'] === 'string' ? e['category'] : 'other',
    });
  }
  return { ok: true, value: { source, entries, includeTollFree: raw['includeTollFree'] === true } };
}

export function parseCarrierTags(raw: unknown, source = 'approved carrier tags (config/carrier-tags.json)'): LoadResult<CarrierTags> {
  if (!isObj(raw) || !Array.isArray(raw['tags'])) return fail('The carrier tags file needs a "tags" list.');
  const tags: CarrierTag[] = [];
  for (const t of raw['tags']) {
    if (!isObj(t) || typeof t['carrier'] !== 'string' || (t['kind'] !== 'fcc_order' && t['kind'] !== 'rmd_removed')) {
      return fail('Each carrier tag needs a "carrier" and a "kind" of fcc_order or rmd_removed.');
    }
    tags.push({ carrier: t['carrier'], kind: t['kind'] });
  }
  return { ok: true, value: { source, tags } };
}

export function parseNanpaTable(raw: unknown): LoadResult<NanpaTable> {
  if (!isObj(raw) || !isObj(raw['assigned'])) return fail('The NANPA table needs an "assigned" object of area code to exchanges.');
  const assigned = new Map<string, ReadonlySet<string>>();
  for (const [npa, list] of Object.entries(raw['assigned'])) {
    if (!/^\d{3}$/.test(npa) || !Array.isArray(list) || !list.every((x) => typeof x === 'string' && /^\d{3}$/.test(x))) {
      return fail('NANPA area code ' + npa + ' must be 3 digits with a list of 3 digit exchanges.');
    }
    assigned.set(npa, new Set(list as string[]));
  }
  const fixture = raw['fixture'] === true;
  const asOf = typeof raw['asOf'] === 'string' ? raw['asOf'] : 'date unknown';
  return {
    ok: true,
    value: {
      fixture,
      assigned,
      source: fixture ? 'NANPA CO-code table (FIXTURE, not real data, as of ' + asOf + ')' : 'NANPA CO-code table (saved file, as of ' + asOf + ')',
    },
  };
}

function readJson(path: string): LoadResult<unknown> {
  try {
    return { ok: true, value: JSON.parse(readFileSync(path, 'utf8')) as unknown };
  } catch {
    return fail('Could not read ' + path + ' as JSON.');
  }
}

const here = (rel: string): string => fileURLToPath(new URL(rel, import.meta.url));

export const DEFAULT_WATCHLIST_FILE = here('../../config/spoof-watchlist.json');
export const DEFAULT_CARRIER_TAGS_FILE = here('../../config/carrier-tags.json');
export const DEFAULT_NANPA_FILE = here('../../data/seed/nanpa-co-codes.fixture.json');

export function loadSpoofWatchList(path: string = DEFAULT_WATCHLIST_FILE): LoadResult<SpoofWatchList> {
  const r = readJson(path);
  return r.ok ? parseSpoofWatchList(r.value) : r;
}

export function loadCarrierTags(path: string = DEFAULT_CARRIER_TAGS_FILE): LoadResult<CarrierTags> {
  const r = readJson(path);
  return r.ok ? parseCarrierTags(r.value) : r;
}

// The path comes from the argument, then NANPA_TABLE_FILE, then the fixture.
export function loadNanpaTable(path?: string): LoadResult<NanpaTable> {
  const file = path ?? process.env['NANPA_TABLE_FILE'] ?? DEFAULT_NANPA_FILE;
  const r = readJson(file);
  return r.ok ? parseNanpaTable(r.value) : r;
}
