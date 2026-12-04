// The real owner alert providers (task 6.5, Requirement 6.1).
//
//   push   web push with the "web-push" package and VAPID keys. It sends to each
//          browser the owner turned alerts on in. A browser that answers 404 or
//          410 has expired, and its subscription is removed.
//   email  the Resend API over HTTPS, as the fallback.
//
// Neither is built unless its variables are set (providersFromEnv). Nothing here
// is called in tests against a real service: the tests point `agent` and `apiUrl`
// at a local server.

import type { Agent } from 'node:https';
import { sendNotification, WebPushError } from 'web-push';
import { getSettings } from '../owner/settings.js';
import { createAlerter, gateProviders, providersFromEnv, type Alert, type Alerter, type AlertProvider } from '../owner/alerts.js';
import { capMailSender, capProviders } from '../owner/alert-budget.js';
import { createSafetyMeters, type SafetyMeters } from './abuse-limits.js';

// The real timer. It never keeps the process alive by itself.
function unrefSchedule(ms: number, fn: () => void): () => void {
  const t = setTimeout(fn, ms);
  t.unref();
  return () => clearTimeout(t);
}
import { renderAlertEmail, type EmailLayout } from '../owner/alert-email.js';
import { envValue } from './http-util.js';
import { listSubscriptions, removeSubscription } from '../owner/push.js';
import type { OwnerStore } from './store.js';

type Env = Readonly<Record<string, string | undefined>>;

const SEND_TIMEOUT_MS = 5000;
export const RESEND_URL = 'https://api.resend.com/emails';

// A subject for VAPID is a mailto: or https: address.
export function isVapidSubject(v: string | undefined): v is string {
  return typeof v === 'string' && /^(mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/.test(v.trim());
}

export interface PushOptions {
  readonly store: OwnerStore;
  // Tests give an agent that connects to a local server. In production it is unset.
  readonly agent?: Agent;
}

export function createPushFactory(opts: PushOptions): (env: Env) => AlertProvider {
  return (env) => {
    const publicKey = env['VAPID_PUBLIC_KEY'] ?? '';
    const privateKey = env['VAPID_PRIVATE_KEY'] ?? '';
    const subject = env['VAPID_SUBJECT']?.trim();
    return {
      channel: 'push',
      async send(alert: Alert): Promise<void> {
        // A missing subject fails here, not at startup, so the server still runs
        // and the alerter moves on to email.
        if (!isVapidSubject(subject)) throw new Error('push: VAPID_SUBJECT must be a mailto: or https: value');
        const subs = listSubscriptions(opts.store.get());
        if (subs.length === 0) throw new Error('push: no browser has call alerts turned on');
        // The payload has no number, name or words: it shows on a lock screen.
        const payload = JSON.stringify({ title: alert.title, body: alert.body, url: alert.url });
        let delivered = 0;
        let lastError = 'push failed';
        for (const sub of subs) {
          try {
            await sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, payload, {
              vapidDetails: { subject, publicKey, privateKey },
              TTL: 60,
              urgency: 'high',
              timeout: SEND_TIMEOUT_MS,
              ...(opts.agent === undefined ? {} : { agent: opts.agent }),
            });
            delivered += 1;
          } catch (err) {
            if (err instanceof WebPushError && (err.statusCode === 404 || err.statusCode === 410)) {
              opts.store.set(removeSubscription(opts.store.get(), sub.endpoint));
              lastError = 'push: a subscription had expired and was removed';
            } else {
              lastError = err instanceof WebPushError ? 'push: service answered ' + String(err.statusCode) : 'push: send failed';
            }
          }
        }
        if (delivered === 0) throw new Error(lastError);
      },
    };
  };
}

export interface EmailOptions {
  // Tests point this at a local server. In production it is the Resend address.
  readonly apiUrl?: string;
}

// The email layout settings from the environment. The two support lines are the only footer values that can be set, and a blank
// value counts as not set (Requirement 39.13).
export function supportFromEnv(env: Env): { readonly supportEmail?: string; readonly supportPhone?: string } {
  const email = envValue(env, 'ALERT_SUPPORT_EMAIL')?.trim();
  const phone = envValue(env, 'ALERT_SUPPORT_PHONE')?.trim();
  return { ...(email === undefined ? {} : { supportEmail: email }), ...(phone === undefined ? {} : { supportPhone: phone }) };
}

// The public address for the logo and the footer: PUBLIC_BASE_URL, or the address the alert link already points at.
function baseUrlFor(env: Env, alert: Alert): string {
  const set = envValue(env, 'PUBLIC_BASE_URL')?.trim();
  if (set !== undefined) return set.replace(/\/+$/, '');
  try {
    return new URL(alert.url).origin;
  } catch {
    return '';
  }
}

export function emailLayoutFromEnv(env: Env, alert: Alert): EmailLayout {
  return { baseUrl: baseUrlFor(env, alert), ...supportFromEnv(env) };
}

// The plain text part alone (docs/ALERT-COPY.md). No access code value reaches it: the alert facts have no field for one.
export function buildEmailText(alert: Alert, layout?: EmailLayout): string {
  return renderAlertEmail(alert, layout ?? { baseUrl: baseUrlFor({}, alert) }).text;
}

