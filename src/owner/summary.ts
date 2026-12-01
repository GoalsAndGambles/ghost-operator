// Plain call summary (Requirement 21). One card in plain words with four parts:
// What we found, What we did, What you should do, What happens next.
//
// No model runs here. Every sentence is rendered by a fixed template from typed
// facts (renderSentence), and every fact is checked against what the engine
// returned (signals, the recorded decision, the guard record) or what the caller
// said. checkSummarySentence re-renders each sentence from its facts, so text
// that was edited or invented fails, and it runs the existing grounding check
// (checkReview) on the facts that checkReview knows. A sentence that fails is
// dropped and never shown.
//
// Pure: no I/O, no clock reads. Bundle-safe: the engine imports are the review
// checker (which only imports types and text helpers) and types.

import { checkReview } from '../engine/review.js';
import { CALL_BACK_ADVICE } from '../engine/guard.js';
import type { SmsReview } from '../engine/sms-flags.js';
import type { LineType, Signals } from '../engine/types.js';
import { isReportWorthy } from '../report/draft.js';
import type { CallRecord } from './calls.js';
import type { DecoyInfo, DecisionSource, GuardRecord, OwnerAction, RecordedDecision, VoicemailInfo } from './calls.js';

export const SUMMARY_HEADINGS = ['What we found', 'What we did', 'What you should do', 'What happens next'] as const;

export type SummaryFact =
  | { readonly k: 'issuedIn' | 'carrier' | 'callerName' | 'stir' | 'watch' | 'codeName' | 'list' | 'reason' | 'from' | 'fixed'; readonly v: string }
  | { readonly k: 'lineType'; readonly v: LineType }
  | { readonly k: 'ftc'; readonly count: number; readonly first: string; readonly last: string; readonly atLeast: boolean }
  | { readonly k: 'pressure'; readonly v: readonly string[] }
  | { readonly k: 'phrase'; readonly v: 'passed' | 'failed' | 'no_answer' | 'locked' }
  | { readonly k: 'network'; readonly installs: number; readonly simulated: boolean }
  | { readonly k: 'said'; readonly v: string; readonly cut: boolean }
  | { readonly k: 'decided'; readonly v: OwnerAction; readonly source: DecisionSource }
  | { readonly k: 'decoy'; readonly seconds: number }
  | { readonly k: 'voicemail'; readonly seconds: number }
  | { readonly k: 'guard'; readonly status: GuardRecord['status']; readonly hits: number; readonly why?: string }
  | { readonly k: 'guardHit'; readonly said: string; readonly why: string }
  | { readonly k: 'domains'; readonly v: readonly string[] }
  | { readonly k: 'flag'; readonly v: string };

export interface SummarySentence {
  readonly id: string;
  readonly text: string;
  readonly facts: readonly SummaryFact[];
}

export interface PlainSummary {
  readonly subject: 'call' | 'text';
  readonly simulated: boolean;
  readonly found: readonly SummarySentence[];
  readonly did: readonly SummarySentence[];
  // At most one sentence: the one action, or "Nothing".
  readonly should: readonly SummarySentence[];
  readonly next: readonly SummarySentence[];
  // The one-line version of what we did, for the decision log.
  readonly headline: string;
  // How many sentences failed the grounding check and were dropped.
  readonly dropped: number;
}

export interface SummaryContext {
  readonly sharingOn: boolean;
  readonly reportFiled?: boolean;
  // True when the number is on the owner's block list right now.
  readonly numberOnBlockList?: boolean;
  // Values that must never appear (for example a demo access code). Matching sentences are dropped.
  readonly secrets?: readonly string[];
}

// What the owner's data says about one call. Community sharing is not wired to a setting yet, so it is off.
export function summaryContextFor(
  state: { readonly block: readonly string[]; readonly reportsFiled: Readonly<Record<string, object>> },
  call: CallRecord,
): SummaryContext {
  return {
    sharingOn: false,
    numberOnBlockList: state.block.includes(call.signals.from),
    reportFiled: Object.keys(state.reportsFiled[call.id] ?? {}).length > 0,
  };
}

export function allSentences(s: PlainSummary): SummarySentence[] {
  return [...s.found, ...s.did, ...s.should, ...s.next];
}

// --- Text helpers ---

