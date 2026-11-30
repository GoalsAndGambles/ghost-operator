// Pure evidence pack builder (Requirement 17.4).
//
// A pack exists only when a number has 2 or more owner-filed reports. It lists
// dates, install count, carrier, caller ID ratings, categories and what was
// asked for. It is text the owner can copy for an FTC or FCC complaint or for
// the carrier that owns the number. It never includes an owner number, a
// transcript or an install id, and it never says a report was filed by anyone
// other than the owners who marked one filed.

import type { Signal } from './signal.js';
import { TRACEBACK_NOTE } from './hotspots.js';

export const MIN_FILED_REPORTS = 2;

// An owner-filed report as the Exchange stores it. `askedFor` is the short
// list of things the caller asked for, taken from the owner's report draft.
export interface FiledReport {
  readonly installId: string;
  readonly filedAt: number;
  readonly askedFor: readonly string[];
}

export interface EvidencePack {
  readonly number: string;
  readonly filedReports: number;
  readonly installs: number;
  readonly firstSeen: string;
  readonly lastSeen: string;
  readonly carriers: readonly string[];
  readonly callerIdRatings: readonly string[];
  readonly categories: readonly string[];
  readonly askedFor: readonly string[];
  readonly text: string;
}

function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function uniqueSorted(values: Iterable<string>): string[] {
  return [...new Set(values)].sort((a, b) => a.localeCompare(b));
}

function stripDashes(text: string): string {
  return text.replace(/[\u2014\u2013]/g, ' ');
}

// Returns null when the number has fewer than MIN_FILED_REPORTS reports.
export function buildEvidencePack(
  number: string,
  signals: readonly Signal[],
  reports: readonly FiledReport[],
): EvidencePack | null {
  if (reports.length < MIN_FILED_REPORTS) return null;
  const about = signals.filter((s) => s.number === number && s.counter !== true);
  const times = [
    ...about.map((s) => s.timestamp),
    ...reports.map((r) => r.filedAt),
  ];
  const first = Math.min(...times);
  const last = Math.max(...times);
  const installs = new Set([...about.map((s) => s.installId), ...reports.map((r) => r.installId)]);
  const carriers = uniqueSorted(
    about.map((s) => s.carrier).filter((c): c is string => c !== undefined && c !== ''),
  );
  const ratings = uniqueSorted(about.map((s) => s.callerIdRating));
  const categories = uniqueSorted(about.map((s) => s.category));
  const askedFor = uniqueSorted(reports.flatMap((r) => r.askedFor));

  const lines = [
    'Evidence pack for number ' + number,
    'Owner-filed reports: ' + reports.length + ' (unverified consumer reports)',
    'Ghost Operator installs that reported it: ' + installs.size,
    'Dates: ' + isoDate(first) + ' to ' + isoDate(last),
    'Carrier: ' + (carriers.length > 0 ? carriers.join(', ') : 'not available'),
    'Caller ID ratings seen: ' + (ratings.length > 0 ? ratings.join(', ') : 'not available'),
    'Categories: ' + (categories.length > 0 ? categories.join(', ') : 'not available'),
    'Asked for: ' + (askedFor.length > 0 ? askedFor.join(', ') : 'not recorded'),
    TRACEBACK_NOTE,
  ];
  return {
    number,
    filedReports: reports.length,
    installs: installs.size,
    firstSeen: isoDate(first),
    lastSeen: isoDate(last),
    carriers,
    callerIdRatings: ratings,
    categories,
    askedFor,
    text: stripDashes(lines.join('\n')),
  };
}
