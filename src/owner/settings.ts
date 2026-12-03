// Owner settings (Requirement 22.1 and 37.14). Every one is a plain switch the owner changes on the desk, plus the view the
// desk opens in. Pure.
//
//   liveGuard             off by default: the live call guard needs this AND LIVE_GUARD=true on the server
//   codesOn               on: off means access codes are ignored and everyone is screened
//   familyPhraseOn        on: off means the family question is not asked (the saved phrase stays)
//   linkAutoOpen          on: off means an approved site goes to the check page like any other link
//   pushAlerts            on: off means no push alert is sent
//   emailAlerts           on: off means no email alert is sent
//   ownerSmsAlerts        on: the owner text alert still needs its environment settings (Requirement 35.17)
//   callerTextCheck       on: the caller text check still needs its environment settings (Requirement 36.8)
//   confirmedRingThrough  off by default: a number confirmed by text rings through (Requirement 36.12)
//   deskView              simple (default for a new owner) or full

import type { GuardNotRunningWhy } from './calls.js';
import type { OwnerState } from './state.js';

export const BOOLEAN_SETTINGS = [
  'liveGuard',
  'confirmedRingThrough',
  'codesOn',
  'familyPhraseOn',
  'linkAutoOpen',
  'pushAlerts',
  'emailAlerts',
  'ownerSmsAlerts',
  'callerTextCheck',
] as const;
export type BooleanSettingKey = (typeof BOOLEAN_SETTINGS)[number];
export type DeskView = 'simple' | 'full';

export interface OwnerSettings {
  readonly liveGuard: boolean;
  readonly confirmedRingThrough: boolean;
  readonly codesOn: boolean;
  readonly familyPhraseOn: boolean;
  readonly linkAutoOpen: boolean;
  readonly pushAlerts: boolean;
  readonly emailAlerts: boolean;
  readonly ownerSmsAlerts: boolean;
  readonly callerTextCheck: boolean;
  readonly deskView: DeskView;
}

export const DEFAULT_SETTINGS: OwnerSettings = {
  liveGuard: false,
  confirmedRingThrough: false,
  codesOn: true,
  familyPhraseOn: true,
  linkAutoOpen: true,
  pushAlerts: true,
  emailAlerts: true,
  ownerSmsAlerts: true,
  callerTextCheck: true,
  deskView: 'simple',
};

export function getSettings(state: OwnerState): OwnerSettings {
  return { ...DEFAULT_SETTINGS, ...(state.settings ?? {}) };
}

export function setLiveGuard(state: OwnerState, on: boolean): OwnerState {
  return { ...state, settings: { ...getSettings(state), liveGuard: on } };
}

export function setConfirmedRingThrough(state: OwnerState, on: boolean): OwnerState {
  return { ...state, settings: { ...getSettings(state), confirmedRingThrough: on } };
}

export function isBooleanSetting(key: string): key is BooleanSettingKey {
  return (BOOLEAN_SETTINGS as readonly string[]).includes(key);
}

export type ApplySettingResult = { readonly ok: true; readonly state: OwnerState } | { readonly ok: false; readonly error: string };

// Change one setting. Only the keys above, only a value of the right type.
export function applySetting(state: OwnerState, key: string, value: unknown): ApplySettingResult {
  if (key === 'deskView') {
    if (value !== 'simple' && value !== 'full') return { ok: false, error: 'deskView must be simple or full' };
    return { ok: true, state: { ...state, settings: { ...getSettings(state), deskView: value } } };
  }
  if (!isBooleanSetting(key)) return { ok: false, error: 'That setting does not exist.' };
  if (typeof value !== 'boolean') return { ok: false, error: key + ' must be true or false' };
  return { ok: true, state: { ...state, settings: { ...getSettings(state), [key]: value } } };
}

export type GuardAvailability = { readonly active: true } | { readonly active: false; readonly why: GuardNotRunningWhy };

// Only the exact string "true" turns the environment switch on.
export function guardAvailability(state: OwnerState, envValue: string | undefined): GuardAvailability {
  if (envValue !== 'true') return { active: false, why: 'env_off' };
  if (!getSettings(state).liveGuard) return { active: false, why: 'owner_setting_off' };
  return { active: true };
}