function clean(s: string): string {
  return s.replace(/[\u2014\u2013]/g, ' ').replace(/\s+/g, ' ').trim();
}
// Quote-safe: a double quote inside a quoted phrase becomes a single quote on both sides of every comparison.
function q(s: string): string {
  return clean(s).replace(/"/g, "'");
}

const LINE_LABEL: Readonly<Record<LineType, string>> = { mobile: 'a mobile line', landline: 'a landline', voip: 'an internet phone line', other: 'another kind of phone line' };
const ACTION_PHRASE: Readonly<Record<OwnerAction, string>> = {
  connect: 'put the call through',
  voicemail: 'send the caller to voicemail',
  callback: 'ask for a callback',
  block: 'block the caller',
};
const CALLER_PHRASE: Readonly<Record<OwnerAction, string>> = {
  connect: 'be put through',
  voicemail: 'leave a voicemail',
  callback: 'ask for a callback',
  block: 'end the call',
};
const NOT_RUNNING_WHY: Readonly<Record<string, string>> = {
  owner_setting_off: 'it is off in your settings',
  env_off: 'it is not switched on for this server',
  cap_reached: 'the daily limit for the guard was reached',
  timeout: 'it did not start in time',
  error: 'the transcription service reported an error',
  no_callback: 'no transcript arrived',
};

// Fixed sentences. A fact { k: 'fixed', v: id } must render to exactly this text.
const FIXED: Readonly<Record<string, string>> = {
  none: 'We could not read any facts for this call.',
  evasive: 'The caller would not say clearly who they are or why they called.',
  screened: 'We asked the caller who they are and why they are calling.',
  on_hold: 'We asked the caller to hold while you decide.',
  rules_connect: 'We put the call through right away.',
  rules_block: 'We ended the call politely, and it never rang your phone.',
  rules_voicemail: 'We sent the caller to voicemail.',
  callback_number: CALL_BACK_ADVICE,
  guard_do: 'If you are still on the call, end it. Do not send money or read out any codes.',
  file_report: 'Tap to file the report. It is ready for you, and you send it yourself.',
  call_back_trusted: 'If you call them back, use a number you already trust, not only the one they gave you.',
  check_voicemail: 'Check the voicemail when you have a moment.',
  choose_now: 'Choose Connect, Voicemail, Callback or Block on the review card.',
  nothing: 'Nothing. You do not need to do anything.',
  hold_rule: 'If you do nothing, the rules choose after 45 seconds, and a connect becomes voicemail.',
  block_howto: 'The call was ended. To stop this number for good, add it to your block list.',
  blocked_for_you: 'The number is on your block list, so it is blocked for you.',
  sharing_on: 'Community sharing is on, so this number, a category and its area code are shared with Scam Watch. Nothing else is shared.',
  sharing_off: 'Community sharing is off, so nothing was shared.',
  report_not_filed: 'Ghost Operator does not file reports. Nothing is reported until you tap to file it.',
  report_filed: 'You marked the report as filed.',
  next_nothing: 'Nothing more happens. The call is kept in your decision log.',
  text_opened_never: 'We read the text as plain words. We never opened a link and sent no reply.',
  text_should_flagged: 'Do not tap the link or reply. Forward the text to 7726 (carrier spam reporting).',
  text_should_clear: 'Nothing is needed. Do not tap links you did not expect.',
  text_next: 'Nothing more happens. Forwarding to 7726 is up to you.',
  text_clear_found: 'We found no red flags. That does not mean the text is safe.',
};

function renderWhere(f: readonly SummaryFact[]): string | undefined {
  let area: string | undefined;
  let lt: string | undefined;
  let carrier: string | undefined;
  for (const x of f) {
    if (x.k === 'issuedIn') area = x.v;
    else if (x.k === 'lineType') lt = LINE_LABEL[x.v];
    else if (x.k === 'carrier') carrier = x.v;
  }
  if (area === undefined && lt === undefined && carrier === undefined) return undefined;
  const head = area !== undefined ? 'This is a number registered in ' + area : 'This number';
  const line = lt !== undefined ? (area !== undefined ? ', on ' + lt : ' is ' + lt) : '';
  const car = carrier !== undefined ? (lt !== undefined || area !== undefined ? ' with ' + carrier : ' is with ' + carrier) : '';
  return head + line + car + '.';
}

function fact<K extends SummaryFact['k']>(f: readonly SummaryFact[], k: K): (SummaryFact & { readonly k: K }) | undefined {
  return f.find((x) => x.k === k) as (SummaryFact & { readonly k: K }) | undefined;
}

// The only place summary text is made. Returns undefined for an unknown id or missing facts.
export function renderSentence(id: string, f: readonly SummaryFact[]): string | undefined {
  const fixed = fact(f, 'fixed');
  if (id === 'fixed') return fixed !== undefined ? FIXED[fixed.v] : undefined;
  switch (id) {
    case 'where':
      return renderWhere(f);
    case 'stir': {
      const s = fact(f, 'stir')?.v;
      if (s === undefined) return undefined;
      if (s === 'failed') return 'Caller ID failed verification, so this number may be faked and the lookups may describe someone else.';
      if (s === 'not_available') return 'Caller ID verification was not available for this call.';
      return 'Caller ID was rated ' + s + '.';
    }
    case 'name': {
      const n = fact(f, 'callerName')?.v;
      return n === undefined ? undefined : 'The caller name lookup shows "' + n + '". That comes from a lookup, not from the caller.';
    }
    case 'ftc': {
      const t = fact(f, 'ftc');
      return t === undefined
        ? undefined
        : 'There are ' + (t.atLeast ? 'at least ' : '') + t.count + ' unverified consumer reports about this number from ' + t.first + ' to ' + t.last + '.';
    }
    case 'watch': {
      const w = fact(f, 'watch')?.v;
      return w === undefined ? undefined : 'The number is on the Scam Watch watch list (' + w + ').';
    }
    case 'network': {
      const n = fact(f, 'network');
      return n === undefined ? undefined : n.installs + ' other Ghost Operator users reported this number in the last 14 days' + (n.simulated ? ' (simulated network data)' : '') + '.';
    }
    case 'list': {
      const l = fact(f, 'list')?.v;
      return l === undefined ? undefined : 'The number is on your ' + l + ' list.';
    }
    case 'code': {
      const c = fact(f, 'codeName')?.v;
      return c === undefined ? undefined : 'An access code you made, named "' + c + '", was used.';
    }
    case 'said': {
      const s = fact(f, 'said');
      return s === undefined ? undefined : 'The caller said: "' + s.v + (s.cut ? '..."' : '"');
    }
    case 'pressure': {
      const p = fact(f, 'pressure');
      return p === undefined || p.v.length === 0 ? undefined : 'The caller used a pressure tactic: ' + p.v.join(', ') + '.';
    }
    case 'phrase': {
      const p = fact(f, 'phrase')?.v;
      if (p === undefined) return undefined;
      if (p === 'passed') return 'The caller asked for money or used a pressure tactic and knew the family phrase. Call them back on the number you already have before sending anything.';
      if (p === 'locked') return 'This access code used its failed family phrase tries today and the caller asked for money, so the call went to voicemail with no question. The code may have leaked.';
      return 'The caller gave a valid code and asked for money, but did not know the family phrase.';
    }
    case 'guard_hit': {
      const g = fact(f, 'guardHit');
      return g === undefined ? undefined : 'During the call the caller said "' + g.said + '". ' + g.why;
    }
    case 'reason': {
      const r = fact(f, 'reason')?.v;
      return r === undefined ? undefined : 'Why: ' + r;
    }
    case 'decided': {
      const d = fact(f, 'decided');
      if (d === undefined) return undefined;
      if (d.source === 'owner') return 'You chose to ' + ACTION_PHRASE[d.v] + '.';
      if (d.source === 'timeout') return 'You did not answer in 45 seconds, so the rules chose to ' + ACTION_PHRASE[d.v] + '.';
      if (d.source === 'caller') return 'The caller chose to ' + CALLER_PHRASE[d.v] + '.';
      return d.v === 'connect' ? FIXED['rules_connect'] : d.v === 'block' ? FIXED['rules_block'] : d.v === 'voicemail' ? FIXED['rules_voicemail'] : 'The rules chose to ' + ACTION_PHRASE[d.v] + '.';
    }
    case 'decoy': {
      const d = fact(f, 'decoy');
      return d === undefined ? undefined : 'Decoy mode kept the caller talking for ' + d.seconds + (d.seconds === 1 ? ' second.' : ' seconds.');
    }
    case 'voicemail_left': {
      const v = fact(f, 'voicemail');
      return v === undefined ? undefined : 'The caller left a voicemail of ' + v.seconds + (v.seconds === 1 ? ' second.' : ' seconds.');
    }
    case 'guard': {
      const g = fact(f, 'guard');
      if (g === undefined) return undefined;
      if (g.status === 'not_running') return 'The live call guard was not running on this call (' + (g.why ?? 'unknown') + '). Nothing on the call was listened to.';
      if (g.hits > 0) return 'The live call guard warned you ' + g.hits + (g.hits === 1 ? ' time' : ' times') + ' during the call. It never hangs up for you.';
      return 'The live call guard listened to the caller\'s side of the call and found no scam signs.';
    }
    case 'text_from': {
      const n = fact(f, 'from')?.v;
      return n === undefined ? undefined : 'The text came from ' + n + '.';
    }
    case 'text_flag': {
      const t = fact(f, 'flag')?.v;
      return t === undefined ? undefined : 'Red flag: ' + t;
    }
    case 'text_domains': {
      const d = fact(f, 'domains');
      return d === undefined || d.v.length === 0 ? undefined : 'The text mentions these website names: ' + d.v.join(', ') + '. They were read as text and never opened.';
    }
    default:
      return undefined;
  }
}

function sentence(id: string, facts: readonly SummaryFact[]): SummarySentence | undefined {
  const text = renderSentence(id, facts);
  return text === undefined ? undefined : { id, text, facts };
}
const fixedSentence = (key: string): SummarySentence => ({ id: 'fixed', text: FIXED[key] ?? '', facts: [{ k: 'fixed', v: key }] });

// --- Checking ---

// What a sentence is checked against.
export interface SummarySource {
  readonly signals?: Signals;
  readonly said: readonly string[];
  readonly reasons: readonly string[];
  readonly decided?: RecordedDecision;
  readonly decoy?: DecoyInfo;
  readonly voicemail?: VoicemailInfo;
  readonly guard?: GuardRecord;
  readonly review?: SmsReview;
  readonly from?: string;
}

export function sourceOfCall(call: CallRecord): SummarySource {
  const said = call.transcript.filter((t) => t.speaker === 'caller').map((t) => q(t.text));
  const stated = call.signals.stated?.text;
  if (stated !== undefined && stated !== '') said.push(q(stated));
  return {
    signals: call.signals,
    said,
    reasons: call.recommendation.reasons.map(clean),
    decided: call.decided,
    decoy: call.decoy,
    voicemail: call.voicemail,
    guard: call.guard,
  };
}

const URL_RE = /https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|xyz|top|co|info)\b/i;

