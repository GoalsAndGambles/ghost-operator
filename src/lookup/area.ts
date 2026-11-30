// Area code table (task 4.3, Requirement 2.4): "number issued in <city, state>".
// Local only, no network. The wording is always "issued in", never "calling
// from": a number can be ported or forwarded anywhere, and the table only knows
// where the area code is based.
//
// The shipped seed (data/seed/area-codes.seed.json) is a SMALL list of area
// codes with one primary city each, not the full NANP list, and it has no
// exchange level data (that needs NANPA or LERG files). Set AREA_CODE_FILE to a
// fuller saved table in the same shape. An area code not in the table returns
// undefined and the signal is reported missing.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { splitNanp } from '../engine/spoof.js';
import type { LoadResult } from './spoof-config.js';

export interface AreaTable {
  readonly source: string;
  readonly areaCodes: ReadonlyMap<string, string>;
}

export function parseAreaTable(raw: unknown): LoadResult<AreaTable> {
  if (typeof raw !== 'object' || raw === null) return { ok: false, error: 'The area code table must be an object.' };
  const r = raw as Record<string, unknown>;
  const codes = r['areaCodes'];
  if (typeof codes !== 'object' || codes === null || Array.isArray(codes)) {
    return { ok: false, error: 'The area code table needs an "areaCodes" object.' };
  }
  const map = new Map<string, string>();
  for (const [npa, v] of Object.entries(codes)) {
    const e = v as { city?: unknown; state?: unknown } | null;
    if (!/^\d{3}$/.test(npa) || e === null || typeof e !== 'object' || typeof e.city !== 'string' || typeof e.state !== 'string' || !/^[A-Z]{2}$/.test(e.state)) {
      return { ok: false, error: 'Area code ' + npa + ' needs a city and a two letter state.' };
    }
    map.set(npa, e.city.replace(/[\u2014\u2013]/g, ' ') + ', ' + e.state);
  }
  const label = typeof r['label'] === 'string' ? r['label'] : 'area code table';
  return { ok: true, value: { source: label, areaCodes: map } };
}

// "Seattle, WA" for a number in the table, else undefined.
export function issuedIn(number: string, table: AreaTable): string | undefined {
  const p = splitNanp(number);
  return p === undefined ? undefined : table.areaCodes.get(p.npa);
}

export const DEFAULT_AREA_FILE = fileURLToPath(new URL('../../data/seed/area-codes.seed.json', import.meta.url));

export function loadAreaTable(path?: string): LoadResult<AreaTable> {
  const file = path ?? process.env['AREA_CODE_FILE'] ?? DEFAULT_AREA_FILE;
  try {
    return parseAreaTable(JSON.parse(readFileSync(file, 'utf8')) as unknown);
  } catch {
    return { ok: false, error: 'Could not read ' + file + ' as JSON.' };
  }
}
