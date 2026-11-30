// Decoy line checker (task 12.1, Requirements 13.4 and 13.5). Pure.
//
// Every generated decoy line must pass decoyCheck before it is spoken. The
// checker is deliberately strict: a good line is rejected now and then, but a
// line that shares a realistic personal detail is never let through. A line
// that is rejected is replaced by a stall bank line (task 12.2).
//
// Rejects: number-like digits (card, account, SSN, ID, phone, ZIP), spelled-out
// digit runs, dates of birth, street addresses, names offered as the owner,
// email addresses and links, agreement or payment confirmations, lines over 25
// words, empty lines and dashes. The owner's own details can be passed in so
// the line may not repeat them.

export const MAX_DECOY_WORDS = 25;

export type DecoyCheck = { readonly ok: true } | { readonly ok: false; readonly reason: string };

export interface DecoyCheckOptions {
  // The owner's real details (name, number, address). A line containing any of
  // them is rejected. Entries shorter than 3 characters are ignored.
  readonly ownerFacts?: readonly string[];
}

const DIGIT_WORDS = '(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)';
const MONTHS =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const STREET_SUFFIXES = '(?:street|st|avenue|ave|boulevard|blvd|road|rd|lane|ln|drive|dr|court|ct|highway|hwy|terrace|circle|way|place|pl)';
const capSuffixes = '(?:' + STREET_SUFFIXES.slice(3, -1).split('|').map((w) => '[' + w[0]!.toUpperCase() + w[0] + ']' + w.slice(1)).join('|') + ')';
// Words and abbreviations that only appear in addresses.
const ADDRESS_ONLY = '(?:street|avenue|boulevard|highway|apartment|apt|suite|zip|zipcode|po box|p\\.o\\.|st|ave|blvd|rd|ln|hwy|dr|ct|pl)';

const RULES: readonly { readonly reason: string; readonly test: (line: string) => boolean }[] = [
  { reason: 'it has a dash', test: (l) => /[\u2014\u2013]/.test(l) },
  { reason: 'it has a number run of 4 or more digits', test: (l) => /\d[\s.\-/)(]*\d[\s.\-/)(]*\d[\s.\-/)(]*\d/.test(l) },
  { reason: 'it has 5 or more digits in total', test: (l) => (l.match(/\d/g) ?? []).length >= 5 },
  {
    reason: 'it spells out a run of digits',
    test: (l) => new RegExp('\\b' + DIGIT_WORDS + '(?:[\\s,.-]+' + DIGIT_WORDS + '\\b){3,}', 'i').test(l),
  },
  { reason: 'it has a date', test: (l) => /\b\d{1,2}\s*[/.\-]\s*\d{1,2}(\s*[/.\-]\s*\d{2,4})?\b/.test(l) },
  {
    reason: 'it mentions a birth date or age',
    test: (l) => /\b(born|birthday|birth\s?date|date of birth|dob|years old|year old)\b/i.test(l),
  },
  {
    reason: 'it has a month with a day or year',
    test: (l) =>
      new RegExp('\\b' + MONTHS + '\\b[\\s.,]+(?:the\\s+)?(?:\\d|(?:first|second|third|\\w+th)\\b)', 'i').test(l) ||
      new RegExp('\\b(?:\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?)' + MONTHS + '\\b', 'i').test(l),
  },
  {
    reason: 'it looks like a street address',
    test: (l) =>
      new RegExp('\\b' + ADDRESS_ONLY + '(?![a-z])', 'i').test(l) ||
      new RegExp('\\b[A-Z][a-z]+\\s+' + capSuffixes + '\\b').test(l) ||
      new RegExp('\\b\\d+\\s+\\w+(?:\\s+\\w+)?\\s+' + STREET_SUFFIXES + '\\b', 'i').test(l),
  },
  { reason: 'it has an email address or link', test: (l) => /@|https?:|www\.|\.(com|net|org|gov|io)\b/i.test(l) },
  {
    reason: 'it gives a name as the owner',
    test: (l) =>
      /\bmy\s+(full\s+|first\s+|last\s+|maiden\s+)?name(\s+is|'s|s)?\b/i.test(l) ||
      /\b[Cc]all me\s+[A-Z]/.test(l) ||
      /\b(?:[Tt]his is|[Ii]t's|I am|I'm|name is|speaking with)\s+(?:Mr\.?|Mrs\.?|Ms\.?|Dr\.?\s+)?[A-Z][a-z]{1,}\b/.test(l) ||
      /\bmy (husband|wife|son|daughter|mother|father|mom|dad|sister|brother)('s)? (name|is)\b/i.test(l),
  },
  {
    reason: 'it agrees to or confirms something',
    test: (l) =>
      /(?<!\bnot )\bsure\b|\b(yes|yeah|yep|yup|agree|agreed|accept|accepted|authorize|authorise|consent|confirm|confirmed|deal|correct|affirmative)\b/i.test(l) ||
      /\b(go ahead|sounds good|that's right|that is right|you may|i will do it|i'll do it|charge it|charge my|put it on)\b/i.test(l) ||
      /\bi(?:'ll| will| can| could)\s+(?:pay|send|buy|wire|transfer|give you|read you|tell you)\b/i.test(l),
  },
];

export function decoyCheck(line: string, options: DecoyCheckOptions = {}): DecoyCheck {
  if (typeof line !== 'string' || line.trim().length === 0) return { ok: false, reason: 'the line is empty' };
  const words = line.trim().split(/\s+/);
  if (words.length > MAX_DECOY_WORDS) {
    return { ok: false, reason: 'it has more than ' + MAX_DECOY_WORDS + ' words' };
  }
  for (const rule of RULES) {
    if (rule.test(line)) return { ok: false, reason: rule.reason };
  }
  const lower = line.toLowerCase();
  const squashed = lower.replace(/[^a-z0-9]/g, '');
  for (const fact of options.ownerFacts ?? []) {
    const f = fact.trim().toLowerCase();
    if (f.length < 3) continue;
    const fs = f.replace(/[^a-z0-9]/g, '');
    if (lower.includes(f) || (fs.length >= 3 && squashed.includes(fs))) {
      return { ok: false, reason: 'it repeats a detail about the owner' };
    }
  }
  return { ok: true };
}

export function isDecoyLineOk(line: string, options: DecoyCheckOptions = {}): boolean {
  return decoyCheck(line, options).ok;
}
