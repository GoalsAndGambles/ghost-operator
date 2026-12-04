// A limit on the alerts sent to the owner (Requirement 43.7). Each channel (email, push) has an hour count and a day count.
// An alert past either count is not sent: it is counted as held back, and one summary an hour says how many ("12 more calls
// were screened; open your desk."). The summary does not use up the count it summarizes. A refused alert throws, which the
// alerter treats like a provider that is down, so the call flow and its 45 second rule are unchanged.
//
// Pure apart from the counters, the clock and the timer it is given. It sends nothing itself.

import type { SafetyMeters } from '../server/abuse-limits.js';
import { LINE_KEY } from '../server/abuse-limits.js';
import type { Meter } from '../server/meter.js';
import type { Alert, AlertProvider, AlertProviders } from './alerts.js';

const HOUR = 60 * 60 * 1000;

export function summaryAlert(count: number, baseUrl: string): Alert {
  return {
    kind: 'summary',
    title: 'More calls were screened',
    body: String(count) + ' more call' + (count === 1 ? ' was' : 's were') + ' screened; open your desk.',
    url: baseUrl.replace(/\/+$/, '') + '/owner.html',
  };
}

export interface BudgetDeps {
  readonly meters: SafetyMeters;
  readonly baseUrl: string;
  readonly now: () => number;
  // Run fn after ms and return a function that cancels it.
  readonly schedule: (ms: number, fn: () => void) => () => void;
}

function capOne(provider: AlertProvider, hour: Meter, day: Meter, deps: BudgetDeps): AlertProvider {
  const channel = provider.channel;
  let pending = false;
  return {
    channel,
    async send(alert: Alert): Promise<void> {
      if (alert.kind === 'summary') {
        await provider.send(alert);
        return;
      }
      const now = deps.now();
      if (hour.would(LINE_KEY, now) && day.would(LINE_KEY, now)) {
        hour.take(LINE_KEY, now);
        day.take(LINE_KEY, now);
        await provider.send(alert);
        return;
      }
      deps.meters.held[channel] += 1;
      if (!pending) {
        pending = true;
        deps.schedule(HOUR, () => {
          pending = false;
          const n = deps.meters.held[channel];
          deps.meters.held[channel] = 0;
          if (n > 0) void provider.send(summaryAlert(n, deps.baseUrl)).catch(() => undefined);
        });
      }
      throw new Error('alert limit reached for ' + channel);
    },
  };
}

export function capProviders(providers: AlertProviders, deps: BudgetDeps): AlertProviders {
  const m = deps.meters;
  return {
    push: providers.push === undefined ? undefined : capOne(providers.push, m.pushHour, m.pushDay, deps),
    email: providers.email === undefined ? undefined : capOne(providers.email, m.emailHour, m.emailDay, deps),
  };
}

// The mail sender used for the trusted contact and the owner's command results shares the email count, so every email sent
// through the alert email channel is counted once.
export interface MailLike {
  send(to: string, email: { readonly subject: string; readonly text: string }): Promise<void>;
}

export function capMailSender(inner: MailLike, deps: { readonly meters: SafetyMeters; readonly now: () => number }): MailLike {
  const { emailHour, emailDay } = deps.meters;
  return {
    async send(to, email) {
      const now = deps.now();
      if (!emailHour.would(LINE_KEY, now) || !emailDay.would(LINE_KEY, now)) throw new Error('email limit reached');
      emailHour.take(LINE_KEY, now);
      emailDay.take(LINE_KEY, now);
      await inner.send(to, email);
    },
  };
}
