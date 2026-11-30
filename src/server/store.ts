// JSON file storage for the owner's data (contest build, design "Storage").
// With no file path the store lives in memory only, which is what tests and the
// simulator use. data/*.json is gitignored.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { OwnerState } from '../owner/state.js';
import { emptyOwnerState } from '../owner/state.js';

export interface OwnerStore {
  get(): OwnerState;
  set(state: OwnerState): void;
}

function isOwnerState(v: unknown): v is OwnerState {
  if (typeof v !== 'object' || v === null) return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r['calls'] === 'object' &&
    r['calls'] !== null &&
    Array.isArray(r['allow']) &&
    Array.isArray(r['block']) &&
    Array.isArray(r['callbacks']) &&
    Array.isArray(r['codes'])
  );
}

export function createOwnerStore(file?: string): OwnerStore {
  let state: OwnerState = emptyOwnerState;
  if (file !== undefined && existsSync(file)) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'));
      if (isOwnerState(parsed)) {
        // Files saved before reports existed have no reportsFiled field.
        const filed = (parsed as Partial<OwnerState>).reportsFiled;
        const partial = parsed as Partial<OwnerState>;
        // Files saved before text screening have no texts or textState.
        state = {
          ...parsed,
          reportsFiled: typeof filed === 'object' && filed !== null ? filed : {},
          texts: typeof partial.texts === 'object' && partial.texts !== null ? partial.texts : {},
          pushSubscriptions: Array.isArray(partial.pushSubscriptions) ? partial.pushSubscriptions : [],
          textState: typeof partial.textState === 'object' && partial.textState !== null ? partial.textState : emptyOwnerState.textState,
        };
      }
    } catch {
      // A damaged file starts empty rather than crashing the server.
      state = emptyOwnerState;
    }
  }
  return {
    get: () => state,
    set(next: OwnerState): void {
      state = next;
      if (file === undefined) return;
      mkdirSync(dirname(file), { recursive: true });
      const tmp = file + '.tmp';
      writeFileSync(tmp, JSON.stringify(next), 'utf8');
      renameSync(tmp, file);
    },
  };
}
