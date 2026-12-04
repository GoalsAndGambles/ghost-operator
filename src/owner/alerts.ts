// Owner alerts (Requirement 6.1): web push first, email as the fallback.
//
// Sending goes through the AlertProvider adapter. The server wires the real push
// and email providers through environment variables (see providersFromEnv). This module never talks to a network itself, and it has no
// SMS channel: the owner is never alerted by text (tech steering).
//
// The in-memory recorder is the provider used in tests and in the simulator. It
// is a real provider that stores what it was asked to send; it is not a mock of
// this module.
//
// The words of every alert are the approved copy in docs/ALERT-COPY.md (Requirement 39). Push uses section 3 here; the email is
// laid out from the same Alert by alert-email.ts.

import { buildReviewUrl, REVIEW_LINK_TTL_MS, signReviewToken } from './links.js';
import { formatUsNumber, riskWord, verdictWordsFor, type AlertFacts } from './alert-facts.js';
import { shortUrl, type ShortLinker } from './short-links.js';

export type AlertChannel = 'push' | 'email';

export interface Alert {
  // 'guard' is the live call guard warning (Requirement 22). Absent means a caller on hold.
  readonly kind?: 'guard' | 'phrase' | 'codes' | 'summary';
  // The push title and body (docs/ALERT-COPY.md section 3).
  readonly title: string;
  readonly body: string;
  // Where a tap goes: the short link, or the owner desk for the codes paused alert.
  readonly url: string;
  // Facts for the email and for the push number. No access code value, transcript or caller name said (alert-facts.ts).
  readonly facts?: AlertFacts;
  // Codes paused: how long, in words ("4 hours").
  readonly pauseLength?: string;
  // Family phrase: 'failed' the caller missed it; 'error' it could not be checked.
  readonly phraseWhy?: 'failed' | 'error';
  // Family phrase: this call used up the code's 5 failed tries for the day.
  readonly codeMayHaveLeaked?: boolean;
  // Held caller and scam alerts: the reference for owner text commands (Requirement 41.3), and the Ghost Operator number to
  // text it to. Never in a link. Absent when no reference could be made.
  readonly ref?: string;
  readonly textTo?: string;
}

export interface AlertProvider {
  readonly channel: AlertChannel;
  send(alert: Alert): Promise<void>;
}

export interface AlertAttempt {
  readonly channel: AlertChannel;
  readonly ok: boolean;
  readonly error?: string;
}

export interface AlertResult {
  readonly delivered: boolean;
  readonly channel?: AlertChannel;
  readonly attempts: readonly AlertAttempt[];
}

export interface Alerter {
  alert(alert: Alert): Promise<AlertResult>;
}

export interface AlertProviders {
  readonly push?: AlertProvider;
  readonly email?: AlertProvider;
}

// Wrap each provider so its owner switch can turn it off (Requirement 37.15). While a channel is off its send fails before
// anything leaves, so the alerter falls through exactly as it does for a provider that is down.
export function gateProviders(providers: AlertProviders, isOn: (channel: AlertChannel) => boolean): AlertProviders {
  const gate = (p: AlertProvider | undefined): AlertProvider | undefined =>
    p === undefined
      ? undefined
      : {
          channel: p.channel,
          async send(alert: Alert): Promise<void> {
            if (!isOn(p.channel)) throw new Error('turned off by the owner');
            await p.send(alert);
          },
        };
  return { push: gate(providers.push), email: gate(providers.email) };
}

// Try push, then email. A missing or failing provider never throws out of here:
// the caller still gets an AlertResult, and the 45 second rule applies whether
// or not the owner was reached (design "Error handling").
export function createAlerter(providers: AlertProviders): Alerter {
  return {
    async alert(alert: Alert): Promise<AlertResult> {
      const attempts: AlertAttempt[] = [];
      const order: AlertProvider[] = [];
      if (providers.push?.channel === 'push') order.push(providers.push);
      if (providers.email?.channel === 'email') order.push(providers.email);
      for (const provider of order) {
        try {
          await provider.send(alert);
          attempts.push({ channel: provider.channel, ok: true });
          return { delivered: true, channel: provider.channel, attempts };
        } catch (err) {
          attempts.push({
            channel: provider.channel,
            ok: false,
            error: err instanceof Error ? err.message.slice(0, 120) : 'send failed',
          });
        }
      }
      return { delivered: false, attempts };
    },
  };
}

