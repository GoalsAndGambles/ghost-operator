// Runs the retention prune at start and then once a day. The clock and the timer
// are passed in so tests can use a fake clock.

import { DAY_MS, pruneOwnerState } from '../owner/retention.js';
import type { OwnerStore } from './store.js';

export interface RetentionJob {
  // Prune once now. Saves only when something was removed.
  runOnce(): { removedCalls: number; removedTexts: number };
  // Prune now, then every 24 hours. Returns a stop function.
  start(): () => void;
}

export interface RetentionJobOptions {
  readonly store: OwnerStore;
  readonly days: number;
  readonly now: () => number;
  // Defaults to setInterval with unref, so the timer never keeps the process alive.
  readonly every?: (ms: number, fn: () => void) => () => void;
}

function defaultEvery(ms: number, fn: () => void): () => void {
  const t = setInterval(fn, ms);
  t.unref();
  return () => clearInterval(t);
}

export function createRetentionJob(options: RetentionJobOptions): RetentionJob {
  const every = options.every ?? defaultEvery;
  const runOnce = (): { removedCalls: number; removedTexts: number } => {
    const before = options.store.get();
    const r = pruneOwnerState(before, options.now(), options.days);
    if (r.state !== before) options.store.set(r.state);
    return { removedCalls: r.removedCalls, removedTexts: r.removedTexts };
  };
  return {
    runOnce,
    start(): () => void {
      runOnce();
      return every(DAY_MS, () => {
        runOnce();
      });
    },
  };
}
