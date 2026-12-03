// The monthly family report (Requirement 32). Pure: it counts what the store holds and writes one plain sentence per
// count. Nothing here is estimated or invented, and a count of zero says so in words.
//
// Counts, for the last 30 days:
//   calls answered     every stored real call the ghost answered
//   scams stopped      calls the owner or the rules blocked, and high risk calls that did not connect
//   warnings           live call guard warnings, and calls where the caller failed the family question
//   links checked      link checks on the check page; sites approved: approvals made in the window
//   top red flags      the three kinds seen most, from texts, link checks and live call guard warnings

import type { CallRecord } from './calls.js';
import type { OwnerState } from './state.js';

export const MONTH_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface MonthLine {
  readonly key: 'calls' | 'scams' | 'warnings' | 'links' | 'approved';
  readonly text: string;
}

export interface MonthReport {
  readonly days: number;
  readonly since: number;
  readonly until: number;
  readonly callsAnswered: number;
  readonly scamsStopped: number;
  readonly warnings: number;
  readonly linksChecked: number;
  readonly sitesApproved: number;
  readonly topFlags: readonly { readonly label: string; readonly count: number }[];
  readonly lines: readonly MonthLine[];
  readonly flagsLine: string;
}

const KIND_LABEL: Readonly<Record<string, string>> = {
  pressure: 'Asked for money or used pressure',
  urgency: 'Pushed to act fast',
  credentials: 'Asked to verify account details',
  package: 'Fake delivery notices',
  shortener: 'Short links that hide the real site',
  tld: 'Website endings used in scams',
  idn: 'Names that imitate real sites',
  'mixed-script': 'Names that imitate real sites',
  userinfo: 'Links that disguise the real site',
  ip: 'Raw number addresses instead of names',
  nodot: 'Links that are not normal website names',
  'bad-domain': 'Sites known for scams',
  lookalike: 'Lookalike website names',
  ftc: 'Numbers with many reports to the FTC',
  watch: 'Numbers on the watch list',
  'display-brand': 'Sender names that copy a real company',
  'sender-lookalike': 'Sender addresses that copy a real company',
  'reply-to': 'Replies sent somewhere else',
  'gift-wire': 'Asks for gift cards or a wire',
  attachment: 'Risky attachments',
};

function kindLabel(kind: string): string {
  return KIND_LABEL[kind] ?? 'Other warning signs';
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

// A call counts as a scam stopped when the owner or the rules blocked it, or it looked high risk and did not connect.
// The owner desk uses this same rule, so its 30 day tile and this report cannot differ (Requirement 37.16).
export function isScamStopped(call: CallRecord): boolean {
  const d = call.decided;
  return d !== undefined && (d.action === 'block' || (call.recommendation.risk === 'high' && d.action !== 'connect'));
}

export function buildMonthReport(state: OwnerState, now: number): MonthReport {
  const since = now - MONTH_DAYS * DAY_MS;
  const inWindow = (at: number): boolean => at > since && at <= now;
  const tally = new Map<string, number>();
  const see = (label: string): void => void tally.set(label, (tally.get(label) ?? 0) + 1);

  let callsAnswered = 0;
  let scamsStopped = 0;
  let warnings = 0;
  for (const call of Object.values(state.calls)) {
    if (call.simulated || !inWindow(call.receivedAt)) continue;
    callsAnswered += 1;
    if (isScamStopped(call)) scamsStopped += 1;
    const hits = call.guard?.hits ?? [];
    warnings += hits.length;
    for (const h of hits) see('On a call: ' + h.category);
    const phrase = call.signals.familyPhrase?.outcome;
    if (phrase !== undefined && phrase !== 'passed') {
      warnings += 1;
      see('Failed the family question');
    }
  }

  for (const t of Object.values(state.texts)) {
    if (!inWindow(t.receivedAt)) continue;
    for (const f of [...t.review.flags, ...t.lookupFlags]) see(kindLabel(f.id.split(':')[0] ?? ''));
  }

  const checks = (state.linkChecks ?? []).filter((c) => inWindow(c.at));
  for (const c of checks) for (const k of c.kinds) see(kindLabel(k));
  const sitesApproved = (state.approvedSites ?? []).filter((s) => inWindow(s.at)).length;

  const topFlags = [...tally.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, 3);

  const linksChecked = checks.length;
  const lines: MonthLine[] = [
    { key: 'calls', text: callsAnswered === 0 ? 'The ghost answered no calls this month.' : 'The ghost answered ' + callsAnswered + ' ' + plural(callsAnswered, 'call', 'calls') + ' this month.' },
    { key: 'scams', text: scamsStopped === 0 ? 'No scam calls were stopped this month.' : scamsStopped + ' ' + plural(scamsStopped, 'call looked', 'calls looked') + ' like ' + plural(scamsStopped, 'a scam', 'scams') + ' and ' + plural(scamsStopped, 'was', 'were') + ' stopped.' },
    { key: 'warnings', text: warnings === 0 ? 'No warnings during calls this month.' : 'The ghost warned you ' + warnings + ' ' + plural(warnings, 'time', 'times') + ' during calls.' },
    { key: 'links', text: linksChecked === 0 ? 'No links were checked this month.' : linksChecked + ' ' + plural(linksChecked, 'link was', 'links were') + ' checked before anyone opened ' + plural(linksChecked, 'it', 'them') + '.' },
    { key: 'approved', text: sitesApproved === 0 ? 'No sites were approved this month.' : sitesApproved + ' ' + plural(sitesApproved, 'site was', 'sites were') + ' approved.' },
  ];

  return {
    days: MONTH_DAYS,
    since,
    until: now,
    callsAnswered,
    scamsStopped,
    warnings,
    linksChecked,
    sitesApproved,
    topFlags,
    lines,
    flagsLine: topFlags.length === 0 ? 'No red flags were seen this month.' : 'The red flags seen most: ' + topFlags.map((f) => f.label + ' (' + f.count + ')').join(', ') + '.',
  };
}