export function createEmailFactory(opts: EmailOptions = {}): (env: Env) => AlertProvider {
  return (env) => {
    const to = env['ALERT_EMAIL_TO'] ?? '';
    const apiKey = env['ALERT_EMAIL_API_KEY'] ?? '';
    const from = env['ALERT_EMAIL_FROM']?.trim();
    const url = opts.apiUrl ?? RESEND_URL;
    return {
      channel: 'email',
      async send(alert: Alert): Promise<void> {
        if (from === undefined || from === '') throw new Error('email: ALERT_EMAIL_FROM is not set');
        let res: Response;
        // The same alert, laid out as html and as plain text (Requirement 39.1). Subject, html and text all come from one model.
        const email = renderAlertEmail(alert, emailLayoutFromEnv(env, alert));
        try {
          res = await fetch(url, {
            method: 'POST',
            headers: { authorization: 'Bearer ' + apiKey, 'content-type': 'application/json' },
            body: JSON.stringify({ from, to: [to], subject: email.subject, html: email.html, text: email.text }),
            signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
          });
        } catch {
          throw new Error('email: could not reach the email service');
        }
        if (res.status < 200 || res.status > 299) throw new Error('email: service answered ' + String(res.status));
      },
    };
  };
}

// The alerter the server uses. With no keys set there is no provider, so this
// returns undefined and nothing is ever sent. Push is tried first, then email.
// Which channels the environment sets up, so the owner desk can say so (Requirement 37.14). Nothing is built or sent here.
export function alertChannelsFromEnv(env: Env): { readonly push: boolean; readonly email: boolean } {
  const noop = (channel: 'push' | 'email'): AlertProvider => ({ channel, send: async () => undefined });
  const p = providersFromEnv(env, { push: () => noop('push'), email: () => noop('email') });
  return { push: p.push !== undefined, email: p.email !== undefined };
}

export function buildAlerterFromEnv(
  env: Env,
  store: OwnerStore,
  test: { readonly agent?: Agent; readonly emailApiUrl?: string; readonly budget?: BudgetOptions } = {},
): Alerter | undefined {
  const providers = providersFromEnv(env, {
    push: createPushFactory({ store, agent: test.agent }),
    email: createEmailFactory({ apiUrl: test.emailApiUrl }),
  });
  if (providers.push === undefined && providers.email === undefined) return undefined;
  // Each channel is limited by hour and by day (Requirement 43.7), then can be switched off by the owner on the desk (Requirement 37.15).
  const b = test.budget ?? {};
  const capped = capProviders(providers, {
    meters: b.meters ?? createSafetyMeters(),
    baseUrl: b.baseUrl ?? envValue(env, 'PUBLIC_BASE_URL')?.trim() ?? '',
    now: b.now ?? Date.now,
    schedule: b.schedule ?? unrefSchedule,
  });
  return createAlerter(gateProviders(capped, (channel) => (channel === 'push' ? getSettings(store.get()).pushAlerts : getSettings(store.get()).emailAlerts)));
}

// The shared counters and clock for the alert limits. The server passes its own, so the desk shows the same counts.
export interface BudgetOptions {
  readonly meters?: SafetyMeters;
  readonly baseUrl?: string;
  readonly now?: () => number;
  readonly schedule?: (ms: number, fn: () => void) => () => void;
}

// --- Mail to one address (the trusted contact, task 22) ---
// The same Resend channel and the same ALERT_EMAIL_API_KEY and ALERT_EMAIL_FROM as the owner email.
// Built only when both are set; otherwise undefined and nothing can be sent.

export interface MailSender {
  send(to: string, email: { readonly subject: string; readonly text: string }): Promise<void>;
}

export function createMailSender(env: Env, opts: EmailOptions & { readonly budget?: BudgetOptions } = {}): MailSender | undefined {
  const apiKey = env['ALERT_EMAIL_API_KEY']?.trim();
  const from = env['ALERT_EMAIL_FROM']?.trim();
  if (apiKey === undefined || apiKey === '' || from === undefined || from === '') return undefined;
  const url = opts.apiUrl ?? RESEND_URL;
  const raw: MailSender = {
    async send(to, email) {
      let res: Response;
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: { authorization: 'Bearer ' + apiKey, 'content-type': 'application/json' },
          body: JSON.stringify({ from, to: [to], subject: email.subject, text: email.text }),
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        });
      } catch {
        throw new Error('email: could not reach the email service');
      }
      if (res.status < 200 || res.status > 299) throw new Error('email: service answered ' + String(res.status));
    },
  };
  // Every email goes through the same hourly and daily count as the owner alerts (Requirement 43.7).
  if (opts.budget === undefined) return raw;
  return capMailSender(raw, { meters: opts.budget.meters ?? createSafetyMeters(), now: opts.budget.now ?? Date.now });
}

// The spend alarm (Requirement 43.10) uses createMailSender(env) with no budget: it is limited to one email a day by its route.
