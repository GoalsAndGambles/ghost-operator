// Simulated Scam Exchange data for the judge demo. Everything here is made up:
// the numbers are fictional 555 numbers, the install ids all start with "sim-"
// and every response that is built only from these is labeled "simulated". It is
// loaded only into an empty Exchange, so real signals are never mixed into it
// by accident. Pure: it only builds data from the time it is given.

import type { Signal } from './signal.js';
import type { FiledReport } from './evidence.js';
import { DAY_MS } from './hotspots.js';

export const SIMULATED_INSTALL_PREFIX = 'sim-';

export function isSimulatedInstall(installId: string): boolean {
  return installId.startsWith(SIMULATED_INSTALL_PREFIX);
}

export interface ExchangeSeed {
  readonly signals: readonly Signal[];
  readonly registrations: Readonly<Record<string, number>>;
  readonly reports: Readonly<Record<string, readonly FiledReport[]>>;
}

interface SeedNumber {
  readonly number: string;
  readonly category: string;
  readonly carrier: string;
  readonly lineType: 'voip' | 'mobile';
  readonly rating: 'failed' | 'C' | 'B';
  readonly installs: number;
  readonly daysAgo: number;
  readonly hour: number;
  readonly asked: readonly string[];
}

const NUMBERS: readonly SeedNumber[] = [
  { number: '+14045550301', category: 'gift cards', carrier: 'Simulated VoIP One', lineType: 'voip', rating: 'failed', installs: 5, daysAgo: 1, hour: 10, asked: ['gift card numbers'] },
  { number: '+16465550302', category: 'government threat', carrier: 'Simulated VoIP One', lineType: 'voip', rating: 'failed', installs: 4, daysAgo: 2, hour: 14, asked: ['a payment to avoid arrest'] },
  { number: '+12125550303', category: 'bank threat', carrier: 'Simulated Mobile', lineType: 'mobile', rating: 'C', installs: 3, daysAgo: 3, hour: 10, asked: ['a one-time code'] },
  { number: '+17025550304', category: 'payment demand', carrier: 'Simulated VoIP Two', lineType: 'voip', rating: 'failed', installs: 3, daysAgo: 12, hour: 16, asked: ['a payment on a past due balance'] },
  { number: '+13055550305', category: 'crypto', carrier: 'Simulated VoIP Two', lineType: 'voip', rating: 'B', installs: 1, daysAgo: 2, hour: 9, asked: ['a bitcoin transfer'] },
  { number: '+14045550306', category: 'one-time code', carrier: 'Simulated Mobile', lineType: 'mobile', rating: 'failed', installs: 2, daysAgo: 20, hour: 11, asked: ['a one-time code'] },
];

export function simulatedExchangeSeed(now: number): ExchangeSeed {
  const signals: Signal[] = [];
  const registrations: Record<string, number> = {};
  const reports: Record<string, FiledReport[]> = {};
  let nonce = 0;
  for (const n of NUMBERS) {
    for (let i = 1; i <= n.installs; i += 1) {
      const installId = SIMULATED_INSTALL_PREFIX + String(i);
      registrations[installId] = now - 60 * DAY_MS;
      nonce += 1;
      signals.push({
        number: n.number,
        category: n.category,
        decision: i % 2 === 0 ? 'voicemail' : 'block',
        callerIdRating: n.rating,
        issuedAreaCode: n.number.slice(2, 5),
        carrier: n.carrier,
        lineType: n.lineType,
        hourBucket: (n.hour + i) % 24,
        installId,
        timestamp: now - n.daysAgo * DAY_MS + i * 60_000,
        nonce: 'seed-' + String(nonce),
      });
    }
  }
  // Two numbers have two or more owner-filed reports, so their evidence packs exist.
  for (const n of [NUMBERS[0], NUMBERS[1]]) {
    if (n === undefined) continue;
    reports[n.number] = [1, 2].map((i) => ({
      installId: SIMULATED_INSTALL_PREFIX + String(i),
      filedAt: now - (n.daysAgo - 0.5) * DAY_MS + i * 60_000,
      askedFor: n.asked,
    }));
  }
  return { signals, registrations, reports };
}
