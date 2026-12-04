// Requirements 35.14 to 35.16: the caller summary at the top of the review card, and the alerts that stay as they were.
import fc from 'fast-check';
import { afterEach, describe, expect, it } from 'vitest';
import { buildReviewCard } from '../../src/owner/card.js';
import { buildCallerSummary } from '../../src/owner/caller-summary.js';
import { buildAlert, buildCodesPausedAlert } from '../../src/owner/alerts.js';
import { buildEmailText } from '../../src/server/alert-providers.js';
import { parseInbound } from '../../src/telephony/inbound.js';
import { renderReviewCard } from '../../src/web/owner/render.js';
import type { CallInfo, CallRecord } from '../../src/owner/calls.js';
import { LINK_SECRET, Phone, find, runInterview, startHarness, type Harness } from '../helpers/voice-sim.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';
import { withoutLinks } from '../helpers/strip-links.js';

const FORNEY: CallInfo = {
  to: '+14045550199',
  callSid: 'CA0000000000000000000000000000001',
  forwardedFrom: '+14045550111',
  fromCity: 'FORNEY',
  fromState: 'TX',
  codeResult: 'none',
};

function call(info: Partial<CallInfo> | undefined, signals: Parameters<typeof makeCall>[1] = {}, overrides: Partial<CallRecord> = {}): CallRecord {
  const base = makeCall({ ...overrides }, signals);
  return info === undefined ? base : { ...base, telephony: { ...FORNEY, ...info } };
}
const valueOf = (c: CallRecord, key: string): string => buildCallerSummary(c).rows.find((r) => r.key === key)?.value ?? 'MISSING ROW';

describe('buildCallerSummary', () => {
  it('shows FORNEY, TX, the forwarded number, and says caller ID was not checked', () => {
    const c = call({}, { stir: 'not_available' });
    const s = buildCallerSummary(c);
    expect(valueOf(c, 'number')).toBe('+14045550100');
    expect(valueOf(c, 'city_state')).toContain('FORNEY');
    expect(valueOf(c, 'city_state')).toContain('TX');
    expect(valueOf(c, 'forwarded')).toBe('+14045550111');
    expect(valueOf(c, 'caller_id').toLowerCase()).toContain('not checked');
    expect(s.text).toContain('FORNEY');
  });

  it('says "unknown" for a blank city or state, and for a call with no phone details at all', () => {
    expect(valueOf(call({ fromCity: undefined, fromState: undefined }), 'city_state')).toBe('unknown');
    expect(valueOf(call({ fromCity: '', fromState: '  ' }), 'city_state')).toBe('unknown');
    expect(valueOf(call({ fromCity: 'FORNEY', fromState: undefined }), 'city_state')).toBe('FORNEY, state unknown');
    expect(valueOf(call({ fromCity: undefined, fromState: 'TX' }), 'city_state')).toBe('city unknown, TX');
    const plain = call(undefined);
    expect(valueOf(plain, 'city_state')).toBe('unknown');
    expect(valueOf(plain, 'forwarded')).toBe('not given');
  });

  it('reads the caller ID rating when there is one, and warns when it failed', () => {
    expect(valueOf(call({}, { stir: 'A' }), 'caller_id')).toContain('rated A');
    expect(valueOf(call({}, { stir: 'failed' }), 'caller_id').toLowerCase()).toContain('may be faked');
  });

  it('gives the line type from the lookup, or unknown', () => {
    expect(valueOf(call({}, { lineType: 'voip' }), 'line')).toContain('internet phone');
    expect(valueOf(call({}), 'line')).toBe('unknown');
  });

  it('labels FTC reports as unverified consumer reports with the date range', () => {
    const c = call({}, { ftc: { count: 4, first: '2026-01-01', last: '2026-11-01', subjects: [] } });
    expect(valueOf(c, 'ftc')).toBe('4 unverified consumer reports from 2026-01-01 to 2026-11-01');
    expect(valueOf(call({}), 'ftc').toLowerCase()).toContain('none found');
  });

  it('gives a verdict from the recorded risk', () => {
    const scam = call({}, { stir: 'failed', ftc: { count: 5, first: '2026-01-01', last: '2026-11-01', subjects: [] } });
    expect(['Likely a scam', 'Not sure', 'Looks real']).toContain(valueOf(scam, 'verdict'));
    const real = call({}, { listMatch: 'allow' });
    expect(valueOf(real, 'verdict')).toBe('Looks real');
    const high = { ...scam, recommendation: { ...scam.recommendation, risk: 'high' as const } };
    const mid = { ...scam, recommendation: { ...scam.recommendation, risk: 'medium' as const } };
    expect(valueOf(high, 'verdict')).toBe('Likely a scam');
    expect(valueOf(mid, 'verdict')).toBe('Not sure');
  });

  it('reports the code result: none, valid with its name, wrong, paused', () => {
    expect(valueOf(call({ codeResult: 'none' }), 'code')).toBe('No code given');
    expect(valueOf(call({ codeResult: 'wrong' }), 'code')).toBe('Wrong code');
    expect(valueOf(call({ codeResult: 'paused' }), 'code').toLowerCase()).toContain('paused');
    const ok = call({ codeResult: 'valid' }, { accessCode: { valid: true, name: 'Mom' } });
    expect(valueOf(ok, 'code')).toBe('Valid code: Mom');
    // Older records with no codeResult fall back to the signals.
    const old = call(undefined, { accessCode: { valid: true, name: 'Mom' } });
    expect(valueOf(old, 'code')).toBe('Valid code: Mom');
  });

  it('shows the name the caller said, only when they said one', () => {
    expect(valueOf(call({ saidName: 'Dana from the pharmacy' }), 'said')).toBe('"Dana from the pharmacy"');
    expect(valueOf(call({}), 'said')).toBe('No name given');
  });

  it('never says "calling from", and never has a dash, whatever the phone data holds (property)', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 40 }), fc.string({ maxLength: 40 }), fc.string({ maxLength: 40 }), (city, state, name) => {
        const s = buildCallerSummary(call({ fromCity: city + '\u2014', fromState: state + '\u2013', saidName: name + '\u2014' }));
        const all = s.heading + ' ' + s.rows.map((r) => r.label + ' ' + r.value).join(' ') + ' ' + s.text;
        expect(all).not.toMatch(/[\u2013\u2014]/);
        const noCallerWords = s.heading + ' ' + s.rows.filter((r) => r.key !== 'said').map((r) => r.label).join(' ');
        expect(noCallerWords.toLowerCase()).not.toContain('calling from');
      }),
    );
  });

  it('never holds an access code value: only the name', () => {
    const c = call({ codeResult: 'valid' }, { accessCode: { valid: true, name: 'Mom' } });
    expect(valueOf(c, 'code')).toBe('Valid code: Mom');
    expect(JSON.stringify(buildCallerSummary(c))).not.toMatch(/hash|salt/);
  });
});

