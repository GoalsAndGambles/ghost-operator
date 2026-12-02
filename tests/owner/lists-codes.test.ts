import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  addAccessCode,
  addToList,
  decisionLog,
  listMatchFor,
  normalizeNumber,
  publicCode,
  removeCallback,
  removeFromList,
  revokeAccessCode,
} from '../../src/owner/lists.js';
import { addCall, decideCall, emptyOwnerState } from '../../src/owner/state.js';
import { checkCode, freshCallState, freshNumberState } from '../../src/engine/index.js';
import { renderCallbacks, renderCodes, renderLists, renderLog } from '../../src/web/owner/render-dashboard.js';
import { dashboardView } from '../../src/server/owner-dashboard.js';
import { NOW, makeCall } from '../helpers/owner-fixtures.js';

const numberArb = fc.stringMatching(/^[2-9][0-9]{9}$/);
const valueArb = fc.stringMatching(/^[g-z]{6,12}$/);

describe('number normalization', () => {
  it('accepts US and international forms, rejects junk', () => {
    expect(normalizeNumber('(404) 555-0100')).toBe('+14045550100');
    expect(normalizeNumber('1 404 555 0100')).toBe('+14045550100');
    expect(normalizeNumber('+442071838750')).toBe('+442071838750');
    for (const bad of ['', 'abc', '12345', '+0123456789', '404555010', '<script>']) {
      expect(normalizeNumber(bad)).toBeNull();
    }
  });

  it('property: a normalized number normalizes to itself', () => {
    fc.assert(
      fc.property(numberArb, (n) => {
        const once = normalizeNumber(n);
        return once !== null && normalizeNumber(once) === once;
      }),
    );
  });
});

describe('allow and block lists', () => {
  it('moves a number between lists and removes it', () => {
    const a = addToList(emptyOwnerState, 'allow', '4045550100');
    if (!a.ok) throw new Error('setup');
    expect(a.state.allow).toEqual(['+14045550100']);
    expect(listMatchFor(a.state, '+14045550100')).toBe('allow');
    const b = addToList(a.state, 'block', '+14045550100');
    if (!b.ok) throw new Error('setup');
    expect(b.state.allow).toEqual([]);
    expect(listMatchFor(b.state, '+14045550100')).toBe('block');
    const c = removeFromList(b.state, 'block', '404-555-0100');
    expect(c.ok && c.state.block).toEqual([]);
    expect(addToList(emptyOwnerState, 'allow', 'nope')).toEqual({ ok: false, reason: 'invalid_number' });
  });

  it('property: a number is never on both lists and is never duplicated', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.constantFrom('allow', 'block', 'rm-allow', 'rm-block'), fc.constantFrom('4045550100', '4045550101', '+14045550102')), { maxLength: 30 }),
        (ops) => {
          let s = emptyOwnerState;
          for (const [op, n] of ops) {
            const r = op === 'allow' || op === 'block' ? addToList(s, op, n) : removeFromList(s, op === 'rm-allow' ? 'allow' : 'block', n);
            if (r.ok) s = r.state;
          }
          const both = s.allow.filter((x) => s.block.includes(x));
          return both.length === 0 && new Set(s.allow).size === s.allow.length && new Set(s.block).size === s.block.length;
        },
      ),
    );
  });
});

