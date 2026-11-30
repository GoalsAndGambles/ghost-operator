// Read the approved stall bank from config/stall-bank.json (or a path given).
// Kept apart from stall.ts so the picker stays free of file access.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseStallBank, type StallLoad } from './stall.js';

export const DEFAULT_STALL_BANK_FILE = fileURLToPath(new URL('../../config/stall-bank.json', import.meta.url));

export function loadStallBank(path: string = DEFAULT_STALL_BANK_FILE): StallLoad {
  try {
    return parseStallBank(JSON.parse(readFileSync(path, 'utf8')) as unknown);
  } catch {
    return { ok: false, error: 'Could not read the stall bank file as JSON.' };
  }
}
