// Requirement 37.14 and 37.15: the switches on the owner desk change what they say they change. Real modules; the
// route test uses the real server. Only outside I/O is stood in for.
import { afterEach, describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { BOOLEAN_SETTINGS, DEFAULT_SETTINGS, applySetting, getSettings } from '../../src/owner/settings.js';
import { emptyOwnerState } from '../../src/owner/state.js';
import { startServer, type StartedServer } from '../../src/server/index.js';
import { createOwnerStore } from '../../src/server/store.js';

describe('applySetting', () => {
  it('has every switch on by default except live guard and confirmed ring through, and the view is simple', () => {
    const d = getSettings(emptyOwnerState);
    expect(d).toEqual({
      liveGuard: false, confirmedRingThrough: false, codesOn: true, familyPhraseOn: true, linkAutoOpen: true,
      pushAlerts: true, emailAlerts: true, ownerSmsAlerts: true, callerTextCheck: true, deskView: 'simple',
    });
    expect(DEFAULT_SETTINGS.deskView).toBe('simple');
  });

  it.each([...BOOLEAN_SETTINGS])('%s saves and reads back, true and false', (key) => {
    const off = applySetting(emptyOwnerState, key, false);
    const on = applySetting(emptyOwnerState, key, true);
    expect(off.ok && getSettings(off.state)[key]).toBe(false);
    expect(on.ok && getSettings(on.state)[key]).toBe(true);
  });

  it('saves the desk view, and refuses any other value', () => {
    const full = applySetting(emptyOwnerState, 'deskView', 'full');
    expect(full.ok && getSettings(full.state).deskView).toBe('full');
    expect(applySetting(emptyOwnerState, 'deskView', 'huge').ok).toBe(false);
    expect(applySetting(emptyOwnerState, 'deskView', true).ok).toBe(false);
  });

  it('refuses an unknown key and a value of the wrong type', () => {
    expect(applySetting(emptyOwnerState, 'nope', true).ok).toBe(false);
    expect(applySetting(emptyOwnerState, 'codesOn', 'yes').ok).toBe(false);
    expect(applySetting(emptyOwnerState, '__proto__', true).ok).toBe(false);
  });

  it('property: changing one switch never changes another', () => {
    fc.assert(
      fc.property(fc.constantFrom(...BOOLEAN_SETTINGS), fc.boolean(), (key, value) => {
        const r = applySetting(emptyOwnerState, key, value);
        if (!r.ok) return false;
        const before = getSettings(emptyOwnerState);
        const after = getSettings(r.state);
        return Object.keys(before).every((k) => k === key || (before as unknown as Record<string, unknown>)[k] === (after as unknown as Record<string, unknown>)[k]);
      }),
    );
  });
});

const KEY = 'owner-key-for-tests-only';
let running: StartedServer | undefined;
afterEach(async () => {
  if (running) await running.close();
  running = undefined;
});

async function boot() {
  const store = createOwnerStore();
  running = await startServer(0, { store, linkSecret: 'test-secret-not-a-real-one-0001', ownerKey: KEY, now: () => Date.parse('2026-12-02T15:00:00Z') });
  return { base: 'http://localhost:' + running.port, store };
}
const post = (base: string, body: unknown, key = KEY) =>
  fetch(base + '/api/owner/settings', { method: 'POST', headers: { 'x-owner-key': key, 'content-type': 'application/json' }, body: JSON.stringify(body) });

describe('POST /api/owner/settings', () => {
  it('needs the owner key', async () => {
    const { base } = await boot();
    expect((await post(base, { codesOn: false }, 'wrong')).status).toBe(401);
  });

  it.each([...BOOLEAN_SETTINGS])('%s saves through the owner key and the answer shows it', async (key) => {
    const { base, store } = await boot();
    const r = await post(base, { [key]: false });
    expect(r.status).toBe(200);
    const body = (await r.json()) as { allSettings: Record<string, unknown>; settingsPanel: Record<string, { on: boolean }> };
    expect(body.allSettings[key]).toBe(false);
    expect(getSettings(store.get())[key]).toBe(false);
  });

  it('saves the desk view and answers with it', async () => {
    const { base, store } = await boot();
    const r = await post(base, { deskView: 'full' });
    expect(r.status).toBe(200);
    expect(((await r.json()) as { allSettings: { deskView: string } }).allSettings.deskView).toBe('full');
    expect(getSettings(store.get()).deskView).toBe('full');
  });

  it('refuses a bad type, a bad key, an empty body and two keys at once', async () => {
    const { base } = await boot();
    expect((await post(base, { codesOn: 'no' })).status).toBe(400);
    expect((await post(base, { nothing: true })).status).toBe(400);
    expect((await post(base, {})).status).toBe(400);
    expect((await post(base, { codesOn: false, liveGuard: true })).status).toBe(400);
    expect((await post(base, { deskView: 'tiny' })).status).toBe(400);
  });

  it('the text switches are shown disabled with a reason while their environment settings are missing', async () => {
    const { base } = await boot();
    const r = await fetch(base + '/api/owner/state', { headers: { 'x-owner-key': KEY } });
    const body = (await r.json()) as { settingsPanel: Record<string, { available: boolean; reason?: string }> };
    expect(body.settingsPanel['ownerSmsAlerts']?.available).toBe(false);
    expect(body.settingsPanel['ownerSmsAlerts']?.reason).toMatch(/OWNER_SMS_ALERTS/);
    expect(body.settingsPanel['callerTextCheck']?.available).toBe(false);
    expect(body.settingsPanel['callerTextCheck']?.reason).toMatch(/CALLER_TEXT_CHECK/);
    expect(body.settingsPanel['codesOn']?.available).toBe(true);
  });
});
