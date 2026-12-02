// The emails in the practice pool (Requirement 30). They are taken from the email eval, evals/email/emails.json, so the
// answer key is the eval label of the email and not a verdict made here. The verdict is reviewEmail's.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { reviewEmail } from '../engine/email.js';
import type { PracticeItem } from './practice.js';

const FILE = fileURLToPath(new URL('../../evals/email/emails.json', import.meta.url));

interface EvalEmailRow {
  readonly id: string;
  readonly label: 'real' | 'scam';
  readonly from: string;
  readonly subject: string;
  readonly body: string;
  readonly headers?: string;
}

// Which eval emails the practice uses. One is a scam the engine misses, so the page can say so.
const PICKS: readonly string[] = ['e-real-grandson-photos', 'e-real-amazon-shipped', 'e-scam-amazon-suspended', 'e-scam-ceo-gift-cards', 'e-scam-sweepstakes-soft'];
// The scams in PICKS that the email eval shows the engine does not flag. A test keeps this list honest.
const MISSED: ReadonlySet<string> = new Set(['e-scam-sweepstakes-soft']);

export function emailPracticeItems(): PracticeItem[] {
  let rows: EvalEmailRow[];
  try {
    rows = (JSON.parse(readFileSync(FILE, 'utf8')) as { emails: EvalEmailRow[] }).emails;
  } catch {
    // The eval file is not on this host. The practice still works with texts and calls.
    return [];
  }
  const out: PracticeItem[] = [];
  for (const id of PICKS) {
    const e = rows.find((r) => r.id === id);
    if (e === undefined) continue;
    const r = reviewEmail({ from: e.from, subject: e.subject, body: e.body, headers: e.headers });
    out.push({
      id: e.id,
      kind: 'email',
      label: e.label,
      missed: MISSED.has(e.id),
      shown: { kind: 'email', from: e.from, subject: e.subject, body: e.body },
      engine: { flagged: r.suspicious, verdictWords: r.suspicious ? 'Likely a scam' : 'No warning signs found', flags: r.flags.map((f) => f.text) },
      advice: e.label === 'scam'
        ? 'Do not click or reply. Delete it, and contact the company on a number you already know.'
        : 'This looks fine. If you are unsure, go to the company site by typing its name yourself.',
    });
  }
  return out;
}
