// Small pure text helpers shared by the engine. No I/O.

const DODGE_PHRASES: readonly string[] = [
  "don't know",
  'not sure',
  "can't say",
  'no comment',
  'none of your business',
  'does not matter',
  'doesnt matter',
  'just connect me',
  'just call them',
  'whatever',
  'i do not know',
  'i dont know',
];

const SHORT_RESPONSES: ReadonlySet<string> = new Set([
  'yes',
  'no',
  'maybe',
  'ok',
  'okay',
  'sure',
  'hi',
  'hello',
  'um',
  'uh',
  'nothing',
  'idk',
  'dunno',
  'nah',
  'yea',
  'yeah',
]);

export function normalize(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

// A vague answer is empty, too short, a one-word filler, or a dodge phrase.
export function isVagueAnswer(text: string): boolean {
  const t = normalize(text);
  if (t.length === 0) return true;
  if (t.length < 3) return true;
  if (SHORT_RESPONSES.has(t)) return true;
  for (const phrase of DODGE_PHRASES) {
    if (t.includes(phrase)) return true;
  }
  return false;
}

// Remove em dashes and en dashes so review text never contains them.
export function stripDashes(text: string): string {
  return text.replace(/[\u2014\u2013]/g, ' ');
}