export const PUSH_TITLE_MAX = 40;
export const PUSH_BODY_MAX = 120;

// The link a tap opens. With a short link maker it is base/r/<code>, valid for the 15 minutes of the signed link; without one it is
// the long signed link. The signed token is always made first, so a link secret that is too short fails here, as before.
function reviewLink(params: { callId: string; baseUrl: string; secret: string; now: number; shortLinks?: ShortLinker }): string {
  const token = signReviewToken(params.callId, params.secret, params.now);
  if (params.shortLinks === undefined) return buildReviewUrl(params.baseUrl, token);
  return shortUrl(params.baseUrl, params.shortLinks.shorten(params.callId, params.now + REVIEW_LINK_TTL_MS));
}

// The text command reference of the call (Requirement 41.3). It lives as long as the review link of this alert. Undefined when
// the linker cannot make one, so the alert reads as it did before.
function referenceFor(params: { callId: string; now: number; shortLinks?: ShortLinker }): string | undefined {
  return params.shortLinks?.reference?.(params.callId, params.now + REVIEW_LINK_TTL_MS);
}

function refFields(ref: string | undefined, textTo: string | undefined): { ref?: string; textTo?: string } {
  return { ...(ref === undefined ? {} : { ref }), ...(textTo === undefined ? {} : { textTo }) };
}

// Join sentences, leaving out any that are empty, and cut the last ones until the body fits. A body is never cut mid-sentence.
function fit(parts: readonly string[], max: number): string {
  const kept = parts.filter((p) => p !== '');
  while (kept.length > 1 && kept.join(' ').length > max) kept.pop();
  const text = kept.join(' ');
  return text.length > max ? text.slice(0, max).trimEnd() : text;
}

const numberOf = (facts: AlertFacts | undefined): string | undefined => (facts?.number === undefined || facts.number === '' ? undefined : formatUsNumber(facts.number));

// A caller is on hold. Push: title and body from section 3. The email and the full facts are behind the link.
export const HOLD_ALERT_TITLE = 'Caller on hold: decide now';

export function buildAlert(params: {
  callId: string;
  baseUrl: string;
  secret: string;
  now: number;
  facts?: AlertFacts;
  shortLinks?: ShortLinker;
  textTo?: string;
}): Alert {
  const number = numberOf(params.facts);
  const risk = params.facts?.risk;
  const url = reviewLink(params);
  const ref = referenceFor(params);
  const body = fit(
    [number === undefined ? '' : number + '.', risk === undefined ? '' : verdictWordsFor(risk) + ', ' + riskWord(risk) + ' risk.', 'Tap to choose.', ref === undefined ? '' : 'Ref ' + ref + '.', 'Voicemail in 45 seconds if you do nothing.'],
    PUSH_BODY_MAX,
  );
  return {
    title: HOLD_ALERT_TITLE,
    body,
    url,
    ...(params.facts === undefined ? {} : { facts: params.facts }),
    ...refFields(ref, params.textTo),
  };
}

// The live call guard warning. The words the caller said are on the page behind the link, never here.
export const GUARD_ALERT_TITLE = 'Scam warning on your call';

export function buildGuardAlert(params: {
  callId: string;
  baseUrl: string;
  secret: string;
  now: number;
  facts?: AlertFacts;
  shortLinks?: ShortLinker;
  textTo?: string;
}): Alert {
  const number = numberOf(params.facts);
  const url = reviewLink(params);
  const ref = referenceFor(params);
  const body = fit(
    ['Our guard heard a scam trick on your call' + (number === undefined ? '.' : ' with ' + number + '.'), ref === undefined ? '' : 'Ref ' + ref + '.', "It won't hang up for you.", 'Hang up if unsure.'],
    PUSH_BODY_MAX,
  );
  return {
    kind: 'guard',
    title: GUARD_ALERT_TITLE,
    body,
    url,
    ...(params.facts === undefined ? {} : { facts: params.facts }),
    ...refFields(ref, params.textTo),
  };
}

