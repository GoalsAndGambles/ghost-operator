// Owner alerts (Requirement 6.1): web push first, email as the fallback.
//
// Sending goes through the AlertProvider adapter. The server wires the real push
// and email providers through environment variables (see providersFromEnv). This module never talks to a network itself, and it has no
// SMS channel: the owner is never alerted by text (tech steering).
//
// The in-memory recorder is the provider used in tests and in the simulator. It
// is a real provider that stores what it was asked to send; it is not a mock of
// this module.

import { buildReviewUrl, signReviewToken } from './links.js';

export type AlertChannel = 'push' | 'email';

// Facts for the email only. Push shows on a lock screen, so it never uses them.
// No access code value, transcript or caller words go in here.
export interface AlertDetail {
  readonly caller: string;
  readonly recommendation: string;
}

export interface Alert {
  // 'guard' is the live call guard warning (Requirement 22). Absent means a caller on hold.
  readonly kind?: 'guard' | 'phrase' | 'codes';
  readonly title: string;
  readonly body: string;
  readonly url: string;
  readonly detail?: AlertDetail;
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

// The title, body and link carry no number, name or transcript: push travels
// through the browser vendor's service. Only the optional detail (caller number
// and recommendation) is for the email. The rest is on the card behind the link.
export function buildAlert(params: {
  callId: string;
  baseUrl: string;
  secret: string;
  now: number;
  detail?: AlertDetail;
}): Alert {
  const token = signReviewToken(params.callId, params.secret, params.now);
  return {
    title: 'A caller is on hold',
    body: 'An unknown caller is waiting. Open the review card within 15 minutes to decide.',
    url: buildReviewUrl(params.baseUrl, token),
    ...(params.detail === undefined ? {} : { detail: params.detail }),
  };
}

// The live call guard warning. Like the hold alert it carries no number, name or words from the
// caller: push travels through the browser vendor. The words and the two buttons are on the page behind the link.
export const GUARD_ALERT_TITLE = 'Possible scam on your call';

export function buildGuardAlert(params: { callId: string; baseUrl: string; secret: string; now: number }): Alert {
  const token = signReviewToken(params.callId, params.secret, params.now);
  return {
    kind: 'guard',
    title: GUARD_ALERT_TITLE,
    body: 'Something said on your call looks like a scam tactic. Open the review card to see what it was and what to do.',
    url: buildReviewUrl(params.baseUrl, token),
  };
}

// A call that gave a valid access code and failed the family phrase (Requirement 27). Like the other alerts it carries
// no number, name, words, answer or code: push travels through the browser vendor. The plain reason is the body.
export const PHRASE_ALERT_TITLE = 'Possible scam: family phrase not known';

export function buildPhraseAlert(params: {
  callId: string;
  baseUrl: string;
  secret: string;
  now: number;
  // 'failed' the caller could not answer; 'error' the phrase could not be checked.
  why: 'failed' | 'error';
  // True when this call used up the code's 5 failed tries for the day, so the code may have leaked.
  codeMayHaveLeaked: boolean;
  detail?: AlertDetail;
}): Alert {
  const token = signReviewToken(params.callId, params.secret, params.now);
  const reason =
    params.why === 'failed'
      ? 'A caller gave a valid access code and asked for money, but did not know the family phrase. The call went to voicemail. The code is not revoked.'
      : 'A caller gave a valid access code, but Ghost Operator could not check the family phrase, so the call went to voicemail.';
  const leak = params.codeMayHaveLeaked
    ? ' This code has now had 5 failed family phrase tries today, so it may have leaked. Open the review card and tap Revoke this code.'
    : ' Open the review card to see what to do.';
  return {
    kind: 'phrase',
    title: PHRASE_ALERT_TITLE,
    body: reason + leak,
    url: buildReviewUrl(params.baseUrl, token),
    ...(params.detail === undefined ? {} : { detail: params.detail }),
  };
}

// Access codes were paused because of many wrong tries (Requirement 35.3). One alert for each pause. Like the others it carries no number, name,
// words or code: push travels through the browser vendor. The link goes to the owner page, where the owner key is asked for.
export const CODES_PAUSED_TITLE = 'Access codes are paused';

// How long the pause is, in words (Requirement 36.6): 1 hour, 4 hours or 24 hours.
export function pauseWords(pauseMs: number | undefined): string {
  const hours = Math.max(1, Math.round((pauseMs ?? 60 * 60 * 1000) / (60 * 60 * 1000)));
  return hours === 1 ? '1 hour' : hours + ' hours';
}

export function buildCodesPausedAlert(params: { baseUrl: string; pauseMs?: number }): Alert {
  return {
    kind: 'codes',
    title: CODES_PAUSED_TITLE,
    body: 'Access codes are paused for ' + pauseWords(params.pauseMs) + ' because of many wrong tries. Callers are still screened. Code holders are screened like everyone else until it ends.',
    url: params.baseUrl.replace(/\/+$/, '') + '/owner.html',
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