function factOk(f: SummaryFact, src: SummarySource): boolean {
  const s = src.signals;
  switch (f.k) {
    case 'fixed':
      return FIXED[f.v] !== undefined;
    case 'issuedIn':
      return s?.issuedIn !== undefined && clean(s.issuedIn) === f.v && f.v !== '';
    case 'carrier':
      return s?.carrier !== undefined && clean(s.carrier) === f.v && f.v !== '';
    case 'callerName':
      return s?.callerName !== undefined && clean(s.callerName) === f.v && f.v !== '';
    case 'lineType':
      return s?.lineType === f.v;
    case 'stir':
      return s?.stir === f.v;
    case 'ftc':
      return s?.ftc !== undefined && s.ftc.count === f.count && s.ftc.first === f.first && s.ftc.last === f.last && (s.ftc.atLeast === true) === f.atLeast && f.count > 0;
    case 'watch':
      return s?.watchList !== undefined && clean(s.watchList.reason) === f.v;
    case 'network':
      return s?.network?.flagged === true && s.network.installs === f.installs && (s.network.simulated === true) === f.simulated;
    case 'list':
      return s?.listMatch === f.v;
    case 'codeName':
      return s?.accessCode?.valid === true && clean(s.accessCode.name) === f.v;
    case 'pressure': {
      const have = (s?.stated?.pressure ?? []).map(clean);
      return f.v.length > 0 && f.v.every((p) => have.includes(p));
    }
    case 'phrase':
      return s?.familyPhrase?.outcome === f.v;
    case 'said':
      return f.v !== '' && src.said.some((x) => x.includes(f.v));
    case 'reason':
      return src.reasons.includes(f.v);
    case 'decided':
      return src.decided !== undefined && src.decided.action === f.v && src.decided.source === f.source;
    case 'decoy':
      return src.decoy !== undefined && src.decoy.durationSec === f.seconds;
    case 'voicemail':
      return src.voicemail !== undefined && src.voicemail.durationSec === f.seconds;
    case 'guard':
      return src.guard !== undefined && src.guard.status === f.status && src.guard.hits.length === f.hits;
    case 'guardHit':
      return (src.guard?.hits ?? []).some((h) => q(h.said) === f.said && clean(h.why) === f.why);
    case 'from':
      return src.from !== undefined && src.from === f.v;
    case 'domains':
      return src.review !== undefined && f.v.every((d) => src.review?.domains.includes(d) === true);
    case 'flag':
      return src.review !== undefined && src.review.flags.some((x) => clean(x.text) === f.v);
  }
}