describe('access code manager', () => {
  it('creates, names, expires and revokes a code, and the engine accepts it only while live', () => {
    const made = addAccessCode(emptyOwnerState, { name: 'Mom', value: 'maple2026', expiresAt: NOW + 1000 }, NOW, 'code-1');
    if (!made.ok) throw new Error('setup');
    const check = (now: number, state = made.state) =>
      checkCode({ input: 'maple2026', codes: state.codes, callState: freshCallState, numberState: freshNumberState, now }).outcome.outcome;
    expect(check(NOW + 10)).toBe('valid');
    expect(check(NOW + 1000)).toBe('invalid');
    const rev = revokeAccessCode(made.state, 'code-1', NOW + 20);
    if (!rev.ok) throw new Error('setup');
    expect(check(NOW + 30, rev.state)).toBe('invalid');
    expect(publicCode(rev.state.codes[0]!, NOW + 30).status).toBe('revoked');
    expect(revokeAccessCode(made.state, 'nope', NOW)).toEqual({ ok: false, reason: 'not_found' });
  });

  it('rejects bad names, values, expiries and a duplicate live value', () => {
    const s = emptyOwnerState;
    expect(addAccessCode(s, { name: '  ', value: 'maple2026' }, NOW)).toEqual({ ok: false, reason: 'invalid_name' });
    expect(addAccessCode(s, { name: 'x'.repeat(41), value: 'maple2026' }, NOW)).toEqual({ ok: false, reason: 'invalid_name' });
    expect(addAccessCode(s, { name: 'A', value: '12' }, NOW)).toEqual({ ok: false, reason: 'invalid_value' });
    expect(addAccessCode(s, { name: 'A', value: 'has space' }, NOW)).toEqual({ ok: false, reason: 'invalid_value' });
    expect(addAccessCode(s, { name: 'A', value: 'maple2026', expiresAt: NOW - 1 }, NOW)).toEqual({ ok: false, reason: 'invalid_expiry' });
    const one = addAccessCode(s, { name: 'A', value: 'maple2026' }, NOW, 'a');
    if (!one.ok) throw new Error('setup');
    expect(addAccessCode(one.state, { name: 'B', value: 'maple2026' }, NOW)).toEqual({ ok: false, reason: 'duplicate' });
    const revoked = revokeAccessCode(one.state, 'a', NOW);
    if (!revoked.ok) throw new Error('setup');
    expect(addAccessCode(revoked.state, { name: 'B', value: 'maple2026' }, NOW + 1).ok).toBe(true);
  });

  it('property: the code value never appears in the stored state, the public view or the page HTML', () => {
    fc.assert(
      fc.property(valueArb, (value) => {
        const made = addAccessCode(emptyOwnerState, { name: 'Mom', value }, NOW);
        if (!made.ok) return false;
        const view = dashboardView(made.state, NOW);
        const html = renderCodes({ ...view });
        const publicJson = JSON.stringify(view);
        return (
          !JSON.stringify(made.state).includes(value) &&
          !publicJson.includes(value) &&
          !html.includes(value) &&
          !/hash|salt/.test(publicJson)
        );
      }),
    );
  });
});

describe('decision log and callbacks', () => {
  it('logs decided real calls newest first, keeps the final decision, hides calls still on hold', () => {
    let s = addCall(emptyOwnerState, makeCall({ id: 'a' }));
    s = addCall(s, makeCall({ id: 'b' }, { accessCode: { valid: true, name: 'Mom' } }));
    s = addCall(s, makeCall({ id: 'c' }));
    const da = decideCall(s, 'a', 'block', NOW + 10);
    if (!da.ok) throw new Error('setup');
    const db = decideCall(da.state, 'b', 'connect', NOW + 20, 'timeout');
    if (!db.ok) throw new Error('setup');
    const log = decisionLog(db.state);
    expect(log.map((e) => e.callId)).toEqual(['b', 'a']);
    expect(log[0]).toMatchObject({ action: 'connect', decidedBy: 'timeout', codeName: 'Mom' });
    expect(log[1]).toMatchObject({ action: 'block', decidedBy: 'owner' });
    expect(log[0]?.reasons.length).toBeGreaterThan(0);
  });

  it('removes a callback by id', () => {
    const base = addCall(emptyOwnerState, makeCall());
    const r = decideCall(base, 'call-1', 'callback', NOW);
    if (!r.ok) throw new Error('setup');
    expect(r.state.callbacks).toHaveLength(1);
    expect(removeCallback(r.state, 'cb-call-1').callbacks).toHaveLength(0);
  });
});

describe('dashboard HTML', () => {
  it('escapes numbers, names and reasons', () => {
    const html =
      renderLog([
        { callId: '"><b>', number: '<i>', receivedAt: NOW, decidedAt: NOW, action: 'block', decidedBy: 'owner', recommended: 'block', risk: 'high', reasons: ['<script>'], codeName: '<u>', reportReady: true, filed: {}, headline: '<script>', claim: 'unknown', warning: false },
      ]) +
      renderLists({ log: [], allow: ['<a>'], block: [], callbacks: [], codes: [], texts: [], sms: { repliesPending: true } }) +
      renderCallbacks({ log: [], allow: [], block: [], callbacks: [{ id: '<x>', callId: 'c', number: '<n>', requestedAt: NOW }], codes: [], texts: [], sms: { repliesPending: true } });
    expect(html).not.toMatch(/<(b|i|u|a|n|x|script)>/);
  });

  it('every control has a visible label and the code field is a password input', () => {
    const html = renderCodes({ log: [], allow: [], block: [], callbacks: [], codes: [], texts: [], sms: { repliesPending: true } });
    expect(html).toContain('type="password"');
    // 3 for the code form, 2 for the one-time code form (Requirement 35.10).
    expect((html.match(/<label /g) ?? []).length).toBe(5);
  });
});
