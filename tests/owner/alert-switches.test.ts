// Requirement 37.15: a push or email switch that is off sends nothing on that channel. Real alerter and real gating; the
// providers are the in-memory recorders the alert tests already use.
import { describe, expect, it } from 'vitest';
import { createAlerter, createRecorderProvider, gateProviders, type Alert } from '../../src/owner/alerts.js';
import { applySetting, getSettings } from '../../src/owner/settings.js';
import { emptyOwnerState, type OwnerState } from '../../src/owner/state.js';

const ALERT: Alert = { title: 'A caller is on hold', body: 'x', url: 'https://example.test/owner.html' };
const turn = (s: OwnerState, key: string, v: boolean): OwnerState => {
  const r = applySetting(s, key, v);
  if (!r.ok) throw new Error('setup failed');
  return r.state;
};

function setup() {
  let state: OwnerState = emptyOwnerState;
  const push = createRecorderProvider('push');
  const email = createRecorderProvider('email');
  const gated = gateProviders({ push, email }, (channel) => (channel === 'push' ? getSettings(state).pushAlerts : getSettings(state).emailAlerts));
  return { push, email, alerter: createAlerter(gated), set: (key: string, v: boolean) => void (state = turn(state, key, v)) };
}

describe('alert switches', () => {
  it('with both on, push goes first', async () => {
    const t = setup();
    const r = await t.alerter.alert(ALERT);
    expect(r.channel).toBe('push');
    expect(t.push.sent).toHaveLength(1);
    expect(t.email.sent).toHaveLength(0);
  });

  it('with push off, nothing goes by push and the email carries it', async () => {
    const t = setup();
    t.set('pushAlerts', false);
    const r = await t.alerter.alert(ALERT);
    expect(r.channel).toBe('email');
    expect(t.push.sent).toHaveLength(0);
    expect(t.email.sent).toHaveLength(1);
  });

  it('with email off, nothing goes by email, even when push fails', async () => {
    const t = setup();
    t.set('emailAlerts', false);
    t.push.failNext();
    const r = await t.alerter.alert(ALERT);
    expect(r.delivered).toBe(false);
    expect(t.email.sent).toHaveLength(0);
  });

  it('with both off nothing is sent and the alert says it was not delivered', async () => {
    const t = setup();
    t.set('pushAlerts', false);
    t.set('emailAlerts', false);
    const r = await t.alerter.alert(ALERT);
    expect(r.delivered).toBe(false);
    expect(t.push.sent).toHaveLength(0);
    expect(t.email.sent).toHaveLength(0);
  });

  it('turning a switch back on sends again', async () => {
    const t = setup();
    t.set('pushAlerts', false);
    await t.alerter.alert(ALERT);
    t.set('pushAlerts', true);
    const r = await t.alerter.alert(ALERT);
    expect(r.channel).toBe('push');
  });
});