// A call that gave a valid access code and failed the family phrase (Requirement 27). No answer and no code are in the alert.
export const PHRASE_ALERT_TITLE = 'Right code, wrong family phrase';

// Used only when the phrase could not be checked (docs/ALERT-COPY.md, family phrase section).
export const PHRASE_ERROR_TITLE = 'Family phrase not checked';

export function buildPhraseAlert(params: {
  callId: string;
  baseUrl: string;
  secret: string;
  now: number;
  // 'failed' the caller could not answer; 'error' the phrase could not be checked.
  why: 'failed' | 'error';
  // True when this call used up the code's 5 failed tries for the day, so the code may have leaked.
  codeMayHaveLeaked: boolean;
  facts?: AlertFacts;
  shortLinks?: ShortLinker;
}): Alert {
  const number = numberOf(params.facts);
  const body =
    params.why === 'failed'
      ? fit([(number === undefined ? 'A caller' : number) + ' used your access code but missed the family phrase.', 'Someone may know your code.', 'Tap to check.'], PUSH_BODY_MAX)
      : (number === undefined ? 'A caller' : number) + ' used your access code, but the family phrase check did not run. Tap to see the call.';
  return {
    kind: 'phrase',
    title: params.why === 'failed' ? PHRASE_ALERT_TITLE : PHRASE_ERROR_TITLE,
    body,
    url: reviewLink(params),
    phraseWhy: params.why,
    codeMayHaveLeaked: params.codeMayHaveLeaked,
    ...(params.facts === undefined ? {} : { facts: params.facts }),
  };
}

// Access codes were paused because of many wrong tries (Requirement 35.3). One alert for each pause. It carries no number, name,
// words or code. The link goes to the owner desk, which is already short, where the owner key is asked for.
export const CODES_PAUSED_TITLE = 'Code entry paused';

// How long the pause is, in words (Requirement 36.6): 1 hour, 4 hours or 24 hours.
export function pauseWords(pauseMs: number | undefined): string {
  const hours = Math.max(1, Math.round((pauseMs ?? 60 * 60 * 1000) / (60 * 60 * 1000)));
  return hours === 1 ? '1 hour' : hours + ' hours';
}

export function buildCodesPausedAlert(params: { baseUrl: string; pauseMs?: number }): Alert {
  const pauseLength = pauseWords(params.pauseMs);
  return {
    kind: 'codes',
    title: CODES_PAUSED_TITLE,
    body: 'Too many wrong codes were tried. Code entry is paused for ' + pauseLength + '. Tap to open your desk.',
    url: params.baseUrl.replace(/\/+$/, '') + '/owner.html',
    pauseLength,
  };
}

// In-memory recorder provider. `failNext` makes the next sends throw, so the
// fallback path can be tested with a real alerter.
export interface RecorderProvider extends AlertProvider {
  readonly sent: Alert[];
  failNext(count?: number): void;
}

export function createRecorderProvider(channel: AlertChannel): RecorderProvider {
  const sent: Alert[] = [];
  let failures = 0;
  return {
    channel,
    sent,
    failNext(count = 1): void {
      failures = count;
    },
    async send(alert: Alert): Promise<void> {
      if (failures > 0) {
        failures -= 1;
        throw new Error('recorder: simulated send failure');
      }
      sent.push(alert);
    },
  };
}

// Environment wiring. A real provider is built only when its variables are set
// and a factory for it was given, so a bare environment yields no providers and
// nothing is ever sent. The factories live in src/server/alert-providers.ts.
export interface ProviderFactories {
  readonly push?: (env: Readonly<Record<string, string | undefined>>) => AlertProvider;
  readonly email?: (env: Readonly<Record<string, string | undefined>>) => AlertProvider;
}

export function providersFromEnv(
  env: Readonly<Record<string, string | undefined>>,
  factories: ProviderFactories = {},
): AlertProviders {
  const push =
    env['VAPID_PUBLIC_KEY'] && env['VAPID_PRIVATE_KEY'] && factories.push
      ? factories.push(env)
      : undefined;
  const email =
    env['ALERT_EMAIL_TO'] && env['ALERT_EMAIL_API_KEY'] && factories.email
      ? factories.email(env)
      : undefined;
  return { push, email };
}
