// Report draft builder (task 11.1, Requirements 14.1 and 14.3). Pure: no I/O,
// no clock reads, no network. It builds text the owner can paste into the FTC
// complaint page (reportfraud.ftc.gov) or the Do Not Call complaint page
// (donotcall.gov). Nothing here files anything: there is no public filing API,
// and the owner submits the report themselves.
//
// Facts come only from the call record: the number, the time, the caller's own
// words and what the lookups returned. Operator lines are never quoted. A fact
// that was not looked up is left out, not guessed. Type-only imports keep this
// bundle-safe for the browser.

import type { CallRecord } from '../owner/calls.js';

export const FTC_URL = 'https://reportfraud.ftc.gov';
export const DNC_URL = 'https://donotcall.gov';
export const FCC_URL = 'https://consumercomplaints.fcc.gov';
export const IC3_URL = 'https://www.ic3.gov';
export const TXAG_URL = 'https://www.texasattorneygeneral.gov/consumer-protection/file-consumer-complaint';
export const TEXT_REPORT_NUMBER = '7726';
// Shown next to every official page. None of them has a filing service we can call.
export const OPENS_OFFICIAL_NOTE = 'Opens the official page, you submit it.';
export const MAX_SUMMARY_WORDS = 100;

export const EMPTY_SUMMARY = 'No words from the caller were recorded.';

export const OWNER_FILES_NOTE =
  'Report ready, tap to file. Ghost Operator does not file reports. You copy this text and submit it yourself on the official page.';

export const SIMULATED_BANNER =
  'SIMULATED EXAMPLE. This call was a simulation with made-up data. Do not file it.';

// The two reports the owner can mark as filed.
export type ReportKind = 'ftc' | 'dnc';
// Every official page the draft can point to. All are manual.
export type ReportTargetKind = ReportKind | 'fcc' | 'ic3' | 'txag';

export interface ReportTarget {
  readonly kind: ReportTargetKind;
  readonly label: string;
  readonly url: string;
  // Text to copy into the official form.
  readonly text: string;
}

export interface ReportDraft {
  readonly callId: string;
  readonly simulated: boolean;
  readonly number: string;
  readonly receivedAtIso: string;
  readonly whenLocal: string;
  readonly timeZone: string;
  readonly callerIdRating: string;
  readonly askedFor: readonly string[];
  readonly summary: string;
  readonly note: string;
  readonly ftc: ReportTarget;
  readonly dnc: ReportTarget;
  readonly fcc: ReportTarget;
  // Shown only when the owner ticks that they lost money or personal information.
  readonly ic3: ReportTarget;
  readonly txag: ReportTarget;
  // For scam texts: a number to forward to, not a page.
  readonly textsNote: string;
}

function plain(text: string): string {
  return text.replace(/[\u2014\u2013]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function resolveTimeZone(timeZone: string | undefined): string {
  if (timeZone === undefined || timeZone.length === 0 || timeZone.length > 64) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return timeZone;
  } catch {
    return 'UTC';
  }
}

export function formatLocalTime(ms: number, timeZone: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone, dateStyle: 'medium', timeStyle: 'long' }).format(new Date(ms));
}

// The caller's own words, at most MAX_SUMMARY_WORDS words, nothing added.
export function callerWordsSummary(call: CallRecord): string {
  const words = call.transcript
    .filter((t) => t.speaker === 'caller')
    .map((t) => plain(t.text))
    .join(' ')
    .split(' ')
    .filter((w) => w.length > 0);
  if (words.length === 0) return EMPTY_SUMMARY;
  return words.slice(0, MAX_SUMMARY_WORDS).join(' ');
}

export function callerIdRating(call: CallRecord): string {
  const s = call.signals.stir;
  return s === 'not_available' ? 'not available' : s === 'failed' ? 'failed verification' : 'rated ' + s;
}

