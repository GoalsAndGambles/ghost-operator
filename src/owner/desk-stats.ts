// The numbers on the owner desk (Requirement 37). Both views show what this module returns, so one number never differs
// between them. Every figure is counted from stored calls, texts, link checks, code events and settings. Nothing here is
// estimated, and a period with nothing in it says so in a sentence. Pure: state in, plain data out.

import { cityState } from './caller-summary.js';
import { isScamStopped, MONTH_DAYS } from './month-report.js';
import { codeLengthNote, publicCode } from './lists.js';
import { getSettings, type BooleanSettingKey } from './settings.js';
import { isApproved } from './approved-sites.js';
import type { OwnerState } from './state.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_OFFSET_MIN = 14 * 60;

export type PeriodKey = 'today' | 'd7' | 'd30';
export const PERIOD_KEYS: readonly PeriodKey[] = ['today', 'd7', 'd30'];

// What the server itself knows, so the desk never guesses from the browser.
export interface DeskEnv {
  readonly push: boolean;
  readonly email: boolean;
  readonly liveGuardAvailable: boolean;
  // Why the owner text alert and the caller text check cannot run yet. Absent means their settings are met.
  readonly ownerSmsMissing?: string;
  readonly callerTextMissing?: string;
}

export interface DeskTiles {
  readonly callsScreened: number;
  readonly rangThrough: number;
  readonly voicemail: number;
  readonly scamsStopped: number;
  readonly textsFlagged: number;
  readonly linksChecked: number;
  readonly wrongCodeEntries: number;
  readonly codePauses: number;
}

export interface ChartDay {
  // The day in the owner's time zone, YYYY-MM-DD.
  readonly day: string;
  readonly rangThrough: number;
  readonly voicemail: number;
  readonly blocked: number;
  readonly other: number;
}

export interface WherePlace {
  readonly place: string;
  readonly count: number;
}

export interface Verdicts {
  readonly safe: number;
  readonly unsure: number;
  readonly scam: number;
}

// One link check in the period, as the Links reviewed panel lists it. Never the address.
export interface ReviewedLink {
  readonly domain: string;
  readonly verdict: 'safe' | 'unsure' | 'scam';
  readonly at: number;
  readonly approved: boolean;
}

export const MAX_LINKS_LISTED = 20;

export interface PeriodView {
  readonly key: PeriodKey;
  readonly label: string;
  readonly since: number;
  readonly until: number;
  readonly tiles: DeskTiles;
  readonly chart: readonly ChartDay[];
  readonly where: readonly WherePlace[];
  // Safe, unsure and scam, counted from the same calls as callsScreened (Requirement 38.7).
  readonly verdicts: Verdicts;
  // The link checks in this period, newest first, at most MAX_LINKS_LISTED, and how many there are in all (equals the tile).
  readonly links: readonly ReviewedLink[];
  readonly linksTotal: number;
  // True when no call was stored in the period. The page then says emptyText instead of drawing zeros.
  readonly empty: boolean;
  readonly emptyText: string;
}

export interface ProtectionItem {
  readonly id: 'codes-six' | 'family-phrase' | 'alerts' | 'link-check' | 'allow-list' | 'no-old-codes';
  readonly label: string;
  readonly ok: boolean;
  // What to do to raise the level (shown when the check is not met), or what is in place (when it is).
  readonly help: string;
}

export interface Protection {
  readonly letter: 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
  readonly score: number;
  readonly outOf: number;
  readonly items: readonly ProtectionItem[];
  readonly measures: string;
}

export interface SwitchState {
  readonly on: boolean;
  readonly available: boolean;
  readonly reason?: string;
  readonly note?: string;
}

export interface DeskView {
  readonly status: string;
  readonly periods: Readonly<Record<PeriodKey, PeriodView>>;
  readonly protection: Protection;
  // The clamped offset used to find the owner's day, so the page shows times the same way (Requirement 38.10).
  readonly tzOffsetMinutes: number;
}

export function clampOffset(minutes: number): number {
  if (!Number.isFinite(minutes)) return 0;
  return Math.max(-MAX_OFFSET_MIN, Math.min(MAX_OFFSET_MIN, Math.round(minutes)));
}

function dayStart(t: number, offsetMin: number): number {
  const shifted = t + offsetMin * 60_000;
  return Math.floor(shifted / DAY_MS) * DAY_MS - offsetMin * 60_000;
}

function dayLabel(t: number, offsetMin: number): string {
  return new Date(t + offsetMin * 60_000).toISOString().slice(0, 10);
}

const PERIOD_LABEL: Readonly<Record<PeriodKey, string>> = { today: 'Today', d7: 'Last 7 days', d30: 'Last 30 days' };
const EMPTY_TEXT: Readonly<Record<PeriodKey, string>> = {
  today: 'No calls today.',
  d7: 'No calls in the last 7 days.',
  d30: 'No calls in the last 30 days.',
};