// The facts checkReview knows, written as the review text it reads. Skipped when
// no signals exist (a text summary).
function reviewBlock(facts: readonly SummaryFact[]): string {
  const lines: string[] = [];
  for (const f of facts) {
    if (f.k === 'issuedIn') lines.push('Number issued in: ' + f.v);
    else if (f.k === 'carrier') lines.push('Carrier: ' + f.v);
    else if (f.k === 'callerName') lines.push('Caller name: ' + f.v);
    else if (f.k === 'lineType') lines.push('Line type: ' + f.v);
    else if (f.k === 'stir') lines.push('Caller ID verification: ' + f.v);
    else if (f.k === 'ftc') lines.push('FTC complaints: ' + f.count + ' unverified consumer reports from ' + f.first + ' to ' + f.last + '.');
    else if (f.k === 'watch') lines.push('Scam Watch: on the watch list (' + f.v + ').');
    else if (f.k === 'list') lines.push('List: ' + f.v + '.');
    else if (f.k === 'codeName') lines.push('Access code used: ' + f.v + '.');
    else if (f.k === 'pressure' && !f.v.some((p) => p.includes(','))) lines.push('Pressure tactic matched: ' + f.v.join(', ') + '.');
  }
  return lines.join('\n');
}

// Lookup values and the caller's own quoted words are shown as plain text. Only the template words are scanned for a link.
function withoutFactValues(s: SummarySentence): string {
  let t = s.text;
  for (const f of s.facts) {
    const vals: string[] = f.k === 'pressure' || f.k === 'domains' ? [...f.v] : f.k === 'guardHit' ? [f.said, f.why] : 'v' in f && typeof f.v === 'string' ? [f.v] : [];
    for (const v of vals) if (v !== '') t = t.split(v).join(' ');
  }
  return t;
}

