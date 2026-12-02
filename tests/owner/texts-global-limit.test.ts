// Requirement 35.6: a code sent in a text to the screening number is a second way to guess, so the same global limit applies.
import { describe, expect, it } from 'vitest';
import { GLOBAL_CODE_PAUSE_MS } from '../../src/engine/code-guard.js';
import { emptyOwnerState, type OwnerState } from '../../src/owner/state.js';
import { addAccessCode, makeOneTimeCode } from '../../src/owner/lists.js';
import { ingestText, type IngestResult } from '../../src/owner/texts.js';
import { NO_REPLIES } from '../../src/owner/sms-reply.js';

const NOW = Date.parse('2026-12-02T15:00:00Z');
const ctx = { replyConfig: NO_REPLIES };
let n = 0;
const sms = (from: string, body: string, now = NOW) => ({ id: 'SM' + String(++n).padStart(10, '0'), from, body, now });
const sender = (i: number): string => '+1415555' + String(1000 + i);

function withCode(value = '493827'): OwnerState {
  const r = addAccessCode(emptyOwnerState, { name: 'Family', value }, NOW);
  if (!r.ok) throw new Error('setup failed');
  return r.state;
}

function tenWrong(state: OwnerState): { state: OwnerState; results: IngestResult[] } {
  const results: IngestResult[] = [];
  let s = state;
  for (let i = 0; i < 10; i += 1) {
    const r = ingestText(s, sms(sender(i), 'code 000000 hello'), ctx);
    results.push(r);
    s = r.state;
  }
  return { state: s, results };
}

describe('the global limit on codes in texts', () => {
  it('10 senders each trying a wrong code pause code entry, and say so once', () => {
    const { state, results } = tenWrong(withCode());
    expect(state.codeGuard?.pausedUntil).toBe(NOW + GLOBAL_CODE_PAUSE_MS);
    expect(results.map((r) => r.codesPausedNow)).toEqual([false, false, false, false, false, false, false, false, false, true]);
  });

  it('a correct code during the pause is not trusted and not counted; after the hour it is trusted', () => {
    const { state } = tenWrong(withCode());
    const during = ingestText(state, sms(sender(50), 'code 493827 please', NOW + 1000), ctx);
    expect(during.record.trusted).toBeUndefined();
    expect(during.codesPausedNow).toBe(false);
    expect(during.state.codeGuard).toEqual(state.codeGuard);
    expect(during.record.body).toBe('code [removed] please');
    const after = ingestText(state, sms(sender(51), 'code 493827 please', NOW + GLOBAL_CODE_PAUSE_MS), ctx);
    expect(after.record.trusted).toEqual({ via: 'access_code', name: 'Family' });
  });

  it('a right code before the limit still works', () => {
    const ok = ingestText(withCode(), sms(sender(1), 'code 493827 it is Sam'), ctx);
    expect(ok.record.trusted).toEqual({ via: 'access_code', name: 'Family' });
    expect(ok.codesPausedNow).toBe(false);
  });
});

describe('a one-time code in a text', () => {
  it('works once and is then spent', () => {
    const made = makeOneTimeCode(emptyOwnerState, { name: 'Courier' }, NOW, () => 246810);
    if (!made.ok) throw new Error('setup failed');
    const first = ingestText(made.state, sms(sender(1), 'code 246810 at the door'), ctx);
    expect(first.record.trusted).toEqual({ via: 'access_code', name: 'Courier' });
    const second = ingestText(first.state, sms(sender(2), 'code 246810 at the door'), ctx);
    expect(second.record.trusted).toBeUndefined();
    expect(JSON.stringify(second.state)).not.toContain('246810');
  });
});