// Today and the last 7 days are whole calendar days in the owner's time zone. The last 30 days is the same rolling window
// the monthly report uses, so the two agree.
function windowFor(key: PeriodKey, now: number, offsetMin: number): { since: number; inside: (t: number) => boolean } {
  if (key === 'today') {
    const since = dayStart(now, offsetMin);
    return { since, inside: (t) => t >= since && t <= now };
  }
  if (key === 'd7') {
    const since = dayStart(now, offsetMin) - 6 * DAY_MS;
    return { since, inside: (t) => t >= since && t <= now };
  }
  const since = now - MONTH_DAYS * DAY_MS;
  return { since, inside: (t) => t > since && t <= now };
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

function periodView(state: OwnerState, key: PeriodKey, now: number, offsetMin: number): PeriodView {
  const win = windowFor(key, now, offsetMin);
  const days: ChartDay[] = [];
  const index = new Map<string, number>();
  const first = dayStart(win.since, offsetMin);
  const last = dayStart(now, offsetMin);
  for (let t = first; t <= last; t += DAY_MS) {
    const label = dayLabel(t + 12 * 60 * 60 * 1000, offsetMin);
    index.set(label, days.length);
    days.push({ day: label, rangThrough: 0, voicemail: 0, blocked: 0, other: 0 });
  }
  const where = new Map<string, number>();
  let callsScreened = 0;
  let rangThrough = 0;
  let voicemail = 0;
  let scamsStopped = 0;
  let safe = 0;
  let unsure = 0;
  let scam = 0;
  for (const call of Object.values(state.calls)) {
    if (call.simulated || !win.inside(call.receivedAt)) continue;
    callsScreened += 1;
    const action = call.decided?.action;
    const slot = index.get(dayLabel(call.receivedAt, offsetMin));
    const row = slot === undefined ? undefined : days[slot];
    const bucket = action === 'connect' ? 'rangThrough' : action === 'voicemail' ? 'voicemail' : action === 'block' ? 'blocked' : 'other';
    if (action === 'connect') rangThrough += 1;
    if (action === 'voicemail') voicemail += 1;
    if (isScamStopped(call)) {
      scamsStopped += 1;
      scam += 1;
    } else if (call.recommendation.risk === 'low') safe += 1;
    else unsure += 1;
    if (slot !== undefined && row !== undefined) days[slot] = { ...row, [bucket]: row[bucket] + 1 };
    const place = cityState(call.telephony?.fromCity, call.telephony?.fromState);
    where.set(place, (where.get(place) ?? 0) + 1);
  }
  const textsFlagged = Object.values(state.texts).filter((t) => win.inside(t.receivedAt) && t.suspicious).length;
  const inPeriodLinks = (state.linkChecks ?? []).filter((c) => win.inside(c.at));
  const linksChecked = inPeriodLinks.length;
  const links: ReviewedLink[] = [...inPeriodLinks]
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_LINKS_LISTED)
    .map((l) => ({ domain: l.domain, verdict: l.verdict, at: l.at, approved: isApproved(state, l.domain) }));
  const events = state.codeEvents;
  const wrongCodeEntries = (events?.wrong ?? []).filter((t) => win.inside(t)).length;
  const codePauses = (events?.pauses ?? []).filter((p) => win.inside(p.at)).length;
  const places = [...where.entries()]
    .map(([place, count]) => ({ place, count }))
    .sort((a, b) => (a.place === 'unknown' ? 1 : b.place === 'unknown' ? -1 : b.count - a.count || a.place.localeCompare(b.place)));
  return {
    key,
    label: PERIOD_LABEL[key],
    since: win.since,
    until: now,
    tiles: { callsScreened, rangThrough, voicemail, scamsStopped, textsFlagged, linksChecked, wrongCodeEntries, codePauses },
    chart: days,
    where: places,
    verdicts: { safe, unsure, scam },
    links,
    linksTotal: linksChecked,
    empty: callsScreened === 0,
    emptyText: EMPTY_TEXT[key],
  };
}