function checkWith(s: SummarySentence, src: SummarySource, secrets: readonly string[]): string {
  if (s.text === '' || s.text.length > 600) return 'empty or too long';
  if (/[\u2014\u2013]/.test(s.text)) return 'contains a dash';
  if (/\bcalling from\b|\bthe caller is in\b/i.test(s.text)) return 'wrong location wording';
  if (URL_RE.test(withoutFactValues(s))) return 'contains a link';
  const lower = s.text.toLowerCase();
  for (const secret of secrets) if (secret !== '' && lower.includes(secret.toLowerCase())) return 'contains a secret value';
  if (s.facts.length === 0) return 'no facts';
  for (const f of s.facts) if (!factOk(f, src)) return 'fact not in the engine output: ' + f.k;
  if (renderSentence(s.id, s.facts) !== s.text) return 'text does not match its facts';
  if (src.signals !== undefined) {
    const block = reviewBlock(s.facts);
    if (block !== '') {
      const r = checkReview(block, src.signals);
      if (!r.ok) return r.reason;
    }
  }
  return 'ok';
}

// Returns 'ok' or the reason the sentence fails.
export function checkSummarySentence(s: SummarySentence, call: CallRecord, secrets: readonly string[]): string {
  return checkWith(s, sourceOfCall(call), secrets);
}

function filterChecked(list: readonly (SummarySentence | undefined)[], src: SummarySource, secrets: readonly string[]): { kept: SummarySentence[]; dropped: number } {
  const kept: SummarySentence[] = [];
  let dropped = 0;
  for (const s of list) {
    if (s === undefined) continue;
    if (checkWith(s, src, secrets) === 'ok') kept.push(s);
    else dropped += 1;
  }
  return { kept, dropped };
}

// --- Building a call summary ---

function decisionSentence(call: CallRecord): SummarySentence {
  const d = call.decided;
  if (d === undefined) return fixedSentence('on_hold');
  return sentence('decided', [{ k: 'decided', v: d.action, source: d.source }]) ?? fixedSentence('on_hold');
}

