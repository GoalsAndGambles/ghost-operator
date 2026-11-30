// Telephony settings read from environment variables (task 5). Pure: it takes
// the environment as an argument and reads nothing else.
//
//   HOLD_KEYPRESS       "during" (default) or "before". Task 0 decides which one works:
//                       "during" puts a Gather inside the hold queue's waitUrl, which Twilio's
//                       docs do not confirm. "before" plays the keypad menu before the caller
//                       is placed on hold, and the hold music has no keypad.
//   OWNER_PHONE_NUMBER  the owner's real number. Connect calls it from the Ghost Operator number.
//   GHOST_OPERATOR_NUMBER  the Twilio number (caller ID of Connect calls).
//   DECOY_MODE          "on" turns decoy mode on. Anything else (or unset) leaves it off.
//   MIMIC_MODE          "on" lets the decoy play the owner's own recorded clips (needs a consent recording).
//   HOLD_MUSIC_URL      optional https URL of an audio file to loop while on hold. With none,
//                       the caller hears short spoken updates instead.
//   TWILIO_AUTH_TOKEN, PUBLIC_BASE_URL, TWILIO_ACCOUNT_SID   see server/index.ts.

import { normalizeNumber } from '../owner/lists.js';

export type HoldKeypress = 'during' | 'before';

export interface TelephonyConfig {
  readonly authToken?: string;
  readonly publicBaseUrl?: string;
  readonly ghostNumber?: string;
  readonly ownerNumber?: string;
  readonly holdKeypress: HoldKeypress;
  readonly decoyOn: boolean;
  readonly holdMusicUrl?: string;
}

// Only the exact word "before" (any case, spaces ignored) selects the menu
// before hold. Anything else, including a typo, keeps the default.
export function holdKeypressFromEnv(raw: string | undefined): HoldKeypress {
  return raw !== undefined && raw.trim().toLowerCase() === 'before' ? 'before' : 'during';
}

export function decoyOnFromEnv(raw: string | undefined): boolean {
  return raw !== undefined && raw.trim().toLowerCase() === 'on';
}

// MIMIC_MODE: only the word "on" turns it on (task 13). Off by default.
export function mimicOnFromEnv(raw: string | undefined): boolean {
  return decoyOnFromEnv(raw);
}

function blankToUndefined(v: string | undefined): string | undefined {
  return v === undefined || v.trim() === '' ? undefined : v.trim();
}

export function httpsUrlOrUndefined(v: string | undefined): string | undefined {
  const t = blankToUndefined(v);
  if (t === undefined) return undefined;
  try {
    return new URL(t).protocol === 'https:' ? t : undefined;
  } catch {
    return undefined;
  }
}

export function telephonyConfigFromEnv(env: Readonly<Record<string, string | undefined>>): TelephonyConfig {
  const owner = blankToUndefined(env['OWNER_PHONE_NUMBER']);
  const ghost = blankToUndefined(env['GHOST_OPERATOR_NUMBER']);
  return {
    authToken: blankToUndefined(env['TWILIO_AUTH_TOKEN']),
    publicBaseUrl: blankToUndefined(env['PUBLIC_BASE_URL']),
    ghostNumber: ghost === undefined ? undefined : (normalizeNumber(ghost) ?? undefined),
    ownerNumber: owner === undefined ? undefined : (normalizeNumber(owner) ?? undefined),
    holdKeypress: holdKeypressFromEnv(env['HOLD_KEYPRESS']),
    decoyOn: decoyOnFromEnv(env['DECOY_MODE']),
    holdMusicUrl: httpsUrlOrUndefined(env['HOLD_MUSIC_URL']),
  };
}
