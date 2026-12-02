// The email eval (Requirement 31.4): scripted emails in evals/email/emails.json run through reviewEmail.
// Every email here is SIMULATED and fictional. "Flagged" means the review found at least one red flag. Nothing is
// blocked or deleted, so the honest numbers are: real emails flagged, scams caught and scams missed.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { reviewEmail } from '../src/engine/email.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const EMAIL_FILE = join(HERE, 'email', 'emails.json');

export interface EvalEmail {
  readonly id: string;
  readonly label: 'real' | 'scam';
  readonly from: string;
  readonly subject: string;
  readonly body: string;
  readonly headers?: string;
}

export interface EmailSet {
  readonly label: string;
  readonly emails: readonly EvalEmail[];
}

export interface EmailNumbers {
  readonly total: number;
  readonly real: number;
  readonly scam: number;
  readonly realFlagged: number;
  readonly realFlaggedIds: readonly string[];
  readonly scamsCaught: number;
  readonly scamsMissed: number;
  readonly missedIds: readonly string[];
}

export function loadEmails(): EmailSet {
  return JSON.parse(readFileSync(EMAIL_FILE, 'utf8')) as EmailSet;
}

export function flaggedIds(e: EvalEmail): string[] {
  return reviewEmail({ from: e.from, subject: e.subject, body: e.body, headers: e.headers }).flags.map((f) => f.id.split(':')[0] ?? '');
}

export function evaluateEmails(set: EmailSet = loadEmails()): EmailNumbers {
  const realFlaggedIds: string[] = [];
  const missedIds: string[] = [];
  let real = 0;
  let scam = 0;
  for (const e of set.emails) {
    const flagged = reviewEmail({ from: e.from, subject: e.subject, body: e.body, headers: e.headers }).suspicious;
    if (e.label === 'real') {
      real += 1;
      if (flagged) realFlaggedIds.push(e.id);
    } else {
      scam += 1;
      if (!flagged) missedIds.push(e.id);
    }
  }
  return {
    total: set.emails.length,
    real,
    scam,
    realFlagged: realFlaggedIds.length,
    realFlaggedIds,
    scamsCaught: scam - missedIds.length,
    scamsMissed: missedIds.length,
    missedIds,
  };
}

export function printEmails(): void {
  const set = loadEmails();
  const r = evaluateEmails(set);
  console.log('Ghost Operator email eval (SIMULATED emails, rules only)');
  console.log('Emails: ' + r.total + ' (' + r.real + ' real, ' + r.scam + ' scam)');
  console.log('Real emails flagged (false alarms): ' + r.realFlagged + '/' + r.real + (r.realFlagged > 0 ? ' (' + r.realFlaggedIds.join(', ') + ')' : ''));
  console.log('Scams caught: ' + r.scamsCaught + '/' + r.scam);
  console.log('Missed scams: ' + r.scamsMissed + (r.scamsMissed > 0 ? ' (' + r.missedIds.join(', ') + ')' : ''));
  console.log('No email is blocked or deleted: Ghost Operator does not touch a mailbox. Flagged means "tell the owner".');
}