export function buildCallSummary(call: CallRecord, ctx: SummaryContext): PlainSummary {
  const src = sourceOfCall(call);
  const secrets = ctx.secrets ?? [];
  const s = call.signals;
  const found: (SummarySentence | undefined)[] = [];
  const did: (SummarySentence | undefined)[] = [];
  const next: (SummarySentence | undefined)[] = [];

  // What we found: lookup facts and the caller's own words only.
  const where: SummaryFact[] = [];
  if (s.issuedIn !== undefined && clean(s.issuedIn) !== '') where.push({ k: 'issuedIn', v: clean(s.issuedIn) });
  if (s.lineType !== undefined) where.push({ k: 'lineType', v: s.lineType });
  if (s.carrier !== undefined && clean(s.carrier) !== '') where.push({ k: 'carrier', v: clean(s.carrier) });
  if (where.length > 0) found.push(sentence('where', where));
  found.push(sentence('stir', [{ k: 'stir', v: s.stir }]));
  if (s.callerName !== undefined && clean(s.callerName) !== '') found.push(sentence('name', [{ k: 'callerName', v: clean(s.callerName) }]));
  if (s.ftc !== undefined && s.ftc.count > 0) {
    found.push(sentence('ftc', [{ k: 'ftc', count: s.ftc.count, first: s.ftc.first, last: s.ftc.last, atLeast: s.ftc.atLeast === true }]));
  }
  if (s.watchList !== undefined) found.push(sentence('watch', [{ k: 'watch', v: clean(s.watchList.reason) }]));
  if (s.network?.flagged === true) found.push(sentence('network', [{ k: 'network', installs: s.network.installs, simulated: s.network.simulated === true }]));
  if (s.listMatch !== undefined) found.push(sentence('list', [{ k: 'list', v: s.listMatch }]));
  if (s.accessCode?.valid === true) found.push(sentence('code', [{ k: 'codeName', v: clean(s.accessCode.name) }]));
  const stated = s.stated?.text !== undefined ? q(s.stated.text) : '';
  if (stated !== '') {
    const cut = stated.length > 100;
    found.push(sentence('said', [{ k: 'said', v: cut ? stated.slice(0, 100).trim() : stated, cut }]));
  }
  const pressure = (s.stated?.pressure ?? []).map(clean).filter((p) => p !== '');
  if (pressure.length > 0) found.push(sentence('pressure', [{ k: 'pressure', v: pressure }]));
  if (s.familyPhrase !== undefined) found.push(sentence('phrase', [{ k: 'phrase', v: s.familyPhrase.outcome }]));
  if (s.evasive === true) found.push(sentence('fixed', [{ k: 'fixed', v: 'evasive' }]));
  for (const h of call.guard?.hits ?? []) found.push(sentence('guard_hit', [{ k: 'guardHit', said: q(h.said), why: clean(h.why) }]));

  // What we did.
  const hadCallerTurns = call.transcript.some((t) => t.speaker === 'caller') && s.accessCode?.valid !== true && s.listMatch !== 'allow';
  if (hadCallerTurns) did.push(fixedSentence('screened'));
  const decision = decisionSentence(call);
  did.push(decision);
  if (call.decoy !== undefined) did.push(sentence('decoy', [{ k: 'decoy', seconds: call.decoy.durationSec }]));
  if (call.voicemail !== undefined) did.push(sentence('voicemail_left', [{ k: 'voicemail', seconds: call.voicemail.durationSec }]));
  if (call.guard !== undefined) {
    const why = call.guard.notRunningWhy !== undefined ? NOT_RUNNING_WHY[call.guard.notRunningWhy] : undefined;
    did.push(sentence('guard', [{ k: 'guard', status: call.guard.status, hits: call.guard.hits.length, ...(why !== undefined ? { why } : {}) }]));
  }

  // What you should do: at most one action.
  const unanswered = (call.guard?.hits ?? []).some((h) => h.response === undefined);
  const worthy = isReportWorthy(call);
  // A caller the owner already knows (a valid code or the allow list) who uses a pressure tactic: one clear thing (Requirement 27.10).
  const knownCaller = s.accessCode?.valid === true || s.listMatch === 'allow';
  const pressured = pressure.length > 0 || (call.guard?.hits.length ?? 0) > 0;
  let shouldKey: string;
  if (knownCaller && pressured) shouldKey = 'callback_number';
  else if (unanswered) shouldKey = 'guard_do';
  else if (worthy && ctx.reportFiled !== true) shouldKey = 'file_report';
  else if (call.decided?.action === 'callback') shouldKey = 'call_back_trusted';
  else if (call.voicemail !== undefined) shouldKey = 'check_voicemail';
  else if (call.decided === undefined) shouldKey = 'choose_now';
  else shouldKey = 'nothing';
  const should: (SummarySentence | undefined)[] = [fixedSentence(shouldKey)];

  // What happens next.
  if (call.decided === undefined) next.push(fixedSentence('hold_rule'));
  if (call.decided?.action === 'block') next.push(fixedSentence(ctx.numberOnBlockList === true ? 'blocked_for_you' : 'block_howto'));
  const scamish = worthy || call.decided?.action === 'block' || call.decoy !== undefined || (call.decided?.action === 'voicemail' && call.decided.source === 'rules');
  if (scamish) next.push(fixedSentence(ctx.sharingOn ? 'sharing_on' : 'sharing_off'));
  if (worthy) next.push(fixedSentence(ctx.reportFiled === true ? 'report_filed' : 'report_not_filed'));
  if (next.length === 0) next.push(fixedSentence('next_nothing'));

  const f1 = filterChecked(found, src, secrets);
  const f2 = filterChecked(did, src, secrets);
  const f3 = filterChecked(should, src, secrets);
  const f4 = filterChecked(next, src, secrets);
  const foundKept = f1.kept.length > 0 ? f1.kept : [fixedSentence('none')];
  const shouldKept = f3.kept.length > 0 ? f3.kept.slice(0, 1) : [fixedSentence('nothing')];
  const decisionKept = f2.kept.find((x) => x.id === 'decided' || (x.id === 'fixed' && x.facts[0]?.k === 'fixed' && x.facts[0].v === 'on_hold'));
  return {
    subject: 'call',
    simulated: call.simulated,
    found: foundKept,
    did: f2.kept,
    should: shouldKept,
    next: f4.kept,
    headline: decisionKept?.text ?? 'We handled this call.',
    dropped: f1.dropped + f2.dropped + f3.dropped + f4.dropped,
  };
}

