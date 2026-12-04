// The reference and the "Or text BLOCK {REF} to {GHOST NUMBER}" line on the held and scam alerts, and "by text" in the
// decision log and the help page (Requirement 41.3, 41.10, 41.12, 41.13). Docs: docs/ALERT-COPY.md.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildAlert, buildCodesPausedAlert, buildGuardAlert, buildPhraseAlert } from '../../src/owner/alerts.js';
import { renderAlertEmail } from '../../src/owner/alert-email.js';
import { buildHeldOwnerText, OWNER_TEXT_MAX } from '../../src/owner/owner-sms.js';
import { renderLog } from '../../src/web/owner/render-dashboard.js';
import { renderHelp } from '../../src/web/owner/render-simple.js';
import { TEXT_COMMANDS_HELP } from '../../src/owner/command-help.js';
import type { LogEntry } from '../../src/owner/lists.js';
import { makeCall, NOW } from '../helpers/owner-fixtures.js';

const base = { callId: 'c0123456789abcdef', baseUrl: 'https://ghost.example.test', secret: 'x'.repeat(32), now: NOW };
const linker = { shorten: (): string => 'Abcd2345', reference: (): string => 'K74MQ' };
const plainLinker = { shorten: (): string => 'Abcd2345' };
const US = '+14045550142';
const GHOST = '+14045550100';
const layout = { baseUrl: 'https://ghost.example.test' };

describe('held caller alert', () => {
  it('carries the reference on the alert and in the push body, and the push stays within 120 characters', () => {
    const a = buildAlert({ ...base, facts: { number: US, risk: 'low' }, shortLinks: linker, textTo: GHOST });
    expect(a.ref).toBe('K74MQ');
    expect(a.textTo).toBe(GHOST);
    expect(a.body).toBe('(404) 555-0142. Looks safe, Low risk. Tap to choose. Ref K74MQ. Voicemail in 45 seconds if you do nothing.');
    expect(a.body.length).toBeLessThanOrEqual(120);
  });

  it('keeps the reference and drops a later sentence when the push is too long', () => {
    const a = buildAlert({ ...base, facts: { number: '+442079460958', risk: 'high' }, shortLinks: linker });
    expect(a.body.length).toBeLessThanOrEqual(120);
    expect(a.body).toContain('Ref K74MQ.');
  });

  it('has no reference when the linker cannot make one', () => {
    const a = buildAlert({ ...base, facts: { number: US, risk: 'low' }, shortLinks: plainLinker });
    expect(a.ref).toBeUndefined();
    expect(a.body).toBe('(404) 555-0142. Looks safe, Low risk. Tap to choose. Voicemail in 45 seconds if you do nothing.');
  });

  it('the email card shows the reference and the text line, in the text part and the html part', () => {
    const a = buildAlert({ ...base, facts: { number: US, risk: 'high' }, shortLinks: linker, textTo: GHOST });
    const mail = renderAlertEmail(a, layout);
    expect(mail.text).toContain('Reference: K74MQ');
    expect(mail.text).toContain('Or text BLOCK K74MQ to (404) 555-0100');
    expect(mail.html).toContain('Reference: K74MQ');
    expect(mail.html).toContain('Or text BLOCK K74MQ to (404) 555-0100');
    expect((mail.html.match(/data-card=/g) ?? []).length).toBe(4);
  });

  it('without a Ghost Operator number the card shows the reference only', () => {
    const mail = renderAlertEmail(buildAlert({ ...base, facts: { number: US }, shortLinks: linker }), layout);
    expect(mail.text).toContain('Reference: K74MQ');
    expect(mail.text).not.toContain('Or text BLOCK');
  });

  it('an alert with no reference reads exactly as before', () => {
    const mail = renderAlertEmail(buildAlert({ ...base, facts: { number: US }, shortLinks: plainLinker, textTo: GHOST }), layout);
    expect(mail.text).not.toContain('Reference:');
    expect(mail.text).not.toContain('Or text BLOCK');
  });
});

describe('scam (guard) alert', () => {
  it('carries the reference in the push body within 120 characters and in the email card', () => {
    const a = buildGuardAlert({ ...base, facts: { number: US }, shortLinks: linker, textTo: GHOST });
    expect(a.ref).toBe('K74MQ');
    expect(a.body).toContain('Ref K74MQ.');
    expect(a.body.length).toBeLessThanOrEqual(120);
    const mail = renderAlertEmail(a, layout);
    expect(mail.text).toContain('Reference: K74MQ');
    expect(mail.text).toContain('Or text BLOCK K74MQ to (404) 555-0100');
  });
});

