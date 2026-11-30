// Known scam domain list (task 8.1, "checked against lists"). A plain list of
// domain names read from a saved file. Matching is by text, so no domain is ever
// visited or resolved. config/bad-domains.json ships with FIXTURE entries on the
// reserved .example suffix; the Scam Watch app or the owner supplies real ones.
// BAD_DOMAINS_FILE points at another file.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { LoadResult } from './spoof-config.js';

export function parseBadDomains(raw: unknown): LoadResult<ReadonlySet<string>> {
  if (typeof raw !== 'object' || raw === null || !Array.isArray((raw as Record<string, unknown>)['domains'])) {
    return { ok: false, error: 'The bad domain list needs a "domains" list.' };
  }
  const out = new Set<string>();
  for (const d of (raw as { domains: unknown[] }).domains) {
    if (typeof d !== 'string' || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(d.trim())) {
      return { ok: false, error: 'Each domain must look like example.com.' };
    }
    out.add(d.trim().toLowerCase().replace(/^www\./, ''));
  }
  return { ok: true, value: out };
}

export const DEFAULT_BAD_DOMAINS_FILE = fileURLToPath(new URL('../../config/bad-domains.json', import.meta.url));

export function loadBadDomains(path?: string): LoadResult<ReadonlySet<string>> {
  const file = path ?? process.env['BAD_DOMAINS_FILE'] ?? DEFAULT_BAD_DOMAINS_FILE;
  try {
    return parseBadDomains(JSON.parse(readFileSync(file, 'utf8')) as unknown);
  } catch {
    return { ok: false, error: 'Could not read ' + file + ' as JSON.' };
  }
}
