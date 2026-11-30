// Loader for the voice bot check exemption list (task 15b.1, Requirement 20.5).
// Reads config/relay-exempt.json: 911, 911 call centers, 711 and relay numbers.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { RelayExemptList } from '../engine/bot.js';
import { normalizeDigits } from '../engine/spoof.js';
import type { LoadResult } from './spoof-config.js';

export function parseRelayExempt(raw: unknown, source = 'relay and 911 exempt list (config/relay-exempt.json)'): LoadResult<RelayExemptList> {
  if (typeof raw !== 'object' || raw === null || !Array.isArray((raw as Record<string, unknown>)['numbers'])) {
    return { ok: false, error: 'The relay exempt list needs a "numbers" list.' };
  }
  const numbers: string[] = [];
  for (const n of (raw as { numbers: unknown[] }).numbers) {
    if (typeof n !== 'string' || normalizeDigits(n) === '') return { ok: false, error: 'Each exempt entry must be a number.' };
    numbers.push(normalizeDigits(n));
  }
  return { ok: true, value: { source, numbers } };
}

export const DEFAULT_RELAY_EXEMPT_FILE = fileURLToPath(new URL('../../config/relay-exempt.json', import.meta.url));

export function loadRelayExempt(path: string = DEFAULT_RELAY_EXEMPT_FILE): LoadResult<RelayExemptList> {
  try {
    return parseRelayExempt(JSON.parse(readFileSync(path, 'utf8')) as unknown);
  } catch {
    return { ok: false, error: 'Could not read ' + path + ' as JSON.' };
  }
}
