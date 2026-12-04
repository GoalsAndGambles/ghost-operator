// Abuse and spend caps (Requirement 43): the defaults, the optional environment overrides, the counters that hold the
// counts, and the plain words the owner desk shows for each one. Pure apart from the counters, which are in memory.
//
// The older daily caps (minutes, lookups, model calls, guard minutes) stay in caps.ts and are only read here for the desk.

import type { CapTracker } from './caps.js';
import { createMeter, type Meter } from './meter.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const MINUTE = 60 * 1000;

export interface AbuseLimits {
  readonly lineCallsPerHour: number;
  readonly lineCallsPerDay: number;
  readonly numberCallsPerHour: number;
  readonly numberCallsPerDay: number;
  readonly callSeconds: number;
  readonly decoySeconds: number;
  readonly connectedSeconds: number;
  readonly alertEmailsPerHour: number;
  readonly alertEmailsPerDay: number;
  readonly alertPushPerHour: number;
  readonly alertPushPerDay: number;
  readonly textsPerNumberPerHour: number;
  readonly publicRequestsPerMinute: number;
}

export const DEFAULT_ABUSE_LIMITS: AbuseLimits = {
  lineCallsPerHour: 60,
  lineCallsPerDay: 300,
  numberCallsPerHour: 10,
  numberCallsPerDay: 20,
  callSeconds: 300,
  decoySeconds: 180,
  connectedSeconds: 14_400,
  alertEmailsPerHour: 20,
  alertEmailsPerDay: 100,
  alertPushPerHour: 20,
  alertPushPerDay: 100,
  textsPerNumberPerHour: 20,
  publicRequestsPerMinute: 1200,
};

const ENV_NAMES: Readonly<Record<keyof AbuseLimits, string>> = {
  lineCallsPerHour: 'CAP_LINE_CALLS_PER_HOUR',
  lineCallsPerDay: 'CAP_LINE_CALLS_PER_DAY',
  numberCallsPerHour: 'CAP_NUMBER_CALLS_PER_HOUR',
  numberCallsPerDay: 'CAP_NUMBER_CALLS_PER_DAY',
  callSeconds: 'CAP_CALL_SECONDS',
  decoySeconds: 'CAP_DECOY_SECONDS',
  connectedSeconds: 'CAP_CONNECTED_SECONDS',
  alertEmailsPerHour: 'CAP_ALERT_EMAILS_PER_HOUR',
  alertEmailsPerDay: 'CAP_ALERT_EMAILS_PER_DAY',
  alertPushPerHour: 'CAP_ALERT_PUSH_PER_HOUR',
  alertPushPerDay: 'CAP_ALERT_PUSH_PER_DAY',
  textsPerNumberPerHour: 'CAP_TEXTS_PER_NUMBER_PER_HOUR',
  publicRequestsPerMinute: 'CAP_PUBLIC_REQUESTS_PER_MINUTE',
};

export const ABUSE_ENV_NAMES: readonly string[] = Object.values(ENV_NAMES);

// A whole number from 1 to 100000 (a call length: 30 to 3600 seconds). Anything else keeps the default.
export function abuseLimitsFromEnv(env: Readonly<Record<string, string | undefined>>): AbuseLimits {
  const out: Record<string, number> = { ...DEFAULT_ABUSE_LIMITS };
  for (const key of Object.keys(ENV_NAMES) as (keyof AbuseLimits)[]) {
    const raw = env[ENV_NAMES[key]];
    if (raw === undefined || !/^\d{1,6}$/.test(raw.trim())) continue;
    const n = Number(raw.trim());
    const isLength = key === 'callSeconds' || key === 'decoySeconds';
    const max = key === 'connectedSeconds' ? 14_400 : isLength ? 3600 : 100_000;
    const min = isLength || key === 'connectedSeconds' ? 30 : 1;
    if (n >= min && n <= max) out[key] = n;
  }
  return out as unknown as AbuseLimits;
}

export interface SafetyMeters {
  readonly lineHour: Meter;
  readonly lineDay: Meter;
  readonly numberHour: Meter;
  readonly numberDay: Meter;
  readonly textsHour: Meter;
  readonly publicMinute: Meter;
  readonly emailHour: Meter;
  readonly emailDay: Meter;
  readonly pushHour: Meter;
  readonly pushDay: Meter;
  // Calls turned away with the busy line today (no limit, only a count).
  readonly busy: Meter;
  // Alerts held back and waiting for the next hourly summary.
  readonly held: { email: number; push: number };
}

