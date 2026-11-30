// Turn what a caller typed or said into access code guesses (Requirement 3.1:
// a code by keypad or speech). Pure.
//
// The first prompt asks for "your name, or your access code", so a spoken answer
// is usually a name. Only an answer that looks like a code counts as a wrong
// try when it fails. A name such as "Maria" is checked as a code but never
// counted, so ordinary callers are not locked out of code entry.

export interface CodeInput {
  // Guesses to check, most literal first. Speech has no letter case, so a
  // spoken code is tried as heard, upper case, lower case and capitalized.
  readonly candidates: readonly string[];
  // True when a failed guess counts as a wrong try (Requirements 3.3 and 3.4).
  readonly counts: boolean;
}

const NUMBER_WORDS: Readonly<Record<string, string>> = {
  zero: '0',
  oh: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
};

// Words people say around a code ("my code is 4 8 2 1").
const FILLER: ReadonlySet<string> = new Set(['my', 'the', 'code', 'access', 'passcode', 'is', 'its', 'it', 'um', 'uh']);

export const MIN_CODE_LENGTH = 4;
export const MAX_CODE_LENGTH = 12;

function unique(list: readonly string[]): string[] {
  return [...new Set(list)];
}

export function codeInputFromDigits(digits: string): CodeInput | null {
  const d = digits.trim();
  if (!/^\d{1,32}$/.test(d)) return null;
  return { candidates: [d], counts: true };
}

export function codeInputFromSpeech(speech: string): CodeInput | null {
  const tokens = speech
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 0 && !FILLER.has(t))
    .map((t) => NUMBER_WORDS[t] ?? t);
  if (tokens.length === 0 || tokens.length > MAX_CODE_LENGTH) return null;
  const joined = tokens.join('');
  if (!/^[a-z0-9]+$/.test(joined)) return null;
  if (joined.length < MIN_CODE_LENGTH || joined.length > MAX_CODE_LENGTH) return null;

  const candidates = unique([
    joined,
    joined.toUpperCase(),
    joined.toLowerCase(),
    joined.charAt(0).toUpperCase() + joined.slice(1).toLowerCase(),
  ]);
  const hasDigit = /\d/.test(joined);
  // Each token is a digit run, a mixed token with a digit, or one spelled letter.
  const spelledOut = tokens.every((t) => /\d/.test(t) || t.length === 1);
  if (spelledOut && (hasDigit || tokens.length >= MIN_CODE_LENGTH)) return { candidates, counts: true };
  // A lone word is checked but never counted against the caller.
  if (tokens.length === 1) return { candidates, counts: false };
  return null;
}

// Spoken digits for a callback number ("four oh four five five five ...").
export function spokenDigits(speech: string): string {
  return speech
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((t) => NUMBER_WORDS[t] ?? t)
    .join('')
    .replace(/\D/g, '');
}
