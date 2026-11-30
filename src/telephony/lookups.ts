// Lookups for a live call (Requirements 2.1 to 2.3 and 15.3), bounded so a slow
// lookup never stalls the call. The adapters already have a 3 second guard and
// the daily lookup cap (src/lookup). This module adds one more bound on the
// whole bundle, and builds the engine signals from what came back.
//
// Lookups start when the call arrives and run while the caller answers the
// questions, so they are normally done by the time the interview ends.

import type { Signals, StirVerstat } from '../engine/types.js';
import { isSilentInterview, spoofSignals } from '../engine/spoof.js';
import type { CarrierTags, NanpaTable, SpoofWatchList } from '../engine/spoof.js';
import { lookupNumber, type LookupSet, type NumberLookupFacts } from '../lookup/index.js';
import { lookupNetwork, type NetworkSource } from '../lookup/network.js';
import type { NetworkFlag } from '../engine/types.js';

export interface LookupBundle {
  readonly facts: NumberLookupFacts;
  readonly network?: NetworkFlag;
  readonly missing: readonly string[];
}

export const EMPTY_BUNDLE: LookupBundle = { facts: {}, missing: ['caller lookups'] };

export interface SpoofConfig {
  readonly watch?: SpoofWatchList;
  readonly nanpa?: NanpaTable;
  readonly carrierTags?: CarrierTags;
}

export interface LookupDeps {
  readonly lookups?: LookupSet;
  readonly networkSource?: NetworkSource;
  // Called before a lookup that would use the network (the daily lookup cap).
  readonly allowLookup?: () => boolean;
  readonly timeoutMs?: number;
}

// Never rejects. Any failure gives the empty bundle, and the call goes on.
export function startLookups(deps: LookupDeps, number: string, now: number): Promise<LookupBundle> {
  return Promise.all([
    lookupNumber(deps.lookups ?? {}, number, now, { allow: deps.allowLookup, timeoutMs: deps.timeoutMs }),
    lookupNetwork(deps.networkSource, number, { timeoutMs: deps.timeoutMs === undefined ? undefined : Math.min(deps.timeoutMs, 1000) }),
  ]).then(
    ([numberFacts, net]): LookupBundle => ({
      facts: numberFacts.facts,
      network: net.network,
      missing: net.missing === undefined ? numberFacts.missing : [...numberFacts.missing, net.missing],
    }),
    () => EMPTY_BUNDLE,
  );
}

// Wait for the bundle, but never longer than boundMs. A bundle that is late is
// treated as missing and the call goes on with the signals it has.
export async function boundedBundle(p: Promise<LookupBundle>, boundMs: number): Promise<LookupBundle> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<LookupBundle>((resolve) => {
    timer = setTimeout(() => resolve(EMPTY_BUNDLE), boundMs);
  });
  try {
    return await Promise.race([p, late]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export interface SignalInput {
  readonly from: string;
  readonly stir: StirVerstat;
  readonly bundle: LookupBundle;
  readonly ownerNumber?: string;
  readonly spoof?: SpoofConfig;
  readonly answers?: Readonly<Record<string, string>>;
}

// Engine signals from what the call and the lookups returned. A fact that was
// not looked up is left out, so the engine and the card say "not available".
export function liveSignals(input: SignalInput): Signals {
  const f = input.bundle.facts;
  const base: Signals = {
    from: input.from,
    stir: input.stir,
    lineType: f.lineType,
    carrier: f.carrier,
    callerName: f.callerName,
    issuedIn: f.issuedIn,
    ftc: f.ftc,
    watchList: f.watchList,
    network: input.bundle.network,
  };
  const s = input.spoof;
  if (s === undefined || (s.watch === undefined && s.nanpa === undefined && s.carrierTags === undefined)) return base;
  return {
    ...base,
    spoof: spoofSignals({
      from: input.from,
      stir: input.stir,
      lineType: f.lineType,
      carrier: f.carrier,
      ownerNumber: input.ownerNumber,
      watch: s.watch,
      nanpa: s.nanpa,
      carrierTags: s.carrierTags,
      silent: input.answers === undefined ? undefined : isSilentInterview(input.answers),
    }),
  };
}
