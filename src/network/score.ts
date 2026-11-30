// Pure number-scoring for the Scam Exchange.
//
// scoreNumber(signals, now) aggregates an array of verified signals about one
// number and returns whether the number is flagged, the distinct install count,
// the total weighted score and the top scam categories.
//
// Rules (Requirements 15.4 to 15.7):
//   15.4  Count at most one signal per install per number. Young installs
//         (registered less than 7 days before the signal) are weighted at 0.5.
//   15.5  A number is flagged when signals from 3 or more distinct installs
//         arrived in the last 14 days.
//   15.6  A signal's weight halves every 14 days (continuous exponential decay)
//         and drops to 0 after 90 days.
//   15.7  A counter-signal (connect-real) from an install subtracts half the
//         install's dedupe weight for that number so the score only goes down.
//
// This module is pure: no I/O, no side effects.

import type { Signal } from './signal.js';

// Age at which a signal is completely dropped (Requirement 15.6).
export const SIGNAL_DROP_MS = 90 * 24 * 60 * 60 * 1000;

// Half-life for weight decay (Requirement 15.6).
export const HALF_LIFE_MS = 14 * 24 * 60 * 60 * 1000;

// A new install (registered within this many ms of the signal) gets half weight
// (Requirement 15.4). The signal carries the install id; the caller provides
// the install registration timestamps.
export const YOUNG_INSTALL_MS = 7 * 24 * 60 * 60 * 1000;

// Signals from the last 14 days are eligible for the flagging count
// (Requirement 15.5).
export const FLAG_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;

// Minimum distinct installs in FLAG_WINDOW_MS to be flagged (Requirement 15.5).
export const FLAG_MIN_INSTALLS = 3;

export interface ScoreInput {
  // All verified signals for one number, any age.
  readonly signals: readonly Signal[];
  // Registration timestamps, keyed by install id. Missing means unknown (not
  // young). The caller provides these so the scorer remains pure.
  readonly installRegistrations: Readonly<Record<string, number>>;
  // The current time in ms since epoch.
  readonly now: number;
}

export interface ScoreResult {
  // Whether the number is network-flagged (Requirement 15.5).
  readonly flagged: boolean;
  // Distinct installs that reported the number in the last FLAG_WINDOW_MS.
  readonly installs: number;
  // Top scam categories from the signals, most common first.
  readonly categories: readonly string[];
  // Total weighted score (positive = more suspect). Can be 0 or negative when
  // counter-signals dominate.
  readonly weight: number;
}

// Continuous exponential decay. Returns 1.0 at age 0 and < 0.0001 at 90 days.
// Returns 0 for signals older than SIGNAL_DROP_MS (Requirement 15.6).
function decayWeight(ageMs: number): number {
  if (ageMs > SIGNAL_DROP_MS) return 0;
  if (ageMs <= 0) return 1;
  return Math.pow(2, -ageMs / HALF_LIFE_MS);
}

// Whether the install is "young" at the time of the signal (Requirement 15.4).
function isYoungInstall(
  installId: string,
  signalTimestamp: number,
  registrations: Readonly<Record<string, number>>,
): boolean {
  const reg = registrations[installId];
  if (reg === undefined) return false;
  return signalTimestamp - reg < YOUNG_INSTALL_MS;
}

export function scoreNumber(input: ScoreInput): ScoreResult {
  const { signals, installRegistrations, now } = input;

  // Dedupe: keep at most one signal per install. When an install sent multiple
  // signals, keep the most recent non-counter one; the counter-signal is handled
  // separately (Requirement 15.7).
  const latestByInstall = new Map<string, Signal>();
  const counterByInstall = new Map<string, Signal>();

  for (const sig of signals) {
    const ageMs = now - sig.timestamp;
    if (ageMs > SIGNAL_DROP_MS) continue; // Dropped (Requirement 15.6).

    if (sig.counter) {
      // Keep the most recent counter-signal per install.
      const existing = counterByInstall.get(sig.installId);
      if (existing === undefined || sig.timestamp > existing.timestamp) {
        counterByInstall.set(sig.installId, sig);
      }
    } else {
      // Keep the most recent non-counter signal per install.
      const existing = latestByInstall.get(sig.installId);
      if (existing === undefined || sig.timestamp > existing.timestamp) {
        latestByInstall.set(sig.installId, sig);
      }
    }
  }

  // Installs that reported in the last FLAG_WINDOW_MS (Requirement 15.5).
  let flagInstalls = 0;
  for (const sig of latestByInstall.values()) {
    const ageMs = now - sig.timestamp;
    if (ageMs <= FLAG_WINDOW_MS) {
      flagInstalls += 1;
    }
  }

  // Calculate total weighted score (Requirement 15.4, 15.6).
  let totalWeight = 0;
  for (const sig of latestByInstall.values()) {
    const ageMs = now - sig.timestamp;
    let w = decayWeight(ageMs);
    if (isYoungInstall(sig.installId, sig.timestamp, installRegistrations)) {
      w *= 0.5; // Young install half-weight (Requirement 15.4).
    }
    totalWeight += w;
  }

  // Apply counter-signals: subtract half the install's weight (Requirement 15.7).
  for (const [installId, counterSig] of counterByInstall.entries()) {
    const regularSig = latestByInstall.get(installId);
    if (regularSig !== undefined) {
      // The counter subtracts half of that install's weighted contribution.
      const ageMs = now - regularSig.timestamp;
      let w = decayWeight(ageMs);
      if (isYoungInstall(installId, regularSig.timestamp, installRegistrations)) {
        w *= 0.5;
      }
      // Counter itself also decays.
      const counterAgeMs = now - counterSig.timestamp;
      const counterDecay = decayWeight(counterAgeMs);
      totalWeight -= (w * 0.5) * counterDecay;
    } else {
      // Counter with no prior signal from this install: apply a small negative.
      const ageMs = now - counterSig.timestamp;
      const youngFactor = isYoungInstall(installId, counterSig.timestamp, installRegistrations)
        ? 0.5
        : 1;
      totalWeight -= decayWeight(ageMs) * youngFactor * 0.5;
    }
  }

  // Top categories (Requirement 15.5): from the flag-window signals, most common first.
  const catCounts = new Map<string, number>();
  for (const sig of latestByInstall.values()) {
    const ageMs = now - sig.timestamp;
    if (ageMs <= FLAG_WINDOW_MS) {
      catCounts.set(sig.category, (catCounts.get(sig.category) ?? 0) + 1);
    }
  }
  const categories = [...catCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([cat]) => cat);

  return {
    flagged: flagInstalls >= FLAG_MIN_INSTALLS,
    installs: flagInstalls,
    categories,
    weight: totalWeight,
  };
}