// A letter from the owner's own settings and codes. Never from how many calls came in (Requirement 37.10).
export function protectionLevel(state: OwnerState, now: number, env: DeskEnv): Protection {
  const s = getSettings(state);
  const live = state.codes.map((c) => ({ c, pub: publicCode(c, now) })).filter((x) => x.pub.status === 'active');
  const allSix = live.length > 0 && live.every((x) => x.c.length === 6);
  const pushOk = s.pushAlerts && env.push && state.pushSubscriptions.length > 0;
  const emailOk = s.emailAlerts && env.email;
  const items: ProtectionItem[] = [
    {
      id: 'codes-six',
      label: 'Access codes are on and have 6 digits',
      ok: s.codesOn && allSix,
      help: s.codesOn && allSix ? 'Every live access code has 6 digits.' : 'Make a 6 digit access code on the Access codes tab, and keep access codes switched on in Settings.',
    },
    {
      id: 'family-phrase',
      label: 'A family phrase is set',
      ok: state.familyPhrase !== undefined && s.familyPhraseOn,
      help: state.familyPhrase !== undefined && s.familyPhraseOn ? 'A family question is asked after a code when the call is about money.' : 'Set a family question and answer in Settings, and keep it switched on.',
    },
    {
      id: 'alerts',
      label: 'Alerts are on',
      ok: pushOk || emailOk,
      help: pushOk || emailOk ? 'You will be told when a caller is waiting.' : 'Turn on call alerts in this browser, or set up email alerts, and keep the alert switches on.',
    },
    {
      id: 'link-check',
      label: 'Every link goes to the check page first',
      ok: !s.linkAutoOpen,
      help: !s.linkAutoOpen ? 'Approved sites also go to the check page.' : 'Switch off link guard auto-open in Settings, so approved sites also go to the check page.',
    },
    {
      id: 'allow-list',
      label: 'An allow list is set',
      ok: state.allow.length > 0,
      help: state.allow.length > 0 ? 'People on your allow list ring through.' : 'Add the people you always want to reach you on the Allow and block tab.',
    },
    {
      id: 'no-old-codes',
      label: 'No old short access codes',
      ok: live.every((x) => x.c.length === 6),
      help: live.every((x) => x.c.length === 6) ? 'No live code is shorter than 6 digits.' : (codeLengthNote(state, now) ?? 'Replace old short codes with 6 digit codes, then revoke the old ones.'),
    },
  ];
  const score = items.filter((i) => i.ok).length;
  const letter = score >= 6 ? 'A' : score === 5 ? 'B' : score === 4 ? 'C' : score === 3 ? 'D' : score === 2 ? 'E' : 'F';
  return {
    letter,
    score,
    outOf: items.length,
    items,
    measures:
      'This grade only reads your own settings: your access codes, family phrase, alerts, link checks and allow list. It does not count calls, and it is not a promise that no scam gets through.',
  };
}

export function statusLine(today: PeriodView): string {
  const t = today.tiles;
  if (t.callsScreened === 0) return 'No calls today.';
  const scams = t.scamsStopped === 0 ? 'no scams stopped' : t.scamsStopped + ' ' + plural(t.scamsStopped, 'scam', 'scams') + ' stopped';
  return 'You are protected. Today: ' + t.callsScreened + ' ' + plural(t.callsScreened, 'call', 'calls') + ' screened, ' + scams + '.';
}

export function buildDesk(state: OwnerState, now: number, tzOffsetMinutes: number, env: DeskEnv): DeskView {
  const off = clampOffset(tzOffsetMinutes);
  const periods = { today: periodView(state, 'today', now, off), d7: periodView(state, 'd7', now, off), d30: periodView(state, 'd30', now, off) };
  return { status: statusLine(periods.today), periods, protection: protectionLevel(state, now, env), tzOffsetMinutes: off };
}

// Each switch as the desk draws it: on or off, and whether the server lets it do anything.
export function switchStates(state: OwnerState, env: DeskEnv): Readonly<Record<BooleanSettingKey, SwitchState>> {
  const s = getSettings(state);
  return {
    liveGuard: { on: s.liveGuard, available: true, ...(env.liveGuardAvailable ? {} : { note: 'The server has not switched the guard on (LIVE_GUARD), so nothing listens yet.' }) },
    confirmedRingThrough: { on: s.confirmedRingThrough, available: true },
    codesOn: { on: s.codesOn, available: true },
    familyPhraseOn: { on: s.familyPhraseOn, available: true },
    linkAutoOpen: { on: s.linkAutoOpen, available: true },
    pushAlerts: env.push ? { on: s.pushAlerts, available: true } : { on: false, available: false, reason: 'Push alerts are not set up on this server.' },
    emailAlerts: env.email ? { on: s.emailAlerts, available: true } : { on: false, available: false, reason: 'Email alerts are not set up on this server.' },
    ownerSmsAlerts:
      env.ownerSmsMissing === undefined ? { on: s.ownerSmsAlerts, available: true } : { on: false, available: false, reason: 'Off on the server. ' + env.ownerSmsMissing },
    callerTextCheck:
      env.callerTextMissing === undefined ? { on: s.callerTextCheck, available: true } : { on: false, available: false, reason: 'Off on the server. ' + env.callerTextMissing },
  };
}