describe('other alerts get no reference', () => {
  it('the family phrase and codes paused alerts carry none', () => {
    const phrase = buildPhraseAlert({ ...base, why: 'failed', codeMayHaveLeaked: false, facts: { number: US }, shortLinks: linker });
    const paused = buildCodesPausedAlert({ baseUrl: base.baseUrl });
    for (const a of [phrase, paused]) {
      expect(a.ref).toBeUndefined();
      expect(renderAlertEmail(a, layout).text).not.toContain('Reference:');
    }
  });
});

describe('the unsent owner text template', () => {
  const call = makeCall({}, { from: US });
  it('adds the reference and the text line and drops the voicemail tail when it would pass 160', () => {
    const t = buildHeldOwnerText(call, { secret: base.secret, baseUrl: base.baseUrl, shortLinks: linker, textTo: GHOST }, NOW);
    expect(t).toBe('Ghost Operator: (404) 555-0142 is on hold. Looks safe, Low risk. Decide: https://ghost.example.test/r/Abcd2345 Ref K74MQ. Or text BLOCK K74MQ to (404) 555-0100');
    expect(t.length).toBeLessThanOrEqual(OWNER_TEXT_MAX);
  });

  it('with a long address it keeps the link whole and the short reference, within 160', () => {
    const t = buildHeldOwnerText(call, { secret: base.secret, baseUrl: 'https://ghost-operator-live-line.example.test', shortLinks: linker, textTo: GHOST }, NOW);
    expect(t.length).toBeLessThanOrEqual(OWNER_TEXT_MAX);
    expect(t).toContain('https://ghost-operator-live-line.example.test/r/Abcd2345');
    expect(t).toContain('K74MQ');
  });

  it('without a reference it is the approved template as before', () => {
    const t = buildHeldOwnerText(call, { secret: base.secret, baseUrl: base.baseUrl, shortLinks: plainLinker, textTo: GHOST }, NOW);
    expect(t).toMatch(/Decide: https:\/\/ghost\.example\.test\/r\/Abcd2345 Voicemail in 45s\.$/);
  });
});

describe('docs/ALERT-COPY.md', () => {
  it('lists the reference lines the code sends', () => {
    const doc = readFileSync(new URL('../../docs/ALERT-COPY.md', import.meta.url), 'utf8');
    for (const line of ['Reference: {REF}', 'Or text BLOCK {REF} to {GHOST NUMBER}', 'Ref {REF}.']) expect(doc).toContain(line);
    expect(doc).not.toContain('\u2014');
  });
});

const entry = (over: Partial<LogEntry> = {}): LogEntry => ({
  callId: 'c1', number: '+14045550142', receivedAt: NOW, decidedAt: NOW, action: 'block', decidedBy: 'owner', recommended: 'block',
  risk: 'high', reasons: ['r'], reportReady: false, filed: {}, headline: 'h', claim: 'unknown', warning: false, ...over,
});

describe('the decision log', () => {
  it('shows "by text" on a call decided or blocked by text, and nothing on others', () => {
    expect(renderLog([entry({ byText: 'Decided by text' })])).toContain('Decided by text.');
    expect(renderLog([entry({ byText: 'Number blocked by text' })])).toContain('Number blocked by text.');
    expect(renderLog([entry()])).not.toContain('by text');
  });
});

describe('Text commands on the Get help page', () => {
  it('says in plain words what each command does, where the reference is, and that the number alone is not enough', () => {
    const html = renderHelp(undefined);
    expect(html).toContain('Text commands');
    for (const word of ['BLOCK', 'ALLOW', 'VOICEMAIL', 'CONNECT', 'CODE', 'HELP']) expect(html).toContain(word);
    expect(html).toContain('reference');
    expect(html).toMatch(/phone number alone/i);
    expect(html).toContain('email');
    expect(html).not.toContain('\u2014');
    expect(TEXT_COMMANDS_HELP.join(' ')).not.toMatch(/phrase/i);
  });
  it('is there with a family helper saved too', () => {
    expect(renderHelp({ name: 'Sam', email: 'sam@example.com', status: 'confirmed', emailReady: false })).toContain('Text commands');
  });
});
