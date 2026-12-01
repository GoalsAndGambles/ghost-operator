// Owner settings (Requirement 22.1): the live call guard is off unless the owner
// turns it on AND the server has LIVE_GUARD=true. Pure.

import type { GuardNotRunningWhy } from './calls.js';
import type { OwnerState } from './state.js';

export interface OwnerSettings {
  readonly liveGuard: boolean;
}

export const DEFAULT_SETTINGS: OwnerSettings = { liveGuard: false };

export function getSettings(state: OwnerState): OwnerSettings {
  return { ...DEFAULT_SETTINGS, ...(state.settings ?? {}) };
}

export function setLiveGuard(state: OwnerState, on: boolean): OwnerState {
  return { ...state, settings: { ...getSettings(state), liveGuard: on } };
}

export type GuardAvailability = { readonly active: true } | { readonly active: false; readonly why: GuardNotRunningWhy };

// Only the exact string "true" turns the environment switch on.
export function guardAvailability(state: OwnerState, envValue: string | undefined): GuardAvailability {
  if (envValue !== 'true') return { active: false, why: 'env_off' };
  if (!getSettings(state).liveGuard) return { active: false, why: 'owner_setting_off' };
  return { active: true };
}