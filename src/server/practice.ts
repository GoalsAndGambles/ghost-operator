// Spot the scam practice (Requirement 30).
//
// The pool is the simulator scenarios plus a few new texts and emails. Each item carries its eval label ("real" or
// "scam"), which is the answer key. The verdict shown after an answer is the real engine's: runSimCall for calls and
// reviewText for texts and emails. Nothing is stored, and nothing here calls a phone, a lookup or a model.
//
// When a scam is not flagged by the engine, the item must say so (a miss note), and the page says "The ghost missed
// this one too." A test fails when the label and the engine disagree without that note.

import type { IncomingMessage, ServerResponse } from 'node:http';
import { plainVerdict } from '../web/shared/labels.js';
import { reviewText } from '../engine/sms-flags.js';
import { runSimCall } from './simulator.js';
import { SIM_SCENARIOS } from './sim-scenarios.js';
import { emailPracticeItems } from './practice-email.js';
import { clientKey, sendJson } from './http-util.js';
import type { RateLimiter } from './rate-limit.js';

export const PRACTICE_ROUNDS = 8;
export const MISSED_WORDS = 'The ghost missed this one too.';

export type PracticeLabel = 'real' | 'scam';
export type PracticeKind = 'call' | 'text' | 'email';

export type PracticeShown =
  | { readonly kind: 'call'; readonly number: string; readonly lines: readonly string[] }
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'email'; readonly from: string; readonly subject: string; readonly body: string };

export interface PracticeItem {
  readonly id: string;
  readonly kind: PracticeKind;
  readonly label: PracticeLabel;
  // True when the engine does not flag this scam and the item says so.
  readonly missed: boolean;
  readonly shown: PracticeShown;
  readonly engine: { readonly flagged: boolean; readonly verdictWords: string; readonly flags: readonly string[] };
  readonly advice: string;
}

const ADVICE: Readonly<Record<PracticeKind, Readonly<Record<PracticeLabel, string>>>> = {
  call: {
    scam: 'Do not pay or give any details. Hang up, then call the company back on a number you already know.',
    real: 'A call like this is fine to take. If you are ever unsure, hang up and call back on a number you already know.',
  },
  text: {
    scam: 'Do not tap the link or reply. Forward the text to 7726 and delete it.',
    real: 'This looks fine. A link you did not expect is still worth checking before you tap it.',
  },
  email: {
    scam: 'Do not click or reply. Delete it, and contact the company on a number you already know.',
    real: 'This looks fine. If you are unsure, go to the company site by typing its name yourself.',
  },
};

// New texts, written for this page. The label is the eval label for the item. A scam the engine cannot see carries a note.
interface ExtraText {
  readonly id: string;
  readonly label: PracticeLabel;
  readonly text: string;
  readonly missNote?: string;
}
const EXTRA_TEXTS: readonly ExtraText[] = [
  { id: 'x-text-doctor', label: 'real', text: 'Dr. Patel\'s office: your appointment is tomorrow at 9:30. Please call the front desk if you need to change it.' },
  { id: 'x-text-pharmacy', label: 'real', text: 'Your prescription is ready for pickup at the pharmacy counter. Bring a photo ID.' },
  { id: 'x-text-bank-freeze', label: 'scam', text: 'Your bank: unusual activity. Your account will be frozen. Verify your account now at https://chase-secure-verify.top/login' },
  { id: 'x-text-grandchild', label: 'scam', text: 'Grandma it is me, I lost my phone and I need gift cards right now. Please do not tell mom.' },
  {
    id: 'x-text-rewards',
    label: 'scam',
    text: 'Congratulations! You were picked for our rewards club. Reply YES and we will set up your free membership.',
    missNote: 'The words are friendly and there is no link, number or threat, so the rules find nothing to flag.',
  },
];

function flagsFromReview(text: string): { flagged: boolean; flags: string[] } {
  const r = reviewText(text);
  return { flagged: r.suspicious, flags: r.flags.map((f) => f.text) };
}

function textItem(id: string, label: PracticeLabel, text: string, missNote: string | undefined): PracticeItem {
  const r = flagsFromReview(text);
  return {
    id,
    kind: 'text',
    label,
    missed: missNote !== undefined,
    shown: { kind: 'text', text },
    engine: { flagged: r.flagged, verdictWords: r.flagged ? 'Likely a scam' : 'No warning signs found', flags: r.flags },
    advice: ADVICE.text[label],
  };
}

export function buildPracticeItems(now: number): PracticeItem[] {
  const items: PracticeItem[] = [];
  for (const s of SIM_SCENARIOS) {
    if (s.kind === 'text' && s.text !== undefined) {
      items.push(textItem(s.id, s.label, s.text, s.missNote));
    } else if (s.kind === 'call' && s.call !== undefined) {
      const r = runSimCall(s.call, now, 'practice-' + s.id);
      const guardHits = r.call.guard?.hits ?? [];
      const phrase = r.signals.familyPhrase?.outcome;
      const flagged = r.decision.risk === 'high' || r.decision.action === 'block' || guardHits.length > 0 || (phrase !== undefined && phrase !== 'passed');
      const lines = r.steps
        .filter((st) => st.who === 'caller' && !st.text.startsWith('('))
        .map((st) => st.text);
      if (r.steps.some((st) => st.who === 'caller' && st.text.startsWith('(enters a code'))) lines.unshift('(The caller typed a code on the keypad.)');
      items.push({
        id: s.id,
        kind: 'call',
        label: s.label,
        missed: s.missNote !== undefined,
        shown: { kind: 'call', number: s.call.number, lines },
        engine: {
          flagged,
          verdictWords: flagged ? 'Likely a scam' : plainVerdict(r.decision.risk),
          flags: [...r.plainSummary.found.map((f) => f.text), ...guardHits.map((h) => h.why)].slice(0, 5),
        },
        advice: ADVICE.call[s.label],
      });
    }
  }
  for (const x of EXTRA_TEXTS) items.push(textItem(x.id, x.label, x.text, x.missNote));
  items.push(...emailPracticeItems());
  return items;
}

export function adviceFor(kind: PracticeKind, label: PracticeLabel): string {
  return ADVICE[kind][label];
}

export function createPracticeRoutes(limiter: RateLimiter, now: () => number) {
  // The items are the same for everyone, so they are built once an hour and not on every request.
  let cached: { hour: number; items: PracticeItem[] } | undefined;
  const itemsNow = (): PracticeItem[] => {
    const hour = Math.floor(now() / 3_600_000);
    if (cached === undefined || cached.hour !== hour) cached = { hour, items: buildPracticeItems(now()) };
    return cached.items;
  };
  return async (req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> => {
    if (path !== '/api/practice/items') return false;
    if (req.method !== 'GET') return false;
    if (!limiter.take('practice:' + clientKey(req), now())) {
      sendJson(res, 429, { ok: false, error: 'Slow down a little and try again in a minute.' });
      return true;
    }
    sendJson(res, 200, { ok: true, simulated: true, rounds: PRACTICE_ROUNDS, items: itemsNow() });
    return true;
  };
}
