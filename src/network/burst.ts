// Burst detection (Requirement 18.7). Pure. Counts how many different installs
// reported the same number, the same area code and exchange, or the same carrier
// in the last 24 hours. One install counts once per scope, counter-signals are
// ignored, and a burst needs at least BURST_MIN_INSTALLS installs. The result
// feeds spoofSignals as one more input; it never blocks anything.

import type { BurstInfo } from '../engine/spoof.js';
import { splitNanp } from '../engine/spoof.js';
import type { Signal } from './signal.js';

export const BURST_WINDOW_MS = 24 * 60 * 60 * 1000;
export const BURST_MIN_INSTALLS = 3;

const ORDER: readonly BurstInfo['scope'][] = ['number', 'exchange', 'carrier'];

export function detectBurst(
  signals: readonly Signal[],
  target: { readonly number: string; readonly carrier?: string },
  now: number,
  simulated = false,
): BurstInfo | undefined {
  const recent = signals.filter((s) => s.counter !== true && now - s.timestamp <= BURST_WINDOW_MS && s.timestamp <= now);
  const t = splitNanp(target.number);
  const carrier = target.carrier?.trim().toLowerCase() ?? '';
  const sets: Record<BurstInfo['scope'], Set<string>> = { number: new Set(), exchange: new Set(), carrier: new Set() };
  for (const s of recent) {
    if (s.number === target.number) sets.number.add(s.installId);
    const p = splitNanp(s.number);
    if (t !== undefined && p !== undefined && p.npa === t.npa && p.nxx === t.nxx) sets.exchange.add(s.installId);
    if (carrier !== '' && (s.carrier ?? '').trim().toLowerCase() === carrier) sets.carrier.add(s.installId);
  }
  let best: BurstInfo | undefined;
  for (const scope of ORDER) {
    const installs = sets[scope].size;
    if (installs >= BURST_MIN_INSTALLS && (best === undefined || installs > best.installs)) {
      best = { scope, installs, ...(simulated ? { simulated: true } : {}) };
    }
  }
  return best;
}