// --- Building a text summary ---

export interface TextSummaryInput {
  readonly review: SmsReview;
  readonly from?: string;
  readonly simulated: boolean;
  // Red flags that came from lookups on the sender, already worded by the text module.
  readonly lookupFlags?: readonly { readonly text: string }[];
}

export function buildTextSummary(input: TextSummaryInput, ctx: SummaryContext): PlainSummary {
  const review: SmsReview = {
    ...input.review,
    flags: [...input.review.flags, ...(input.lookupFlags ?? []).map((f, i) => ({ id: 'lookup-' + i, text: f.text }))],
  };
  const src: SummarySource = { said: [], reasons: [], review, from: input.from };
  const secrets = ctx.secrets ?? [];
  const found: (SummarySentence | undefined)[] = [];
  if (input.from !== undefined) found.push(sentence('text_from', [{ k: 'from', v: input.from }]));
  for (const f of review.flags) found.push(sentence('text_flag', [{ k: 'flag', v: clean(f.text) }]));
  if (review.domains.length > 0) found.push(sentence('text_domains', [{ k: 'domains', v: review.domains }]));
  if (review.flags.length === 0) found.push(fixedSentence('text_clear_found'));
  const flagged = input.review.suspicious || (input.lookupFlags ?? []).length > 0;
  const f1 = filterChecked(found, src, secrets);
  const f2 = filterChecked([fixedSentence('text_opened_never')], src, secrets);
  const f3 = filterChecked([fixedSentence(flagged ? 'text_should_flagged' : 'text_should_clear')], src, secrets);
  const f4 = filterChecked([fixedSentence('text_next'), fixedSentence(ctx.sharingOn && flagged ? 'sharing_on' : 'sharing_off')], src, secrets);
  return {
    subject: 'text',
    simulated: input.simulated,
    found: f1.kept.length > 0 ? f1.kept : [fixedSentence('none')],
    did: f2.kept,
    should: f3.kept.length > 0 ? f3.kept : [fixedSentence('nothing')],
    next: f4.kept,
    headline: FIXED['text_opened_never'] ?? '',
    dropped: f1.dropped + f2.dropped + f3.dropped + f4.dropped,
  };
}