describe('the review card', () => {
  it('carries the summary, and the page puts it first in large type', () => {
    const c = call({});
    const card = buildReviewCard(c, NOW + 1000);
    expect(card.callerSummary.rows.length).toBeGreaterThan(5);
    const html = renderReviewCard(card);
    const at = html.indexOf('caller-summary');
    expect(at).toBeGreaterThan(-1);
    // Before the first row of the existing card.
    expect(at).toBeLessThan(html.indexOf('Caller ID verification'));
    expect(html).toContain('FORNEY');
    expect(html).not.toMatch(/[\u2013\u2014]/);
  });

  it('escapes what the phone or the caller put in it', () => {
    const c = call({ fromCity: '<img src=x onerror=alert(1)>', saidName: '<script>x</script>' });
    const html = renderReviewCard(buildReviewCard(c, NOW + 1000));
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<script>x');
  });
});

describe('parseInbound keeps what Twilio sent (Requirement 35.14)', () => {
  it('reads FromCity and FromState, trimmed, and leaves them out when blank', () => {
    const p = parseInbound({ CallSid: 'CA1234567890abcdef', From: '+14045550142', To: '+14045550199', FromCity: ' FORNEY ', FromState: 'TX', FromZip: '75126' });
    expect(p.ok && p.call.fromCity).toBe('FORNEY');
    expect(p.ok && p.call.fromState).toBe('TX');
    const blank = parseInbound({ CallSid: 'CA1234567890abcdef', From: '+14045550142', FromCity: '', FromState: '   ' });
    expect(blank.ok && blank.call.fromCity).toBeUndefined();
    expect(blank.ok && blank.call.fromState).toBeUndefined();
  });
});

