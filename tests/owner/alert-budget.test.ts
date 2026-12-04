// Requirement 43.7: the owner alerts are limited, past the limit one summary an hour is sent, and the push channel is the same.
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { capMailSender, capProviders, summaryAlert } from '../../src/owner/alert-budget.js';
import { createAlerter, createRecorderProvider, type Alert } from '../../src/owner/alerts.js';
import { renderAlertEmail } from '../../src/owner/alert-email.js';
import { createSafetyMeters, DEFAULT_ABUSE_LIMITS, type AbuseLimits } from '../../src/server/abuse-limits.js';
import { createManualTimers } from '../helpers/voice-sim.js';

const HOUR = 3_600_000;
const T0 = Date.parse('2026-12-07T10:00:00Z');
const BASE = 'https://ghost.example.test';
const alert = (n: number): Alert => ({ title: 'Caller on hold: decide now', body: 'Call ' + n, url: BASE + '/r/abc' + n });

function setup(change: Partial<AbuseLimits> = {}) {
  const limits = { ...DEFAULT_ABUSE_LIMITS, ...change };
  const meters = createSafetyMeters(limits);
  const clock = { now: T0 };
  const timers = createManualTimers();
  const email = createRecorderProvider('email');
  const push = createRecorderProvider('push');
  const capped = capProviders({ email, push }, { meters, baseUrl: BASE, now: () => clock.now, schedule: timers.schedule });
  const alerter = createAlerter(capped);
  return { meters, clock, timers, email, push, alerter, capped };
}

describe('the alert budget for email (43.7)', () => {
  it('sends below the hourly cap, and holds the next ones back', async () => {
    const t = setup({ alertEmailsPerHour: 3 });
    const results = [];
    for (let i = 0; i < 5; i += 1) results.push((await t.capped.email?.send(alert(i)).then(() => true, () => false)) ?? false);
    expect(results).toEqual([true, true, true, false, false]);
    expect(t.email.sent).toHaveLength(3);
    expect(t.meters.held.email).toBe(2);
  });

  it('sends one summary an hour after the first held alert, with the count, and not counted toward the cap', async () => {
    const t = setup({ alertEmailsPerHour: 2 });
    for (let i = 0; i < 14; i += 1) await t.capped.email?.send(alert(i)).catch(() => undefined);
    expect(t.email.sent).toHaveLength(2);
    expect(t.timers.scheduled.filter((x) => !x.cancelled)).toHaveLength(1);
    expect(t.timers.scheduled[0]?.ms).toBe(HOUR);
    await t.timers.fire();
    expect(t.email.sent).toHaveLength(3);
    const summary = t.email.sent[2];
    expect(summary?.kind).toBe('summary');
    expect(summary?.body).toBe('12 more calls were screened; open your desk.');
    expect(summary?.url).toBe(BASE + '/owner.html');
    expect(t.meters.held.email).toBe(0);
    expect(t.meters.emailHour.used('line', t.clock.now)).toBe(2);
  });

  it('a count of one reads as one call', () => {
    expect(summaryAlert(1, BASE).body).toBe('1 more call was screened; open your desk.');
  });

  it('the counter resets with the hour, and the day cap stops sends in a new hour', async () => {
    const t = setup({ alertEmailsPerHour: 2, alertEmailsPerDay: 3 });
    for (let i = 0; i < 3; i += 1) await t.capped.email?.send(alert(i)).catch(() => undefined);
    expect(t.email.sent).toHaveLength(2);
    t.clock.now = T0 + HOUR;
    await t.capped.email?.send(alert(10));
    expect(t.email.sent).toHaveLength(3);
    await expect(t.capped.email?.send(alert(11))).rejects.toThrow();
    expect(t.email.sent).toHaveLength(3);
    // The next day passes again.
    t.clock.now = Date.parse('2026-12-08T00:00:00Z');
    await t.capped.email?.send(alert(12));
    expect(t.email.sent).toHaveLength(4);
  });

  it('property: sends in one hour never pass the limit, and sent + held equals tried', async () => {
    await fc.assert(
      fc.asyncProperty(fc.integer({ min: 1, max: 12 }), fc.integer({ min: 0, max: 40 }), async (limit, tries) => {
        const t = setup({ alertEmailsPerHour: limit });
        for (let i = 0; i < tries; i += 1) await t.capped.email?.send(alert(i)).catch(() => undefined);
        return t.email.sent.length <= limit && t.email.sent.length + t.meters.held.email === tries;
      }),
    );
  });

  it('the alerter still reports not delivered, so the 45 second rule is unchanged', async () => {
    const t = setup({ alertEmailsPerHour: 1, alertPushPerHour: 1 });
    await t.alerter.alert(alert(1));
    expect((await t.alerter.alert(alert(2))).delivered).toBe(true);
    const r = await t.alerter.alert(alert(3));
    expect(r.delivered).toBe(false);
  });
});

describe('the alert budget for push (43.7)', () => {
  it('limits push the same way and keeps its own count', async () => {
    const t = setup({ alertPushPerHour: 2 });
    for (let i = 0; i < 4; i += 1) await t.capped.push?.send(alert(i)).catch(() => undefined);
    expect(t.push.sent).toHaveLength(2);
    expect(t.meters.held.push).toBe(2);
    await t.timers.fire();
    expect(t.push.sent.at(-1)?.body).toBe('2 more calls were screened; open your desk.');
    expect(t.email.sent).toHaveLength(0);
  });
});

describe('the summary email', () => {
  it('has a plain subject and the body line, in html and text', () => {
    const email = renderAlertEmail(summaryAlert(12, BASE), { baseUrl: BASE });
    expect(email.text).toContain('12 more calls were screened; open your desk.');
    expect(email.html).toContain('12 more calls were screened; open your desk.');
    expect(email.subject).not.toMatch(/\u2014|\u2013/);
  });
});

describe('mail to one address shares the email budget (43.7)', () => {
  it('refuses past the cap and counts every send', async () => {
    const meters = createSafetyMeters({ ...DEFAULT_ABUSE_LIMITS, alertEmailsPerHour: 2 });
    const sent: string[] = [];
    const mail = capMailSender({ send: async (to) => void sent.push(to) }, { meters, now: () => T0 });
    await mail.send('a@example.test', { subject: 's', text: 't' });
    await mail.send('b@example.test', { subject: 's', text: 't' });
    await expect(mail.send('c@example.test', { subject: 's', text: 't' })).rejects.toThrow('email limit');
    expect(sent).toEqual(['a@example.test', 'b@example.test']);
    expect(meters.emailHour.used('line', T0)).toBe(2);
  });
});
