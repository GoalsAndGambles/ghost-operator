// Pure hotspot tables for the Scam Exchange (Requirement 17.1 to 17.3).
//
// buildHotspots aggregates signals into 7 and 28 day tables by issued area
// code, carrier, line type, scam category and hour of day, plus the caller ID
// failure rate. Counter-signals are never counted. At most one signal per
// install per number counts inside a window, so one install cannot make a
// hotspot on its own.
//
// Locations are always "numbers issued in" an area code, never where a caller
// is. Signals carry no target location, so nothing finer than an area code can
// appear here (Requirement 17.2).

import type { Signal } from './signal.js';

export const DAY_MS = 24 * 60 * 60 * 1000;
export const WINDOWS_DAYS = [7, 28] as const;

export const TRACEBACK_NOTE =
  'These counts show numbers issued in each area code, not where a caller is. ' +
  'Tracing a call to its source is done by carriers, the FCC and the FTC.';

export interface Bucket {
  readonly key: string;
  readonly count: number;
}

export interface HotspotTable {
  readonly windowDays: number;
  readonly total: number;
  readonly byAreaCode: readonly Bucket[];
  readonly byCarrier: readonly Bucket[];
  readonly byLineType: readonly Bucket[];
  readonly byCategory: readonly Bucket[];
  readonly byHour: readonly Bucket[];
  // Share of counted signals whose caller ID rating was 'failed', 0 to 1.
  readonly callerIdFailureRate: number;
}

export interface Hotspots {
  readonly note: string;
  readonly tables: readonly HotspotTable[];
}

function rank(counts: Map<string, number>): Bucket[] {
  return [...counts.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

function bump(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function tableFor(signals: readonly Signal[], now: number, windowDays: number): HotspotTable {
  const cutoff = now - windowDays * DAY_MS;
  // One counted signal per install per number inside the window.
  const seen = new Set<string>();
  const counted: Signal[] = [];
  for (const s of signals) {
    if (s.counter === true) continue;
    if (s.timestamp < cutoff || s.timestamp > now) continue;
    const key = s.installId + '|' + s.number;
    if (seen.has(key)) continue;
    seen.add(key);
    counted.push(s);
  }

  const area = new Map<string, number>();
  const carrier = new Map<string, number>();
  const line = new Map<string, number>();
  const category = new Map<string, number>();
  const hour = new Map<string, number>();
  let failed = 0;
  for (const s of counted) {
    bump(area, s.issuedAreaCode);
    if (s.carrier !== undefined && s.carrier !== '') bump(carrier, s.carrier);
    if (s.lineType !== undefined) bump(line, s.lineType);
    bump(category, s.category);
    bump(hour, String(s.hourBucket));
    if (s.callerIdRating === 'failed') failed += 1;
  }

  return {
    windowDays,
    total: counted.length,
    byAreaCode: rank(area),
    byCarrier: rank(carrier),
    byLineType: rank(line),
    byCategory: rank(category),
    byHour: rank(hour),
    callerIdFailureRate: counted.length === 0 ? 0 : failed / counted.length,
  };
}

export function buildHotspots(signals: readonly Signal[], now: number): Hotspots {
  return {
    note: TRACEBACK_NOTE,
    tables: WINDOWS_DAYS.map((d) => tableFor(signals, now, d)),
  };
}