describe('alerts stay as they were (Requirement 35.16)', () => {
  it('push title, body and link carry no number, city, state or name', () => {
    const alert = buildAlert({ callId: 'c0123456789abcdef', baseUrl: 'https://ghost.example.test', secret: LINK_SECRET, now: NOW });
    const text = withoutLinks(alert.title + ' ' + alert.body + ' ' + alert.url);
    for (const bad of ['+1404', 'FORNEY', 'TX', 'Dana']) expect(text).not.toContain(bad);
    expect(buildCodesPausedAlert({ baseUrl: 'https://ghost.example.test' }).body).not.toMatch(/\d{4}/);
  });
});

describe('through the live flow', () => {
  let h: Harness | undefined;
  afterEach(async () => {
    if (h !== undefined) await h.close();
    h = undefined;
  });
  const NORMAL = {
    target: 'The owner, about my appointment',
    reason: 'I am calling to confirm a cleaning on Friday',
    source: 'You gave this number to our front desk',
    callback: 'four oh four five five five zero one four two',
  };

  it('keeps FromCity, FromState, ForwardedFrom and the name, shows them on the card, and keeps them out of every alert', async () => {
    h = await startHarness();
    const phone = new Phone(h, '+14045550142', { FromCity: 'FORNEY', FromState: 'TX', FromZip: '75126', ForwardedFrom: '+14045550111' });
    const run = await runInterview(phone, NORMAL, 'Dana from the pharmacy');
    expect(find(run.final, 'Enqueue')).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 40));
    const stored = h.store.get().calls[phone.callId];
    expect(stored?.telephony).toMatchObject({ fromCity: 'FORNEY', fromState: 'TX', forwardedFrom: '+14045550111', codeResult: 'none', saidName: 'Dana from the pharmacy' });
    expect(JSON.stringify(stored)).not.toContain('75126');
    const res = await fetch('http://127.0.0.1:' + String(h.server.port) + '/api/owner/card?id=' + phone.callId, { headers: { 'x-owner-key': 'owner-key-fixture' } });
    const card = (await res.json()) as { card: { callerSummary: { rows: { key: string; value: string }[] } } };
    const rows = Object.fromEntries(card.card.callerSummary.rows.map((r) => [r.key, r.value]));
    expect(rows['city_state']).toBe('FORNEY, TX');
    expect(rows['forwarded']).toBe('+14045550111');
    expect(String(rows['caller_id']).toLowerCase()).toContain('not checked');
    expect(rows['said']).toBe('"Dana from the pharmacy"');
    // One alert for the hold. Push shows the number (Requirement 39.11) but not the place or any name.
    expect(h.alerts.sent).toHaveLength(1);
    const alert = h.alerts.sent[0];
    const pushText = (alert?.title ?? '') + ' ' + (alert?.body ?? '') + ' ' + (alert?.url ?? '');
    expect(pushText).toContain('(404) 555-0142');
    for (const bad of ['FORNEY', 'TX', 'Dana', 'pharmacy']) expect(withoutLinks(pushText)).not.toContain(bad);
    // The email says the place the phone company lists (Requirement 39.4), but never the name the caller said.
    const email = alert === undefined ? '' : buildEmailText(alert);
    expect(email).toContain('FORNEY, TX');
    for (const bad of ['Dana', 'pharmacy']) expect(withoutLinks(email)).not.toContain(bad);
  });

  it('records a valid code result with the code name on an immediate connect', async () => {
    h = await startHarness({ codes: [{ name: 'Mom', value: '493827' }] });
    const phone = new Phone(h, '+14045550143', { FromCity: 'FORNEY', FromState: 'TX' });
    await phone.ring();
    await phone.digits('493827');
    expect(h.store.get().calls[phone.callId]?.telephony).toMatchObject({ codeResult: 'valid' });
    expect(JSON.stringify(h.store.get().calls[phone.callId])).not.toContain('493827');
  });

  it('records a wrong code on the call that later went to screening', async () => {
    h = await startHarness({ codes: [{ name: 'Mom', value: '493827' }] });
    const phone = new Phone(h, '+14045550144', { FromCity: 'FORNEY', FromState: 'TX' });
    await phone.ring();
    await phone.digits('111111');
    let xml = await phone.speech('Sam');
    const asking = (x: string): boolean => find(x, 'Gather').some((g) => (g.attrs['action'] ?? '').includes('/voice/answer'));
    for (let i = 0; i < 20 && asking(xml); i += 1) xml = await phone.step('answer', {}, { silent: '1' });
    await new Promise((r) => setTimeout(r, 40));
    expect(h.store.get().calls[phone.callId]?.telephony?.codeResult).toBe('wrong');
  });
});