// A call is worth a report when the rules recommended a block or the caller used
// a pressure tactic. The owner blocking an unknown caller alone is not evidence of a scam. An allow-listed number or a valid access code
// is never offered for a report.
export function isReportWorthy(call: CallRecord): boolean {
  const s = call.signals;
  if (s.listMatch === 'allow' || s.accessCode?.valid === true) return false;
  if (call.recommendation.action === 'block') return true;
  return (s.stated?.pressure ?? []).length > 0;
}

function lookupLines(call: CallRecord): string[] {
  const s = call.signals;
  const lines: string[] = [];
  const line = [s.lineType, s.carrier ? plain(s.carrier) : undefined].filter((x) => x !== undefined);
  if (line.length > 0) lines.push('Line type and carrier (from lookup): ' + line.join(', '));
  if (s.callerName) lines.push('Caller name (from lookup, may not be the real caller): ' + plain(s.callerName));
  if (s.issuedIn) lines.push('Number issued in: ' + plain(s.issuedIn));
  if (s.ftc && s.ftc.count > 0) {
    lines.push(
      'Other reports of this number: ' + s.ftc.count + ' unverified consumer reports from ' + s.ftc.first + ' to ' + s.ftc.last,
    );
  }
  return lines;
}

export function buildReport(call: CallRecord, timeZone?: string): ReportDraft {
  const tz = resolveTimeZone(timeZone);
  const whenLocal = formatLocalTime(call.receivedAt, tz);
  const rating = callerIdRating(call);
  const askedFor = (call.signals.stated?.pressure ?? []).map(plain).filter((p) => p.length > 0);
  const summary = callerWordsSummary(call);
  const banner = call.simulated ? [SIMULATED_BANNER, ''] : [];

  const common = [
    'Phone number that called: ' + call.signals.from,
    'Date and time of the call: ' + whenLocal + ' (' + tz + ')',
    'Caller ID verification: ' + rating +
      (call.signals.stir === 'failed' ? ' (the number may be faked, so it may belong to someone else)' : ''),
    ...lookupLines(call),
  ];
  const said = ['What the caller said (their own words from the call transcript): ' + summary];
  const asked =
    askedFor.length > 0 ? ['Pressure or payment words the caller used: ' + askedFor.join(', ')] : [];

  const ftcText = [...banner, 'Unwanted or scam call report', ...common, ...said, ...asked].join('\n');
  const dncText = [...banner, 'Do Not Call complaint', ...common, ...said, ...asked].join('\n');
  const textFor = (title: string): string => [...banner, title, ...common, ...said, ...asked].join('\n');

  return {
    callId: call.id,
    simulated: call.simulated,
    number: call.signals.from,
    receivedAtIso: new Date(call.receivedAt).toISOString(),
    whenLocal,
    timeZone: tz,
    callerIdRating: rating,
    askedFor,
    summary,
    note: OWNER_FILES_NOTE,
    ftc: { kind: 'ftc', label: 'FTC report (reportfraud.ftc.gov)', url: FTC_URL, text: ftcText },
    dnc: { kind: 'dnc', label: 'Do Not Call complaint (donotcall.gov)', url: DNC_URL, text: dncText },
    fcc: { kind: 'fcc', label: 'FCC consumer complaint (consumercomplaints.fcc.gov)', url: FCC_URL, text: textFor('FCC consumer complaint: unwanted call') },
    ic3: { kind: 'ic3', label: 'FBI IC3 (ic3.gov)', url: IC3_URL, text: textFor('FBI IC3 complaint: scam call') },
    txag: {
      kind: 'txag',
      label: 'Texas Attorney General consumer complaint (texasattorneygeneral.gov)',
      url: TXAG_URL,
      text: textFor('Texas Attorney General consumer complaint: scam call'),
    },
    textsNote: 'For scam texts, forward them to ' + TEXT_REPORT_NUMBER + ' (carrier spam reporting). You send the text from your own messaging app.',
  };
}