export function createSafetyMeters(limits: AbuseLimits = DEFAULT_ABUSE_LIMITS): SafetyMeters {
  return {
    lineHour: createMeter(limits.lineCallsPerHour, HOUR),
    lineDay: createMeter(limits.lineCallsPerDay, DAY),
    numberHour: createMeter(limits.numberCallsPerHour, HOUR),
    numberDay: createMeter(limits.numberCallsPerDay, DAY),
    textsHour: createMeter(limits.textsPerNumberPerHour, HOUR),
    publicMinute: createMeter(limits.publicRequestsPerMinute, MINUTE),
    emailHour: createMeter(limits.alertEmailsPerHour, HOUR, 1),
    emailDay: createMeter(limits.alertEmailsPerDay, DAY, 1),
    pushHour: createMeter(limits.alertPushPerHour, HOUR, 1),
    pushDay: createMeter(limits.alertPushPerDay, DAY, 1),
    busy: createMeter(1_000_000_000, DAY, 1),
    held: { email: 0, push: 0 },
  };
}

// The key every global counter uses.
export const LINE_KEY = 'line';

export interface SafetyRow {
  readonly id: string;
  // One or two plain sentences, with the count and the limit in them.
  readonly words: string;
  readonly used: number | null;
  readonly limit: number | null;
}

const minutesWords = (seconds: number): string => {
  const m = seconds / 60;
  return Number.isInteger(m) ? String(m) + (m === 1 ? ' minute' : ' minutes') : String(seconds) + ' seconds';
};

// Every cap with what has been used and what is allowed, in plain words (Requirement 43.13).
export function safetyRows(m: SafetyMeters, caps: CapTracker, limits: AbuseLimits, now: number): readonly SafetyRow[] {
  const row = (id: string, used: number | null, limit: number | null, words: string): SafetyRow => ({ id, used, limit, words });
  const minutesUsed = Math.round(caps.used('minutes', now) * 10) / 10;
  return [
    row('line-hour', m.lineHour.used(LINE_KEY, now), limits.lineCallsPerHour, `Calls screened this hour: ${m.lineHour.used(LINE_KEY, now)} of ${limits.lineCallsPerHour}. Past that, new callers hear that the line is busy. Your allow list and access codes still work.`),
    row('line-day', m.lineDay.used(LINE_KEY, now), limits.lineCallsPerDay, `Calls screened today: ${m.lineDay.used(LINE_KEY, now)} of ${limits.lineCallsPerDay}. Past that, new callers hear that the line is busy.`),
    row('number-hour', m.numberHour.peak(now), limits.numberCallsPerHour, `Most calls from one number this hour: ${m.numberHour.peak(now)} of ${limits.numberCallsPerHour}. Past that, that number goes straight to voicemail.`),
    row('number-day', m.numberDay.peak(now), limits.numberCallsPerDay, `Most calls from one number today: ${m.numberDay.peak(now)} of ${limits.numberCallsPerDay}. Past that, that number hears the busy line.`),
    row('busy', m.busy.used('busy', now), null, `Calls turned away as busy today: ${m.busy.used('busy', now)}.`),
    row('email-hour', m.emailHour.used(LINE_KEY, now), limits.alertEmailsPerHour, `Alert emails this hour: ${m.emailHour.used(LINE_KEY, now)} of ${limits.alertEmailsPerHour}. Past that, you get one summary email an hour.`),
    row('email-day', m.emailDay.used(LINE_KEY, now), limits.alertEmailsPerDay, `Alert emails today: ${m.emailDay.used(LINE_KEY, now)} of ${limits.alertEmailsPerDay}.`),
    row('push-hour', m.pushHour.used(LINE_KEY, now), limits.alertPushPerHour, `Push alerts this hour: ${m.pushHour.used(LINE_KEY, now)} of ${limits.alertPushPerHour}. Past that, you get one summary push an hour.`),
    row('push-day', m.pushDay.used(LINE_KEY, now), limits.alertPushPerDay, `Push alerts today: ${m.pushDay.used(LINE_KEY, now)} of ${limits.alertPushPerDay}.`),
    row('held', m.held.email + m.held.push, null, `Alerts held back for the next summary: ${m.held.email + m.held.push}.`),
    row('lookups', caps.used('lookups', now), caps.limit('lookups'), `Number lookups today: ${caps.used('lookups', now)} of ${caps.limit('lookups')}. Past that, callers are screened without lookups.`),
    row('minutes', minutesUsed, caps.limit('minutes'), `Call minutes today: ${minutesUsed} of ${caps.limit('minutes')}. Past that, unknown callers go to voicemail instead of waiting on hold.`),
    row('call-length', null, limits.callSeconds, `Longest call: ${minutesWords(limits.callSeconds)}. A call to a scammer (decoy): ${minutesWords(limits.decoySeconds)}. Once you are connected: ${minutesWords(limits.connectedSeconds)}.`),
    row('texts', m.textsHour.peak(now), limits.textsPerNumberPerHour, `Most texts from one number this hour: ${m.textsHour.peak(now)} of ${limits.textsPerNumberPerHour}. Past that, extra texts are ignored.`),
    row('requests', m.publicMinute.peak(now), limits.publicRequestsPerMinute, `Most page requests from one address this minute: ${m.publicMinute.peak(now)} of ${limits.publicRequestsPerMinute}.`),
  ];
}
