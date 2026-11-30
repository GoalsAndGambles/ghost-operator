// The one sentence the owner hears before a call is bridged (Requirement 6.3).
// Pure. It only restates facts from the signals and the caller's own words, so
// it can say nothing the review card does not already say. It never says
// "calling from", never names anyone who is not in the caller name lookup, and
// has no dash.

import type { Signals } from '../engine/types.js';

export const MAX_WHISPER_WORDS_SAID = 14;

function plain(s: string): string {
  return s.replace(/[\u2014\u2013]/g, ' ').replace(/[<>&"]/g, ' ').replace(/[.!?]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function clipWords(s: string, max: number): string {
  const words = plain(s).split(' ').filter((w) => w !== '');
  return words.slice(0, max).join(' ');
}

export function whisperText(signals: Signals): string {
  const parts: string[] = [];
  if (signals.accessCode?.valid === true) parts.push('access code ' + plain(signals.accessCode.name));
  else if (signals.listMatch === 'allow') parts.push('on your allow list');
  if (signals.stir === 'failed') parts.push('caller ID failed verification');
  else if (signals.stir !== 'not_available') parts.push('caller ID rated ' + signals.stir);
  if (signals.issuedIn !== undefined && plain(signals.issuedIn) !== '') parts.push('number issued in ' + plain(signals.issuedIn));
  if (signals.callerName !== undefined && plain(signals.callerName) !== '') parts.push('lookup name ' + plain(signals.callerName));
  if ((signals.stated?.pressure ?? []).length > 0) parts.push('pressure tactic used');
  const said = signals.stated === undefined ? '' : clipWords(signals.stated.text, MAX_WHISPER_WORDS_SAID);
  if (said !== '') parts.push('said ' + said);
  return parts.length === 0 ? 'A screened caller is on the line.' : 'Screened caller, ' + parts.join(', ') + '.';
}
